import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { DRAW, Input, MAP_H, MAP_W, Phase, SEA_LEVEL, Sim } from '../src/sim.ts'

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

function play(seed: number, maxTicks: number, teams = 2) {
  const sim = load()
  sim.newGame(seed, teams)
  const next = masher(seed)
  let ticks = 0
  while (sim.head.phase !== Phase.Over && ticks++ < maxTicks) sim.tick(next())
  return { sim, ticks, hash: createHash('sha256').update(sim.land).update(JSON.stringify([sim.head, sim.units])).digest('hex') }
}

test('the struct in Blood and its reader agree', () => {
  const sim = load()
  sim.newGame(5, 2)
  const { head, units, events } = sim
  assert.equal(head.water, SEA_LEVEL)
  assert.equal(head.fuse, 3)
  assert.equal(head.winner, -1)
  assert.equal(head.turns, 1)
  assert.equal(units.length, 8)
  assert.equal(units.filter((u) => u.team === 0).length, 4)
  assert.ok(units.every((u) => u.hp === 100 && u.alive === 1 && Math.abs(u.facing) === 1))
  assert.deepEqual(events, [{ kind: 8, x: head.team, y: head.active, value: 1 }])
})

test('every map puts all units on dry ground', () => {
  const sim = load()
  for (let seed = 1; seed <= 150; seed++) {
    sim.newGame(seed, 2 + (seed % 3))
    for (let i = 0; i < 90; i++) sim.tick(0)
    const bad = sim.units.filter((u) => !u.alive || !u.grounded || u.hp !== 100 || u.hurt)
    assert.equal(bad.length, 0, `seed ${seed}`)
    const share = sim.land.reduce((a, b) => a + b, 0) / (MAP_W * MAP_H)
    assert.ok(share > 0.15 && share < 0.65, `seed ${seed}: ${share} is ground`)
  }
})

test('random players finish their games without a trap', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const teams = 2 + (seed % 3)
    const { sim, ticks } = play(seed * 7919, 200_000, teams)
    assert.equal(sim.head.phase, Phase.Over, `seed ${seed} still runs after ${ticks} ticks`)
    assert.ok(sim.head.winner === DRAW || (sim.head.winner >= 0 && sim.head.winner < teams))
  }
})

test('the same seed and keys give the same game', () => {
  assert.equal(play(42, 20_000).hash, play(42, 20_000).hash)
  assert.notEqual(play(42, 20_000).hash, play(43, 20_000).hash)
})

test('three and four teams get their units and play in turn, and one may leave', () => {
  for (const [teams, each] of [[3, 3], [4, 2]]) {
    const sim = load()
    sim.newGame(5, teams)
    const { units, head } = sim
    assert.equal(units.length, teams * each)
    for (let team = 0; team < teams; team++) assert.equal(units.filter((u) => u.team === team).length, each)
    const next = () => {
      const { turns } = sim.head
      while (sim.head.turns === turns) sim.tick(Input.Skip)
      return sim.head.team
    }
    assert.equal(next(), (head.team + 1) % teams)
    sim.tick(Input.Retire << ((head.team + 2) % teams))
    assert.equal(sim.units.filter((u) => u.alive).length, (teams - 1) * each)
    assert.equal(next(), (head.team + 3) % teams)
  }
})
