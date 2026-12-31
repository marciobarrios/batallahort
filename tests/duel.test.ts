import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Duel, type Reply, type Row } from '../src/duel.ts'
import { Input, Phase, Sim } from '../src/sim.ts'

const wasm = new WebAssembly.Module(readFileSync(new URL('../public/sim.wasm', import.meta.url)))
const load = () => new Sim(new WebAssembly.Instance(wasm, {}))
const FRAME = 1000 / 60
/** Frames until an answer is there. */
const LAG = 6
const breathe = () => new Promise<void>((done) => setImmediate(done))

/** Does what api/ does, in memory, with a clock that the test moves. */
class Server {
  rows: Row[] = []
  driver: number
  movedAt = 0
  over = false
  now = 0

  constructor(seed: number, first: number) {
    this.driver = first
    this.add(0, { t: 'start', seed, first, scene: 2 })
    this.add(1, { t: 'join', veg: 0 })
  }
  add(seat: number, event: object) {
    this.rows.push({ n: this.rows.length + 1, seat, data: JSON.stringify(event) })
    this.movedAt = this.now
    return this.rows.length
  }
  handle(seat: number, action: string, body: { n?: number; runs?: number[]; pass?: true; over?: true }): Reply {
    if (action === 'claim') {
      if (this.driver === seat || this.over || this.now - this.movedAt < 10_000) return { status: 409, body: { n: this.rows.length } }
      this.driver = seat
      return { status: 200, body: { n: this.add(seat, { t: 'claim' }) } }
    }
    const { n, ...rest } = body
    const data = JSON.stringify({ t: 'run', ...rest })
    if (this.driver === seat && n === this.rows.length + 1 && !this.over) {
      if (body.pass) this.driver = 1 - seat
      this.over = Boolean(body.over)
      return { status: 200, body: { n: this.add(seat, JSON.parse(data)) } }
    }
    const old = this.rows[(n ?? 0) - 1]
    return { status: old?.seat === seat && old.data === data ? 200 : 409, body: {} }
  }
}

class Phone {
  readonly sim = load()
  readonly duel: Duel
  readonly #server: Server
  online = true
  asleep = false
  loseAnswers = false
  scene: number | undefined
  restarts = 0
  claims = 0
  #seen = 0
  #rand: number

  constructor(server: Server, seat: number) {
    this.#server = server
    this.#rand = 77 + seat
    this.duel = new Duel(this.sim, seat, {
      call: async (action, body) => {
        for (let i = 0; i < LAG; i++) await breathe()
        if (!this.online) throw new Error('offline')
        const reply = server.handle(seat, action, body)
        if (this.loseAnswers) { this.loseAnswers = false; throw new Error('lost') }
        return reply
      },
      follow: (n) => { this.restarts += n ? 0 : 1; this.#seen = n },
      started: (scene) => { this.scene = scene }, joined() {}, left() {}, gone() {}, claimed: () => { this.claims++ },
    })
  }
  frame(input = this.mash()) {
    if (this.asleep) return
    if (this.online && this.#server.rows.length > this.#seen) {
      const news = this.#server.rows.slice(this.#seen)
      this.#seen = this.#server.rows.length
      this.duel.receive(news)
    }
    while (this.duel.behind) this.duel.tick(0)
    for (let i = this.duel.pace; i > 0; i--) this.duel.tick(input)
    this.duel.pump(FRAME)
  }
  #input = 0
  #left = 0
  mash() {
    if (this.#left-- <= 0) {
      this.#rand = (this.#rand * 48271) % 2147483647
      this.#input = this.#rand % 32768
      this.#left = (this.#rand >> 15) % 50
    }
    return this.#input
  }
}

function table(seed: number) {
  const scratch = load()
  scratch.newGame(seed)
  const server = new Server(seed, scratch.head.team)
  return { server, phones: [new Phone(server, 0), new Phone(server, 1)] }
}

async function run(server: Server, phones: Phone[], frames: number) {
  for (let i = 0; i < frames; i++) {
    server.now += FRAME
    for (const phone of phones) phone.frame()
    await breathe()
  }
}

/** Lets both play until the game is over or the time is up, and then until all has arrived. */
async function finish(server: Server, phones: Phone[], frames: number) {
  for (let i = 0; i < frames && !server.over; i += 60) await run(server, phones, 60)
  if (server.over) await run(server, phones, 400)
}

test('two phones play the same game to its end', async () => {
  const { server, phones } = table(5)
  await finish(server, phones, 60_000)
  assert.ok(server.over, 'the game ended')
  for (const { sim } of phones) assert.equal(sim.head.phase, Phase.Over)
  assert.deepEqual(phones.map(({ restarts }) => restarts), [0, 0])
  // After the end each goes on for the show, so only the tick may differ.
  assert.deepEqual(phones[0].sim.units, phones[1].sim.units)
  assert.equal(phones[0].sim.head.winner, phones[1].sim.head.winner)
  // The log alone gives the same game.
  const late = new Phone(server, 0)
  await run(server, [late], 500)
  assert.deepEqual(late.sim.units, phones[0].sim.units)
  assert.deepEqual([...phones, late].map(({ scene }) => scene), [2, 2, 2])
})

test('only the phone whose turn it is may play', async () => {
  const { server, phones } = table(9)
  await run(server, phones, 200)
  const first = server.driver
  assert.ok(phones[first].duel.mine)
  assert.ok(!phones[1 - first].duel.mine)
  assert.ok(server.rows.slice(2).every(({ seat }) => seat === first))
})

test('a lost answer does not play a tick twice', async () => {
  const { server, phones } = table(9)
  await run(server, phones, 100)
  phones[server.driver].loseAnswers = true
  await run(server, phones, 60)
  await new Promise((done) => setTimeout(done, 1100))
  await run(server, phones, 120)
  assert.deepEqual(phones.map(({ restarts }) => restarts), [0, 0])
  const rows = server.rows.length
  assert.ok(rows > 6)
  const ticks = server.rows.slice(2).flatMap(({ data }) => JSON.parse(data).runs.filter((_: number, i: number) => i % 2)).reduce((a, b) => a + b, 0)
  assert.ok(phones[server.driver].sim.head.tick - ticks < 60)
})

test('without a connection the game waits, and then goes on', async () => {
  const { server, phones } = table(9)
  await run(server, phones, 100)
  const player = phones[server.driver]
  player.online = false
  await run(server, [player], 400)
  assert.ok(player.duel.offline)
  const { tick } = player.sim.head
  await run(server, [player], 60)
  assert.equal(player.sim.head.tick, tick)
  player.online = true
  await new Promise((done) => setTimeout(done, 1100))
  await run(server, phones, 200)
  assert.ok(!player.duel.offline)
  assert.ok(player.sim.head.tick > tick)
  assert.equal(player.restarts, 0)
})

test('a player who is gone loses the turn, and comes back into the same game', async () => {
  const { server, phones } = table(9)
  await run(server, phones, 200)
  const gone = phones[server.driver]
  const here = phones[1 - server.driver]
  gone.asleep = true
  for (let i = 0; i < 1000 && !here.duel.mine; i++) await run(server, [here], 1)
  assert.equal(here.claims, 1)
  assert.equal(server.driver, here.duel.seat)
  assert.ok(here.duel.mine, 'the turn went to who stayed')
  // It still had ticks that nobody else saw, so it starts over from the log.
  gone.asleep = false
  await run(server, phones, 200)
  assert.equal(gone.restarts, 1)
  assert.ok(Math.abs(here.sim.head.tick - gone.sim.head.tick) < 90)
  await finish(server, phones, 60_000)
  assert.ok(server.over)
  assert.deepEqual(phones[0].sim.units, phones[1].sim.units)
})

test('a page that loads in the middle of its own turn goes on from there', async () => {
  const { server, phones } = table(9)
  await run(server, phones, 200)
  const { driver } = server
  const again = new Phone(server, driver)
  for (let i = 0; i < 300 && !again.duel.driving; i++) await run(server, [again], 1)
  assert.ok(again.duel.mine)
  phones[driver] = again
  await finish(server, phones, 60_000)
  assert.ok(server.over)
  assert.deepEqual(phones[0].sim.units, phones[1].sim.units)
})
