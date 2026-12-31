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
  assert.deepEqual(look(pad(0, [7])), [Input.Fire])
  assert.equal(pads.take(0, 2), Input.Fire)
  assert.equal(pads.take(1, 2), Input.Fire)
  assert.deepEqual(look(pad(0, [7])), [], 'holding is not a new press')
})

test('two controllers play for one team each', () => {
  const { pads, look } = setup()
  look(pad(0, [0]), null, pad(2, [0]))
  look(pad(0, [14]), null, pad(2, [15]))
  assert.equal(pads.take(0, 2), Input.Left)
  assert.equal(pads.take(1, 2), 0, 'what was held during the turn of the other team does not count')
  look(pad(0), null, pad(2))
  assert.deepEqual(look(pad(0), null, pad(2, [7])), [Input.Fire])
  assert.equal(pads.take(1, 2), Input.Fire)
})

test('a device that never presses anything does not take a team', () => {
  const { pads, look } = setup()
  look(pad(0), pad(1, [7]))
  assert.equal(pads.take(0, 2), Input.Fire)
})

test('the other controller takes over when one goes away', () => {
  const { pads, look } = setup()
  look(pad(0, [0]), pad(1, [0]))
  look(null, pad(1))
  look(null, pad(1, [14]))
  assert.equal(pads.take(0, 2), Input.Left)
})

test('the stick has a dead zone and one direction at a time', () => {
  const { pads, look } = setup()
  look(pad(0, [0]))
  const stick = (...axes: number[]) => { look(pad(0, [], axes)); return pads.take(0, 2) }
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
  assert.equal(pads.take(0, 2), 0)
  look(pad(0))
  assert.deepEqual(look(pad(0, [0, 9])), [Input.Jump | START])
  assert.equal(pads.take(0, 2), Input.Jump)
})

test('controllers are shared out among up to four teams', () => {
  const { pads, look } = setup()
  const holders = (teams: number, count: number) => Array.from({ length: teams }, (_, team) => {
    look(...Array.from({ length: count }, (_, i) => pad(i)))
    look(...Array.from({ length: count }, (_, i) => pad(i, [[0], [7], [14], [15]][i])))
    return pads.take(team, teams)
  })
  assert.deepEqual(holders(4, 4), [Input.Jump, Input.Fire, Input.Left, Input.Right])
})

test('two controllers take turns with four teams', () => {
  const { pads, look } = setup()
  const take = (team: number) => {
    look(pad(0), pad(1))
    look(pad(0, [14]), pad(1, [15]))
    return pads.take(team, 4)
  }
  take(0)
  assert.deepEqual([0, 1, 2, 3].map(take), [Input.Left, Input.Right, Input.Left, Input.Right])
})
