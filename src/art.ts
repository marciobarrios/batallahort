// Weapons, signs, numbers and blasts. All pictures are made in code: there are no image files.
import type { Texture } from 'pixi.js'
import { dither, hash, makeCanvas, Pix, type Ramp, tone, toTexture } from './pix.ts'
import { LEAF } from './veggies.ts'

const INK = 0x2a1a2e
const CUCUMBER: Ramp = [0x1f5b41, 0x2f7f43, 0x4b9c43, 0x7cc452, 0xb9e67a]
const RUBY: Ramp = [0x7c1c3c, 0xa92848, 0xd63c4f, 0xf06a63, 0xffb09b]
const CANE: Ramp = [0x7d6a34, 0xa8923f, 0xd0bd58, 0xeee08a]

function cucumber() {
  const pix = new Pix(18, 9)
  for (let x = 2; x <= 15; x++) {
    const half = x === 2 || x === 15 ? 1 : x === 3 || x === 14 ? 2 : 3
    for (let dy = -half; dy <= half; dy++) {
      const bump = (x * 5 + dy * 3) % 7 === 0 ? 0.22 : 0
      pix.set(x, 4 + dy, tone(CUCUMBER, 0.55 - dy * 0.15 + bump))
    }
  }
  pix.set(1, 4, 0xffe37a)
  pix.set(1, 3, 0xffc45e)
  return pix.outline()
}

function pomegranate() {
  const pix = new Pix(13, 15).ball(6, 8.5, 4.6, 4.6, RUBY)
  pix.rows(['r.r.r', 'rrrrr', '.RrR.'], { r: RUBY[3], R: RUBY[1] }, 4, 1)
  return pix.outline()
}

/** A length of giant reed, the cane that gardens use for everything. */
function launcher() {
  const pix = new Pix(24, 9)
  for (let x = 1; x <= 22; x++) {
    const joint = x === 7 || x === 15
    const half = joint || x > 20 ? 3 : 2
    for (let dy = -half; dy <= half; dy++) pix.set(x, 4 + dy, tone(CANE, (joint ? 0.35 : 0.6) - dy * 0.19))
  }
  pix.rect(22, 3, 1, 3, INK)
  pix.stroke([15, 2], [17, 0], [20, 1], () => 1, [LEAF[3]])
  return pix.outline()
}

const MARKER = ['yyyyyyyyyyy', 'yyyyyyyyyyo', '.yyyyyyyyo.', '..yyyyyyo..', '...yyyyo...', '....yyo....', '.....o.....']
const CROSSHAIR = ['.....w.....', '.....w.....', '...........', '...........', '...........', 'ww...w...ww', '...........', '...........', '...........', '.....w.....', '.....w.....']

function framed(rows: string[]) {
  return new Pix(rows[0].length + 2, rows.length + 2).rows(rows, { y: 0xffe37a, o: 0xf0a53c, w: 0xffffff }, 1, 1).outline()
}

export function drawWeapon(ctx: CanvasRenderingContext2D, weapon: number) {
  if (weapon === 1) cucumber().drawTo(ctx, 0, 3)
  else pomegranate().drawTo(ctx, 3, 0)
}

export const weaponTextures = () => ({
  launcher: launcher().texture(),
  cucumber: cucumber().texture(),
  pomegranate: pomegranate().texture(),
  marker: framed(MARKER).texture(),
  crosshair: framed(CROSSHAIR).texture(),
})

const DIGITS: Record<string, string[]> = {
  0: ['.##.', '#..#', '#..#', '#..#', '#..#', '.##.'], 1: ['.#', '##', '.#', '.#', '.#', '.#'],
  2: ['###.', '...#', '..#.', '.#..', '#...', '####'], 3: ['###.', '...#', '.##.', '...#', '...#', '###.'],
  4: ['#..#', '#..#', '####', '...#', '...#', '...#'], 5: ['####', '#...', '###.', '...#', '...#', '###.'],
  6: ['.##.', '#...', '###.', '#..#', '#..#', '.##.'], 7: ['####', '...#', '..#.', '..#.', '.#..', '.#..'],
  8: ['.##.', '#..#', '.##.', '#..#', '#..#', '.##.'], 9: ['.##.', '#..#', '#..#', '.###', '...#', '.##.'],
  '-': ['...', '...', '...', '###', '...', '...'],
}
const numbers = new Map<string, Texture>()

/** A small number with an outline, for health and damage. */
export function numberTexture(text: string, color: number) {
  const key = `${text}/${color}`
  const known = numbers.get(key)
  if (known) return known
  const glyphs = [...text].map((letter) => DIGITS[letter])
  const pix = new Pix(glyphs.reduce((sum, rows) => sum + rows[0].length + 1, 1), 8)
  let x = 1
  for (const rows of glyphs) {
    pix.rows(rows, { '#': color }, x, 1)
    x += rows[0].length + 1
  }
  const back = new Pix(pix.width, pix.height)
  for (let y = 0; y < pix.height; y++)
    for (let x = 0; x < pix.width; x++)
      if ([-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => pix.has(x + dx, y + dy)))) back.set(x, y, INK)
  const texture = back.stamp(pix).texture()
  numbers.set(key, texture)
  return texture
}

const FLASH: Ramp = [0xffe37a, 0xfffbe8, 0xffffff]
const FIRE: Ramp = [0xd8452e, 0xf27a2d, 0xffb43f, 0xffe37a, 0xfffbe8]
const EMBER: Ramp = [0x6e2f3d, 0xa83a3a, 0xdd5a30, 0xf79a3c]
const SMOKE: Ramp = [0x54404f, 0x77606a, 0x9c8587, 0xc3aea6]

/** The frames of a blast: a flash, a ball of fire, then puffs of smoke that thin out. */
export function blastFrames(radius: number) {
  const size = radius * 2 + 25
  const mid = size >> 1
  const puffs = Array.from({ length: 13 }, (_, i) => {
    const angle = i * 2.4
    const far = i === 0 ? 0 : 0.35 + 0.35 * hash(i, 3)
    return { x: Math.cos(angle) * far, y: Math.sin(angle) * far, r: 0.34 + 0.2 * hash(i, 7) }
  })
  // Per frame: how far the puffs are out, how large they are, their colors and how much of them is gone.
  const frames: [number, number, Ramp, number][] = [
    [0.4, 1.1, FLASH, 0], [0.9, 1.15, FLASH, 0], [1, 1.15, FIRE, 0], [1.08, 1.1, FIRE, 0], [1.14, 1.02, EMBER, 0],
    [1.2, 0.92, SMOKE, 0], [1.26, 0.8, SMOKE, 0], [1.32, 0.68, SMOKE, 0.3], [1.38, 0.52, SMOKE, 0.5], [1.44, 0.34, SMOKE, 0.6],
  ]
  return frames.map(([out, large, ramp, gone], frame) => {
    const pix = new Pix(size, size)
    // Each lighter color is a smaller copy of the whole cloud, moved to the light, so the puffs melt together.
    ramp.forEach((color, level) => {
      const share = level / ramp.length
      for (const { x, y, r } of puffs) {
        const size = r * large * radius * (1 - share * 0.75)
        const shift = r * large * radius * share * 0.4
        const cx = mid + x * out * radius - shift
        const cy = mid + y * out * radius - Math.max(0, frame - 4) - shift
        pix.ball(cx, cy, size, size, [color])
      }
    })
    for (let y = 0; y < pix.height; y++) for (let x = 0; x < pix.width; x++) if (dither(x, y, gone)) pix.data[y * pix.width + x] = -1
    return pix.texture()
  })
}

/** One tile of water surface. */
export function waterTexture([foam, light, body, deep]: [number, number, number, number]) {
  const pix = new Pix(96, 64)
  for (let x = 0; x < 96; x++) {
    const phase = (x / 96) * Math.PI * 2
    const top = Math.round(3 + 1.6 * Math.sin(phase * 3) + 0.9 * Math.sin(phase * 5 + 1))
    for (let y = top; y < 64; y++) {
      const depth = y - top
      const glint = depth > 6 && depth < 40 && hash(Math.floor((x + y * 3) / 9) % 11, y) > 0.9 && y % 3 === 0
      pix.set(x, y, depth < 1 ? foam : depth < 3 || glint ? light : depth > 30 && dither(x, y, (depth - 30) / 34) ? deep : body)
    }
  }
  return pix.texture()
}

export function solidTexture(color: number) {
  const { canvas, ctx } = makeCanvas(1, 1)
  new Pix(1, 1).rect(0, 0, 1, 1, color).drawTo(ctx)
  return toTexture(canvas)
}
