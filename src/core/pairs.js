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
const join = (p, q) => { const x = Math.min(p.x, q.x), y = Math.min(p.y, q.y); return { x, y, w: Math.max(p.x + p.w, q.x + q.w) - x, h: Math.max(p.y + p.h, q.y + q.h) - y } }
/**
 * What the things a decision moves are in line with in one version and not in the other: the nearest neighbour for every
 * edge or middle they share. How things line up cannot be judged from a picture that leaves out what they line up with.
 * `moved` and `things` are indexes into rects, `things` being all that one can see; `texts` as in frame(). Those in `turned`
 * have their text set another way inside a box that stays.
 */
export function inLine(a, b, { moved, things, parents, texts = new Map(), turned = new Set() }) {
  const at = (s, i) => { const [x, y, w, h] = s.rects.slice(i * 4, i * 4 + 4); if (!w || !h) return null; const t = texts.get(i)?.box; if (!t) return [x, y, w, h]
    const top = Math.max(y, t[1] + y - a.rects[i * 4 + 1]); return [t[0] + x - a.rects[i * 4], top, t[2], Math.max(1, Math.min(y + h, t[1] + y - a.rects[i * 4 + 1] + t[3]) - top)] } // its letters rather than a box stretched around them, and no higher than their lines, which letters can reach past
  const under = (i, k) => { for (let p = i; p >= 0; p = parents[p]) if (p === k) return true; return false }, out = new Set()
  for (const [here, there] of [[a, b], [b, a]]) for (const i of moved) { const p = at(here, i), q = at(there, i); if (!p || !q) continue
    for (const axis of [0, 1]) { const o = 1 - axis, reach = axis ? a.width : 240, turn = !axis && turned.has(i); if (turn && here === b) continue // the same height is seen right across a row, the same left edge only close by
      for (const f of [0, 0.5, 1]) { const edge = r => r[axis] + r[axis + 2] * f; let best = null
        if (Math.abs(edge(p) - edge(q)) <= 6 && !turn) continue
        for (const k of things) { const m = at(here, k), n = at(there, k); if (!m || !n || Math.abs(edge(p) - edge(m)) > 2 || Math.abs(edge(q) - edge(n)) <= 6 && !turn) continue
          const far = Math.max(p[o] - m[o] - m[o + 2], m[o] - p[o] - p[o + 2]); if (far >= 0 && far <= reach && far < (best?.far ?? 1e9) && !under(i, k) && !under(k, i)) best = { k, far } }
        if (best) out.add(best.k) } } }
  return [...out]
}
/**
 * Picks matching windows in the shots with (a) and without (b) a decision, and how far they may shrink: {a, b, scale}.
 * A change to the text is shown where it is strongest, large enough to see its details; a change to the layout is shown whole.
 * `targets` are indexes into rects; `texts` gives {size, box} for those that are text, since a heading's box is often far wider than its words, and `room`, the box of the button it is in, `within`, the boxes around it that cut things off, and `tiny` for what is too small to read.
 * `about` lists what the decision is a statement about. All of it is in the picture, whatever changed: one item lit among
 * four says nothing when the lit one is outside the frame. `third` is another version, {shot, m}, to go beside the two; the
 * result then has a window `c` for it.
 */
export function frame(a, b, m, { hold, whole = false, targets = [], texts = new Map(), about = [], third }) {
  const layout = whole || !!hold, tall = Math.max(a.height, b.height, third?.shot.height || 0), all = { x: 0, y: 0, w: a.width, h: tall }
  const A = extent(m.grid, m.cw, layout ? 0.06 : 0.12), Z = extent(m.gridB, m.cwB, 0.06) || A, sum = summed(m.grid, m.cw), middle = r => r.y + r.h / 2
  const list = targets.filter(i => a.rects[i * 4 + 2] && b.rects[i * 4 + 2]).map(i => { const [x, y, w, h] = texts.get(i)?.box || a.rects.slice(i * 4, i * 4 + 4), more = Math.max(0, b.rects[i * 4 + 3] - a.rects[i * 4 + 3], third ? third.shot.rects[i * 4 + 3] - a.rects[i * 4 + 3] : 0); return { i, x, y, w, h: h + more, s: sum(x, y, w, h) } }) // tall enough for the version with more lines
  const main = list.reduce((p, r) => (r.s > (p?.s ?? 0) * 1.01 ? r : p), null), text = texts.get(main?.i)?.size
  const inside = r => { const x = Math.max(0, r.x), y = Math.max(0, r.y); return { x, y, w: Math.min(a.width, r.x + r.w) - x, h: Math.min(tall, r.y + r.h) - y } }, there = (s, i) => { const [x, y, w, h] = s.rects.slice(i * 4, i * 4 + 4); return w && h ? inside({ x, y, w, h }) : null }
  const must = about.flatMap(i => [texts.has(i) ? inside(Object.fromEntries(['x', 'y', 'w', 'h'].map((k, n) => [k, texts.get(i).box[n]]))) : there(a, i), hold && there(b, i)]).filter(r => r && r.w > 0 && r.h > 0).reduce((p, r) => (p ? join(p, r) : r), null)
  const least = whole ? 0.5 : layout ? 0.42 : must ? 0.5 : text ? scale(text) : Math.min(1, Math.max(0.42, HALF / ((main?.w || 1e4) + PAD * 2))) // a box without text is shown as large as fits
  const room = (w, h) => ({ w: w / least - PAD * 2, h: h / least - PAD * 2 }), within = (r, q) => r && r.w <= q.w && r.h <= q.h, half = room(HALF, 200), wide = room(WIDE, 340)
  const max = layout ? { w: a.width, h: 1400 } : must ? { w: a.width, h: Math.max(700, must.h) } : within(main, half) || !within(main, wide) ? half : wide, fits = r => within(r, max) // half a sheet's width if the text fits in it, the full width if not
  let box = whole || hold === 'none' ? all : hold === 'gaps' && list.length ? list.flatMap(r => [r, there(b, r.i)]).filter(Boolean).reduce(join) : layout ? join(A || Z || all, Z || A || all) : A || main || all
  if (must) box = join(box, must)
  const other = third && extent(third.m.gridB, third.m.cwB, layout ? 0.06 : 0.12); if (other && (layout || fits(join(box, other)))) box = join(box, other)
  if (layout && box !== all) { // the heading over it, and its full width when most of that is there: enough to recognise the section by
    for (const { size, box: [x, y, w, h] } of texts.values()) if (size >= 20 && y + h <= box.y + 4 && box.y - y - h < 160 && x < box.x + box.w && x + w > box.x) box = join(box, { x, y, w, h })
    if (box.w > a.width * 0.6) box = { ...box, x: 0, w: a.width }
  }
  if (!fits(box)) box = layout ? { ...box, h: max.h } : densest(sum, a.width, a.height, Math.min(box.w, max.w), Math.min(box.h, max.h), list) // too tall: from the top, where one starts to read
  if (!layout && main && fits(join(box, main))) box = join(box, main)
  const w = Math.min(a.width, Math.max(340, box.w + PAD * 2)), h = Math.min(tall, Math.max(110, box.h + PAD * 2))
  const at = { x: Math.round(Math.max(0, Math.min(a.width - w, box.x + box.w / 2 - w / 2))), y: Math.round(Math.max(0, Math.min(tall - h, middle(box) - h / 2))), w: Math.round(w), h: Math.round(h) }
  const far = Math.min(a.width, Math.max(at.w, FULL / 2 / least))
  const lines = [...texts.values()].map(t => t.room || t.box), later = layout ? [b, third?.shot].filter(Boolean).flatMap(s => [...texts.keys()].map(i => { const [, y, , h] = s.rects.slice(i * 4, i * 4 + 4); const pad = texts.get(i).room ? Math.max(12, texts.get(i).box[1] - texts.get(i).room[1]) : 12; return [0, y - pad, 0, h && h + pad * 2] }).filter(r => r[3])) : [] // in the other versions only up and down matters
  for (const [x, y, w, h] of [...lines, ...later, ...lines, ...later]) { // take in a whole line rather than slice through it, across or along
    const low = at.y + at.h; if (h < 90 && y < at.y && y + h > at.y + 2 && at.y - y < 40) { at.h += at.y - y + 6; at.y = Math.max(0, y - 6) } else if (h < 90 && y < low - 2 && y + h > low && y + h - low < 40) at.h = Math.min(tall - at.y, y + h + 6 - at.y)
    if (!w || y + h < at.y || y > at.y + at.h || x + w < at.x || x > at.x + at.w || w > far) continue
    const l = Math.max(0, Math.min(at.x, x - 8)), r = Math.min(a.width, Math.max(at.x + at.w, x + w + 8)); if (r - l > at.w && r - l <= far) { at.x = Math.floor(l); at.w = Math.ceil(r - l) }
  }
  for (const [, y, w, h] of layout ? [] : lines) { // or leave out what only just shows
    const up = y + h - at.y, down = at.y + at.h - y; if (!w || h < 1) continue
    if (y < at.y && up > 0 && up < PAD - 2 && at.y + up + 2 <= box.y) { at.y += up + 2; at.h -= up + 2 } else if (y + h > at.y + at.h && down > 0 && down < PAD - 2 && at.y + at.h - down - 2 >= box.y + box.h) at.h -= down + 2
  }
  for (const k of ['x', 'y', 'w', 'h']) at[k] = Math.round(at[k])
  const near = layout || must ? null : list.reduce((p, r) => (!p || Math.abs(middle(r) - middle(at)) < Math.abs(middle(p) - middle(at)) ? r : p), null) // follow the target if something above it pushed it along
  const shots = [a, b, ...(third ? [third.shot] : [])], pushed = s => (near ? s.rects[near.i * 4 + 1] - a.rects[near.i * 4 + 1] : 0), stay = (s, w) => w.y, along = (s, w) => Math.max(0, Math.min(w.y + pushed(s), Math.max(w.y, s.height - w.h)))
  if (!layout) { // letters that reach further in the other version may not be cut there when they are whole here
    const mine = [A, extent(m.gridB, m.cwB, 0.12), third && extent(third.m.gridB, third.m.cwB, 0.12)].filter(Boolean), l = Math.max(0, Math.min(at.x, ...mine.map(r => r.x))), e = Math.min(a.width, Math.max(at.x + at.w, ...mine.map(r => r.x + r.w)))
    if (A && A.x >= at.x && A.x + A.w <= at.x + at.w && e - l > at.w) Object.assign(at, { x: l, w: e - l })
  }
  // The same place in all of them, so that nothing seems to move that stays. Only when that would take a much taller picture does the window go along with what was pushed.
  const core = Math.max(box.y + box.h, layout ? 0 : Math.min(at.y + at.h, Z ? Z.y + Z.h : 0)), go = from => { const w = { ...at }, odd = alike(w, { shots, from, texts, core, tall: Math.min(tall, Math.max(at.h, 1400)) }), p = odd && !from.moves ? at : w; return { odd, h: p.h, views: shots.map(s => ({ ...p, y: from(s, p) })) } }
  along.moves = true; let best = go(stay); if (shots.some(pushed) && (best.odd || best.h > at.h + Math.max(80, at.h * 0.35))) { const other = go(along); if (!best.odd || other.odd < best.odd) best = other }
  const [first, second, last] = best.views; return { a: first, b: second, ...(third && { c: last }), scale: Math.min(least, FULL / 2 / at.w) }
}
/**
 * Makes the window `at` show the same lines in every version. One that is whole in one half and cut or missing in the other
 * would be judged for that. A line below what has changed (`core`) is left out of all of them, anything else is taken in.
 * Answers with the number of lines it could not do that for.
 */
function alike(at, { shots, from, texts, core, tall }) {
  const [a] = shots, spot = (s, i) => { const [x, y, w, h] = texts.get(i).box, t = i * 4, k = a.rects[t + 3] ? s.rects[t + 3] / a.rects[t + 3] : 0; if (!k || !s.rects[t + 2]) return null
    const top = y + s.rects[t + 1] - a.rects[t + 1], end = top + h * k, hid = (texts.get(i).within || []).some(q => Math.min(end, s.rects[q * 4 + 1] + s.rects[q * 4 + 3]) - Math.max(top, s.rects[q * 4 + 1]) < (end - top) / 2); return hid ? null : { x: x + s.rects[t] - a.rects[t], w, top, end } } // what a box hides cannot be shown by any window
  const list = [...texts.keys()].filter(i => !texts.get(i).tiny).map(i => shots.map(s => spot(s, i))).filter(t => t.every(Boolean) && t[0].x < at.x + at.w && t[0].x + t[0].w > at.x); let odd = []
  for (let turn = 0; turn < 12; turn++) {
    const ys = shots.map(s => from(s, at)); odd = list.map(t => t.map((r, k) => ({ top: r.top - ys[k], end: r.end - ys[k] }))).filter(t => { const part = t.map(r => Math.max(0, Math.min(at.h, r.end) - Math.max(0, r.top)) / Math.max(1, r.end - r.top)); return Math.max(...part) - Math.min(...part) > 0.2 }); if (!odd.length) return 0
    const top = t => Math.min(...t.map(r => r.top)), end = t => Math.max(...t.map(r => r.end)), low = Math.min(...odd.map(top).filter(y => y - 6 >= Math.max(90, core - at.y))); if (low < 1e9) { at.h = Math.floor(low - 6); continue }
    const up = Math.min(at.y, Math.max(0, ...odd.map(t => 6 - top(t)))), down = Math.min(tall - at.h - up, Math.max(0, ...odd.map(t => end(t) + 6 - at.h))); if (up < 1 && down < 1) break
    at.y = Math.floor(at.y - up); at.h = Math.min(tall, Math.ceil(at.h + up + Math.max(0, down)))
  }
  return odd.length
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
 * With `order`, pairs may come in any order. They are laid out in plain rows, their labels (a function of the position)
 * number them as one reads, and `order` in the result says which pair got which place.
 */
export async function pairSheet(pairs, { maxHeight = 2400, order } = {}) {
  if (order) return inRows(pairs, maxHeight)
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
async function inRows(pairs, maxHeight) {
  const left = []; for (const [i, p] of pairs.entries()) left.push({ i, p, c: await cell({ ...p, label: ' ' }) })
  const slots = []; let y = GAP
  while (left.length) {
    const first = left[0], mates = first.c.room > WIDE ? [] : left.slice(1).filter(q => q.c.room <= WIDE).sort((a, b) => Math.abs(a.c.h - first.c.h) - Math.abs(b.c.h - first.c.h)).slice(0, 1), row = [first, ...mates], h = Math.max(...row.map(q => q.c.h))
    if (slots.length && y + h > maxHeight) break
    row.forEach((q, k) => { slots.push({ ...q, x: GAP + k * (WIDE + 8), y }); left.splice(left.indexOf(q), 1) }); y += h + GAP
  }
  const layers = slots.flatMap(({ p, c, x, y }, n) => c.parts.map((q, k) => ({ input: k ? q.input : strip(p.label(n), c.room, BAR), left: x + q.x, top: y + q.y })))
  return { buf: await sharp({ create: { width: MAX, height: y, channels: 3, background: '#d4d4d8' } }).composite(layers).png().toBuffer(), width: MAX, height: y, count: slots.length, order: slots.map(s => s.i) }
}
