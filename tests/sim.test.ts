import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MAP_H, MAP_W, Phase, SEA_LEVEL, Sim } from '../src/sim.ts'

const wasm = new WebAssembly.Module(readFileSync(new URL('../public/sim.wasm', import.meta.url)))
const load = () => new Sim(new WebAssembly.Instance(wasm, {}))

/** A player who mashes keys, the same way for the same seed. */
function masher(seed: number) {
  let state = seed
  let input = 0
  let left = 0
  return () => {
    if (left-- <= 0) {
      state = (state * 48271) % 2147483647
      input = state % 32768
      left = (state >> 15) % 50
    }
    return input
  }
}

function play(seed: number, maxTicks: number) {
  const sim = load()
  sim.newGame(seed)
  const next = masher(seed)
  let ticks = 0
  while (sim.head.phase !== Phase.Over && ticks++ < maxTicks) sim.tick(next())
  return { sim, ticks, hash: createHash('sha256').update(sim.land).update(JSON.stringify([sim.head, sim.units])).digest('hex') }
}

test('the struct in Blood and its reader agree', () => {
  const sim = load()
  sim.newGame(5)
  const { head, units, events } = sim
  assert.equal(head.water, SEA_LEVEL)
  assert.equal(head.fuse, 3)
  assert.equal(head.winner, -1)
  assert.equal(head.turns, 1)
  assert.equal(units.filter((u) => u.team === 0).length, 4)
  assert.ok(units.every((u) => u.hp === 100 && u.alive === 1 && Math.abs(u.facing) === 1))
  assert.deepEqual(events, [{ kind: 8, x: head.team, y: head.active, value: 1 }])
})

test('every map puts all units on dry ground', () => {
  const sim = load()
  for (let seed = 1; seed <= 150; seed++) {
    sim.newGame(seed)
    for (let i = 0; i < 90; i++) sim.tick(0)
    const bad = sim.units.filter((u) => !u.alive || !u.grounded || u.hp !== 100 || u.hurt)
    assert.equal(bad.length, 0, `seed ${seed}`)
    const share = sim.land.reduce((a, b) => a + b, 0) / (MAP_W * MAP_H)
    assert.ok(share > 0.15 && share < 0.65, `seed ${seed}: ${share} is ground`)
  }
})

test('random players finish their games without a trap', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const { sim, ticks } = play(seed * 7919, 200_000)
    assert.equal(sim.head.phase, Phase.Over, `seed ${seed} still runs after ${ticks} ticks`)
    assert.ok([0, 1, 2].includes(sim.head.winner))
  }
})

test('the same seed and keys give the same game', () => {
  assert.equal(play(42, 20_000).hash, play(42, 20_000).hash)
  assert.notEqual(play(42, 20_000).hash, play(43, 20_000).hash)
})
