// Paints the ground that sim/ describes, and repaints the part around each new crater.
import type { Texture } from 'pixi.js'
import { clamp, edgeDither, hash, makeCanvas, noise, opaque, Pix, type Ramp, toTexture } from './pix.ts'
import { MAP_H, MAP_W } from './sim.ts'

const SOIL = [0xc08552, 0xa56b45, 0x89533d, 0x6e4037, 0x563036]
const SOIL_SPECK = [0xd49c66, 0xb87d52, 0x9b6248, 0x7e4c3f, 0x65393b]
const RIM = 0xd9a66f
const EDGE = 0x3a1f2b
const GRASS = [0x2f7442, 0x4a9a42, 0x74bf45, 0xa9e05a]
const GRASS_EDGE = 0x1f4f3a
const PETALS = [0xfff6ea, 0xffe37a, 0xf592b8, 0xa9b8ff]
const STONE: Ramp = [0x6f5f68, 0x93827f, 0xb7a698, 0xd9cbb4]

/** Things that have been in the ground for a while. */
const BURIED: Pix[] = [
  new Pix(15, 7).rows(['.ww.......ww.', 'wwwwwwwwwwwwW', '.wWWWWWWWWWW.', 'wwW.......wWW', '.W.........W.'], { w: 0xf0e2c8, W: 0xc4ab92 }, 1, 1).outline(),
  new Pix(13, 10).ball(6, 5, 4.6, 3.2, [0x9a6f3f, 0xc2985a, 0xe2c07f]).rows(['k...k', '..k..'], { k: 0x8a6238 }, 4, 4).outline(),
  new Pix(12, 12).ball(5.5, 6, 3.8, 3.8, [0x9a3f63, 0xc76a86, 0xeba9b0]).stroke([5, 2], [5, 1], [7, 0], () => 1, [0xe5d3a4]).outline(),
  new Pix(11, 10).ball(5, 5, 3.6, 3.4, [0xa8794f, 0xd3a877, 0xf3d9ac]).rows(['.kk.', 'k..k', 'k.k.', '.k..'], { k: 0x8f5f42 }, 3, 3).outline(),
]

const NOTHING = 0
const TURF = 1
const EARTH = 2
/** Roots and ivy that hang from overhangs. */
const HANGING = 3
const LONGEST_ROOT = 18

export class Terrain {
  readonly texture: Texture
  readonly #ctx: CanvasRenderingContext2D
  readonly #image: ImageData
  readonly #pixels: Uint32Array
  /** The color of each pixel while it is there, and what it belongs to. Blades of grass are above the ground. */
  readonly #paint = new Uint32Array(MAP_W * MAP_H)
  readonly #kind = new Uint8Array(MAP_W * MAP_H)
  #stale = false

  constructor() {
    const { canvas, ctx } = makeCanvas(MAP_W, MAP_H)
    this.#ctx = ctx
    this.#image = ctx.createImageData(MAP_W, MAP_H)
    this.#pixels = new Uint32Array(this.#image.data.buffer)
    this.texture = toTexture(canvas)
  }

  reset(land: Uint8Array) {
    this.#paint.fill(0)
    this.#kind.fill(NOTHING)
    for (let x = 0; x < MAP_W; x++) {
      let depth = 0
      for (let y = 0; y < MAP_H; y++) {
        const at = y * MAP_W + x
        depth = land[at] ? depth + 1 : 0
        if (!depth) continue
        // The turf hangs over the soil in tufts of uneven length.
        const turf = 5 + Math.round(3 * noise(x, 0, 9) + 3.2 * Math.abs(Math.sin(x * 0.72 + Math.sin(x / 7))))
        if (depth <= turf) this.#put(at, GRASS[depth <= 2 ? 3 : depth <= turf * 0.5 ? 2 : depth < turf - 1 ? 1 : 0], TURF)
        else this.#put(at, this.#soil(x, y, depth - turf), EARTH)
      }
    }
    this.#bury(land)
    this.#blades(land)
    this.#roots(land)
    this.#repaint(land, 0, 0, MAP_W, MAP_H)
  }

  crater(land: Uint8Array, x: number, y: number, r: number) {
    this.#repaint(land, x - r - 4, y - r - 12, x + r + 5, y + r + LONGEST_ROOT + 3)
  }

  /** Hands the changes since the last picture to the graphics card, all at once. */
  flush() {
    if (this.#stale) this.texture.source.update()
    this.#stale = false
  }

  /** Color of the ground at a place, for the crumbs that fly off it. */
  colorAt(x: number, y: number) {
    const at = clamp(y, 0, MAP_H - 1) * MAP_W + clamp(x, 0, MAP_W - 1)
    const c = this.#paint[at]
    return this.#kind[at] ? ((c & 255) << 16) | (c & 0xff00) | ((c >> 16) & 255) : SOIL[1]
  }

  #put(at: number, color: number, kind: number) {
    this.#paint[at] = opaque(color)
    this.#kind[at] = kind
  }

  #soil(x: number, y: number, below: number) {
    const level = clamp((y - 190) / 130 + 2.1 * (noise(x, y * 1.8, 64) - 0.5) + 0.5, 0, SOIL.length - 1.01)
    const step = Math.floor(level)
    const layer = clamp(step + (edgeDither(x, y, level - step) ? 1 : 0) + (below < 3 ? 1 : 0), 0, SOIL.length - 1)
    // Clods: short lighter dashes with a dark side, the same few shapes all over.
    const speck = hash(x >> 2, y >> 1)
    if (speck > 0.965) return SOIL_SPECK[layer]
    if (speck < 0.03) return SOIL[Math.min(layer + 1, SOIL.length - 1)]
    return SOIL[layer]
  }

  #bury(land: Uint8Array) {
    const place = (thing: Pix, x: number, y: number) => {
      for (let dy = -2; dy < thing.height + 2; dy++)
        for (let dx = -2; dx < thing.width + 2; dx++) {
          const at = (y + dy) * MAP_W + x + dx
          if (x + dx < 0 || x + dx >= MAP_W || y + dy >= MAP_H || !land[at] || this.#kind[at] !== EARTH) return
        }
      for (let dy = 0; dy < thing.height; dy++)
        for (let dx = 0; dx < thing.width; dx++) if (thing.has(dx, dy)) this.#put((y + dy) * MAP_W + x + dx, thing.get(dx, dy), EARTH)
    }
    for (let i = 0; i < 620; i++) {
      const r = 1.2 + 5.4 * hash(i, 13) ** 4
      const stone = new Pix(22, 16).ball(10.5, 7.5, r * 1.35, r, STONE)
      if (r > 2) stone.outline()
      place(stone, Math.floor(hash(i, 11) * MAP_W), 70 + Math.floor(hash(i, 12) * (MAP_H - 80)))
    }
    for (let i = 0; i < 110; i++) place(BURIED[i % BURIED.length], Math.floor(hash(i, 31) * MAP_W), 100 + Math.floor(hash(i, 32) * (MAP_H - 110)))
  }

  #blades(land: Uint8Array) {
    for (let x = 2; x < MAP_W - 2; x++) {
      const chance = hash(x, 77)
      if (chance > 0.6) continue
      for (let y = 12; y < MAP_H; y++) {
        const at = y * MAP_W + x
        if (!land[at] || land[at - MAP_W]) continue
        const draw = (dx: number, up: number, color: number) => { if (!land[at + dx - up * MAP_W]) this.#put(at + dx - up * MAP_W, color, TURF) }
        if (chance < 0.045) {
          const petal = PETALS[Math.floor(hash(x, 5) * PETALS.length)]
          for (let k = 1; k <= 4; k++) draw(0, k, GRASS[1])
          draw(1, 2, GRASS[2])
          for (const [dx, up] of [[-1, 5], [1, 5], [0, 4], [0, 6]]) draw(dx, up, petal)
          draw(0, 5, petal === PETALS[1] ? 0xf0a53c : PETALS[1])
        } else {
          const height = 1 + Math.floor(hash(x, 6) * 3.4)
          const lean = height > 2 ? (hash(x, 8) > 0.5 ? 1 : -1) : 0
          for (let k = 1; k <= height; k++) draw(k === height ? lean : 0, k, GRASS[k === height ? 3 : 2])
        }
      }
    }
  }

  #roots(land: Uint8Array) {
    for (let x = 3; x < MAP_W - 3; x++) {
      const chance = hash(x, 177)
      if (chance > 0.3) continue
      for (let y = 60; y < MAP_H - LONGEST_ROOT - 1; y++) {
        if (land[y * MAP_W + x] || !land[(y - 1) * MAP_W + x] || hash(x, y) > 0.6) continue
        const ivy = chance < 0.17
        const long = 3 + Math.floor(hash(y, x) ** 2 * (LONGEST_ROOT - 3))
        for (let k = 0; k < long; k++) {
          const at = (y + k) * MAP_W + x + Math.round(Math.sin(k / 3 + x) * 0.8)
          if (land[at]) break
          this.#put(at, ivy ? GRASS[k % 3 ? 1 : 2] : k > long - 3 ? SOIL_SPECK[1] : SOIL[2], HANGING)
          if (ivy && k % 4 === 2 && !land[at + 1]) this.#put(at + (k % 8 === 2 ? 1 : -1), GRASS[2], HANGING)
        }
      }
    }
  }

  #repaint(land: Uint8Array, x0: number, y0: number, x1: number, y1: number) {
    const left = Math.max(0, x0)
    const right = Math.min(MAP_W, x1)
    const top = Math.max(0, y0)
    const bottom = Math.min(MAP_H, y1)
    if (left >= right || top >= bottom) return
    const air = (x: number, y: number) => x >= 0 && x < MAP_W && y >= 0 && y < MAP_H && !land[y * MAP_W + x]
    const openTo = (x: number, y: number, d: number) => air(x, y - d) || air(x, y + d) || air(x - d, y) || air(x + d, y)
    for (let x = left; x < right; x++) {
      for (let y = bottom - 1; y >= top; y--) {
        const at = y * MAP_W + x
        if (!land[at]) {
          // Grass and flowers stay while there is turf below them.
          if (this.#paint[at] && !this.#held(land, x, y)) this.#put(at, 0, NOTHING)
          this.#pixels[at] = this.#kind[at] ? this.#paint[at] : 0
          continue
        }
        const turf = this.#kind[at] === TURF
        if (openTo(x, y, 1)) this.#pixels[at] = opaque(turf ? GRASS_EDGE : EDGE)
        else if (!turf && (openTo(x, y, 2) || (air(x, y - 3) && hash(x, y) > 0.4))) this.#pixels[at] = opaque(RIM)
        else this.#pixels[at] = this.#paint[at]
      }
    }
    this.#ctx.putImageData(this.#image, 0, 0, left, top, right - left, bottom - top)
    this.#stale = true
  }

  #held(land: Uint8Array, x: number, y: number) {
    if (this.#kind[y * MAP_W + x] === HANGING) {
      for (let k = 1; k <= LONGEST_ROOT && y >= k; k++) for (const dx of [0, -1, 1]) if (land[(y - k) * MAP_W + x + dx]) return true
      return false
    }
    for (let k = 1; k <= 7 && y + k < MAP_H; k++)
      for (const dx of [0, -1, 1]) {
        const at = (y + k) * MAP_W + x + dx
        if (land[at] && this.#kind[at] === TURF) return true
      }
    return false
  }
}
