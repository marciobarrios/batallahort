// The mouse pointers: an arrow, and a gardening glove that points, opens and grabs.
import { makeCanvas, Pix } from './pix.ts'

const COLORS = { k: 0x2a1a2e, w: 0xfff6ea, s: 0xd9c3c9, g: 0x55a843, G: 0x2f7f43 }
const PALM = ['kwwwwwwwwwwwsk', 'kwwwwwwwwwwwsk', '.kwwwwwwwwwwsk', '..kwwwwwwwwsk.', '...kwwwwwwsk..', '...kgggggGGk..', '...kgggggGGk..', '...kkkkkkkkk..']
const FINGERS = '.kwwkwwkwwkwsk'

const ARROW = [
  'k..........', 'kk.........', 'kwk........', 'kwwk.......', 'kwwwk......', 'kwwwwk.....', 'kwwwwwk....', 'kwwwwwwk...',
  'kwwwwwwsk..', 'kwwwwwwwsk.', 'kwwwwwkkkkk', 'kwwkwwk....', 'kwk.kwsk...', 'kk..kwsk...', '.....kwsk..', '.....kkkk..',
]
const POINT = [
  '....kk........', '...kwwk.......', '...kwwk.......', '...kwwk.......', '...kwwkkk.....', '...kwwkwwkkk..', '...kwwkwwkwskk', '.kkkwwkwwkwskk',
  'kwwkwwwwwwwwsk', 'kwwwwwwwwwwwsk', '.kwwwwwwwwwwsk', '..kwwwwwwwwsk.', '...kwwwwwwsk..', '...kgggggGGk..', '...kgggggGGk..', '...kkkkkkkkk..',
]
const OPEN = ['.....kkkkk....', '..kkkwwkwwkkk.', FINGERS, FINGERS, FINGERS, FINGERS, FINGERS, 'kkwwwwwwwwwwsk', ...PALM]
const CLOSED = ['..............', '..............', '..............', '..............', '..kkkkkkkkkkk.', FINGERS, FINGERS, 'kkwwwwwwwwwwsk', ...PALM]

/** Draws a pointer in large pixels, twice: screens with small dots get the sharper one. */
function cursor(rows: string[], x: number, y: number, fallback: string) {
  const pix = new Pix(rows[0].length, rows.length).rows(rows, COLORS)
  const [small, large] = [2, 4].map((scale) => {
    const { canvas, ctx } = makeCanvas(pix.width * scale, pix.height * scale)
    ctx.scale(scale, scale)
    pix.drawTo(ctx)
    return `url("${canvas.toDataURL()}")`
  })
  return `image-set(${small} 1x, ${large} 2x) ${x * 2} ${y * 2}, ${fallback}`
}

/** Hands the pointers to the style sheet. */
export function installCursors() {
  const { style } = document.documentElement
  style.setProperty('--arrow', cursor(ARROW, 0, 0, 'default'))
  style.setProperty('--point', cursor(POINT, 4, 0, 'pointer'))
  style.setProperty('--open', cursor(OPEN, 7, 7, 'grab'))
  style.setProperty('--closed', cursor(CLOSED, 7, 7, 'grabbing'))
}
