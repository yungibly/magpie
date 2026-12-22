// Crops the same place out of two renders and lays pairs out so that the difference is easy to see.
import sharp from 'sharp'
import { MAX, labelSvg } from './image.js'

const PAD = 20, GAP = 12, FULL = MAX - GAP * 2, WIDE = FULL / 2 - 4, HALF = WIDE / 2 - 2

/** Cuts a box out of a shot; what falls outside is filled with the section's own background. */
export async function cut(shot, { x, y, w, h }, blank = [255, 255, 255]) {
  const l = Math.max(0, x), t = Math.max(0, y), r = Math.min(shot.width, x + w), b = Math.min(shot.height, y + h), background = { r: blank[0], g: blank[1], b: blank[2] }
  if (r <= l || b <= t) return sharp({ create: { width: w, height: h, channels: 3, background } }).png().toBuffer()
  return sharp(shot.px, { raw: { width: shot.width, height: shot.height, channels: 3 } }).extract({ left: l, top: t, width: r - l, height: b - t }).extend({ left: l - x, top: t - y, right: x + w - r, bottom: y + h - b, background }).png().toBuffer()
}

/** Where the change is, as a box over 16px cells. `keep` drops cells fainter than that share of the strongest. */
function extent(grid, cw, keep) {
  const top = Math.max(...grid); let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; if (!(top > 0)) return null
  for (let i = 0; i < grid.length; i++) if (grid[i] > top * keep) { const x = i % cw, y = (i / cw) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
  return { x: x0 * 16, y: y0 * 16, w: (x1 - x0 + 1) * 16, h: (y1 - y0 + 1) * 16 }
}
/** sum(x, y, w, h) of a cell grid, in pixels. */
function summed(grid, cw) {
  const ch = grid.length / cw, S = new Float64Array((cw + 1) * (ch + 1)), X = v => Math.max(0, Math.min(cw, Math.round(v / 16))), Y = v => Math.max(0, Math.min(ch, Math.round(v / 16)))
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) S[(y + 1) * (cw + 1) + x + 1] = grid[y * cw + x] + S[y * (cw + 1) + x + 1] + S[(y + 1) * (cw + 1) + x] - S[y * (cw + 1) + x]
  return (x, y, w, h) => { const l = X(x), r = X(x + w), t = Y(y), b = Y(y + h); return S[b * (cw + 1) + r] - S[t * (cw + 1) + r] - S[b * (cw + 1) + l] + S[t * (cw + 1) + l] }
}
/** The w by h window with the most change. It starts where one of `rects` starts if that costs little, so words are not cut in half. */
function densest(sum, W, H, w, h, rects) {
  const best = (xs, ys, min) => { let hit = null; for (const y of ys) for (const x of xs) { const s = sum(x, y, w, h); if (s > (hit?.s ?? min)) hit = { x, y, w, h, s } } return hit }
  const steps = end => Array.from({ length: Math.max(1, Math.ceil(Math.max(0, end) / 16) + 1) }, (_, i) => Math.min(i * 16, Math.max(0, end))), xs = steps(W - w), ys = steps(H - h), any = best(xs, ys, -1), keep = any.s * 0.7
  const lefts = w > W - 48 ? [0] : rects.map(r => r.x).filter(x => x + w <= W + 1), tops = rects.map(r => r.y).filter(y => y + h <= H + 1)
  return best(lefts, tops, keep) || best(lefts, ys, keep) || any
}

/** The smallest scale at which lettering of this size still shows its weight and spacing. */
const scale = text => Math.min(1, Math.max(text > 64 ? 0.28 : 0.42, 15 / text))
/**
 * Picks matching windows in the shots with (a) and without (b) a decision, and how far they may shrink: {a, b, scale}.
 * A change to the text is shown where it is strongest, large enough to see its details; a change to the layout is shown whole.
 * `targets` are indexes into rects; `texts` gives {size, box} for those that are text, since a heading's box is often far wider than its words.
 */
export function frame(a, b, m, { hold, whole = false, targets = [], texts = new Map() }) {
  const layout = whole || !!hold, tall = Math.max(a.height, b.height), all = { x: 0, y: 0, w: a.width, h: tall }
  const A = extent(m.grid, m.cw, layout ? 0.06 : 0.12), Z = extent(m.gridB, m.cwB, 0.06) || A, sum = summed(m.grid, m.cw)
  const join = (p, q) => { const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y); return { x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y } }, middle = r => r.y + r.h / 2
  const list = targets.filter(i => a.rects[i * 4 + 2] && b.rects[i * 4 + 2]).map(i => { const [x, y, w, h] = texts.get(i)?.box || a.rects.slice(i * 4, i * 4 + 4), more = Math.max(0, b.rects[i * 4 + 3] - a.rects[i * 4 + 3]); return { i, x, y, w, h: h + more, s: sum(x, y, w, h) } }) // tall enough for the version with more lines
  const main = list.reduce((p, r) => (r.s > (p?.s ?? 0) * 1.01 ? r : p), null), text = texts.get(main?.i)?.size
  const least = whole ? 0.5 : layout ? 0.42 : text ? scale(text) : Math.min(1, Math.max(0.42, HALF / ((main?.w || 1e4) + PAD * 2))) // a box without text is shown as large as fits
  const room = (w, h) => ({ w: w / least - PAD * 2, h: h / least - PAD * 2 }), within = (r, q) => r && r.w <= q.w && r.h <= q.h, half = room(HALF, 200), wide = room(WIDE, 340)
  const max = layout ? { w: a.width, h: 1000 } : within(main, half) || !within(main, wide) ? half : wide, fits = r => within(r, max) // half a sheet's width if the text fits in it, the full width if not
  let box = whole || hold === 'none' ? all : layout ? join(A || Z || all, Z || A || all) : A || main || all
  if (!fits(box)) box = densest(sum, a.width, a.height, Math.min(box.w, max.w), Math.min(box.h, max.h), list)
  if (!layout && main && fits(join(box, main))) box = join(box, main)
  const w = Math.min(a.width, Math.max(340, box.w + PAD * 2)), h = Math.min(tall, Math.max(110, box.h + PAD * 2))
  const at = { x: Math.round(Math.max(0, Math.min(a.width - w, box.x + box.w / 2 - w / 2))), y: Math.round(Math.max(0, Math.min(tall - h, middle(box) - h / 2))), w: Math.round(w), h: Math.round(h) }
  for (const { box: [, y, , h] } of texts.values()) { // take in a whole line rather than slice through it
    const low = at.y + at.h; if (h < 90 && y < at.y && y + h > at.y + 2 && at.y - y < 40) { at.h += at.y - y + 6; at.y = Math.max(0, y - 6) } else if (h < 90 && y < low - 2 && y + h > low && y + h - low < 40) at.h = Math.min(tall - at.y, y + h + 6 - at.y)
  }
  const near = layout ? null : list.reduce((p, r) => (!p || Math.abs(middle(r) - middle(at)) < Math.abs(middle(p) - middle(at)) ? r : p), null) // follow the target if something above it pushed it along
  return { a: at, b: { ...at, y: at.y + (near ? b.rects[near.i * 4 + 1] - a.rects[near.i * 4 + 1] : 0) }, scale: least }
}

const BAR = 24, TAG = 16
const strip = (text, width, height, o = {}) => labelSvg(text, width, { height, ...o })
/** Picks how to lay a set of pictures out: whichever arrangement stays readable in the least room. */
async function cell({ pics, label, tags, need = 0.6 }) {
  const size = await Promise.all(pics.map(p => sharp(p).metadata())), w = Math.max(...size.map(s => s.width)), h = Math.max(...size.map(s => s.height)), n = pics.length, gap = 4, options = []
  for (const room of [WIDE, FULL]) for (const row of [true, false]) { const k = Math.min(1, (row ? (room - gap * (n - 1)) / n : room) / w, 760 / h); options.push({ room, row, k, cost: room * (row ? h * k : n * (h * k + TAG)) }) }
  const { room, row, k } = options.filter(o => o.k >= need).sort((a, b) => a.cost - b.cost)[0] || options.sort((a, b) => b.k - a.k || a.cost - b.cost)[0]
  const W = Math.floor(w * k), H = Math.round(h * k), top = label ? BAR : 0, parts = label ? [{ input: strip(label, room, BAR), x: 0, y: 0 }] : []
  for (const [i, p] of pics.entries()) {
    const x = row ? i * (W + gap) : 0, y = top + (row ? 0 : i * (TAG + H + gap)), input = await sharp(p).resize({ width: Math.max(1, Math.floor(size[i].width * k)), height: Math.max(1, Math.round(size[i].height * k)), fit: 'fill' }).png().toBuffer()
    parts.push({ input: strip(tags[i], W, TAG, { px: 11, bg: tags[0].length < 2 ? '#3f3f46' : i === 0 ? '#1f4f46' : i === n - 1 ? '#7c5a10' : '#3730a3' }), x, y }, { input, x, y: y + TAG })
  }
  return { parts, room, h: top + (row ? TAG + H : n * (TAG + H + gap) - gap) }
}
/**
 * pairs: [{pics:[a, b], label, tags:[a, b], need}] where `need` is the smallest scale at which the pair is still readable.
 * Two to a row where they stay readable, otherwise full width. Returns {buf, width, height, count}: only as many as fit in maxHeight.
 */
export async function pairSheet(pairs, { maxHeight = 2400 } = {}) {
  const slots = [], ys = [GAP, GAP], holes = []; let count = 0
  for (const p of pairs) {
    const c = await cell(p), full = c.room > WIDE, hole = full ? -1 : holes.findIndex(q => q.h >= c.h) // a pair that needs the full width can leave half a row open
    if (hole >= 0) { const q = holes[hole]; slots.push({ c, x: GAP + q.col * (WIDE + 8), y: q.y }); q.y += c.h + GAP; q.h -= c.h + GAP; count++; continue }
    const col = full || ys[0] <= ys[1] ? 0 : 1, y = full ? Math.max(...ys) : ys[col]
    if (count && y + c.h > maxHeight) break
    if (full && ys[0] !== ys[1]) { const low = ys[0] < ys[1] ? 0 : 1; holes.push({ col: low, y: ys[low], h: y - GAP - ys[low] }) }
    slots.push({ c, x: GAP + col * (WIDE + 8), y }); ys[col] = y + c.h + GAP; if (full) ys[1] = ys[0]; count++
  }
  const height = Math.max(...ys), layers = slots.flatMap(({ c, x, y }) => c.parts.map(p => ({ input: p.input, left: x + p.x, top: y + p.y })))
  return { buf: await sharp({ create: { width: MAX, height, channels: 3, background: '#d4d4d8' } }).composite(layers).png().toBuffer(), width: MAX, height, count }
}
