// One game on two to four phones. Every phone runs the whole game; the one whose turn it is sends its
// input, and the others play it back a moment later. sim/ makes all games equal.
// A seat is a place in the room. Teams are counted from 0 in each game, among the seats that play it.
import { Input, Phase, type Sim } from './sim.ts'

export type DuelEvent =
  /** The first one to join also chose the landscape. */
  | { t: 'join'; veg: number; scene?: number }
  /** `seats` has the seat of each team, and `first` is the seat that plays first. */
  | { t: 'start'; seed: number; seats: number[]; first: number; scene?: number }
  /** `runs` is a list of pairs: the input, and for how many ticks it was held. `to` is the seat that plays next. */
  | { t: 'run'; runs: number[]; to?: number; over?: true }
  | { t: 'claim' }
  /** `driver` is the seat that plays on. */
  | { t: 'leave'; driver: number }
export type Row = { n: number; seat: number; data: string }
export type Reply = { status: number; body: { n?: number } }

type Hooks = {
  /** Sends a request to api/. It rejects when there is no connection. */
  call(action: 'send' | 'claim', body: object): Promise<Reply>
  /** Asks for all events after `n`, as the ones here are not to be trusted or not complete. */
  follow(n: number): void
  started(scene?: number): void
  /** Somebody came or went. */
  changed(): void
  gone(): void
  /** The player whose turn it is is away, so this phone ends that turn. */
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

type Outgoing = { n: number; runs: number[]; to?: number; over?: true }

export class Duel {
  readonly seat: number
  /** The vegetable of each seat that is taken. */
  readonly players = new Map<number, number>()
  /** The seat of each team of this game. */
  seats: number[] = []
  /** The landscape that was chosen for this room. */
  scene: number | undefined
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
  #started = false
  /** Milliseconds since the last event, not counting the time in which the page slept. */
  #silence = 0
  #out: number[] = []
  #end: { to?: number; over?: true } = {}
  #outAge = 0
  #flight: Outgoing | undefined
  #sinceTry = 0
  #epoch = 0

  constructor(sim: Sim, seat: number, hooks: Hooks) {
    this.#sim = sim
    this.seat = seat
    this.#hooks = hooks
  }

  get n() { return this.#n }
  get begun() { return this.#started && this.players.size > 1 }
  /** The team of this phone. */
  get team() { return this.seats.indexOf(this.seat) }
  get driving() { return this.begun && !this.#over && this.#driver === this.seat && !this.#backlog }
  /** Whether the player of this phone may play now. */
  get mine() { return this.driving && this.#sim.head.team === this.team }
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
      const local = this.#flight || this.#out.length
      // The log can echo this phone's write before the request answers. Later events still have to play.
      if (this.#flight && row.seat === this.seat && row.n === this.#flight.n) {
        this.#n = row.n
        this.#silence = 0
        continue
      }
      if (event.t === 'leave') {
        // The game itself did not change, so what this phone plays stays true and goes one place later.
        if (this.#flight?.n === row.n) this.#flight.n++
        if ((this.#flight?.to ?? this.#end.to) === row.seat) return this.restart()
      } else if (local && !this.#over && !(this.#flight && row.n > this.#flight.n)) {
        // Somebody else wrote what this phone wanted to write, so what it played since then never happened.
        return this.restart()
      }
      this.#n = row.n
      this.#silence = 0
      this.#apply(row.seat, event)
    }
  }

  #apply(seat: number, event: DuelEvent) {
    if (event.t === 'start') {
      this.#clear()
      this.#started = true
      this.#driver = event.first
      this.seats = event.seats
      this.#sim.newGame(event.seed, event.seats.length)
      this.#hooks.started(event.scene)
    } else if (event.t === 'join') {
      this.players.set(seat, event.veg)
      this.scene = event.scene ?? this.scene
      this.#hooks.changed()
    } else if (event.t === 'run') {
      this.#queue.push(...event.runs)
      for (let i = 1; i < event.runs.length; i += 2) this.#backlog += event.runs[i]
      this.#ready ||= Boolean(event.to !== undefined || event.over) || this.#backlog >= STOCK
      this.#driver = event.to ?? this.#driver
      if (event.over) this.#over = true
    } else if (event.t === 'claim') {
      this.#driver = seat
      this.#ready = true
      if (seat === this.seat) this.#hooks.claimed()
    } else {
      this.players.delete(seat)
      if (this.#driver === seat) this.#driver = event.driver
      this.#hooks.changed()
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
    this.#started = false
    this.seats = []
    this.players.clear()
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
    const before = this.#sim.head.team
    this.#record((before === this.team ? input : Input.Skip) | this.#retired())
    const { phase, team } = this.#sim.head
    if (phase === Phase.Over) {
      this.#end = { over: true }
      this.#over = true
    } else if (team !== before && team !== this.team) {
      this.#driver = this.seats[team]
      this.#end = { to: this.#driver }
      this.#silence = 0
    }
    return true
  }

  /** The bits that take out who left. Whoever plays now does it, so that it happens at the same tick on every phone. */
  #retired() {
    const left = this.seats.filter((seat) => !this.players.has(seat)).map((seat) => this.seats.indexOf(seat))
    if (!left.length) return 0
    const { units } = this.#sim
    return left.filter((team) => units.some((unit) => unit.team === team && unit.alive)).reduce((bits, team) => bits | (Input.Retire << team), 0)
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
    if (!this.#flight && this.#out.length && (this.#sinceTry >= SEND_EVERY_MS || this.#end.to !== undefined || this.#end.over)) {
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

  async #send(body: Outgoing) {
    const epoch = this.#epoch
    this.#flight = body
    this.#sinceTry = 0
    for (;;) {
      const { n } = body
      const reply = await this.#hooks.call('send', { ...body }).catch(() => undefined)
      if (epoch !== this.#epoch) return
      if (reply?.status === 200) break
      if (reply?.status === 404) return this.#hooks.gone()
      // Somebody left at that moment and took this place in the log.
      if (reply?.status === 409 && body.n !== n) continue
      if (reply && reply.status < 500 && reply.status !== 429) return this.restart()
      await new Promise((done) => setTimeout(done, RETRY_MS))
      if (epoch !== this.#epoch) return
    }
    if (body.n > this.#n) this.#n = body.n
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
