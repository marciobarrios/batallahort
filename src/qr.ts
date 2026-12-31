import { encode } from 'uqr'

/** Draws a QR code with one pixel of the canvas for each module; the style sheet makes it larger. */
export function drawQr(canvas: HTMLCanvasElement, text: string) {
  const { data, size } = encode(text, { border: 3 })
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = '#fdf3e3'
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = '#2a1a2e'
  data.forEach((row, y) => row.forEach((dark, x) => { if (dark) ctx.fillRect(x, y, 1, 1) }))
}
