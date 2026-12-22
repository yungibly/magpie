// A score is an average, and a line, a dot or a hairline is next to nothing in an average. Here each such mark is looked for on its own:
// what the original shows and the other picture has nothing like, in its place or anywhere the thing around it has moved to.
const CLEAR = 14, FOUND = 0.4, REACH = 2

const inRect = (x, y, r, pad = 0) => x >= r[0] - pad && x <= r[0] + r[2] + pad && y >= r[1] - pad && y <= r[1] + r[3] + pad
const off = (A, i, B, j) => Math.max(Math.abs(A.data[i] - B.data[j]), Math.abs(A.data[i + 1] - B.data[j + 1]), Math.abs(A.data[i + 2] - B.data[j + 2]))

/** The marks of A that B lacks: groups of pixels for which there is nothing alike in B within REACH, [{x, y, w, h, px: [[x, y]…], sum}]. skip(x, y) leaves places out. */
function marks(A, B, skip) {
  const W = Math.min(A.W, B.W), H = A.H, lost = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * A.W + x) * 3; if (y < B.H && off(A, i, B, (y * B.W + x) * 3) <= CLEAR || skip(x, y)) continue; let least = 255
    for (let v = Math.max(0, y - REACH); v <= Math.min(B.H - 1, y + REACH) && least > CLEAR; v++) for (let u = Math.max(0, x - REACH); u <= Math.min(B.W - 1, x + REACH); u++) { const d = off(A, i, B, (v * B.W + u) * 3); if (d < least) least = d }
    if (least > CLEAR) lost[y * W + x] = least
  }
  const out = [], GAP = 4 // dashes and dots in a row are one line
  for (let s = 0; s < lost.length; s++) { if (!lost[s]) continue
    const px = [], stack = [s]; let x0 = W, y0 = H, x1 = 0, y1 = 0, sum = 0; sum += lost[s]; lost[s] = 0
    while (stack.length) { const c = stack.pop(), x = c % W, y = (c / W) | 0; px.push([x, y]); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
      for (let v = Math.max(0, y - GAP); v <= Math.min(H - 1, y + GAP); v++) for (let u = Math.max(0, x - GAP); u <= Math.min(W - 1, x + GAP); u++) { const k = v * W + u; if (lost[k]) { sum += lost[k]; lost[k] = 0; stack.push(k) } } }
    if (px.length >= 8 && sum >= 400) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, px, sum })
  }
  return out.sort((a, b) => b.sum - a.sum)
}

/** The mark and the ground right around it, as offsets into A. */
function patch(A, m) {
  const R = 4, w = m.w + 2 * R, h = m.h + 2 * R, near = new Uint8Array(w * h); for (const [x, y] of m.px) for (let v = 0; v <= 2 * R; v++) for (let u = 0; u <= 2 * R; u++) near[(y - m.y + v) * w + x - m.x + u] = 1
  const pts = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (near[y * w + x]) { const X = m.x - R + x, Y = m.y - R + y; if (X >= 0 && Y >= 0 && X < A.W && Y < A.H) pts.push([X, Y]) }
  if (pts.length > 6000) { const k = Math.ceil(pts.length / 6000); return pts.filter((_, i) => i % k === 0) } return pts
}
/** How much of the detail of A at these points B shows at a distance of [dx, dy], and how much of its colour: 1 all of it, 0 nothing. Lighter, darker or tinted ground does not matter. */
function found(A, B, pts, dx, dy) {
  const s = new Float64Array(24); let n = 0 // for red, green, blue and what of them is not grey: the sums of a, b, aa, ab
  for (const [x, y] of pts) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= B.W || Y >= B.H) continue; n++
    const i = (y * A.W + x) * 3, j = (Y * B.W + X) * 3, ga = (A.data[i] + A.data[i + 1] + A.data[i + 2]) / 3, gb = (B.data[j] + B.data[j + 1] + B.data[j + 2]) / 3
    for (let c = 0; c < 6; c++) { const a = A.data[i + c % 3] - (c > 2 ? ga : 0), b = B.data[j + c % 3] - (c > 2 ? gb : 0), k = c * 4; s[k] += a; s[k + 1] += b; s[k + 2] += a * a; s[k + 3] += a * b } }
  if (n < pts.length / 2) return [0, 0]
  // With no detail to look for it is a surface in another tone, which is for others to say.
  return [[0, 4], [3, 16]].map(([c, least]) => { let aa = 0, ab = 0; for (let k = c * 4; k < c * 4 + 12; k += 4) { aa += s[k + 2] - s[k] * s[k] / n; ab += s[k + 3] - s[k] * s[k + 1] / n } return aa / 3 / n < least ? 1 : ab / aa })
}
/** The mark in pieces of at most this many px, so that what is found right beside a lost line does not speak for it. Only for thin marks: a filled one is a surface in another tone. */
const PIECE = 20, thin = m => m.px.length <= Math.max(m.w, m.h) * 8, pieces = m => { if (!thin(m)) return []; const by = new Map(); for (const p of m.px) { const k = `${((p[0] - m.x) / PIECE) | 0},${((p[1] - m.y) / PIECE) | 0}`; (by.get(k) ?? by.set(k, []).get(k)).push(p) } return [...by.values()].filter(l => l.length >= 5).map(around).filter(thin) }
const around = px => { let x0 = 1e9, y0 = 1e9, x1 = 0, y1 = 0; for (const [x, y] of px) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y } return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, px } }

const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
/** What a mark looks like, in words. */
function shape(A, m, pts) {
  const n = [0, 0, 0], g = [0, 0, 0]; for (const [x, y] of pts) for (let c = 0; c < 3; c++) g[c] += A.data[(y * A.W + x) * 3 + c] / pts.length
  const far = ([x, y]) => Math.max(...g.map((v, c) => Math.abs(v - A.data[(y * A.W + x) * 3 + c]))), top = [...m.px].sort((p, q) => far(q) - far(p)).slice(0, Math.max(3, m.px.length >> 2)); for (const [x, y] of top) for (let c = 0; c < 3; c++) n[c] += A.data[(y * A.W + x) * 3 + c] / top.length
  const long = Math.max(m.w, m.h); return { colour: hex(n), kind: long >= 12 && m.px.length <= long * 3.2 ? 'thin line' : long <= 24 ? 'small mark' : m.px.length < m.w * m.h * 0.15 ? 'thin drawing' : 'shape' }
}

/** The original's drawing, box or picture that a mark is part of: the smallest one that holds most of it. */
function owner(m, items) {
  const shared = (a, n, b, k) => Math.max(0, Math.min(a + n + 8, b + k) - Math.max(a - 8, b)), holds = ({ r: [x, y, w, h] }) => shared(x, w, m.x, m.w) * shared(y, h, m.y, m.h) > m.w * m.h * 0.6
  return items.filter(i => i.k !== 'text' && holds(i)).sort((a, b) => a.r[2] * a.r[3] - b.r[2] * b.r[3])[0] || null
}

/**
 * What of A is gone in B: {lost: [{x, y, w, h, colour, kind, of, moving}], apart}, the clearest first. of: the item of the original it is part of.
 * items: the original's facts; pairs: [original, other] of what was recognised, whose moves are followed; areas: what moves by itself or is drawn by script.
 * same: both were held at the same moment, as a draft is. Otherwise an area that shows much else, or the mark in another place, is at
 * another moment, which proves nothing: apart is the number of areas left out for that.
 */
export function lost(A, B, { items, pairs, areas = [], same = false }) {
  const words = new Uint8Array(A.W * A.H); for (const { k, r } of items) if (k === 'text') for (let y = Math.max(0, Math.floor(r[1])); y < Math.min(A.H, r[1] + r[3]); y++) words.fill(1, y * A.W + Math.max(0, Math.floor(r[0])), y * A.W + Math.max(0, Math.min(A.W, Math.ceil(r[0] + r[2]))))
  const moves = pairs.map(([a, b]) => ({ r: a.r, d: [Math.round(b.r[0] - a.r[0]), Math.round(b.r[1] - a.r[1])] })), mid = m => [m.x + m.w / 2, m.y + m.h / 2]; let out = []
  for (const m of marks(A, B, (x, y) => words[y * A.W + x]).slice(0, 80)) {
    const [cx, cy] = mid(m), away = r => Math.hypot(Math.max(r[0] - cx, 0, cx - r[0] - r[2]), Math.max(r[1] - cy, 0, cy - r[1] - r[3]))
    // It may have moved along with what it is in, or with its neighbours. That is a matter of place, which others report.
    const near = moves.map(n => [away(n.r), n.r[2] * n.r[3], n.d.join()]).sort((p, q) => p[0] - q[0] || p[1] - q[1]).slice(0, 6), tries = [...new Set(['0,0', ...near.map(n => n[2])])].map(t => t.split(',').map(Number))
    const seen = q => { const pts = patch(A, q); let detail = 0, both = 0; for (const [dx, dy] of tries) for (let v = -REACH; v <= REACH && both < FOUND; v++) for (let u = -REACH; u <= REACH && both < FOUND; u++) { const [d, c] = found(A, B, pts, dx + u, dy + v); detail = Math.max(detail, d); both = Math.max(both, Math.min(d, c)) } return { detail, both } }
    const whole = seen(m), part = whole.both < FOUND ? [m] : pieces(m).filter(q => seen(q).both < FOUND), px = part.flatMap(q => q.px); if (px.length < 8) continue
    const q = part[0] === m ? m : around(px), pale = part[0] === m ? whole.detail >= FOUND : part.every(p => seen(p).detail >= FOUND)
    out.push({ x: q.x, y: q.y, w: q.w, h: q.h, n: px.length, sum: Math.round(m.sum * px.length / m.px.length), pale, ...shape(A, q, patch(A, q)), of: owner(q, items), moving: areas.some(r => inRect(cx, cy, r)) })
  }
  let apart = 0
  if (!same) for (const r of areas) {
    const here = out.filter(m => inRect(...mid(m), r)); if (!here.length) continue
    let detail = 0; for (let y = Math.max(0, Math.floor(r[1])); y < Math.min(A.H - 1, r[1] + r[3]); y++) for (let x = Math.max(0, Math.floor(r[0])); x < Math.min(A.W - 1, r[0] + r[2]); x++) { const i = (y * A.W + x) * 3; if (off(A, i, A, i + 3) > CLEAR || off(A, i, A, i + A.W * 3) > CLEAR) detail++ }
    const other = marks(B, A, (x, y) => !inRect(x, y, r)).map(m => ({ n: m.px.length, ...shape(B, m, patch(B, m)) })), rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
    const elsewhere = m => other.some(o => o.n > m.n * 0.5 && o.n < m.n * 2 && rgb(o.colour).every((v, c) => Math.abs(v - rgb(m.colour)[c]) < 40))
    const gone = here.reduce((s, m) => s + m.n, 0) > detail * 0.15 ? here : here.filter(elsewhere); if (gone.length) { apart++; out = out.filter(m => !gone.includes(m)) }
  }
  return { lost: out, apart }
}

/** Findings for one width, one for each thing of the original that lost something. beside(item): the words next to it, if any. */
export function sayLost(list, beside) {
  const by = new Map(); for (const m of list) { const k = m.of ? m.of.cls || m.of.tag : ''; (by.get(k) ?? by.set(k, []).get(k)).push(m) }
  return [...by].map(([k, l]) => { const m = l[0], o = m.of, next = beside({ r: [m.x, m.y, m.w, m.h] })
    return { key: `lost|${k}`, looks: true, weight: 60 + Math.min(300, Math.sqrt(l.reduce((s, m) => s + m.sum, 0))), o: o || { k: 'box', tag: 'section', cls: '', r: [m.x, m.y, m.w, m.h] }, prop: 'its size, overflow, stroke or fill, what covers it, or it was left out',
      what: `a ${m.kind} ${m.pale ? 'has lost its colour' : 'is gone'}: ${m.colour}, ${m.w}x${m.h} at ${m.x},${m.y}${next ? `, by "${next}"` : ''}${l.length > 1 ? `, and ${l.length - 1} more` : ''}${m.moving ? ' (in a part that moves by itself)' : ''}` } })
}
/** One line on what moves and was left out, because it is at another moment than in the shot. widths: from review(). */
export const elsewhen = widths => { const l = widths.filter(w => w.elsewhen).map(w => w.width); return l.length ? [`what moves by itself is at another moment than in the shot at ${l.join(', ')}, so small things missing in there would not be noticed`] : [] }
