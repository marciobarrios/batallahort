// Turns keys and buttons into the input bits of sim/.
import { Input } from './sim.ts'

const KEYS: Record<string, number> = {
  ArrowLeft: Input.Left, KeyA: Input.Left, ArrowRight: Input.Right, KeyD: Input.Right,
  ArrowUp: Input.Up, KeyW: Input.Up, ArrowDown: Input.Down, KeyS: Input.Down,
  Enter: Input.Jump, NumpadEnter: Input.Jump, Space: Input.Fire,
  Digit1: Input.Rocket, Numpad1: Input.Rocket, Digit2: Input.Grenade, Numpad2: Input.Grenade, KeyF: Input.Fuse,
  Digit3: Input.Pumpkin, Numpad3: Input.Pumpkin, Digit4: Input.Water, Numpad4: Input.Water,
  Digit5: Input.Mole, Numpad5: Input.Mole, Digit6: Input.Rope, Numpad6: Input.Rope, KeyQ: Input.Back, KeyE: Input.Next,
}

export class Keys {
  readonly #down = new Set<string>()
  #tapped = 0

  /** Returns whether the game uses this key. */
  press(code: string) {
    const bit = KEYS[code]
    if (!bit) return false
    this.#down.add(code)
    this.#tapped |= bit
    return true
  }
  release(code: string) { this.#down.delete(code) }
  tap(bit: number) { this.#tapped |= bit }
  clear() {
    this.#down.clear()
    this.#tapped = 0
  }

  /** The bits for the next tick. A key that went down and up between two ticks still counts once. */
  take() {
    let bits = this.#tapped
    for (const code of this.#down) bits |= KEYS[code]
    this.#tapped = 0
    return bits
  }
}
