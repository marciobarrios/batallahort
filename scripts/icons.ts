// Draws the icons of the site and of the installed game: node scripts/icons.ts
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import { edgeDither, Pix } from '../src/pix.ts'
import { CARROT, drawVeggie } from '../src/veggies.ts'

const SKY = [0x4fb3d9, 0x7fd0e6, 0xb5e6e8]
const SOIL = [0x8a5230, 0x6e3d2a]
const GRASS = [0x8fd152, 0x55a843, 0x2f7f43]

function png(pix: Pix, size: number, scale: number) {
  // The art may be a little larger than the icon. What is left over goes equally from every side.
  const cut = Math.floor((pix.width * scale - size) / 2)
  const row = size * 4 + 1
  const data = Buffer.alloc(row * size)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const color = pix.get(Math.floor((x + cut) / scale), Math.floor((y + cut) / scale))
      if (color >= 0) data.writeUInt32BE(((color << 8) | 255) >>> 0, y * row + 1 + x * 4)
    }
  const chunk = (type: string, body: Buffer) => {
    const named = Buffer.concat([Buffer.from(type), body])
    const out = Buffer.alloc(named.length + 8)
    out.writeUInt32BE(body.length)
    named.copy(out, 4)
    out.writeUInt32BE(crc32(named), named.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size)
  header.writeUInt32BE(size, 4)
  header.set([8, 6], 8)
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', header), chunk('IDAT', deflateSync(data)), chunk('IEND', Buffer.alloc(0))])
}

/** A cheering carrot in the garden, on a full square: each system rounds the corners its own way. */
function scene(side: number) {
  const pix = new Pix(side, side)
  const middle = side >> 1
  const ground = middle + 16
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const share = (y / ground) * 2
      const band = Math.min(1, Math.floor(share))
      let color = SKY[band + (edgeDither(x, y, share - band) ? 1 : 0)]
      const deep = y - ground - (x % 5 === 2 ? 1 : 0)
      if (y >= ground) color = deep < 1 ? GRASS[0] : deep < 2 ? GRASS[1] : deep < 3 ? GRASS[2] : SOIL[(x + y * 3) % 7 ? 0 : 1]
      pix.set(x, y, color)
    }
  // The feet of the art are in its last row but one.
  return pix.stamp(drawVeggie(CARROT, 'cheer'), middle - 14, ground - 39)
}

/** The carrot again, drawn by hand to read at 16 pixels. */
const HEAD = [
  '...gg..GG..gg...',
  '..glgg.gl.gGG...',
  '...gglgglgGG....',
  '....GgglgGG.....',
  '...ddGggGddd....',
  '..dyyyyyyoood...',
  '.dyyyyooooooed..',
  '.dyyokoookooed..',
  '.dyookoookooed..',
  '..dooooooooed...',
  '..dopokkkopod...',
  '...doookooed....',
  '...doooooeed....',
  '....doooeed.....',
  '.....dooed......',
  '......ddd.......',
]
const head = () => new Pix(16, 16).rows(HEAD, { g: 0x55a843, G: 0x2f7f43, l: 0x8fd152, d: 0x6b2f22, y: 0xffcf7c, o: 0xf5882c, e: 0xdb6224, k: 0x2a1a2e, p: 0xf5929b }, 1)

const icon = (name: string, size: number, scale: number) =>
  writeFileSync(new URL(`../public/${name}.png`, import.meta.url), png(scene(Math.ceil(size / scale)), size, scale))

writeFileSync(new URL('../public/favicon.png', import.meta.url), png(head(), 32, 2))
icon('apple-touch-icon', 180, 4)
icon('icon-192', 192, 4)
icon('icon-512', 512, 11)
// Android may cut this one to a circle, so the carrot is smaller.
icon('icon-maskable', 512, 9)
