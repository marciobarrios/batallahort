// A small picture in memory, with the few tools that the art in this folder is made with.
import { Texture } from 'pixi.js'

const EMPTY = -1
/** Colors from dark to light. */
export type Ramp = readonly number[]

export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
/** Whether a pixel takes the second of two colors that are mixed by `share` (0 to 1). */
export const dither = (x: number, y: number, share: number) => share * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5
/** Like `dither`, but mixes only in a narrow band, which leaves calm areas of one color. */
export const edgeDither = (x: number, y: number, share: number) => dither(x, y, clamp((share - 0.5) * 3 + 0.5, 0, 1))

/** A repeatable number from 0 to 1 for a place. */
export function hash(x: number, y = 0) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth noise from 0 to 1 with spots about `cell` pixels wide. */
export function noise(x: number, y: number, cell: number) {
  const gx = Math.floor(x / cell)
  const gy = Math.floor(y / cell)
  const ease = (t: number) => t * t * (3 - 2 * t)
  const fx = ease(x / cell - gx)
  const fy = ease(y / cell - gy)
  const row = (y: number) => hash(gx, y) * (1 - fx) + hash(gx + 1, y) * fx
  return row(gy) * (1 - fy) + row(gy + 1) * fy
}

/** The color of a ramp for a brightness from 0 to 1. */
export const tone = (ramp: Ramp, light: number) => ramp[clamp(Math.floor(light * ramp.length), 0, ramp.length - 1)]

const darken = (color: number) => {
  const part = (shift: number, ink: number) => Math.round(((color >> shift) & 255) * 0.3 + ink * 0.62)
  return (part(16, 0x2a) << 16) | (part(8, 0x1a) << 8) | part(0, 0x2e)
}

export class Pix {
  readonly width: number
  readonly height: number
  readonly data: Int32Array

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.data = new Int32Array(width * height).fill(EMPTY)
  }

  get(x: number, y: number) {
    return x < 0 || y < 0 || x >= this.width || y >= this.height ? EMPTY : this.data[y * this.width + x]
  }
  has(x: number, y: number) { return this.get(x, y) !== EMPTY }
  set(x: number, y: number, color: number) {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) this.data[y * this.width + x] = color
  }
  rect(x: number, y: number, width: number, height: number, color: number) {
    for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < width; dx++) this.set(x + dx, y + dy, color)
    return this
  }
  /** Draws rows of letters. A dot, or a letter that the palette lacks, leaves the pixel as it is. */
  rows(rows: string[], palette: Record<string, number>, x = 0, y = 0) {
    rows.forEach((row, dy) => [...row].forEach((letter, dx) => letter in palette && this.set(x + dx, y + dy, palette[letter])))
    return this
  }
  stamp(other: Pix, x = 0, y = 0) {
    for (let dy = 0; dy < other.height; dy++)
      for (let dx = 0; dx < other.width; dx++) if (other.has(dx, dy)) this.set(x + dx, y + dy, other.get(dx, dy))
    return this
  }

  /** Changes every color. */
  map(paint: (color: number) => number) {
    const known = new Map<number, number>()
    this.data.forEach((color, i) => {
      if (color === EMPTY) return
      let next = known.get(color)
      if (next === undefined) known.set(color, (next = paint(color)))
      this.data[i] = next
    })
    return this
  }

  /** A round thing, lit from the upper left. */
  ball(cx: number, cy: number, rx: number, ry: number, ramp: Ramp) {
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++)
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const nx = (x - cx) / (rx + 0.3)
        const ny = (y - cy) / (ry + 0.3)
        const d = nx * nx + ny * ny
        if (d <= 1) this.set(x, y, tone(ramp, 0.12 + 0.62 * Math.sqrt(1 - d) - 0.3 * ny - 0.22 * nx))
      }
    return this
  }

  /** A curved stroke that is `width(t)` thick, lighter on its upper side. */
  stroke(from: readonly [number, number], bend: readonly [number, number], to: readonly [number, number], width: (t: number) => number, ramp: Ramp) {
    for (let i = 0; i <= 40; i++) {
      const t = i / 40
      const a = (1 - t) * (1 - t)
      const b = 2 * t * (1 - t)
      const x = a * from[0] + b * bend[0] + t * t * to[0]
      const y = a * from[1] + b * bend[1] + t * t * to[1]
      const half = width(t) / 2
      for (let dy = Math.round(y - half); dy < Math.round(y + half) || dy === Math.round(y - half); dy++)
        for (let dx = Math.round(x - half); dx < Math.round(x + half) || dx === Math.round(x - half); dx++)
          this.set(dx, dy, tone(ramp, 0.35 + 0.35 * t - (0.25 * (dx - x + dy - y)) / (half + 0.5)))
    }
    return this
  }

  /** Puts a line around everything drawn so far, in a dark shade of the color next to it. */
  outline() {
    const line: [number, number, number][] = []
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++) {
        if (this.has(x, y)) continue
        const near = [this.get(x, y + 1), this.get(x, y - 1), this.get(x + 1, y), this.get(x - 1, y)].find((c) => c !== EMPTY)
        if (near !== undefined) line.push([x, y, darken(near)])
      }
    for (const [x, y, color] of line) this.set(x, y, color)
    return this
  }

  drawTo(ctx: CanvasRenderingContext2D, x = 0, y = 0) {
    this.data.forEach((color, i) => {
      if (color === EMPTY) return
      ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`
      ctx.fillRect(x + (i % this.width), y + Math.floor(i / this.width), 1, 1)
    })
  }

  canvas() {
    const { canvas, ctx } = makeCanvas(this.width, this.height)
    const image = ctx.createImageData(this.width, this.height)
    const pixels = new Uint32Array(image.data.buffer)
    this.data.forEach((color, i) => { if (color !== EMPTY) pixels[i] = opaque(color) })
    ctx.putImageData(image, 0, 0)
    return canvas
  }

  texture() {
    return toTexture(this.canvas())
  }
}

/** A color the way image data stores it. */
export const opaque = (color: number) => ((255 << 24) | ((color & 255) << 16) | (color & 0xff00) | (color >> 16)) >>> 0

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('This browser has no 2D canvas')
  return { canvas, ctx }
}

export function toTexture(canvas: HTMLCanvasElement) {
  const texture = Texture.from(canvas, true)
  texture.source.scaleMode = 'nearest'
  return texture
}
