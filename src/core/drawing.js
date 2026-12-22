// Knowing a picture again after it was recoloured, scaled, re-exported, flipped, or moved between inline code and a file.
// Vector shapes are compared by their outline, pictures by where their edges are. Shapes nobody can own never count.

const N = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?', S = '[\\s,]*'
const NUM = new RegExp(N, 'gi'), ARC = new RegExp([N, N, N, '[01]', '[01]', N, N].map(x => `(${x})`).join(S), 'gi')
const curve = (p, steps) => { // points on a Bézier of any degree, the first left out
  const out = []; for (let i = 1; i <= steps; i++) { const t = i / steps; let q = p; while (q.length > 1) q = q.slice(1).map((b, k) => [q[k][0] + (b[0] - q[k][0]) * t, q[k][1] + (b[1] - q[k][1]) * t]); out.push(q[0]) } return out
}
function arc([x1, y1], rx, ry, turn, large, sweep, [x2, y2]) {
  rx = Math.abs(rx); ry = Math.abs(ry); if (!rx || !ry || (x1 === x2 && y1 === y2)) return [[x2, y2]]
  const f = turn * Math.PI / 180, c = Math.cos(f), s = Math.sin(f), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, u = c * dx + s * dy, v = c * dy - s * dx
  const grow = Math.sqrt(Math.max(1, (u / rx) ** 2 + (v / ry) ** 2)); rx *= grow; ry *= grow
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * v * v - ry * ry * u * u) / (rx * rx * v * v + ry * ry * u * u))), a = k * rx * v / ry, b = -k * ry * u / rx
  const from = Math.atan2((v - b) / ry, (u - a) / rx); let by = Math.atan2((-v - b) / ry, (-u - a) / rx) - from; if (sweep && by < 0) by += 2 * Math.PI; if (!sweep && by > 0) by -= 2 * Math.PI
  return Array.from({ length: 10 }, (_, i) => { const t = from + by * (i + 1) / 10, p = rx * Math.cos(t) + a, q = ry * Math.sin(t) + b; return [c * p - s * q + (x1 + x2) / 2, s * p + c * q + (y1 + y2) / 2] })
}
/** Path data as strokes of points, with the number of segments it is drawn with. */
function trace(d) {
  const strokes = []; let at = [0, 0], start = at, hook = null, last = '', n = 0, line = null
  const to = pts => { if (!line) strokes.push(line = [at]); line.push(...pts); at = pts.at(-1); n++ }
  for (const [, op, args] of d.matchAll(/([mlhvcsqtaz])([^mlhvcsqtaz]*)/gi)) {
    const o = op.toUpperCase(), rel = op !== o, off = p => rel ? [p[0] + at[0], p[1] + at[1]] : p
    if (o === 'Z') { if (line && Math.hypot(at[0] - start[0], at[1] - start[1]) > 1e-6) to([start]); at = start; line = null; last = o; continue }
    if (o === 'A') { for (const m of args.matchAll(ARC)) { const v = m.slice(1).map(Number); to(arc(at, v[0], v[1], v[2], v[3], v[4], off([v[5], v[6]]))) } last = o; continue }
    const v = (args.match(NUM) || []).map(Number), size = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2 }[o]
    for (let i = 0; i + size <= v.length; i += size) {
      const pair = k => off([v[i + k], v[i + k + 1]]), mirror = same => same.includes(last) && hook ? [2 * at[0] - hook[0], 2 * at[1] - hook[1]] : at
      if (o === 'M' && i === 0) { at = start = pair(0); line = null }
      else if (o === 'M' || o === 'L') to([pair(0)])
      else if (o === 'H') to([[rel ? at[0] + v[i] : v[i], at[1]]]); else if (o === 'V') to([[at[0], rel ? at[1] + v[i] : v[i]]])
      else if (o === 'C') { const p = [at, pair(0), pair(2), pair(4)]; hook = p[2]; to(curve(p, 10)) }
      else if (o === 'S') { const p = [at, mirror('CS'), pair(0), pair(2)]; hook = p[2]; to(curve(p, 10)) }
      else if (o === 'Q') { const p = [at, pair(0), pair(2)]; hook = p[1]; to(curve(p, 8)) }
      else { const p = [at, mirror('QT'), pair(0)]; hook = p[1]; to(curve(p, 8)) }
      last = o
    }
  }
  return { strokes, n }
}
const POINTS = 40, UNIT = 1000
/**
 * What a path looks like, whatever its size and place: points at even steps along it, in thousandths of its longer side.
 * Returns {p, n, weight} or null. weight is how much finding it twice would prove, 0..1: nothing for boxes, discs, ticks and
 * arrows, everything for an outline of about a dozen segments.
 */
export function shape(d) {
  const { strokes, n } = trace(d); if (!strokes.length) return null
  const all = strokes.flat(), xs = all.map(p => p[0]), ys = all.map(p => p[1]), x0 = xs.reduce((a, b) => Math.min(a, b)), x1 = xs.reduce((a, b) => Math.max(a, b)), y0 = ys.reduce((a, b) => Math.min(a, b)), y1 = ys.reduce((a, b) => Math.max(a, b)), side = Math.max(x1 - x0, y1 - y0)
  if (!(side > 0) || !isFinite(side)) return null
  let long = 0; for (const s of strokes) for (let i = 1; i < s.length; i++) long += Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1])
  const p = [], put = (x, y) => p.push(Math.round((x - (x0 + x1) / 2) / side * UNIT), Math.round((y - (y0 + y1) / 2) / side * UNIT)), step = long / POINTS; let next = step / 2, gone = 0
  for (const s of strokes) for (let i = 1; i < s.length; i++) { const [a, b] = [s[i - 1], s[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); while (l && next <= gone + l && p.length < POINTS * 2) { const t = (next - gone) / l; put(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); next += step } gone += l }
  while (p.length < POINTS * 2) put(...strokes.at(-1).at(-1))
  const straight = !/[csqta]/i.test(d), thin = Math.min(x1 - x0, y1 - y0) / side < 0.02, plain = thin || (straight && n <= 12) || (n <= 16 && turned(p))
  return { p, n, weight: plain ? 0 : Math.round(Math.max(0.1, Math.min(1, (n - 3) / 9)) * 100) / 100 }
}
/** Does the outline fall on itself when turned upside down? Discs, pills, boxes, tiles, plus signs and diamonds do. */
function turned(p) {
  for (let i = 0; i < p.length; i += 2) {
    const x = -p[i], y = -p[i + 1]; let best = Infinity
    for (let j = 0; j < p.length; j += 2) { const k = (j + 2) % p.length, ax = p[j], ay = p[j + 1], bx = p[k] - ax, by = p[k + 1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * bx + (y - ay) * by) / (bx * bx + by * by || 1))); best = Math.min(best, Math.hypot(ax + bx * t - x, ay + by * t - y)) }
    if (best > 25) return false
  }
  return true
}
export function sameShape(a, b) {
  let sum = 0; for (let i = 0; i < a.p.length; i++) { const d = Math.abs(a.p[i] - b.p[i]); if (d > 45) return false; sum += d }
  return sum / a.p.length < 9
}
const unpack = u => { try { const i = u.indexOf(','); return /;base64/.test(u.slice(0, i)) ? Buffer.from(u.slice(i + 1), 'base64').toString() : decodeURIComponent(u.slice(i + 1)) } catch { return '' } }
/** Every outline drawn in a piece of HTML, CSS or SVG text, including SVG packed into data URLs. */
export function shapesIn(text) {
  const out = [...text.matchAll(/data:image\/svg\+xml[^"')]*/g)].flatMap(m => shapesIn(unpack(m[0])))
  for (const [, tag, name, , a, b] of text.matchAll(/<(path|polygon|polyline)\b[^>]*?\s(d|points)\s*=\s*("([^"]*)"|'([^']*)')/gi)) { const v = a ?? b, s = shape(name === 'd' ? v : `M${v}${tag === 'polygon' ? 'Z' : ''}`); if (s) out.push(s) }
  return out
}

// ---------- pictures, by their edges

const GRID = 16
const decode = memo(e => { // lightly blurred, zero mean, unit length: a dot product is then a correlation
  const v = [...e].map(c => parseInt(c, 16)), b = v.map((_, i) => { let s = 0, n = 0; for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) { const X = i % GRID + x, Y = (i / GRID | 0) + y; if (X >= 0 && X < GRID && Y >= 0 && Y < GRID) { const w = x || y ? 1 : 2; s += v[Y * GRID + X] * w; n += w } } return s / n })
  const mean = b.reduce((s, x) => s + x, 0) / b.length, c = b.map(x => x - mean), l = Math.hypot(...c) || 1; return c.map(x => x / l)
})
function memo(f) { const m = new Map(); return k => { if (!m.has(k)) { if (m.size > 2000) m.clear(); m.set(k, f(k)) } return m.get(k) } }
const dot = (x, y, at = i => i) => x.reduce((s, v, i) => s + v * y[at(i)], 0), sideways = i => i - i % GRID + GRID - 1 - i % GRID, upended = i => (GRID - 1 - (i / GRID | 0)) * GRID + i % GRID
/** 1 when the edges fall in the same places. Colours do not enter; a mirrored copy counts as the same. */
export const edgeLikeness = (a, b) => { const x = decode(a), y = decode(b); return Math.max(dot(x, y), dot(x, y, sideways)) }
/** Frames, rings and blank cards look the same whoever made them. */
export const plainEdges = e => { const x = decode(e); return dot(x, x, sideways) > 0.93 && dot(x, x, upended) > 0.9 }

/**
 * Runs in a blank page. list: [{src (data URL), w, h}]. For each picture, or null if it cannot be shown:
 *   edges  256 hex digits, how much edge each cell of a 16 by 16 grid holds after empty margins are trimmed; null if too plain
 *   flat   [[hex, share of the area]] when a few flat colours make the picture; empty for photographs
 */
export const READ_PICTURES = list => Promise.all(list.map(async ({ src, w, h }) => { try {
  const im = new Image(); im.src = src; await im.decode()
  const nw = im.naturalWidth || w, nh = im.naturalHeight || h, k = 192 / Math.max(nw, nh), W = Math.max(8, Math.round(nw * k)), H = Math.max(8, Math.round(nh * k)), cv = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = cv.getContext('2d', { willReadFrequently: true })
  g.drawImage(im, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data, n = W * H, tally = new Map(); let solid = 0
  for (let i = 0; i < n * 4; i += 4) if (d[i + 3] > 240) { solid++; const key = d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3, t = tally.get(key) || [0, 0, 0, 0]; t[0]++; t[1] += d[i]; t[2] += d[i + 1]; t[3] += d[i + 2]; tally.set(key, t) }
  const top = [...tally.values()].sort((a, b) => b[0] - a[0]).slice(0, 12), flat = solid && top.reduce((s, t) => s + t[0], 0) / solid > 0.6 ? top.filter(t => t[0] / n > 0.004).map(t => ['#' + [1, 2, 3].map(i => Math.round(t[i] / t[0]).toString(16).padStart(2, '0')).join(''), Math.round(t[0] / n * 1000) / 1000]) : []
  const read = ground => {
    const v = new Uint8Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) v[i * 3 + c] = d[i * 4 + c] * d[i * 4 + 3] / 255 + ground * (1 - d[i * 4 + 3] / 255)
    const far = (i, j) => Math.max(Math.abs(v[i * 3] - v[j * 3]), Math.abs(v[i * 3 + 1] - v[j * 3 + 1]), Math.abs(v[i * 3 + 2] - v[j * 3 + 2])), rim = [0, W - 1, n - W, n - 1], back = rim.sort((a, b) => rim.filter(r => far(r, b) < 12).length - rim.filter(r => far(r, a) < 12).length)[0]
    let x0 = W, y0 = H, x1 = -1, y1 = -1; for (let i = 0; i < n; i++) if (far(i, back) > 24) { const x = i % W, y = i / W | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1; if (bw < 12 || bh < 12) return null
    const cell = new Float32Array(256), size = new Float32Array(256)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * W + x, e = Math.max(x < W - 1 ? far(i, i + 1) : 0, y < H - 1 ? far(i, i + W) : 0), c = Math.min(15, (y - y0) * 16 / bh | 0) * 16 + Math.min(15, (x - x0) * 16 / bw | 0); cell[c] += Math.min(1, e / 48); size[c]++ }
    const m = cell.map((c, i) => size[i] ? c / size[i] : 0), peak = Math.max(...m); if (peak < 0.08 || m.filter(c => c > peak * 0.1).length < 24) return null
    return { edges: [...m].map(c => Math.round(c / peak * 15).toString(16)).join(''), ratio: Math.round(bw / bh * 100) / 100 }
  }
  return { edges: null, ...(read(255) || read(0)), flat }
} catch { return null } }))
