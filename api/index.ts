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
const startOf = (body: Body) =>
  JSON.stringify({
    t: 'start', seed: int(body, 'seed', 1, 2_147_483_645), first: int(body, 'first', 0, 1),
    ...(body.scene !== undefined && { scene: int(body, 'scene', 0, 99) }),
  })

async function create(body: Body) {
  const db = sql()
  const start = startOf(body)
  const veg = int(body, 'veg', 0, 2)
  const version = versionOf(body)
  const token = randomBytes(18).toString('base64url')
  await db`delete from rooms where moved_at < now() - interval '1 day'`
  const [{ recent }] = await db`select count(*)::int as recent from rooms where created_at > now() - interval '1 hour'`
  if (recent >= ROOMS_PER_HOUR) throw new Refusal(429)
  for (let i = 0; i < 5; i++) {
    const code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
    const made = await db`
      with room as (
        insert into rooms (code, version, veg, seat0, driver)
        values (${code}, ${version}, ${veg}, ${digest(token)}, ${int(body, 'first', 0, 1)})
        on conflict do nothing returning code
      )
      insert into events (room, n, seat, data) select code, 1, 0, ${start} from room returning n`
    if (made.length) return { code, token, seat: 0 }
  }
  throw new Refusal(503)
}

/** What a phone must know before it joins. */
async function look(body: Body) {
  const [room] = await sql()`select veg, version, seat1 is null as open from rooms where code = ${codeOf(body)}`
  if (!room) throw new Refusal(404)
  return room
}

async function join(body: Body) {
  const code = codeOf(body)
  const veg = int(body, 'veg', 0, 2)
  const token = randomBytes(18).toString('base64url')
  const joined = await sql()`
    with room as (
      update rooms set seat1 = ${digest(token)}, last_n = last_n + 1, moved_at = now()
      where code = ${code} and seat1 is null and driver >= 0 and version = ${versionOf(body)} and veg <> ${veg}
      returning code, last_n
    )
    insert into events (room, n, seat, data) select code, last_n, 1, ${JSON.stringify({ t: 'join', veg })} from room returning n`
  if (!joined.length) throw new Refusal(409)
  return { code, token, seat: 1 }
}

/** Adds the ticks that the phone whose turn it is played. */
async function send(body: Body) {
  const db = sql()
  const code = codeOf(body)
  const token = holder(body)
  const n = int(body, 'n', 3, MAX_EVENTS)
  const { runs } = body
  if (!Array.isArray(runs) || runs.length % 2 || !runs.every((v) => Number.isInteger(v) && v >= 0 && v < 1 << 20)) throw new Refusal(400)
  const pass = body.pass === true
  const over = body.over === true
  const data = JSON.stringify({ t: 'run', runs, ...(pass && { pass }), ...(over && { over }) })
  if (data.length > MAX_DATA) throw new Refusal(413)
  const added = await db`
    with room as (
      update rooms set last_n = ${n}, moved_at = now(), over = ${over}, driver = case when ${pass} then 1 - driver else driver end
      where code = ${code} and last_n = ${n - 1} and not over and seat1 is not null
        and ${token} = case driver when 0 then seat0 when 1 then seat1 end
      returning code, old.driver as seat
    )
    insert into events (room, n, seat, data) select code, ${n}, seat, ${data} from room returning n`
  if (added.length) return { n }
  // The answer to an earlier try may have been lost on the way.
  const [same] = await db`
    select 1 from events join rooms on code = room
    where room = ${code} and n = ${n} and data = ${data} and ${token} = case seat when 0 then seat0 else seat1 end`
  if (same) return { n }
  await member(code, token)
  throw new Refusal(409)
}

async function member(code: string, token: string) {
  const [room] = await sql()`select last_n from rooms where code = ${code} and ${token} in (seat0, seat1)`
  if (!room) throw new Refusal(404)
  return room.last_n as number
}

/** Takes the turn from a phone that has been silent for a while. */
async function claim(body: Body) {
  const code = codeOf(body)
  const token = holder(body)
  const [taken] = await sql()`
    with room as (
      update rooms set last_n = last_n + 1, moved_at = now(), driver = 1 - driver
      where code = ${code} and driver >= 0 and not over and seat1 is not null and moved_at < now() - interval '10 seconds'
        and ${token} = case driver when 0 then seat1 when 1 then seat0 end
      returning code, last_n, driver
    )
    insert into events (room, n, seat, data) select code, last_n, driver, '{"t":"claim"}' from room returning n`
  if (!taken) throw new Refusal(409, { n: await member(code, token) })
  return taken
}

/** Starts another game between the same two phones. */
async function again(body: Body) {
  const code = codeOf(body)
  const token = holder(body)
  const [started] = await sql()`
    with room as (
      update rooms set last_n = last_n + 1, moved_at = now(), over = false, driver = ${int(body, 'first', 0, 1)}
      where code = ${code} and over and driver >= 0 and ${token} in (seat0, seat1)
      returning code, last_n, case when seat0 = ${token} then 0 else 1 end as seat
    )
    insert into events (room, n, seat, data) select code, last_n, seat, ${startOf(body)} from room returning n`
  if (!started) throw new Refusal(409, { n: await member(code, token) })
  return started
}

async function leave(body: Body) {
  const token = holder(body)
  await sql()`
    with room as (
      update rooms set last_n = last_n + 1, driver = -1
      where code = ${codeOf(body)} and driver >= 0 and ${token} in (seat0, seat1)
      returning code, last_n, case when seat0 = ${token} then 0 else 1 end as seat
    )
    insert into events (room, n, seat, data) select code, last_n, seat, '{"t":"leave"}' from room`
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

const ACTIONS: Record<string, (body: Body) => Promise<object>> = { create, look, join, send, claim, again, leave, live }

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
