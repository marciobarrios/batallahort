// What lies behind the island, from the sky to the near fields, and the garden things that stand on it.
import { dither, edgeDither, hash, noise, Pix, type Ramp, tone } from './pix.ts'
import { LEAF } from './veggies.ts'

const wave = (x: number, parts: [number, number, number][]) => parts.reduce((sum, [size, length, shift]) => sum + size * Math.sin(x / length + shift), 0)

/** An evening sky in calm bands, with a low sun. */
export function skyTexture(width: number, height: number) {
  const bands = [0x3f6fa8, 0x5389ba, 0x6ea4c8, 0x90bdd0, 0xb8d3cf, 0xe3dfc0, 0xfbdca6, 0xfcc48c]
  const pix = new Pix(width, height)
  const sunX = Math.round(width * 0.3)
  const sunY = Math.round(height * 0.44)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const t = Math.min((y / height) * 1.45, 0.999) * (bands.length - 1)
      const band = Math.floor(t)
      let color = bands[edgeDither(x, y, t - band) ? band + 1 : band]
      const d = Math.hypot(x - sunX, y - sunY)
      if (d < 14) color = 0xfffbe6
      else if (d < 17) color = 0xfff0bd
      else if (d < 27 && dither(x, y, (27 - d) / 22)) color = 0xfbe7b4
      pix.set(x, y, color)
    }
  return pix.texture()
}

export function cloudTexture(seed: number) {
  const pix = new Pix(110, 34)
  const puffs = Array.from({ length: 9 }, (_, i) => ({ x: 14 + i * 10, r: 3 + (3 + 11 * hash(i, seed)) * Math.sin(((i + 1) / 10) * Math.PI) }))
  const base = 28
  for (const [dy, color] of [[0, 0xd9cfd0], [-2, 0xf3e7dc], [-4, 0xfffaf0]])
    for (const { x, r } of puffs)
      for (let y = -r; y <= r; y++)
        for (let dx = -r; dx <= r; dx++) {
          const py = Math.round(base - r * 0.7 + y)
          const shrink = r + dy * 0.8
          if (py <= base && dx * dx + (y - dy * 0.3) ** 2 <= shrink * shrink) pix.set(Math.round(x + dx + dy / 2), py, color)
        }
  return pix.texture()
}

/** The round stone fingers of Montserrat above low hills. */
export function mountainTexture(width: number, height: number) {
  const pix = new Pix(width, height)
  const ROCK: Ramp = [0x8a86a4, 0xa297ae, 0xbcabb6, 0xd9c2ba, 0xf0d9c0]
  const from = Math.round(width * 0.5)
  const span = 330
  const base = 92
  let x = from
  for (let i = 0; x < from + span; i++) {
    const wide = 9 + Math.floor(hash(i, 21) * 11)
    const t = (x + wide / 2 - from) / span
    const massif = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.55
    const tall = Math.max(6, massif * (34 + 40 * hash(i, 5)) * (0.85 + 0.15 * Math.sin(t * 9)))
    for (let dx = 0; dx <= wide; dx++) {
      const n = (dx / wide) * 2 - 1
      const top = Math.round(base - tall - Math.sqrt(1 - n * n) * wide * 0.5 + wide * 0.5)
      for (let y = top; y < base + 20; y++) {
        const ledge = noise(x + dx, y, 7) > 0.68 ? -0.16 : 0
        pix.set(x + dx, y, tone(ROCK, 0.62 - n * 0.42 + ledge - Math.min(1, (y - top) / 60) * 0.3))
      }
    }
    x += Math.round(wide * 0.72)
  }
  for (let x = 0; x < width; x++) {
    const top = Math.round(82 + wave(x, [[9, 83, 0], [5, 31, 2], [1.5, 11, 5]]))
    for (let y = top; y < height; y++) pix.set(x, y, y < top + 2 ? 0x9dbdb2 : edgeDither(x, y, (y - top) / 40) ? 0x7aa3a2 : 0x8ab1aa)
  }
  return pix.texture()
}

function masia() {
  const pix = new Pix(52, 40)
  const WALL = [0xc9a884, 0xe2c59c, 0xf3deb6]
  const ROOF = [0x9a4a3f, 0xbd6148, 0xd98058]
  // The front, with a gable, and a lower wing on the right.
  for (let x = 4; x < 32; x++) {
    const eave = 14 - Math.round((1 - Math.abs(x - 17.5) / 14) * 7)
    for (let y = eave; y < 38; y++) pix.set(x, y, hash(x >> 1, y >> 1) > 0.86 ? WALL[1] : WALL[2])
    for (let k = 0; k < 3; k++) pix.set(x, eave - k, ROOF[k === 0 ? 0 : (x >> 1) % 2 ? 1 : 2])
  }
  for (let x = 32; x < 49; x++) {
    for (let y = 20; y < 38; y++) pix.set(x, y, hash(x >> 1, y >> 1) > 0.84 ? WALL[0] : WALL[1])
    for (let k = 0; k < 5; k++) pix.set(x, 20 - k, ROOF[k === 0 ? 0 : (x + (k >> 1)) % 3 ? 1 : 2])
  }
  const DOOR = 0x6d4038
  pix.rect(14, 28, 8, 10, DOOR).rect(15, 27, 6, 1, DOOR)
  for (let i = 0; i <= 8; i++) pix.set(13 + i + (i > 4 ? 1 : 0), 27 - Math.round(Math.sin((i / 8) * Math.PI) * 2), WALL[0])
  for (const [x, y] of [[8, 17], [16, 16], [25, 17], [37, 26], [43, 26]]) pix.rect(x, y, 4, 5, 0x5b4658).rect(x, y + 5, 4, 1, WALL[0]).rect(x, y, 1, 5, 0x5f8f7a)
  return pix.outline()
}

const TREE: Ramp = [0x2f5f55, 0x3f7a5c, 0x589663, 0x7fb46c]
const cypress = (height: number) => {
  const pix = new Pix(11, height + 4)
  pix.rect(5, height - 1, 1, 4, 0x5b4040)
  for (let y = 0; y < height; y++) {
    const half = Math.round(4 * Math.sin(Math.min(1, (y + 1) / height + 0.05) * Math.PI * 0.86) ** 0.8)
    for (let dx = -half; dx <= half; dx++) pix.set(5 + dx, y + 1, tone(TREE, 0.55 - (dx / 5) * 0.4 + (hash(dx, y) - 0.5) * 0.35))
  }
  return pix
}
const olive = (seed: number) => {
  const pix = new Pix(30, 26)
  pix.stroke([15, 25], [12, 18], [16, 12], () => 2.4, [0x5b4040, 0x7a5a4c])
  for (let i = 0; i < 6; i++) pix.ball(7 + i * 3.2, 9 + 4 * hash(i, seed) - (i === 2 || i === 3 ? 3 : 0), 4.6, 4, [0x4b7a66, 0x679478, 0x8bb08a, 0xb1cba0])
  return pix
}

/** Terraced hills with vines, trees and a farmhouse. */
export function hillsTexture(width: number, height: number) {
  const pix = new Pix(width, height)
  const top = (x: number) => Math.round(44 + wave(x, [[13, 77, 1], [7, 31, 4], [1.5, 9, 0]]))
  for (let x = 0; x < width; x++) {
    const from = top(x)
    for (let y = from; y < height; y++) {
      const depth = y - from
      const row = Math.floor((depth + 5 * Math.sin(x / 46)) / 8)
      const inRow = (((depth + 5 * Math.sin(x / 46)) % 8) + 8) % 8
      const vines = depth > 12 && noise(x + row * 40, 5, 90) > 0.42
      let color = depth < 2 ? 0x9ccf7c : edgeDither(x, y, depth / 60) ? 0x5c9c6b : 0x74b072
      if (vines && inRow < 4) color = inRow < 1 ? 0x8cc26f : (x + row * 3) % 7 < 5 ? 0x4a8a60 : 0x3b7355
      else if (vines && inRow < 5) color = 0xa98a68
      pix.set(x, y, color)
    }
  }
  const stand = (thing: Pix, x: number, sink = 2) => pix.stamp(thing, x, top(x + (thing.width >> 1)) - thing.height + sink)
  for (let x = 20, i = 0; x < width - 40; x += 34 + Math.floor(hash(i, 2) * 60), i++) stand(hash(i, 9) > 0.45 ? olive(i) : cypress(20 + Math.floor(hash(i, 4) * 10)), x)
  for (const share of [0.38, 0.74]) {
    const x = Math.round(width * share)
    stand(cypress(33), x - 14, 3)
    stand(cypress(27), x - 24, 3)
    stand(masia(), x, 6)
    stand(cypress(30), x + 52, 3)
  }
  return pix.texture()
}

/** The kitchen garden at the foot of the hills: beds of vegetables that grow towards the viewer. */
export function gardenTexture(width: number, height: number) {
  const pix = new Pix(width, height)
  const top = (x: number) => Math.round(16 + wave(x, [[6, 97, 2], [3, 41, 0]]))
  for (let x = 0; x < width; x++)
    for (let y = top(x); y < height; y++) pix.set(x, y, y < top(x) + 2 ? 0x8cc45f : noise(x, y * 2, 13) > 0.6 ? 0x4c8a52 : 0x579a55)
  const crops: Ramp[] = [LEAF, [0x5d2a63, 0x7e3c7c, 0xa65b97, 0xcf90b8], [0x2d6a52, 0x3f8a68, 0x6bb087, 0xa5d3a4], [0x8c3a2e, 0x4b9048, 0x71b552, 0xe05a45]]
  let y = 14
  for (let bed = 0; y < height - 20; bed++) {
    const size = 2.4 + bed * 0.9
    for (let x = 0; x < width; x++) {
      const ground = top(x) + y
      for (let k = 0; k < size * 2; k++) pix.set(x, ground + k, k < 1 ? 0xb08258 : dither(x, k, 0.4) ? 0x7b5140 : 0x8c5f47)
    }
    const step = Math.round(size * 2.6)
    for (let x = 4 + bed * 3, i = 0; x < width; x += step, i++) {
      if (hash(i, bed + 40) < 0.08) continue
      pix.ball(x, top(x) + y, size, size * 0.85, crops[(bed + Math.floor(i / 14)) % crops.length])
    }
    y += Math.round(size * 2 + 7)
  }
  return pix.texture()
}

const STRAW: Ramp = [0xb07f35, 0xd6a748, 0xf0cc6a, 0xffe9a3]
const WOOD: Ramp = [0x6b4334, 0x8f5d40, 0xb67f52, 0xd6a471]
const TIN: Ramp = [0x44607a, 0x6286a0, 0x8eb2c2, 0xc6dde0]

function scarecrow() {
  const pix = new Pix(27, 37)
  pix.rect(12, 14, 2, 22, WOOD[1]).rect(12, 14, 1, 22, WOOD[2]).rect(2, 17, 22, 2, WOOD[2])
  for (let y = 15; y < 28; y++)
    for (let x = 7; x < 19; x++) {
      const check = (x >> 1) % 3 === 0 || (y >> 1) % 3 === 0
      if (y < 27 || x % 3) pix.set(x, y, check ? 0xc94f4a : 0xe98568)
    }
  pix.rect(4, 15, 4, 5, 0xc94f4a).rect(18, 15, 4, 5, 0xc94f4a)
  for (const x of [1, 2, 3, 22, 23, 24]) pix.rect(x, 16 + (x % 2), 1, 4, STRAW[1 + (x % 3)])
  pix.ball(12.5, 10, 4.4, 4.4, [0xc79a62, 0xe3bd84, 0xf3d7a4])
  pix.rect(6, 6, 14, 2, STRAW[1]).rect(9, 2, 8, 4, STRAW[2]).rect(9, 5, 8, 1, 0xa83f3f).rect(9, 2, 3, 2, STRAW[3])
  pix.rect(11, 9, 1, 2, 0x2a1a2e).rect(15, 9, 1, 2, 0x2a1a2e).rect(12, 12, 3, 1, 0x7a3b32)
  return pix.outline()
}
function wateringCan() {
  const pix = new Pix(27, 18)
  pix.stroke([7, 6], [1, 5], [6, 14], () => 1.4, TIN).stroke([15, 14], [20, 11], [22, 4], () => 2, TIN)
  for (let x = 7; x < 16; x++) for (let y = 6; y < 17; y++) pix.set(x, y, tone(TIN, 0.85 - (x - 7) / 10 - (y === 9 || y === 15 ? 0.2 : 0)))
  pix.stroke([8, 6], [11, 0], [15, 6], () => 1.2, TIN).rect(20, 3, 5, 2, TIN[3])
  return pix.outline()
}
function pumpkin() {
  const RIND: Ramp = [0xa9441f, 0xd9662a, 0xf28e35, 0xffba5a]
  const pix = new Pix(21, 16).ball(5, 9, 4, 5, RIND).ball(15, 9, 4, 5, RIND).ball(10, 9, 4.4, 5.6, RIND)
  pix.stroke([10, 4], [10, 1], [13, 1], () => 1.6, LEAF)
  return pix.outline()
}
function cabbage() {
  const LEAVES: Ramp = [0x2d7257, 0x4a9a68, 0x7fc07e, 0xb9e0a0]
  const pix = new Pix(21, 14).ball(5, 9, 4.4, 3.4, LEAVES).ball(15, 9, 4.4, 3.4, LEAVES).ball(10, 7, 5.6, 5.4, LEAVES)
  pix.stroke([10, 12], [9, 7], [10, 3], () => 1, [LEAVES[3]]).stroke([10, 9], [13, 8], [14, 5], () => 1, [LEAVES[3]])
  return pix.outline()
}
function tomatoes() {
  const pix = new Pix(23, 33)
  pix.stroke([4, 32], [8, 16], [12, 1], () => 1.6, STRAW).stroke([19, 32], [15, 16], [11, 1], () => 1.6, STRAW).rect(7, 14, 9, 1, STRAW[1])
  for (const [x, y] of [[6, 25], [16, 24], [9, 18], [14, 16], [11, 10], [8, 12]]) pix.ball(x, y, 3.8, 3, LEAF)
  for (const [x, y] of [[5, 28], [11, 22], [17, 27], [14, 19], [8, 15], [13, 11]]) pix.ball(x, y, 1.8, 1.8, [0xb02c3a, 0xe04a3f, 0xff8f6b])
  return pix.outline()
}
function wheelbarrow() {
  const pix = new Pix(35, 19)
  pix.stroke([1, 6], [9, 10], [24, 14], () => 1.6, WOOD).rect(9, 12, 2, 6, WOOD[1])
  for (const [x, r] of [[12, 3], [17, 4], [22, 3]]) pix.ball(x, 6, r, r, [0xb5421f, 0xf5882c, 0xffcf7c])
  for (let y = 7; y < 14; y++) for (let x = 8 + (y - 7); x < 28 - ((y - 7) >> 1); x++) pix.set(x, y, tone([0x2f6b62, 0x43917c, 0x6cbf9c], 0.9 - (y - 7) / 8))
  pix.ball(27, 14, 3.6, 3.6, [0x3a3040, 0x554a5c]).ball(27, 14, 1.2, 1.2, [0xc6dde0])
  return pix.outline()
}
export const gardenThings = () => [scarecrow, wateringCan, pumpkin, cabbage, tomatoes, wheelbarrow, cabbage, pumpkin].map((draw) => draw().texture())
