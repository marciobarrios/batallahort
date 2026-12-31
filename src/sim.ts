// The page's side of sim/: it loads the module and reads the World struct of core.blood in place.

export const MAP_W = 1600
export const MAP_H = 600
export const SEA_LEVEL = 564
export const MAX_TEAMS = 4
export const MAX_UNITS = 9
/** The winner when nobody is left. */
export const DRAW = 4

export const Phase = { Aim: 0, Flight: 1, Retreat: 2, Settle: 3, Damage: 4, Over: 5 } as const
export const Weapon = { Rocket: 1, Grenade: 2, Pumpkin: 3, Water: 4, Mole: 5, Rope: 6 } as const
export const Rope = { None: 0, Thrown: 1, Held: 2 } as const
export const Input = {
  Left: 1, Right: 2, Up: 4, Down: 8, Jump: 16, Fire: 32, Rocket: 64, Grenade: 128, Fuse: 256,
  Pumpkin: 512, Water: 1024, Mole: 2048, Rope: 4096, Next: 8192, Back: 16384,
  /** Ends the turn of a player who is gone. No key does this. */
  Skip: 32768,
  /** Takes team 0 out of the game. The next bits are for the other teams. No key does this. */
  Retire: 65536,
} as const
export const Ev = {
  Explode: 1, Fire: 2, Hurt: 3, Die: 4, Splash: 5, Jump: 6, Land: 7, Turn: 8, Bounce: 9, Over: 10, Countdown: 11,
  Hook: 12, Dig: 13, Retire: 14,
} as const

const HEAD = [
  'tick', 'rng', 'phase', 'timer', 'team', 'active', 'wind', 'weapon', 'fuse', 'power', 'winner',
  'teams', 'unitCount', 'next0', 'next1', 'next2', 'next3', 'held', 'eventCount', 'quiet', 'turns', 'water',
  'rope', 'bendCount', 'ropeLen', 'hookVx', 'hookVy',
] as const
const SHOT = ['kind', 'x', 'y', 'vx', 'vy', 'fuse', 'age', 'owner', 'digX', 'digY'] as const
const UNIT = ['team', 'hp', 'x', 'y', 'vx', 'vy', 'facing', 'aim', 'grounded', 'alive', 'hurt', 'walking'] as const
const BEND = ['x', 'y', 'side'] as const
const MAX_BENDS = 12
const EVENT_FIELDS = 4
const MAX_EVENTS = 24

const SHOT_AT = HEAD.length
const UNITS_AT = SHOT_AT + SHOT.length
const EVENTS_AT = UNITS_AT + MAX_UNITS * UNIT.length
const BENDS_AT = EVENTS_AT + MAX_EVENTS * EVENT_FIELDS
const WORLD_INTS = BENDS_AT + MAX_BENDS * BEND.length

export type Head = Record<(typeof HEAD)[number], number>
export type Shot = Record<(typeof SHOT)[number], number>
export type Unit = Record<(typeof UNIT)[number], number>
export type GameEvent = { kind: number; x: number; y: number; value: number }

type Exports = {
  memory: WebAssembly.Memory
  __wasm_call_ctors?: () => void
  blood_alloc(bytes: number, align: number): number
  g_new(land: number, landLength: number, world: number, seed: number, teams: number): void
  g_tick(land: number, landLength: number, world: number, input: number): void
}

const read = <K extends string>(names: readonly K[], ints: Int32Array, at: number) =>
  Object.fromEntries(names.map((name, i) => [name, ints[at + i]])) as Record<K, number>

export class Sim {
  readonly #wasm: Exports
  readonly #land: number
  readonly #world: number

  constructor(instance: WebAssembly.Instance) {
    this.#wasm = instance.exports as unknown as Exports
    this.#wasm.__wasm_call_ctors?.()
    this.#land = this.#wasm.blood_alloc(MAP_W * MAP_H, 16) >>> 0
    this.#world = this.#wasm.blood_alloc(WORLD_INTS * 4, 16) >>> 0
    if (!this.#land || !this.#world) throw new Error('The game could not get its memory')
    this.#ints().fill(0)
  }

  newGame(seed: number, teams: number) {
    this.#wasm.g_new(this.#land, MAP_W * MAP_H, this.#world, seed, teams)
  }

  tick(input: number) {
    this.#wasm.g_tick(this.#land, MAP_W * MAP_H, this.#world, input)
  }

  /** One byte for each pixel: 1 is ground. Read it again after each tick, because memory may move. */
  get land() {
    return new Uint8Array(this.#wasm.memory.buffer, this.#land, MAP_W * MAP_H)
  }

  get head(): Head {
    return read(HEAD, this.#ints(), 0)
  }

  get shot(): Shot {
    return read(SHOT, this.#ints(), SHOT_AT)
  }

  get units(): Unit[] {
    const ints = this.#ints()
    return Array.from({ length: this.head.unitCount }, (_, i) => read(UNIT, ints, UNITS_AT + i * UNIT.length))
  }

  /** Where the rope is fixed and where it bends, from the hook to the unit. */
  get bends() {
    const ints = this.#ints()
    return Array.from({ length: this.head.bendCount }, (_, i) => read(BEND, ints, BENDS_AT + i * BEND.length))
  }

  get events(): GameEvent[] {
    const ints = this.#ints()
    return Array.from({ length: this.head.eventCount }, (_, i) => {
      const at = EVENTS_AT + i * EVENT_FIELDS
      return { kind: ints[at], x: ints[at + 1], y: ints[at + 2], value: ints[at + 3] }
    })
  }

  #ints() {
    return new Int32Array(this.#wasm.memory.buffer, this.#world, WORLD_INTS)
  }
}
