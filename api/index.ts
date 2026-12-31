// Online play. A game is a list of events that only grows; every phone replays it with sim/.
// The server does not know the rules. It only checks who may add the next event.
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { neon } from '@neondatabase/serverless'
import { createRealtime, rawSql } from '@neon/realtime/server'

/** Without vowels, so that no code is a word, and without letters that look like others. */
const LETTERS = 'BCDFGHJKLMNPRSTVXZ'
const ROOMS_PER_HOUR = 200
const MAX_EVENTS = 20_000
const MAX_DATA = 4_000

type Body = Record<string, unknown>

class Refusal extends Error {
  readonly status: number
  readonly extra: object
  constructor(status: number, extra: object = {}) {
    super(String(status))
    this.status = status
    this.extra = extra
  }
}

function env(name: string) {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is missing`)
  return value
}

let database: ReturnType<typeof neon<false, false>> | undefined
const sql = () => (database ??= neon(env('DATABASE_URL')))

function int(body: Body, name: string, min: number, max: number) {
  const value = body[name]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Refusal(400)
  return value
}
function text(body: Body, name: string, pattern: RegExp) {
  const value = body[name]
  if (typeof value !== 'string' || !pattern.test(value)) throw new Refusal(400)
  return value
}
const codeOf = (body: Body) => text(body, 'code', new RegExp(`^[${LETTERS}]{4}$`))
const versionOf = (body: Body) => text(body, 'version', /^[\w.-]{1,40}$/)
const digest = (token: string) => createHash('sha256').update(token).digest('hex')
const holder = (body: Body) => digest(text(body, 'token', /^[\w-]{20,40}$/))
const sceneOf = (body: Body) => (body.scene === undefined ? {} : { scene: int(body, 'scene', 0, 99) })
const SEATS = 4
const LAST_VEG = 3

async function create(body: Body) {
  const db = sql()
  const veg = int(body, 'veg', 0, LAST_VEG)
  const version = versionOf(body)
  const data = JSON.stringify({ t: 'join', veg, ...sceneOf(body) })
  const token = randomBytes(18).toString('base64url')
  await db`delete from rooms where moved_at < now() - interval '1 day'`
  const [{ recent }] = await db`select count(*)::int as recent from rooms where created_at > now() - interval '1 hour'`
  if (recent >= ROOMS_PER_HOUR) throw new Refusal(429)
  for (let i = 0; i < 5; i++) {
    const code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
    const made = await db`
      with room as (
        insert into rooms (code, version, seats, vegs)
        values (${code}, ${version}, array[${digest(token)}, null, null, null]::text[], array[${veg}, null, null, null]::smallint[])
        on conflict do nothing returning code
      )
      insert into events (room, n, seat, data) select code, 1, 0, ${data} from room returning n`
    if (made.length) return { code, token, seat: 0 }
  }
  throw new Refusal(503)
}

/** What a phone must know before it joins: whether it still can, and which vegetables are taken. */
async function look(body: Body) {
  const [room] = await sql()`
    select version, array_remove(vegs, null) as taken, driver = -1 and array_position(seats, null) is not null as open
    from rooms where code = ${codeOf(body)} and array_remove(seats, null) <> '{}'`
  if (!room) throw new Refusal(404)
  return room
}

/** Takes the first free seat, until the game starts. */
async function join(body: Body) {
  const code = codeOf(body)
  const veg = int(body, 'veg', 0, LAST_VEG)
  const token = randomBytes(18).toString('base64url')
  const hash = digest(token)
  const [joined] = await sql()`
    with room as (
      update rooms set last_n = last_n + 1, moved_at = now(),
        seats[array_position(seats, null)] = ${hash}, vegs[array_position(seats, null)] = ${veg}::smallint
      where code = ${code} and driver = -1 and version = ${versionOf(body)}
        and array_position(seats, null) is not null and array_position(vegs, ${veg}::smallint) is null and array_remove(seats, null) <> '{}'
      returning code, last_n, array_position(seats, ${hash}) - 1 as seat
    )
    insert into events (room, n, seat, data) select code, last_n, seat, ${JSON.stringify({ t: 'join', veg })} from room returning seat`
  if (!joined) throw new Refusal(409)
  return { code, token, seat: joined.seat }
}

/** Starts the first game of a room, or another one after it. `seats` must be everybody who is there. */
async function start(body: Body) {
  const code = codeOf(body)
  const token = holder(body)
  const { seats } = body
  if (!Array.isArray(seats) || seats.length < 2 || !seats.every((v, i) => Number.isInteger(v) && v < SEATS && v > (seats[i - 1] ?? -1))) throw new Refusal(400)
  const first = int(body, 'first', 0, SEATS - 1)
  if (!seats.includes(first)) throw new Refusal(400)
  const data = JSON.stringify({ t: 'start', seed: int(body, 'seed', 1, 2_147_483_645), seats, first, ...sceneOf(body) })
  const [started] = await sql()`
    with room as (
      update rooms set last_n = last_n + 1, moved_at = now(), over = false, driver = ${first}
      where code = ${code} and (over or driver = -1) and ${token} = any(seats)
        and ${seats}::int[] = array(select i - 1 from generate_subscripts(seats, 1) i where seats[i] is not null order by i)
      returning code, last_n, array_position(seats, ${token}) - 1 as seat
    )
    insert into events (room, n, seat, data) select code, last_n, seat, ${data} from room returning n`
  if (!started) throw new Refusal(409, { n: await member(code, token) })
  return started
}

/** Adds the ticks that the phone whose turn it is played. */
async function send(body: Body) {
  const db = sql()
  const code = codeOf(body)
  const token = holder(body)
  const n = int(body, 'n', 3, MAX_EVENTS)
  const { runs } = body
  if (!Array.isArray(runs) || runs.length % 2 || !runs.every((v) => Number.isInteger(v) && v >= 0 && v < 1 << 20)) throw new Refusal(400)
  const to = body.to === undefined ? null : int(body, 'to', 0, SEATS - 1)
  const over = body.over === true
  const data = JSON.stringify({ t: 'run', runs, ...(to !== null && { to }), ...(over && { over }) })
  if (data.length > MAX_DATA) throw new Refusal(413)
  const added = await db`
    with room as (
      update rooms set last_n = ${n}, moved_at = now(), over = ${over}, driver = coalesce(${to}::smallint, driver)
      where code = ${code} and last_n = ${n - 1} and not over and driver >= 0 and ${token} = seats[driver + 1]
        and (${to}::int is null or seats[${to}::int + 1] is not null)
      returning code, old.driver as seat
    )
    insert into events (room, n, seat, data) select code, ${n}, seat, ${data} from room returning n`
  if (added.length) return { n }
  // The answer to an earlier try may have been lost on the way.
  const [same] = await db`
    select 1 from events join rooms on code = room
    where room = ${code} and n = ${n} and data = ${data} and ${token} = seats[seat + 1]`
  if (same) return { n }
  await member(code, token)
  throw new Refusal(409)
}

async function member(code: string, token: string) {
  const [room] = await sql()`select last_n from rooms where code = ${code} and ${token} = any(seats)`
  if (!room) throw new Refusal(404)
  return room.last_n as number
}

/** Takes the turn from a phone that has been silent for a while. */
async function claim(body: Body) {
  const code = codeOf(body)
  const token = holder(body)
  const [taken] = await sql()`
    with room as (
      update rooms set last_n = last_n + 1, moved_at = now(), driver = array_position(seats, ${token}) - 1
      where code = ${code} and driver >= 0 and not over and moved_at < now() - interval '10 seconds'
        and ${token} = any(seats) and seats[driver + 1] <> ${token}
      returning code, last_n, driver
    )
    insert into events (room, n, seat, data) select code, last_n, driver, '{"t":"claim"}' from room returning n`
  if (!taken) throw new Refusal(409, { n: await member(code, token) })
  return taken
}

/** Frees the seat. When it was that player's turn, the next one plays on. */
async function leave(body: Body) {
  const token = holder(body)
  await sql()`
    with room as (
      update rooms set last_n = last_n + 1, seats = array_replace(seats, ${token}, null),
        vegs[array_position(seats, ${token})] = null,
        driver = case when seats[driver + 1] = ${token} then coalesce((
          select (driver + k) % ${SEATS}::int from generate_series(1, ${SEATS}::int - 1) k
          where seats[(driver + k) % ${SEATS}::int + 1] is not null order by k limit 1
        ), driver) else driver end
      where code = ${codeOf(body)} and ${token} = any(seats)
      returning code, last_n, driver, array_position(old.seats, ${token}) - 1 as seat
    )
    insert into events (room, n, seat, data)
    select code, last_n, seat, json_build_object('t', 'leave', 'driver', driver)::text from room`
  return {}
}

/** A sealed query for Neon Realtime: the events of one room after a given one. It lasts a minute. */
async function live(body: Body) {
  const code = codeOf(body)
  const after = int(body, 'after', 0, MAX_EVENTS)
  await member(code, holder(body))
  const realtime = createRealtime({ secret: env('NEON_REALTIME_SECRET'), db: new URL(env('DATABASE_URL')).pathname.slice(1) })
  const query = rawSql('select room, n, seat, data from events where room = $1 and n > $2', [code, after])
  return { url: env('NEON_REALTIME_URL'), sealed: await realtime.seal({ query }) }
}

const ACTIONS: Record<string, (body: Body) => Promise<object>> = { create, look, join, start, send, claim, leave, live }

async function answer(request: Request) {
  if (request.method !== 'POST') throw new Refusal(405)
  const raw = await request.text()
  if (raw.length > MAX_DATA * 2) throw new Refusal(413)
  let body: unknown
  try { body = JSON.parse(raw) } catch { throw new Refusal(400) }
  if (typeof body !== 'object' || body === null) throw new Refusal(400)
  const action = (body as Body).do
  if (typeof action !== 'string' || !Object.hasOwn(ACTIONS, action)) throw new Refusal(400)
  return ACTIONS[action](body as Body)
}

export default {
  async fetch(request: Request) {
    const headers = { 'cache-control': 'no-store' }
    try {
      return Response.json(await answer(request), { headers })
    } catch (error) {
      if (error instanceof Refusal) return Response.json(error.extra, { status: error.status, headers })
      console.error(error)
      return Response.json({}, { status: 500, headers })
    }
  },
}
