// Draws handles onto a screenshot without covering what they name. Each tag goes to the quietest free spot
// beside its box; when there is none it moves to the margin and a thin line leads back.
import sharp from 'sharp'
import { pixels, rawImage, rowsOf } from './image.js'

export const HUE = { text: '#c2185b', act: '#c75000', box: '#0f7a4f', media: '#6b3fd4' }
export const hueOf = role => (/heading|body|eyebrow|label/.test(role) ? HUE.text : /button|link|field|badge/.test(role) ? HUE.act : /media|mock|icon|logo/.test(role) ? HUE.media : HUE.box)
const MARGIN = 44, PX = 12, TAG_H = 17

/**
 * @param buf    screenshot whose top-left is page point `at`
 * @param items  [{handle, role, box:{x,y,w,h}}] in page coordinates
 * Returns {buf, scale}: at most 1600 wide. Tall shots are split into side-by-side columns rather than shrunk to nothing.
 */
export async function marked(buf, items, at, { maxHeight = 1500 } = {}) {
  const image = await pixels(buf), meta = image.raw
  // Whichever number of columns keeps it largest within the sheet.
  let cols = 1, scale = 0
  for (let c = 1; c <= 4; c++) { const k = Math.min(1, (1600 - MARGIN * 2 * c) / c / meta.width, maxHeight * c / meta.height); if (k > scale * 1.05) { scale = k; cols = c } }
  const W = Math.max(1, Math.round(meta.width * scale)), H = Math.max(1, Math.round(meta.height * scale))
  const small = W === meta.width && H === meta.height && meta.channels === 3 ? image.input :
    await sharp(image.input, { raw: meta }).flatten({ background: '#fff' }).resize({ width: W, height: H, fit: 'fill' }).raw().toBuffer()
  const busy = await busyMap(small, W, H), placed = [], tags = [], colH = Math.ceil(H / cols)
  const boxes = items.filter(i => i.handle).map(i => ({ ...i, b: { x: (i.box.x - at.x) * scale, y: (i.box.y - at.y) * scale, w: i.box.w * scale, h: i.box.h * scale } }))
    .map(i => { const x = Math.max(0, i.b.x), y = Math.max(0, i.b.y); return { ...i, b: { x, y, w: Math.min(W, i.b.x + i.b.w) - x, h: Math.min(H, i.b.y + i.b.h) - y } } }).filter(i => i.b.w > 0.4 && i.b.h > 0.4)
  const hits = r => placed.some(p => r.x < p.x + p.w + 2 && p.x < r.x + r.w + 2 && r.y < p.y + p.h + 2 && p.y < r.y + r.h + 2)
  const seam = r => cols > 1 && Math.floor(r.y / colH) !== Math.floor((r.y + r.h) / colH)
  // Small things first: they have the fewest places to go.
  for (const i of [...boxes].sort((a, b) => a.b.w * a.b.h - b.b.w * b.b.h)) {
    const { b } = i, w = Math.round(i.handle.length * 7.4 + 7), h = TAG_H, spots = [
      [b.x - w - 5, b.y + Math.min(2, (b.h - h) / 2)], [b.x - 2, b.y - h - 3], [b.x - w - 5, b.y + (b.h - h) / 2], [b.x + b.w + 5, b.y + Math.min(2, (b.h - h) / 2)], [b.x + b.w - w, b.y - h - 3], [b.x, b.y + b.h + 3], [b.x + b.w - w, b.y + b.h + 3], [b.x + b.w + 5, b.y + b.h - h], [b.x + (b.w - w) / 2, b.y - h - 3],
      ...(b.w > w * 3 && b.h > h * 3 ? [[b.x + 3, b.y + 3], [b.x + b.w - w - 3, b.y + 3], [b.x + 3, b.y + b.h - h - 3], [b.x + b.w - w - 3, b.y + b.h - h - 3]] : [])]
    let best = null
    for (const [k, [x, y]] of spots.entries()) {
      const r = { x: Math.round(x), y: Math.round(y), w, h }
      if (r.x < -MARGIN + 2 || r.x + w > W + MARGIN - 2 || r.y < 0 || r.y + h > H || hits(r) || seam(r)) continue
      const density = busy(r), cost = density + k * 0.0006; if (density <= 0.012 && (!best || cost < best.cost)) best = { ...r, cost }
    }
    if (!best) { // out to the nearer margin, sliding down past earlier tags
      const left = b.x + b.w / 2 < W / 2 || b.x < 60, x = left ? -w - 4 : W + 4; let y = Math.round(Math.max(0, Math.min(H - h, b.y + Math.min(4, b.h / 2 - h / 2))))
      for (const step of [0, 1, -1, 2, -2, 3, -3, 4, 5, 6, 7, 8]) { const r = { x, y: y + step * (h + 2), w, h }; if (r.y >= 0 && r.y + h <= H && !hits(r) && !seam(r)) { best = { ...r, lead: true, left }; break } }
      best ||= { x, y, w, h, lead: true, left }
    }
    placed.push(best); tags.push({ ...i, t: best })
  }
  const draw = [], cap = (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`
  for (const { b, t, role, handle } of tags) {
    const c = hueOf(role), container = /card|cell|frame|grid|media|mock|backdrop/.test(role), o = 2, x0 = b.x - o, y0 = b.y - o, x1 = b.x + b.w + o, y1 = b.y + b.h + o, L = Math.min(container ? 12 : 6, (x1 - x0) / 3, Math.max(3, (y1 - y0) / 3))
    // Corner ticks just outside the box, never on it.
    for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) draw.push(`<path d="M${x + sx * L} ${y}H${x}V${y + sy * L}" fill="none" stroke="${c}" stroke-width="1.5"/>`)
    if (t.lead) { const sx = t.left ? t.x + t.w : t.x, ex = t.left ? x0 : x1; draw.push(`<path d="M${sx} ${t.y + t.h / 2}H${t.left ? Math.min(-1, ex) : Math.max(W + 1, ex)}L${ex} ${Math.max(y0 + 3, Math.min(y1 - 3, t.y + t.h / 2))}" fill="none" stroke="${c}" stroke-width="1" stroke-opacity=".55" stroke-dasharray="3 3"/>`) }
    draw.push(`<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" rx="3" fill="${c}" stroke="#fff" stroke-width="1"/><text x="${t.x + t.w / 2}" y="${t.y + 12.8}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="${PX}" font-weight="700" fill="#fff">${handle}</text>`)
  }
  const fullW = W + MARGIN * 2, svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${fullW}" height="${H + 4}"><g transform="translate(${MARGIN},2)">${draw.join('')}</g></svg>`)
  const long = sharp({ create: { width: fullW, height: H + 4, channels: 3, background: '#e4e4e7' } })
    .composite([{ input: small, raw: { width: W, height: H, channels: 3 }, left: MARGIN, top: 2 }, { input: svg, left: 0, top: 0 }])
  if (cols === 1) return { buf: await long.png().toBuffer(), scale }
  const strip = await rawImage(long)
  const comp = []
  for (let c = 0; c < cols; c++) {
    const top = c * colH, h = Math.min(colH, H - top) + (c === cols - 1 ? 4 : 2)
    if (h > 0) comp.push({ ...rowsOf(strip, top, Math.min(h, H + 4 - top)), left: c * fullW, top: 0 })
  }
  return { buf: await sharp({ create: { width: fullW * cols, height: colH + 4, channels: 3, background: '#e4e4e7' } }).composite(comp).png().toBuffer(), scale }
}

/** Share of edge pixels inside a rectangle, from a summed table. The margin counts as empty. */
async function busyMap(buf, W, H) {
  const g = await sharp(buf, { raw: { width: W, height: H, channels: 3 } }).greyscale().raw().toBuffer(), sum = new Uint32Array((W + 1) * (H + 1))
  for (let y = 0; y < H; y++) { let row = 0; for (let x = 0; x < W; x++) { const i = y * W + x, e = (x ? Math.abs(g[i] - g[i - 1]) : 0) > 14 || (y ? Math.abs(g[i] - g[i - W]) : 0) > 14 ? 1 : 0; row += e; sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row } }
  return r => { const x0 = Math.max(0, Math.min(W, r.x - 1)), x1 = Math.max(0, Math.min(W, r.x + r.w + 1)), y0 = Math.max(0, Math.min(H, r.y - 1)), y1 = Math.max(0, Math.min(H, r.y + r.h + 1)), at = (x, y) => sum[Math.round(y) * (W + 1) + Math.round(x)]; return (at(x1, y1) - at(x0, y1) - at(x1, y0) + at(x0, y0)) / ((r.w + 2) * (r.h + 2)) }
}
