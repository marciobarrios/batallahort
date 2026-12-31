// What lies behind the island, from the sky to the near fields, and the garden things that stand on it.
import { clamp, dither, edgeDither, hash, noise, Pix, type Ramp, tone } from './pix.ts'
import { LEAF } from './veggies.ts'

const wave = (x: number, parts: [number, number, number][]) => parts.reduce((sum, [size, length, shift]) => sum + size * Math.sin(x / length + shift), 0)

type Paint = (color: number) => number
const channels = (color: number) => [(color >> 16) & 255, (color >> 8) & 255, color & 255]
const join = ([r, g, b]: number[]) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)
/** Air between the viewer and far things: colors move towards the color of the haze. */
const haze = (air: number, share: number): Paint => (color) => join(channels(color === LAMP ? LAMP_OFF : color).map((c, i) => c + (channels(air)[i] - c) * share))
const moonlight: Paint = (color) => {
  const [r, g, b] = channels(color)
  const grey = (r + g + b) / 3
  return join([(r * 0.5 + grey * 0.5) * 0.36, (g * 0.5 + grey * 0.5) * 0.44, (b * 0.5 + grey * 0.5) * 0.66 + 22])
}
/** Lamps keep their color at night. By day the same windows are dark. */
const LAMP = 0xffd980
const LAMP_OFF = 0x5b4658

/** A landscape: the sky, what stands on the horizon, and how the light falls. */
export type Scene = {
  name: string
  sky: number[]
  sun: { x: number; y: number; r: number; colors: [number, number, number] }
  stars: boolean
  cloud: number
  far: (width: number, height: number) => Pix
  /** Where the hills start, as a share of the height of the picture. */
  hillsAt: number
  blossom: boolean
  pines: boolean
  farPaint: Paint
  hillsPaint: Paint
  nearPaint: Paint
  /** Light on the island and the sea. */
  light: number
  /** Colors of what drifts by in the wind. */
  drift: number[]
  birds: boolean
}

function paintSky(width: number, height: number, { sky, sun, stars }: Scene) {
  const pix = new Pix(width, height)
  const sunX = Math.round(width * sun.x)
  const sunY = Math.round(height * sun.y)
  const { r, colors } = sun
  for (let y = 0; y < height; y++) {
    const t = Math.min((y / height) * 1.45, 0.999) * (sky.length - 1)
    const band = Math.floor(t)
    for (let x = 0; x < width; x++) {
      let color = sky[edgeDither(x, y, t - band) ? band + 1 : band]
      const d = Math.hypot(x - sunX, y - sunY)
      if (d < r) color = colors[0]
      else if (d < r * 1.2) color = colors[1]
      else if (d < r * 2 && dither(x, y, (r * 2 - d) / (r * 1.6))) color = colors[2]
      if (stars && d < r && Math.min(...[[-6, -4, 5], [7, 5, 4], [-3, 10, 3]].map(([dx, dy, size]) => Math.hypot(x - sunX - dx, y - sunY - dy) - size)) < 0) color = 0xd9d6cf
      pix.set(x, y, color)
    }
  }
  if (stars)
    for (let i = 0; i < (width * height) / 1500; i++) {
      const x = Math.floor(hash(i, 1) * width)
      const y = Math.floor(hash(i, 2) ** 1.5 * height * 0.6)
      if (Math.hypot(x - sunX, y - sunY) < r * 2.2) continue
      const bright = hash(i, 3)
      pix.set(x, y, bright > 0.6 ? 0xfff6dd : 0x9fb0de)
      if (bright > 0.95) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) pix.set(x + dx, y + dy, 0x8b9bd0)
    }
  return pix
}
export const skyTexture = (width: number, height: number, scene: Scene) => paintSky(width, height, scene).texture()

export function cloudTexture(seed: number) {
  const count = 7 + (seed % 3) * 4
  const pix = new Pix(count * 10 + 30, 50)
  const puffs = Array.from({ length: count }, (_, i) => ({ x: 20 + i * 10, r: 4 + (4 + 14 * hash(i, seed)) * Math.sin(((i + 1) / (count + 1)) * Math.PI) }))
  const base = 44
  for (const [dy, color] of [[0, 0xc9c3d2], [-2, 0xe4dbdc], [-4, 0xf6ece2], [-7, 0xfffcf4]])
    for (const { x, r } of puffs)
      for (let y = -r; y <= r; y++)
        for (let dx = -r; dx <= r; dx++) {
          const py = Math.round(base - r * 0.7 + y)
          const shrink = r + dy * 0.7
          if (shrink > 0 && py <= base && dx * dx + (y - dy * 0.3) ** 2 <= shrink * shrink) pix.set(Math.round(x + dx + dy / 2), py, color)
        }
  return pix.texture()
}

/** Low wooded hills, in front of what stands on the horizon. */
function woods(pix: Pix, base: number) {
  const { width, height } = pix
  const top = (x: number) => Math.round(base + wave(x, [[11, 83, 0], [6, 31, 2]]))
  for (let x = 0; x < width; x++) {
    const from = top(x)
    for (let y = from; y < height; y++) pix.set(x, y, edgeDither(x, y, (y - from) / 70) ? 0x7aa38e : 0x86b096)
  }
  // Tree tops in rows, the near ones over the far ones.
  for (let row = 0; row < 6; row++)
    for (let x = (row % 2) * 4; x < width; x += 7) {
      if (noise(x + row * 60, row, 60) < 0.4) continue
      const r = 3.4 + 2 * hash(x, row)
      pix.ball(x, top(x) + row * 9 + hash(x, row + 9) * 4, r, r * 0.85, [0x4f8272, 0x5f957b, 0x76aa85, 0x93c092])
    }
}

/** The round stone fingers of Montserrat, with the monastery at their feet. */
function montserrat(width: number, height: number) {
  const pix = new Pix(width, height)
  const ROCK: Ramp = [0x7d7a9c, 0x9590ab, 0xaea3b4, 0xc8b5b8, 0xe2cbbd, 0xf6e0c2]
  const from = Math.round(width * 0.46)
  const span = 560
  const base = 136
  for (const [layer, shift] of [[0, -16], [1, 0]] as const) {
    let x = from + layer * 24
    for (let i = 0; x < from + span; i++) {
      const wide = 12 + Math.floor(hash(i, 21 + layer) * 17)
      const t = (x + wide / 2 - from) / span
      const massif = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.55
      const tall = Math.max(8, massif * (58 + 60 * hash(i, 5 + layer)) * (0.85 + 0.15 * Math.sin(t * 9))) + shift * -1
      for (let dx = 0; dx <= wide; dx++) {
        const n = (dx / wide) * 2 - 1
        const top = Math.round(base - tall - Math.sqrt(1 - n * n) * wide * 0.6 + wide * 0.5)
        for (let y = top; y < base + 30; y++) {
          const ledge = noise(x + dx, y * 2.4, 9) > 0.7 ? -0.17 : 0
          const bush = y > top + 14 && noise(x + dx, y, 6) > 0.8
          pix.set(x + dx, y, bush ? 0x7f9c8c : tone(ROCK, 0.7 - n * 0.42 + ledge - Math.min(1, (y - top) / 90) * 0.34 - (layer ? 0 : 0.12)))
        }
      }
      x += Math.round(wide * 0.7)
    }
  }
  const [mx, my] = [from + 250, 112]
  pix.rect(mx, my, 58, 22, 0xe8cfa8).rect(mx, my - 2, 58, 2, 0xb0705a).rect(mx + 38, my - 14, 12, 36, 0xf2ddb6).rect(mx + 37, my - 16, 14, 2, 0xb0705a)
  for (let i = 0; i < 12; i++) pix.rect(mx + 3 + (i % 6) * 6, my + 4 + Math.floor(i / 6) * 8, 2, 4, i % 4 === 1 ? LAMP : 0x8c7484)
  woods(pix, 128)
  return pix
}

/** The Pyrenees, with snow on top. */
function pyrenees(width: number, height: number) {
  const pix = new Pix(width, height)
  for (const [layer, share] of [[0, 0.8], [1, 1]] as const) {
    const peaks = Array.from({ length: Math.ceil(width / 90) + 2 }, (_, i) => ({
      x: i * 90 - 40 + layer * 45 + 60 * hash(i, 60 + layer), h: (62 + 78 * hash(i, 70 + layer)) * share,
    }))
    const ridge = Array.from({ length: width }, (_, x) => peaks.reduce((best, peak) => {
      const h = peak.h - Math.abs(x - peak.x) * 0.82 - 7 * noise(x, peak.h, 13)
      return h > best.h ? { peak, h } : best
    }, { peak: peaks[0], h: -Infinity }))
    for (let x = 0; x < width; x++) {
      const top = Math.round((layer ? 150 : 134) - Math.max(ridge[x].h, 8))
      for (let y = top; y < height; y++) {
        // The valleys wind on their way down, as the crests do.
        const bend = (noise(layer + 3, y, 9) - 0.5) * 16 + (noise(layer + 5, y, 31) - 0.5) * 44 + (y - top) * 0.3
        const { peak } = ridge[clamp(Math.round(x + (y > top + 3 ? bend : 0)), 0, width - 1)]
        const lit = x < peak.x + (noise(peak.h, y, 9) - 0.5) * 26 + (noise(peak.h, y, 31) - 0.5) * 40
        const snow = y + 22 * (noise(x, y * 0.6, 11) - 0.5) + (y - top) * 0.35 < (layer ? 86 : 78)
        const crack = noise(x * 1.6 + y, y * 0.7, 8) > 0.68
        if (snow) pix.set(x, y, lit ? (crack ? 0xe3ebf2 : 0xfdfdf8) : crack ? 0x9fb3d2 : 0xbccbe2)
        else pix.set(x, y, lit ? (crack ? 0x8390a8 : 0x9aa5b6) : crack ? 0x5f6f92 : 0x6f7e9d)
      }
    }
  }
  woods(pix, 134)
  return pix
}

/** The sea, with sails on it and a white village on a cape. */
function coast(width: number, height: number) {
  const pix = new Pix(width, height)
  const SEA = [0x8cc9dc, 0x66b2d0, 0x469ac2, 0x3485b2]
  const horizon = 74
  for (let y = horizon; y < height; y++)
    for (let x = 0; x < width; x++) {
      const t = Math.min((y - horizon) / 34, 2.99)
      const glint = hash(Math.floor((x + y * 5) / (3 + t * 3)), y) > 0.975 - 0.02 * Math.sin(x / 90)
      pix.set(x, y, glint ? 0xd6f0ee : SEA[Math.floor(t) + (edgeDither(x, y, t % 1) ? 1 : 0)])
    }
  for (let i = 0; i < 9; i++) {
    const [x, y, size] = [Math.floor(hash(i, 81) * width), horizon + 4 + Math.floor(hash(i, 82) * 40), 6 + Math.floor(hash(i, 83) * 8)]
    for (let k = 0; k < size; k++) pix.rect(x, y - k - 2, Math.round((size - k) * 0.6), 1, 0xfffaf0).rect(x - Math.round((size - k) * 0.4), y - k - 2, Math.round((size - k) * 0.4), 1, 0xe5d8d2)
    pix.rect(x - (size >> 1), y - 1, size + 2, 2, i % 2 ? 0xc0513f : 0x2f5f86)
  }
  for (const [from, span, tall] of [[0.05, 300, 38], [0.52, 520, 60]]) {
    const start = Math.round(width * from)
    const top = (x: number) => Math.round(horizon + 22 - tall * Math.sin(Math.min(1, (x - start) / span) * Math.PI) ** 0.6 - 4 * noise(x, 3, 17))
    for (let x = start; x < start + span; x++)
      for (let y = top(x), from = y; y < horizon + 24 + 2 * noise(x, 1, 9); y++) {
        const cliff = y > horizon + 4 + 12 * noise(x, 7, 15)
        pix.set(x, y, cliff ? (noise(x, y * 2, 6) > 0.55 ? 0xc99a78 : 0xdfb68e) : y < from + 2 ? 0x9cc58a : noise(x, y, 6) > 0.5 ? 0x6ba07c : 0x7bb087)
      }
    if (tall < 50) continue
    for (let i = 0; i < 44; i++) {
      const x = start + 130 + Math.floor(hash(i, 91) * 210)
      const w = 8 + Math.floor(hash(i, 92) * 7)
      const h = 7 + Math.floor(hash(i, 93) * 7)
      const y = top(x) + 4 + Math.floor((i / 44) * 34)
      pix.rect(x, y - h, w, h, 0xfffaf0).rect(x + w - 3, y - h, 3, h, 0xd3d3e0).rect(x - 1, y - h - 2, w + 2, 2, i % 3 ? 0xd47a5a : 0xb95f4c)
      pix.rect(x + 2, y - h + 2, 1, 2, i % 3 ? 0x5f7fa6 : LAMP).rect(x + 5, y - h + 2, 1, 2, 0x5f7fa6)
    }
    const [cx, cy] = [start + 236, top(start + 236) + 6]
    pix.rect(cx, cy - 34, 10, 34, 0xfffaf0).rect(cx + 7, cy - 34, 3, 34, 0xd3d3e0).rect(cx + 3, cy - 29, 3, 5, 0x5f7fa6).rect(cx + 10, cy - 16, 22, 16, 0xf6eee4).rect(cx + 9, cy - 18, 24, 2, 0xd47a5a)
    pix.ball(cx + 4.5, cy - 35, 4.5, 4, [0x3d7ba8, 0x5f9fc4, 0x9cd0de])
  }
  return pix
}

const night = (paint: Paint): Paint => (color) => (color === LAMP ? color : moonlight(paint(color)))
export const SCENES: Scene[] = [
  {
    name: 'Montserrat',
    sky: [0x3f6fa8, 0x5389ba, 0x6ea4c8, 0x90bdd0, 0xb8d3cf, 0xe3dfc0, 0xfbdca6, 0xfcc48c],
    sun: { x: 0.3, y: 0.42, r: 20, colors: [0xfffbe6, 0xfff0bd, 0xfbe7b4] }, stars: false, cloud: 0xfff4ea,
    far: montserrat, hillsAt: 0.54, blossom: false, pines: false, farPaint: haze(0xf3d9bd, 0.16), hillsPaint: haze(0xf6d7a6, 0.1), nearPaint: haze(0xf6c98c, 0.04),
    light: 0xffffff, drift: [0xe8a23f, 0xc9602f, 0xf0cc6a], birds: true,
  },
  {
    name: 'Pirineus',
    sky: [0x4a8fd0, 0x5fa3dc, 0x7ab7e6, 0x98caee, 0xb6dcf2, 0xd2eaf2, 0xe8f3ee, 0xf6f3df],
    sun: { x: 0.2, y: 0.16, r: 17, colors: [0xfffdf0, 0xfff6c8, 0xe6f1e2] }, stars: false, cloud: 0xffffff,
    far: pyrenees, hillsAt: 0.55, blossom: true, pines: false, farPaint: haze(0xd2e6f2, 0.18), hillsPaint: haze(0xd8eede, 0.1), nearPaint: haze(0xeaf5c0, 0.05),
    light: 0xffffff, drift: [0xffe3ee, 0xf9b9d0, 0xffffff], birds: true,
  },
  {
    name: 'Costa Brava',
    sky: [0x2f7fc4, 0x4493d2, 0x5fa8de, 0x7fbde6, 0xa0d0ec, 0xc0e0ee, 0xdcecea, 0xf2eedd],
    sun: { x: 0.76, y: 0.14, r: 18, colors: [0xffffff, 0xfff6cc, 0xb8dff0] }, stars: false, cloud: 0xffffff,
    far: coast, hillsAt: 0.63, blossom: false, pines: true, farPaint: haze(0xd8ecf2, 0.12), hillsPaint: haze(0xf2eedd, 0.06), nearPaint: haze(0xfff0b0, 0.04),
    light: 0xffffff, drift: [0xffffff, 0xf4f0d8], birds: true,
  },
  {
    name: 'Nit a Montserrat',
    sky: [0x141a3c, 0x1b2450, 0x243163, 0x2f4076, 0x3d5188, 0x4f6598, 0x6a7aa6, 0x8c8db0],
    sun: { x: 0.7, y: 0.2, r: 19, colors: [0xf6f0dc, 0xb9bddb, 0x55699c] }, stars: true, cloud: 0x6d7cad,
    far: montserrat, hillsAt: 0.54, blossom: false, pines: true, farPaint: night(haze(0xa9b4e0, 0.3)), hillsPaint: night(haze(0xa9b4e0, 0.12)), nearPaint: night((c) => c),
    light: 0xa9b2e6, drift: [0xf4f58a, 0xc9ee6a], birds: false,
  },
]

/** The three layers behind the island, from far to near. */
export function backdrop(scene: Scene, width: number) {
  return [scene.far(width, 300).map(scene.farPaint), hills(width, 300, scene).map(scene.hillsPaint), garden(width, 300).map(scene.nearPaint)].map((pix) => pix.texture())
}

/** A small picture of a landscape for the menu: a part of it, four times smaller. */
export function drawPostcard(canvas: HTMLCanvasElement, scene: Scene) {
  const large = document.createElement('canvas')
  large.width = canvas.width * 4
  large.height = canvas.height * 4
  const from = large.getContext('2d')
  const to = canvas.getContext('2d')
  if (!from || !to) return
  from.drawImage(paintSky(large.width, large.height, scene).canvas(), 0, 0)
  // Taken from where the monastery and the white village are.
  from.drawImage(scene.far(640, 300).map(scene.farPaint).canvas(), -330, large.height * 0.08)
  from.drawImage(hills(large.width, 300, scene).map(scene.hillsPaint).canvas(), 0, large.height * 0.68)
  to.imageSmoothingQuality = 'high'
  to.drawImage(large, 0, 0, canvas.width, canvas.height)
}

/** Leaves of a tree: clumps of them, the lit ones on top. */
function crown(pix: Pix, cx: number, cy: number, rx: number, ry: number, ramp: Ramp, seed: number, clump = 4) {
  const clumps = Array.from({ length: Math.round((rx * ry) / (clump * 2.6)) }, (_, i) => {
    const angle = hash(i, seed) * Math.PI * 2
    const far = Math.sqrt(hash(i, seed + 1))
    return { x: Math.cos(angle) * far, y: Math.sin(angle) * far }
  }).sort((a, b) => b.y + b.x * 0.4 - a.y - a.x * 0.4)
  for (const { x, y } of clumps) {
    const light = Math.round(-(y + x * 0.5) * 1.2)
    const shades = ramp.map((_, i) => ramp[Math.min(ramp.length - 1, Math.max(0, i + light))])
    pix.ball(cx + x * (rx - clump * 0.7), cy + y * (ry - clump * 0.7), clump, clump * 0.86, shades)
  }
  return pix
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
  for (const [x, y] of [[8, 17], [16, 16], [25, 17], [37, 26], [43, 26]]) pix.rect(x, y, 4, 5, x === 16 || x === 37 ? LAMP : LAMP_OFF).rect(x, y + 5, 4, 1, WALL[0]).rect(x, y, 1, 5, 0x5f8f7a)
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

/** A stone pine: a flat green parasol on a bare trunk. */
const pine = (seed: number) => {
  const pix = new Pix(38, 40)
  pix.stroke([19, 39], [17 + 4 * hash(seed), 26], [19, 12], () => 2.6, [0x6b4a40, 0x93674f])
  return crown(pix, 19, 10, 17, 7, TREE, seed, 4)
}
const blossomTree = (seed: number) => {
  const pix = new Pix(30, 30)
  pix.stroke([15, 29], [13, 22], [16, 14], () => 2.4, [0x5b4040, 0x7a5a4c])
  return crown(pix, 15, 11, 12, 9, [0xc97f9e, 0xe5a3bb, 0xf7c6d6, 0xffeaf0], seed, 3.6)
}

/** A small country church with an open belfry. */
function ermita() {
  const pix = new Pix(46, 50)
  const WALL = [0xb9a48c, 0xd8c3a2, 0xeedcb8]
  for (let y = 6; y < 48; y++) for (let x = 6; x < 18; x++) pix.set(x, y, hash(x >> 1, y >> 1) > 0.8 ? WALL[1] : WALL[x > 14 ? 1 : 2])
  for (let y = 26; y < 48; y++) for (let x = 18; x < 43; x++) pix.set(x, y, hash(x >> 1, y >> 1) > 0.8 ? WALL[0] : WALL[1])
  for (let k = 0; k < 5; k++) pix.rect(5 + k, 5 - k, 14 - k * 2, 1, 0xb0604a)
  for (let k = 0; k < 6; k++) pix.rect(18, 25 - k, 26 - k, 1, k % 2 ? 0xbd6148 : 0xa9523f)
  pix.rect(10, 10, 4, 7, 0x5b4658).rect(11, 13, 2, 3, 0xd6a748).rect(10, 38, 5, 10, 0x6d4038)
  for (const x of [23, 31, 38]) pix.rect(x, 32, 2, 6, x === 31 ? LAMP : LAMP_OFF)
  return pix.outline()
}

/** Terraced hills with vines, trees, farmhouses and a church. */
function hills(width: number, height: number, { blossom, pines }: Scene) {
  const pix = new Pix(width, height)
  const back = (x: number) => Math.round(30 + wave(x, [[15, 119, 3], [6, 43, 1]]))
  const top = (x: number) => Math.round(58 + wave(x, [[16, 87, 1], [8, 35, 4], [1.5, 9, 0]]))
  // A ridge of meadows and hedges behind the vines.
  for (let x = 0; x < width; x++)
    for (let y = back(x); y < height; y++) {
      const field = Math.floor((x + (y - back(x)) * 1.6) / 74)
      const edge = (x + (y - back(x)) * 1.6) % 74 < 3
      pix.set(x, y, y < back(x) + 2 ? 0xb0d68e : edge ? 0x5f9674 : [0x8dbd80, 0xb9c77d, 0x7fb382, 0xd3c883][Math.floor(hash(field, 3) * 4)])
    }
  for (let x = 6, i = 0; x < width - 20; x += 12 + Math.floor(hash(i, 51) * 34), i++) crown(pix, x, back(x) - 1, 7, 5, [0x4f8470, 0x64997a, 0x82b287, 0xa3c996], i, 3)
  for (let x = 0; x < width; x++) {
    const from = top(x)
    for (let y = from; y < height; y++) {
      const depth = y - from
      const bend = depth + 6 * Math.sin(x / 46)
      const tall = 9 + Math.floor(depth / 40)
      const row = Math.floor(bend / tall)
      const inRow = ((bend % tall) + tall) % tall
      const vines = depth > 13 && noise(x + row * 40, 5, 100) > 0.38
      let color = depth < 2 ? 0xa9d982 : edgeDither(x, y, depth / 70) ? 0x5c9c6b : 0x74b072
      if (vines && inRow < 4) color = inRow < 1 ? 0x9bcf74 : (x + row * 3) % 7 < 5 ? 0x4a8a60 : 0x3b7355
      else if (vines && inRow < 6) color = inRow < 5 ? 0xb8966e : 0x9c7c60
      pix.set(x, y, color)
    }
  }
  const stand = (thing: Pix, x: number, sink = 2) => pix.stamp(thing, x, top(x + (thing.width >> 1)) - thing.height + sink)
  const tree = (i: number) => {
    const pick = hash(i, 9)
    if (blossom && pick > 0.35) return blossomTree(i)
    if (pines && pick > 0.4) return pine(i)
    return pick > 0.45 ? olive(i) : cypress(24 + Math.floor(hash(i, 4) * 14))
  }
  for (let x = 14, i = 0; x < width - 50; x += 26 + Math.floor(hash(i, 2) * 54), i++) stand(tree(i), x)
  for (const [i, share] of [0.2, 0.43, 0.66, 0.88].entries()) {
    const x = Math.round(width * share)
    stand(cypress(38), x - 14, 3)
    stand(cypress(31), x - 25, 3)
    stand(i % 2 ? masia() : ermita(), x, 6)
    stand(cypress(34), x + 52, 3)
  }
  // Trees that stand among the vines, lower down the slope.
  for (let i = 0; i < width / 55; i++) {
    const thing = tree(i + 200)
    const x = Math.floor(hash(i, 61) * (width - 40))
    pix.stamp(thing, x, top(x + 15) + 18 + Math.floor(hash(i, 62) * 50) - thing.height + 14)
  }
  return pix
}

/** A greenhouse, with something red inside. */
function greenhouse() {
  const pix = new Pix(92, 48)
  for (let x = 2; x < 90; x++) {
    const roof = 4 + Math.round(Math.abs(((x - 2) % 44) - 21.5) * 0.62)
    for (let y = roof; y < 46; y++) pix.set(x, y, y < roof + 2 ? 0xf6fbf2 : (x + y) % 22 < 5 ? 0xe2f4ee : y > 26 && noise(x, y, 5) > 0.5 ? 0x7fbb8c : 0xb4dcd8)
    if (x % 11 === 2) pix.rect(x, roof, 1, 46 - roof, 0xf6fbf2)
  }
  pix.rect(2, 18, 88, 1, 0xf6fbf2).rect(2, 42, 88, 4, 0xb98f6c)
  for (let i = 0; i < 16; i++) pix.ball(6 + i * 5.4, 30 + 9 * hash(i, 7), 1.4, 1.4, [0xc8403c, 0xee6a52])
  return pix.outline()
}
/** A row of canes with a rail on top, and beans that climb them. */
function beanpole() {
  const pix = new Pix(43, 46)
  pix.rect(2, 6, 39, 2, STRAW[1])
  for (const x of [6, 16, 26, 36]) {
    pix.rect(x, 2, 2, 43, STRAW[2]).rect(x + 1, 2, 1, 43, STRAW[0])
    const tall = 8 + Math.floor(hash(x, 14) * 12)
    for (let y = 42, i = 0; y > tall; y -= 3, i++) pix.ball(x + 0.5 + (i % 2 ? 2.4 : -2.4) + hash(i, x) - 0.5, y, 2.6, 2, LEAF)
    for (let i = 0; i < 4; i++) pix.rect(x + (i % 2 ? 4 : -3), tall + 6 + i * 6, 1, 5, 0xc3e87a)
    pix.rect(x + 3, tall + 4, 2, 2, 0xf06a63)
  }
  return pix.outline()
}
function sunflower() {
  const pix = new Pix(17, 40)
  pix.stroke([8, 39], [6, 24], [8, 10], () => 1.8, LEAF).stroke([8, 29], [3, 27], [2, 22], () => 2.6, LEAF).stroke([8, 25], [13, 23], [15, 18], () => 2.6, LEAF)
  for (let i = 0; i < 12; i++) pix.ball(8 + Math.cos((i / 12) * Math.PI * 2) * 5, 8 + Math.sin((i / 12) * Math.PI * 2) * 5, 1.5, 1.5, [0xe59a24, 0xffc93c, 0xffe37a])
  return pix.ball(8, 8, 3.4, 3.4, [0x5a3325, 0x7e4a2f, 0xa0683c]).outline()
}
/** A tree with fruit in it, tall enough for shade. */
function fruitTree(fruit: Ramp, seed: number) {
  const pix = new Pix(60, 66)
  pix.stroke([29, 65], [26, 48], [31, 30], (t) => 7 - 3 * t, WOOD).stroke([29, 48], [20, 42], [16, 32], () => 3, WOOD).stroke([30, 45], [40, 40], [43, 30], () => 3, WOOD)
  crown(pix, 30, 24, 27, 21, [0x25603f, 0x35804a, 0x55a24c, 0x86c755, 0xb5e26b], seed, 6)
  for (let i = 0; i < 13; i++) pix.ball(10 + hash(i, seed + 5) * 40, 12 + hash(i, seed + 6) * 26, 2.3, 2.3, fruit)
  return pix.outline()
}
function fence(length: number) {
  const pix = new Pix(length * 9 + 4, 20)
  pix.rect(1, 8, length * 9 + 2, 2, WOOD[1]).rect(1, 14, length * 9 + 2, 2, WOOD[1])
  for (let i = 0; i <= length; i++) pix.rect(1 + i * 9, 3, 3, 16, WOOD[2]).rect(1 + i * 9, 3, 1, 16, WOOD[3]).set(2 + i * 9, 2, WOOD[3])
  return pix.outline()
}
function hay() {
  const pix = new Pix(31, 27).ball(15, 13.5, 12.4, 11.6, STRAW)
  for (let r = 3; r < 11; r += 3) for (let i = 0; i < 40; i++) pix.set(Math.round(15 + Math.cos(i / 6.3) * r), Math.round(13.5 + Math.sin(i / 6.3) * r), STRAW[0])
  return pix.outline()
}
function beehive() {
  const pix = new Pix(21, 27)
  for (const [i, color] of [0xf3deb6, 0x8fc4d0, 0xf3deb6].entries()) pix.rect(3, 6 + i * 6, 15, 5, color).rect(3, 11 + i * 6, 15, 1, 0xb08c6a).rect(8, 8 + i * 6, 5, 1, 0x7a5a4c)
  return pix.rect(1, 3, 19, 3, 0x9a8f8c).rect(1, 3, 19, 1, 0xc9c3bd).rect(4, 24, 2, 2, WOOD[0]).rect(15, 24, 2, 2, WOOD[0]).outline()
}
/** Calçots in their row, earthed up so that they grow long and white. */
function calcotRow() {
  const pix = new Pix(47, 24)
  for (let x = 1; x < 46; x++) for (let y = 23 - Math.round(4 * Math.sin((x / 47) * Math.PI) ** 0.5); y < 23; y++) pix.set(x, y, hash(x, y) > 0.7 ? 0xa56b45 : 0x89533d)
  for (let i = 0; i < 5; i++) {
    const x = 7 + i * 8
    for (const lean of [-3, 0, 3]) pix.stroke([x, 13], [x + lean * 0.4, 7], [x + lean * 1.2, 2 + Math.abs(lean)], () => 1.6, LEAF)
    pix.rect(x - 1, 12, 3, 8, 0xfffaf0).rect(x + 1, 13, 1, 7, 0xd8dcc4)
  }
  return pix.outline()
}

/** The kitchen garden at the foot of the hills: beds of vegetables that grow towards the viewer. */
function garden(width: number, height: number) {
  const pix = new Pix(width, height)
  const top = (x: number) => Math.round(34 + wave(x, [[7, 97, 2], [3, 41, 0]]))
  for (let x = 0; x < width; x++)
    for (let y = top(x); y < height; y++) pix.set(x, y, y < top(x) + 2 ? 0xa3d765 : noise(x, y * 2, 13) > 0.6 ? 0x4c8a52 : 0x5fa257)
  // Everything small that stands at the back edge.
  const back = [() => fence(9), beanpole, () => fruitTree([0xc8403c, 0xee6a52, 0xffb09b], 3), greenhouse, () => fence(6), hay, beehive, sunflower, sunflower, () => fence(12), () => fruitTree([0xd9762a, 0xf7a13c, 0xffd27a], 8), beanpole, beanpole, scarecrow]
  for (let x = 8, i = 0; x < width - 100; i++) {
    const thing = back[i % back.length]()
    pix.stamp(thing, x, Math.max(0, top(x + (thing.width >> 1)) - thing.height + 7))
    x += thing.width + 4 + Math.floor(hash(i, 71) * 22)
  }
  const crops: Ramp[] = [LEAF, [0x5d2a63, 0x7e3c7c, 0xa65b97, 0xcf90b8], [0x2d6a52, 0x3f8a68, 0x6bb087, 0xa5d3a4], [0x8c3a2e, 0x4b9048, 0x71b552, 0xe05a45], [0x3a7a3c, 0x6fae3f, 0xb8d65a, 0xf0ea8a]]
  let y = 22
  for (let bed = 0; y < height - 50; bed++) {
    const size = 2.6 + bed * 0.9
    for (let x = 0; x < width; x++) {
      // Paths cut the beds into plots.
      if ((x + bed * 5) % 230 < 14 + bed * 2) continue
      const ground = top(x) + y
      for (let k = 0; k < size * 2; k++) pix.set(x, ground + k, k < 1 ? 0xb98a5e : dither(x, k, 0.4) ? 0x7b5140 : 0x8c5f47)
    }
    const step = Math.round(size * 2.6)
    for (let x = 4 + bed * 3, i = 0; x < width; x += step, i++) {
      if (hash(i, bed + 40) < 0.06 || (x + bed * 5) % 230 < 18 + bed * 2) continue
      pix.ball(x, top(x) + y, size, size * 0.85, crops[(bed * 2 + Math.floor((x + bed * 5) / 230)) % crops.length])
    }
    y += Math.round(size * 2 + 7)
  }
  return pix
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
export function wateringCan() {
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
/** Things for the island. `foot` is how much flat ground they need. */
export const gardenThings = () => {
  const things: [Pix, number?][] = [
    [fruitTree([0xd9762a, 0xf7a13c, 0xffd27a], 8), 12], [scarecrow()], [calcotRow()], [pumpkin()], [sunflower(), 6], [beanpole()], [fence(4)], [cabbage()],
    [fruitTree([0xc8403c, 0xee6a52, 0xffb09b], 3), 12], [wateringCan()], [hay()], [tomatoes()], [beehive()], [calcotRow()], [wheelbarrow()], [sunflower(), 6], [cabbage()],
  ]
  return things.map(([pix, foot]) => ({ texture: pix.texture(), foot: foot ?? pix.width - 3 }))
}

/** A bird far away, with its wings up and down. */
export const birdTextures = () => [['w...w', '.w.w.', '..w..'], ['.....', 'wwwww', '..w..']].map((rows) => new Pix(5, 3).rows(rows, { w: 0x4b4a66 }).texture())
