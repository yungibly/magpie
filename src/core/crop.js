import sharp from 'sharp'

const SIDES = ['top', 'right', 'bottom', 'left']
/**
 * Where a drawing meets the edges of the window it is seen through. `see` is the visible part of the picture, as shares {x, y, w, h} of its size.
 * Gives {covers, sides: {top: [[from, to], …], …}} in shares of that side, or {fills: true} when there is no plain ground to stand out from.
 */
export async function cropOf(png, see = { x: 0, y: 0, w: 1, h: 1 }) {
  const { data: d, info } = await sharp(png).flatten({ background: '#fff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true }), W = info.width
  const x0 = Math.max(0, Math.round(see.x * W)), y0 = Math.max(0, Math.round(see.y * info.height)), x1 = Math.min(W, Math.round((see.x + see.w) * W)), y1 = Math.min(info.height, Math.round((see.y + see.h) * info.height)), w = x1 - x0, h = y1 - y0
  if (w < 24 || h < 24) return null
  const bins = new Map(); for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { const i = (y * W + x) * 3, k = (d[i] >> 3 << 10) | (d[i + 1] >> 3 << 5) | (d[i + 2] >> 3), b = bins.get(k) || bins.set(k, [0, 0, 0, 0]).get(k); b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2] }
  const n = [...bins.values()].reduce((a, b) => a + b[0], 0), top = [...bins.values()].sort((a, b) => b[0] - a[0])[0]; if (top[0] / n < 0.1) return { fills: true, covers: 1, sides: {} }
  const g = [1, 2, 3].map(k => top[k] / top[0]), art = (x, y) => { const i = (y * W + x) * 3; return Math.max(Math.abs(d[i] - g[0]), Math.abs(d[i + 1] - g[1]), Math.abs(d[i + 2] - g[2])) > 16 }
  let on = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) if (art(x, y)) on++
  // Two lines just inside the edge have to agree: one row can be a border or a rounding error.
  const line = { top: i => [[x0 + i, y0 + 1], [x0 + i, y0 + 4]], bottom: i => [[x0 + i, y1 - 2], [x0 + i, y1 - 5]], left: i => [[x0 + 1, y0 + i], [x0 + 4, y0 + i]], right: i => [[x1 - 2, y0 + i], [x1 - 5, y0 + i]] }, sides = {}
  for (const s of SIDES) {
    const len = /top|bottom/.test(s) ? w : h, gap = Math.max(4, len * 0.02), runs = []; for (let i = 0; i < len; i++) if (line[s](i).every(p => art(...p))) { const r = runs.at(-1); if (r && i - r[1] <= gap) r[1] = i; else runs.push([i, i]) }
    const kept = runs.filter(r => r[1] - r[0] >= Math.max(6, len * 0.015)).map(r => [+(r[0] / len).toFixed(3), +((r[1] + 1) / len).toFixed(3)]); if (kept.length) sides[s] = kept
  }
  return { covers: +(on / n).toFixed(3), sides }
}

const and = l => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`
export function cropText(c) {
  if (!c) return null; if (c.fills) return 'Crop: it fills its frame, so no edge of it shows.'
  const cut = SIDES.filter(s => c.sides[s]), free = SIDES.filter(s => !c.sides[s]); if (c.covers < 0.002) return null
  if (!cut.length) return 'Crop: it stands free, with its whole outline inside the frame.'
  const part = s => { const r = c.sides[s], a = Math.round(r[0][0] * 100), b = Math.round(r.at(-1)[1] * 100); return a <= 1 && b >= 99 && r.length === 1 ? `the ${s} (all of it)` : `the ${s} (${r.length > 1 ? `${r.length} places, ` : ''}${a}-${b}% ${/top|bottom/.test(s) ? 'across' : 'down'})` }
  return `Crop: the frame cuts it off at ${and(cut.map(part))}, so it seems to go on outside.${free.length ? ` It stays clear of ${and(free.map(s => `the ${s}`))}.` : ''}`
}
