// The four kinds of players: turnips, carrots, calçots and aubergines.
import type { Texture } from 'pixi.js'
import { Pix, type Ramp, tone } from './pix.ts'

export const TURNIP = 0
export const CARROT = 1
export const CALCOT = 2
export const AUBERGINE = 3
export const VEGGIE_COUNT = 4

const WIDTH = 29
const HEIGHT = 42
const CENTER = 14
/** The row of the body's last pixels when it stands. The boots go below. */
const SEAT = HEIGHT - 5

const PURPLE: Ramp = [0x64307a, 0x8a3d90, 0xb055a6, 0xd07fc2, 0xecb0dc]
const CREAM: Ramp = [0xb798ba, 0xdac2d0, 0xf4e6de, 0xfffaf0]
const ORANGE: Ramp = [0xb5421f, 0xdb6224, 0xf5882c, 0xffa941, 0xffcf7c]
const WHITE: Ramp = [0x9fb59f, 0xc6d6bd, 0xe8efd9, 0xfcfdf2]
const NECK: Ramp = [0x6fa653, 0x98c76c, 0xc0e08f, 0xdff0b8]
const SKIN: Ramp = [0x2a1a5c, 0x3d2783, 0x5637a8, 0x7a55cf, 0xb79af2]
const CAP: Ramp = [0x2c6a3f, 0x4a9145, 0x7dbb4e, 0xb4de6c]
export const LEAF: Ramp = [0x1f5b41, 0x2f7f43, 0x55a843, 0x8fd152, 0xc9ef7d]

type Kind = {
  /** Half the width of each row of the body, from the top. */
  shape: number[]
  boots: [number, number, number]
  hand: Ramp
  face: [number, number]
  /** Colors that fly around when one bursts. */
  crumbs: number[]
  /** How far the leaves reach above the feet. */
  tall: number
  /** Light eyes, for a dark skin. */
  dark?: true
}
const KINDS: Kind[] = [
  {
    shape: [4, 6, 7, 8, 8, 8, 8, 8, 8, 8, 7, 7, 6, 4, 2], boots: [0xffd95e, 0xe0a030, 0x9c5f2c], hand: CREAM, face: [-1, 6],
    crumbs: [0xb055a6, 0xf4e6de, 0x55a843], tall: 34,
  },
  {
    shape: [4, 6, 7, 7, 7, 7, 7, 6, 6, 6, 6, 5, 5, 4, 4, 3, 2], boots: [0x6fc3d8, 0x3c8fb5, 0x275a7d], hand: ORANGE, face: [-1, 4],
    crumbs: [0xf5882c, 0xffa941, 0x55a843], tall: 32,
  },
  {
    shape: [3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 4, 3], boots: [0xef5b4c, 0xc0353f, 0x7c2338], hand: WHITE, face: [-2, 6],
    crumbs: [0xfcfdf2, 0xc6d6bd, 0x8fd152], tall: 37,
  },
  {
    shape: [3, 4, 5, 5, 5, 5, 6, 6, 7, 7, 8, 8, 8, 8, 8, 7, 6, 4], boots: [0xff9ec4, 0xdb5f94, 0x8c3364], hand: SKIN, face: [-1, 6],
    crumbs: [0x5637a8, 0x7a55cf, 0x7dbb4e], tall: 29, dark: true,
  },
]
export const crumbs = (kind: number) => KINDS[kind].crumbs
export const tallness = (kind: number) => KINDS[kind].tall

const FACE = { k: 0x2a1a2e, w: 0xffffff, c: 0xf5929b, r: 0xc93f52 }
const DARK_FACE = { ...FACE, k: 0xfff4e2, w: 0x2a1a2e, c: 0xe07fb0 }
const FACES = {
  open: ['......', 'kk..kk', 'kw..kw', 'kk..kk', 'kk..kk', '......', 'c.kk.c'],
  blink: ['......', '......', '......', '......', 'kk..kk', '......', 'c.kk.c'],
  aim: ['k....k', '.k..k.', '......', 'kw..kw', 'kk..kk', '......', 'c.kk.c'],
  hurt: ['......', 'k....k', '.k..k.', 'k....k', '......', '..kk..', '..rr..'],
  glad: ['......', '......', '.k..k.', 'k.kk.k', '......', 'ckkkkc', '..rr..'],
}

type Look = {
  face: keyof typeof FACES
  /** Rows the body goes up from its seat. */
  lift: number
  /** Where the leaves lean. */
  sway: number
  /** Column and height of the back boot and the front boot. */
  boots: [number, number, number, number]
  /** Heights of the back hand and the front hand. The front hand is missing when it holds something. */
  hands: [number, number?]
}
const STAND = [-6, 0, 1, 0] as Look['boots']
const LOOKS = {
  stand: { face: 'open', lift: 0, sway: 0, boots: STAND, hands: [0, 0] },
  breathe: { face: 'open', lift: -1, sway: 1, boots: STAND, hands: [0, 0] },
  blink: { face: 'blink', lift: 0, sway: 0, boots: STAND, hands: [0, 0] },
  aim: { face: 'aim', lift: 0, sway: 0, boots: [-7, 0, 2, 0], hands: [1] },
  walk0: { face: 'open', lift: 0, sway: -1, boots: [-8, 0, 3, 0], hands: [1, -1] },
  walk1: { face: 'open', lift: 1, sway: -2, boots: [-5, 2, 1, 0], hands: [0, 0] },
  walk2: { face: 'open', lift: 0, sway: -1, boots: [2, 0, -7, 0], hands: [-1, 1] },
  walk3: { face: 'open', lift: 1, sway: -2, boots: [-1, 0, -4, 2], hands: [0, 0] },
  air: { face: 'open', lift: 2, sway: -2, boots: [-8, 2, 2, 1], hands: [-5, -5] },
  hurt: { face: 'hurt', lift: 2, sway: 2, boots: [-8, 1, 3, 3], hands: [-6, -4] },
  cheer: { face: 'glad', lift: 3, sway: 0, boots: [-7, 2, 2, 2], hands: [-7, -7] },
  glad: { face: 'glad', lift: 0, sway: 1, boots: STAND, hands: [-4, -4] },
} satisfies Record<string, Look>
export type Pose = keyof typeof LOOKS

const layer = () => new Pix(WIDTH, HEIGHT)

function drawLeaves(kind: number, top: number, sway: number) {
  const pix = layer()
  const root = [CENTER, top + 1] as const
  if (kind === TURNIP) {
    const leaf = (x: number, y: number, bend: number) =>
      pix.stroke(root, [CENTER + bend, top - 6], [CENTER + x + sway, top + y], (t) => (t < 0.3 ? 1.4 : 1.2 + 3.4 * Math.sin((t - 0.3) * 4.2)), LEAF)
    leaf(-9, -6, -3)
    leaf(9, -7, 3)
    leaf(-3, -12, -1)
    leaf(4, -13, 1)
  } else if (kind === CARROT) {
    for (const [x, y] of [[-7, -5], [7, -6], [-3, -9], [4, -10]]) {
      const end = [CENTER + x + sway, top + y] as const
      pix.stroke(root, [CENTER + x * 0.3, top - 5], end, () => 1, [LEAF[2]])
      for (let i = 2; i <= 6; i++) {
        const t = i / 6
        const px = Math.round(CENTER + (x + sway) * t * t + x * 0.6 * t * (1 - t))
        const py = Math.round(top + 1 - 12 * t * (1 - t) + (y - 1) * t * t)
        const reach = i % 2 ? 2 : 1
        for (let d = 1; d <= reach; d++) {
          pix.set(px - d, py - (d >> 1), LEAF[3])
          pix.set(px + d, py + (d >> 1), LEAF[1])
        }
        pix.set(px, py - 1, LEAF[i > 4 ? 4 : 3])
      }
    }
  } else if (kind === AUBERGINE) {
    // A bent stalk.
    pix.stroke(root, [CENTER, top - 3], [CENTER + 3 + sway, top - 5], (t) => 3.4 - 0.6 * t, CAP)
  } else {
    // Flat blades that leave the neck in a fan and fold over at the tip.
    const blade = (x: number, y: number, bend: number, rise: number) =>
      pix.stroke([CENTER + Math.sign(x), top + 1], [CENTER + bend, top + rise], [CENTER + x + sway, top + y], (t) => 3.2 - 2 * t, LEAF)
    blade(-10, -4, -5, -14)
    blade(10, -5, 5, -15)
    blade(4, -12, 1, -9)
    blade(-4, -14, -1, -9)
  }
  return pix.outline()
}

function drawBody(kind: number, bottom: number) {
  const { shape } = KINDS[kind]
  const pix = layer()
  const top = bottom - shape.length + 1
  shape.forEach((half, row) => {
    const ny = ((row + 0.5) / shape.length) * 2 - 1
    for (let dx = -half; dx <= half; dx++) {
      const nx = dx / (half + 0.6)
      const light = 0.3 + 0.5 * Math.sqrt(Math.max(0, 1 - nx * nx)) - 0.26 * nx - 0.24 * ny
      let ramp = ORANGE
      if (kind === TURNIP) ramp = row < 5 + (dx % 4 === 0 ? 1 : 0) - (Math.abs(dx) > 5 ? 1 : 0) ? PURPLE : CREAM
      // The cap hangs over the skin in points.
      if (kind === AUBERGINE) ramp = row < 3 + (dx % 4 === 0 ? 2 : dx & 1 ? 1 : 0) ? CAP : SKIN
      if (kind === CALCOT) ramp = row < 3 + (dx & 1) ? NECK : WHITE
      const crease =
        (kind === CARROT && ((row === 4 && dx < -4) || (row === 10 && dx > 1) || (row === 12 && dx < -1) || (row === 14 && dx > 0))) ||
        (kind === CALCOT && row > 3 && row < 16 && (dx === -3 || (dx === 3 && row > 12)) && row % 5 !== 0)
      pix.set(CENTER + dx, top + row, tone(ramp, crease ? light - 0.25 : light))
    }
  })
  if (kind === CALCOT) {
    // The beard of roots.
    for (const [dx, length] of [[-3, 2], [-1, 3], [1, 2], [3, 3]])
      for (let k = 1; k <= length; k++) pix.set(CENTER + dx + (k > 1 ? Math.sign(dx) : 0), bottom + k, k % 2 ? 0xe5d3a4 : 0xc3a878)
  }
  return pix.outline()
}

function drawBoot([light, mid, dark]: Kind['boots'], x: number, up: number) {
  const rows = ['lm...', 'lm...', 'lllm.', 'lmmmm', 'ddddd']
  return layer().rows(rows, { l: light, m: mid, d: dark }, CENTER + x, HEIGHT - 6 - up).outline()
}

const drawHand = (ramp: Ramp, x: number, y: number) => layer().ball(x, y, 1.4, 1.4, ramp).outline()

export function drawVeggie(kind: number, pose: Pose) {
  const { shape, boots, hand, face, dark } = KINDS[kind]
  const look: Look = LOOKS[pose]
  const bottom = SEAT - look.lift
  const top = bottom - shape.length + 1
  const waist = bottom - 5
  // Raised hands go to the widest part, clear of the face.
  const side = (look.hands[0] < -2 ? Math.max(...shape) + 1 : shape[shape.length - 6]) + 1
  const pix = layer()
  pix.stamp(drawBoot(boots, look.boots[0], look.boots[1]))
  pix.stamp(drawHand(hand, CENTER - side, waist + look.hands[0]))
  pix.stamp(drawLeaves(kind, top, look.sway)).stamp(drawBody(kind, bottom))
  pix.stamp(drawBoot(boots, look.boots[2], look.boots[3]))
  pix.rows(FACES[look.face], dark ? DARK_FACE : FACE, CENTER + face[0], top + face[1])
  if (look.hands[1] !== undefined) pix.stamp(drawHand(hand, CENTER + side, waist + look.hands[1]))
  return pix
}

export function handTexture(kind: number) {
  return new Pix(5, 5).ball(2, 2, 1.4, 1.4, KINDS[kind].hand).outline().texture()
}

export function veggieTextures(kind: number) {
  const poses = Object.keys(LOOKS) as Pose[]
  return Object.fromEntries(poses.map((pose) => [pose, drawVeggie(kind, pose).texture()])) as Record<Pose, Texture>
}
