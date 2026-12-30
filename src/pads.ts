// Reads game controllers. One controller plays for both teams; with two, each plays for its own team.
import { Input } from './sim.ts'

/** Not a bit of sim/: the start button is for the page. */
export const START = 1 << 12

// Buttons of the "standard" layout, which goes by place, so it is the same for every brand.
const BUTTONS: [number, number][] = [
  [0, Input.Jump], [1, Input.Fire], [2, Input.Fire], [7, Input.Fire], [3, Input.Fuse],
  [4, Input.Rocket], [5, Input.Grenade], [9, START],
  [12, Input.Up], [13, Input.Down], [14, Input.Left], [15, Input.Right],
]
const TILT = 0.5

type Stick = Pick<Gamepad, 'index' | 'connected' | 'axes'> & { buttons: readonly Pick<GamepadButton, 'pressed'>[] }
/** `player` is missing while there is only one controller. */
export type Press = { player: number | undefined; bits: number }

function read({ buttons, axes }: Stick) {
  let bits = 0
  for (const [index, bit] of BUTTONS) if (buttons[index]?.pressed) bits |= bit
  const [x = 0, y = 0, , aim = 0] = axes
  // Only the stronger direction counts, so that nobody walks off while aiming.
  if (Math.abs(x) >= Math.abs(y)) bits |= x > TILT ? Input.Right : x < -TILT ? Input.Left : 0
  else bits |= y > TILT ? Input.Down : y < -TILT ? Input.Up : 0
  return bits | (aim > TILT ? Input.Down : aim < -TILT ? Input.Up : 0)
}

export class Pads {
  readonly #list: () => readonly (Stick | null)[]
  /** What each controller holds. A controller joins with its first button, because some devices only look like one. */
  readonly #held = new Map<number, number>()
  /** Buttons that must be let go before they count again. */
  readonly #stale = new Map<number, number>()

  constructor(list: () => readonly (Stick | null)[] = () => navigator.getGamepads?.() ?? []) {
    this.#list = list
  }

  /** Looks at all controllers, once per frame. Returns what was pressed since the last look. */
  poll(): Press[] {
    const pads = this.#list().filter((pad) => pad?.connected) as Stick[]
    for (const index of this.#held.keys()) if (!pads.some((pad) => pad.index === index)) this.#held.delete(index)
    const presses: { index: number; bits: number }[] = []
    for (const pad of pads) {
      const now = read(pad)
      const before = this.#held.get(pad.index)
      if (!now && before === undefined) continue
      this.#held.set(pad.index, now)
      this.#stale.set(pad.index, (this.#stale.get(pad.index) ?? 0) & now)
      const bits = now & ~(before ?? 0)
      if (bits) presses.push({ index: pad.index, bits })
    }
    return presses.map(({ index, bits }) => ({ player: this.#player(index), bits }))
  }

  /** The bits for the next tick, from whoever may play for `team`. */
  take(team: number) {
    let bits = 0
    for (const [index, held] of this.#held) {
      const player = this.#player(index)
      if (player === undefined || player === team) bits |= held & ~(this.#stale.get(index) ?? 0)
      else this.#stale.set(index, held)
    }
    return bits & ~START
  }

  /** Ignores everything that is held now until it is let go. */
  clear() {
    for (const [index, held] of this.#held) this.#stale.set(index, held)
  }

  has(index: number) { return this.#held.has(index) }

  #player(index: number) {
    if (this.#held.size < 2) return undefined
    return [...this.#held.keys()].sort((a, b) => a - b).indexOf(index) % 2
  }
}
