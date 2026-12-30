import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Pads, START } from '../src/pads.ts'
import { Input } from '../src/sim.ts'

const pad = (index: number, down: number[] = [], axes = [0, 0, 0, 0]) => ({
  index, connected: true, axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })),
})

function setup() {
  let now: (ReturnType<typeof pad> | null)[] = []
  const pads = new Pads(() => now)
  return { pads, look: (...list: typeof now) => { now = list; return pads.poll() } }
}

test('one controller plays for both teams', () => {
  const { pads, look } = setup()
  assert.deepEqual(look(pad(0, [7])), [{ player: undefined, bits: Input.Fire }])
  assert.equal(pads.take(0), Input.Fire)
  assert.equal(pads.take(1), Input.Fire)
  assert.deepEqual(look(pad(0, [7])), [], 'holding is not a new press')
})

test('two controllers play for one team each', () => {
  const { pads, look } = setup()
  look(pad(0, [0]), null, pad(2, [0]))
  look(pad(0, [14]), null, pad(2, [15]))
  assert.equal(pads.take(0), Input.Left)
  assert.equal(pads.take(1), 0, 'what was held during the turn of the other team does not count')
  look(pad(0), null, pad(2))
  assert.deepEqual(look(pad(0), null, pad(2, [7])), [{ player: 1, bits: Input.Fire }])
  assert.equal(pads.take(1), Input.Fire)
})

test('a device that never presses anything does not take a team', () => {
  const { pads, look } = setup()
  look(pad(0), pad(1, [7]))
  assert.equal(pads.take(0), Input.Fire)
})

test('the other controller takes over when one goes away', () => {
  const { pads, look } = setup()
  look(pad(0, [0]), pad(1, [0]))
  look(null, pad(1))
  look(null, pad(1, [14]))
  assert.equal(pads.take(0), Input.Left)
})

test('the stick has a dead zone and one direction at a time', () => {
  const { pads, look } = setup()
  look(pad(0, [0]))
  const stick = (...axes: number[]) => { look(pad(0, [], axes)); return pads.take(0) }
  assert.equal(stick(0.3, -0.3, 0, 0), 0)
  assert.equal(stick(0.9, -0.6, 0, 0), Input.Right)
  assert.equal(stick(0.6, -0.9, 0, 0), Input.Up)
  assert.equal(stick(0, 0, 0, 0.8), Input.Down)
})

test('a button from the menu counts again only after letting go', () => {
  const { pads, look } = setup()
  look(pad(0, [0, 9]))
  pads.clear()
  look(pad(0, [0, 9]))
  assert.equal(pads.take(0), 0)
  look(pad(0))
  assert.deepEqual(look(pad(0, [0, 9])), [{ player: undefined, bits: Input.Jump | START }])
  assert.equal(pads.take(0), Input.Jump)
})
