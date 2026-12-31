// One game on two phones. Every phone runs the whole game; the one whose turn it is sends its input,
// and the other plays it back a moment later. sim/ makes both games equal.
import { Input, Phase, type Sim } from './sim.ts'

export type DuelEvent =
  | { t: 'start'; seed: number; first: number; scene?: number }
  | { t: 'join'; veg: number }
  /** `runs` is a list of pairs: the input, and for how many ticks it was held. */
  | { t: 'run'; runs: number[]; pass?: true; over?: true }
  | { t: 'claim' }
  | { t: 'leave' }
export type Row = { n: number; seat: number; data: string }
export type Reply = { status: number; body: { n?: number } }

type Hooks = {
  /** Sends a request to api/. It rejects when there is no connection. */
  call(action: 'send' | 'claim', body: object): Promise<Reply>
  /** Asks for all events after `n`, as the ones here are not to be trusted or not complete. */
  follow(n: number): void
  started(scene?: number): void
  joined(veg: number): void
  left(seat: number): void
  gone(): void
  /** The other player is away, so this phone ends that turn. */
  claimed(): void
}

const SEND_EVERY_MS = 250
const RETRY_MS = 1000
/** Without an answer for this long the game waits for the connection. */
const PATIENCE_MS = 3000
const AWAY_MS = 12_000
/** Ticks to have in stock before playing back, so that a late message does not stop the picture. */
const STOCK = 20
const STOCK_WAIT_MS = 400
const LATE = 45
const VERY_LATE = 600

export class Duel {
  readonly seat: number
  readonly #sim: Sim
  readonly #hooks: Hooks
  /** Events known to be in the log, and those that came before their turn. */
  #n = 0
  #early = new Map<number, Row>()
  #queue: number[] = []
  #backlog = 0
  #driver = -1
  #ready = false
  #over = false
  #joined = false
  #closed = false
  /** Milliseconds since the last event, not counting the time in which the page slept. */
  #silence = 0
  #out: number[] = []
  #end: { pass?: true; over?: true } = {}
  #outAge = 0
  #flight: { n: number } | undefined
  #sinceTry = 0
  #epoch = 0

  constructor(sim: Sim, seat: number, hooks: Hooks) {
    this.#sim = sim
    this.seat = seat
    this.#hooks = hooks
  }

  get n() { return this.#n }
  get begun() { return this.#joined && !this.#closed }
  get driving() { return this.begun && !this.#over && this.#driver === this.seat && !this.#backlog }
  /** Whether the player of this phone may play now. */
  get mine() { return this.driving && this.#sim.head.team === this.seat }
  /** So many ticks behind that they should pass unseen. */
  get behind() { return this.begun && this.#backlog > VERY_LATE }
  get offline() { return this.#outAge > PATIENCE_MS }
  get waiting() { return this.begun && !this.#over && !this.driving && !this.#backlog && this.#silence > 2500 }
  /** Ticks that came from the log and are not played yet. */
  get backlog() { return this.#backlog }
  get silence() { return this.#silence }

  /** Takes in events from the log, in any order and as often as they come. */
  receive(rows: Row[]) {
    for (const row of rows) if (row.n > this.#n) this.#early.set(row.n, row)
    for (let row = this.#early.get(this.#n + 1); row; row = this.#early.get(this.#n + 1)) {
      this.#early.delete(row.n)
      const event: DuelEvent = JSON.parse(row.data)
      const local = event.t !== 'leave' && (this.#flight || this.#out.length)
      if (local && row.seat === this.seat && row.n === this.#flight?.n) return
      // Somebody else wrote what this phone wanted to write, so what it played since then never happened.
      if (local && !this.#over) return this.restart()
      this.#n = row.n
      this.#silence = 0
      this.#apply(row.seat, event)
    }
  }

  #apply(seat: number, event: DuelEvent) {
    if (event.t === 'start') {
      this.#clear()
      this.#driver = event.first
      this.#sim.newGame(event.seed)
      this.#hooks.started(event.scene)
    } else if (event.t === 'join') {
      this.#joined = true
      this.#hooks.joined(event.veg)
    } else if (event.t === 'run') {
      this.#queue.push(...event.runs)
      for (let i = 1; i < event.runs.length; i += 2) this.#backlog += event.runs[i]
      this.#ready ||= Boolean(event.pass || event.over) || this.#backlog >= STOCK
      if (event.pass) this.#driver = 1 - seat
      if (event.over) this.#over = true
    } else if (event.t === 'claim') {
      this.#driver = seat
      this.#ready = true
      if (seat === this.seat) this.#hooks.claimed()
    } else {
      this.#closed = true
      this.#hooks.left(seat)
    }
  }

  #clear() {
    this.#epoch++
    this.#queue = []
    this.#backlog = 0
    this.#ready = this.#over = false
    this.#out = []
    this.#end = {}
    this.#outAge = 0
    this.#flight = undefined
  }

  /** Forgets this game and plays it again from the log. */
  restart() {
    this.#clear()
    this.#n = 0
    this.#early.clear()
    this.#driver = -1
    this.#joined = false
    this.#hooks.follow(0)
  }

  /** Plays one tick with what the player presses, or with what the other phone sent. Returns whether there was one. */
  tick(input: number) {
    if (!this.begun) return false
    if (this.#backlog) {
      if (!this.#ready) return false
      this.#sim.tick(this.#queue[0])
      this.#backlog--
      if (--this.#queue[1] === 0) this.#queue.splice(0, 2)
      if (!this.#backlog) this.#ready = false
      return true
    }
    if (this.#over) {
      this.#sim.tick(0)
      return true
    }
    if (this.#driver !== this.seat || this.offline) return false
    const mine = this.#sim.head.team === this.seat
    this.#record(mine ? input : Input.Skip)
    const { phase, team } = this.#sim.head
    if (phase === Phase.Over) {
      this.#end = { over: true }
      this.#over = true
    } else if (mine && team !== this.seat) {
      this.#end = { pass: true }
      this.#driver = team
      this.#silence = 0
    }
    return true
  }

  #record(input: number) {
    this.#sim.tick(input)
    if (this.#out.length && this.#out[this.#out.length - 2] === input) this.#out[this.#out.length - 1]++
    else this.#out.push(input, 1)
  }

  /** How many ticks to play in the place of one, to get back to the present. */
  get pace() { return this.#backlog > LATE * 3 ? 5 : this.#backlog > LATE ? 2 : 1 }

  /** Looks after the messages. Call it once per frame with the milliseconds since the last one. */
  pump(ms: number) {
    if (!this.begun) {
      this.#silence += ms
      return
    }
    this.#sinceTry += ms
    if (this.#flight || this.#out.length) this.#outAge += ms
    if (!this.#flight && this.#out.length && (this.#sinceTry >= SEND_EVERY_MS || this.#end.pass || this.#end.over)) {
      const body = { n: this.#n + 1, runs: this.#out, ...this.#end }
      this.#out = []
      this.#end = {}
      void this.#send(body)
    }
    this.#silence += ms
    if (this.#backlog && this.#silence > STOCK_WAIT_MS) this.#ready = true
    if (!this.#over && !this.driving && !this.#backlog && !this.#flight && this.#silence > AWAY_MS) {
      this.#silence = AWAY_MS - 3000
      void this.#claim()
    }
  }

  async #send(body: { n: number; runs: number[] }) {
    const epoch = this.#epoch
    this.#flight = { n: body.n }
    this.#sinceTry = 0
    for (;;) {
      const reply = await this.#hooks.call('send', body).catch(() => undefined)
      if (epoch !== this.#epoch) return
      if (reply?.status === 200) break
      if (reply?.status === 404) return this.#hooks.gone()
      if (reply && reply.status < 500 && reply.status !== 429) return this.restart()
      await new Promise((done) => setTimeout(done, RETRY_MS))
      if (epoch !== this.#epoch) return
    }
    this.#n = body.n
    this.#flight = undefined
    this.#outAge = 0
    this.receive([])
  }

  async #claim() {
    const epoch = this.#epoch
    const reply = await this.#hooks.call('claim', {}).catch(() => undefined)
    if (epoch !== this.#epoch || !reply) return
    if (reply.status === 404) return this.#hooks.gone()
    // Either way there may be events that did not arrive here.
    if ((reply.body.n ?? 0) > this.#n) this.#hooks.follow(this.#n)
  }
}
