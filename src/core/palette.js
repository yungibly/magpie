// Colours by area, from pixels: what a section or a picture is made of, where its weight sits, and what its edges cut off.
import { pixels } from './image.js'
import { hex, lab } from './seen.js'

export const VIVID = 0.1 // OKLab chroma. Slate, forest green and pastels stay below it, brand blues and warning reds well above.
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), split = k => [k >> 16, (k >> 8) & 255, k & 255], int = h => parseInt(h.slice(1, 7), 16)
export const vividness = o => Math.hypot(o[1], o[2])

// Match a stable sort by area, including insertion order at the cut-off.
// A photograph can have hundreds of thousands of colours, mostly singletons.
function frequent(flat, limit = 4000) {
  const byArea = (a, b) => b[1] - a[1]
  if (flat.size <= limit) return [...flat].sort(byArea)
  const histogram = new Map()
  for (const n of flat.values()) histogram.set(n, (histogram.get(n) || 0) + 1)
  let remaining = limit, cutoff
  for (const n of [...histogram.keys()].sort((a, b) => b - a)) {
    if (histogram.get(n) >= remaining) { cutoff = n; break }
    remaining -= histogram.get(n)
  }
  const kept = []
  for (const [k, n] of flat) {
    if (n < cutoff || n === cutoff && !remaining) continue
    if (n === cutoff) remaining--
    kept.push([k, n])
    if (kept.length === limit) break
  }
  return kept.sort(byArea)
}

/**
 * The colours in a count of pixels {0xrrggbb: n}, largest first: [{hex, o, n, own}]. What the eye takes as one colour is merged,
 * except that colours in `own`, which are known to belong to different surfaces, keep to themselves however near they are.
 */
export function group(flat, own = [], total = [...flat.values()].reduce((a, n) => a + n, 0)) {
  const near = (k, s) => { const [a, b, c] = split(k), [d, e, f] = split(s); return Math.abs(a - d) <= 1 && Math.abs(b - e) <= 1 && Math.abs(c - f) <= 1 }, count = s => { let n = 0; const [r, g, b] = split(s); for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) for (let z = -1; z < 2; z++) { const c = [r + x, g + y, b + z]; if (c.every(v => v >= 0 && v < 256)) n += flat.get((c[0] << 16) | (c[1] << 8) | c[2]) || 0 } return n }
  const seeds = []; for (const s of [...new Set(own.filter(h => /^#[\da-f]{6}$/.test(h)).map(int))].map(s => [s, count(s)]).filter(x => x[1] >= total * 0.003).sort((a, b) => b[1] - a[1])) if (!seeds.some(o => near(o[0], s[0]))) seeds.push(s)
  const out = seeds.slice(0, 24).map(([k]) => ({ k, o: lab(split(k)), n: 0, own: true })), base = out.length
  for (const [k, n] of frequent(flat)) {
    let g = null; for (let i = 0; i < base && !g; i++) if (near(out[i].k, k)) g = out[i]
    const o = lab(split(k))
    if (!g) {
      let best = 0.025
      for (const x of out) {
        // A single channel can already rule out this cluster. Keep the
        // original distance test and tie order for all nearby colours.
        if (Math.abs(x.o[0] - o[0]) >= best || Math.abs(x.o[1] - o[1]) >= best || Math.abs(x.o[2] - o[2]) >= best) continue
        const d = gap(x.o, o)
        if (d < best && (!x.own || d < 0.008)) { best = d; g = x }
      }
    }
    if (g) g.n += n; else if (out.length < 80) out.push({ k, o, n })
  }
  return out.filter(g => g.n).sort((a, b) => b.n - a.n).map(({ k, ...g }) => ({ hex: hex(split(k)), ...g }))
}

async function read(buf, box) {
  const { input: data, raw: { width, height, channels } } = await pixels(buf)
  const left = box ? Math.max(0, Math.round(box.x)) : 0, top = box ? Math.max(0, Math.round(box.y)) : 0
  const w = box ? Math.min(width - left, Math.round(box.w)) : width
  const h = box ? Math.min(height - top, Math.round(box.h)) : height
  return { w, h, at(x, y) {
    const i = ((top + y) * width + left + x) * channels
    return (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
  } }
}

/**
 * Colour by area over one or more pictures: {areas: [{hex, share, vivid, flat, own}], vivid, hues, thirds}.
 *   flat    how much of the colour lies in even areas, 0 to 1; letters and thin lines have little
 *   thirds  for a single picture, left to right: [{filled, vivid}], what is not ground and what is vivid
 */
export async function areas(shots, own = []) {
  const flat = new Map(), even = new Map(), hues = new Map(); let total = 0, vivid = 0, single
  for (const s of shots) {
    const p = await read(s), step = Math.max(1, Math.round(Math.sqrt(p.w * p.h / 400000)))
    if (shots.length === 1) single = { p, step }
    for (let y = 0; y < p.h; y += step) for (let x = 0; x < p.w; x += step) { const k = p.at(x, y); flat.set(k, (flat.get(k) || 0) + 1); total++; if (p.at(x < 6 ? x + 6 : x - 6, y) === k && p.at(x, y < 6 ? Math.min(p.h - 1, y + 6) : y - 6) === k) even.set(k, (even.get(k) || 0) + 1) }
  }
  const surfaces = []
  for (const [k, n] of flat) {
    const o = lab(split(k))
    if (n > total * 0.0002) surfaces.push({ o, n, even: even.get(k) || 0 })
    if (vividness(o) > VIVID) {
      vivid += n
      const h = (Math.atan2(o[2], o[1]) * 180 / Math.PI + 360) % 360, name = HUES.find(([d]) => h < d)[1]
      hues.set(name, (hues.get(name) || 0) + n)
    }
  }
  const l = group(flat, own, total), share = n => n / total, evenOf = g => {
    let n = 0, e = 0
    for (const s of surfaces) if (gap(s.o, g.o) < 0.008) { n += s.n; e += s.even }
    return n ? e / n : 0
  }
  let thirds = null; if (single) {
    const { p, step } = single, T = [0, 1, 2].map(() => ({ n: 0, filled: 0, vivid: 0 })), kind = new Map(), G = l.filter(g => g.hex === l[0].hex || (g.own && gap(g.o, l[0].o) < 0.03))
    for (let y = 0; y < p.h; y += step) for (let x = 0; x < p.w; x += step) { const k = p.at(x, y), t = T[Math.min(2, Math.floor(x / p.w * 3))]; let v = kind.get(k); if (v === undefined) { const o = lab(split(k)); kind.set(k, v = G.some(g => gap(g.o, o) < 0.03) ? 0 : vividness(o) > VIVID ? 2 : 1) } t.n++; if (v) t.filled++; if (v === 2) t.vivid++ }
    thirds = T.map(t => ({ filled: t.filled / t.n, vivid: t.vivid / t.n }))
  }
  return { areas: l.filter(g => share(g.n) >= 0.004).slice(0, 8).map(g => ({ hex: g.hex, share: share(g.n), vivid: vividness(g.o) > VIVID, flat: evenOf(g), own: !!g.own, light: g.o[0], off: gap(g.o, l[0].o) })), vivid: share(vivid), hues: [...hues].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([hue, n]) => ({ hue, share: share(n) })), thirds }
}
const HUES = [[20, 'red'], [50, 'orange'], [80, 'amber'], [112, 'yellow'], [135, 'lime'], [165, 'green'], [200, 'teal'], [240, 'cyan'], [275, 'blue'], [300, 'violet'], [330, 'purple'], [355, 'pink'], [361, 'red']]

/**
 * What a picture, canvas or mock-up is made of: {ground, colours: [{hex, share}], filled, weight, cut: ['right'…]} or null.
 * `box` {x, y, w, h} is cut out of the photograph. Shares are of what stands on the ground; `weight` is where that sits.
 */
export async function composition(shot, box) {
  const p = await read(shot, box), { w, h } = p
  if (w < 24 || h < 24) return null
  const step = Math.max(1, Math.round(Math.sqrt(w * h / 60000))), flat = new Map(), rim = new Map()
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) { const k = p.at(x, y); flat.set(k, (flat.get(k) || 0) + 1) }
  const edge = { top: [], right: [], bottom: [], left: [] }, side = (l, x, y, dx, dy) => l.push([1, 7, 13].map(d => p.at(x + dx * d, y + dy * d))) // a little inwards too, so that a hairline along the edge is not a cut
  for (let x = 0; x < w; x += 2) { side(edge.top, x, 0, 0, 1); side(edge.bottom, x, h - 1, 0, -1) } for (let y = 0; y < h; y += 2) { side(edge.left, 0, y, 1, 0); side(edge.right, w - 1, y, -1, 0) }
  let all = 0
  for (const line of Object.values(edge)) for (const [k] of line) { rim.set(k, (rim.get(k) || 0) + 1); all++ }
  const round = group(rim, [], all)[0], ground = round && round.n > all * 0.35 ? round : null
  const isGround = k => ground && gap(lab(split(k)), ground.o) < 0.03
  // With no ground, every sample counts. Otherwise remove ground colours
  // from the histogram in place while computing the centre of the ink.
  const total = Math.ceil(w / step) * Math.ceil(h / step)
  let n = total, sx = 0, sy = 0
  if (ground) {
    for (const k of flat.keys()) if (isGround(k)) flat.delete(k)
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      if (!flat.has(p.at(x, y))) { n--; continue }
      sx += x / w; sy += y / h
    }
  }
  const filled = n / total; if (filled < 0.005) return { ground: ground?.hex, colours: [], filled, weight: '', cut: [] }
  const colours = group(flat, [], n).filter(g => g.n / n >= 0.05).slice(0, 4).map(g => ({ hex: g.hex, share: g.n / n }))
  const dx = sx / n - 0.5, dy = sy / n - 0.5, full = filled > 0.92 || !ground, weight = full ? '' : [dy < -0.07 ? 'upper' : dy > 0.07 ? 'lower' : '', dx < -0.07 ? 'left' : dx > 0.07 ? 'right' : ''].filter(Boolean).join(' ') || 'centre'
  const cut = full ? [] : Object.entries(edge).filter(([, l]) => l.filter(q => !q.some(isGround)).length > l.length * 0.2).map(e => e[0]); return { ground: ground?.hex, colours, filled, weight, cut: cut.length > 2 || ['top bottom', 'right left'].includes(cut.join(' ')) ? [] : cut }
}
