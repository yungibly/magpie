// Easing curves: reading them as authored, naming the well-known ones, and recovering
// them from sampled values when a script did the moving.
import { round } from './util.js'

export function bezier(x1, y1, x2, y2) {
  const c = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t
  return x => {
    if (x <= 0) return 0; if (x >= 1) return 1
    let lo = 0, hi = 1, t = x
    for (let i = 0; i < 26; i++) { const v = c(x1, x2, t); if (Math.abs(v - x) < 1e-6) break; if (v < x) lo = t; else hi = t; t = (lo + hi) / 2 }
    return c(y1, y2, t)
  }
}
const clamp01 = x => Math.min(1, Math.max(0, x))
const inFrom = out => t => 1 - out(1 - t)
const ioFrom = out => t => t < 0.5 ? (1 - out(1 - 2 * t)) / 2 : (1 + out(2 * t - 1)) / 2
const OUT = {
  sine: t => Math.sin(t * Math.PI / 2), quad: t => 1 - (1 - t) ** 2, cubic: t => 1 - (1 - t) ** 3, quart: t => 1 - (1 - t) ** 4, quint: t => 1 - (1 - t) ** 5,
  expo: t => t >= 1 ? 1 : 1 - 2 ** (-10 * t), circ: t => Math.sqrt(1 - (t - 1) ** 2),
  back: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
}
const GSAP = { sine: 'sine', quad: 'power1', cubic: 'power2', quart: 'power3', quint: 'power4', expo: 'expo', circ: 'circ', back: 'back' }
/** The closest cubic-bezier for each named curve, so it can be rebuilt in CSS. */
const CSS = {
  'sine-in': [0.12, 0, 0.39, 0], 'sine-out': [0.61, 1, 0.88, 1], 'sine-in-out': [0.37, 0, 0.63, 1], 'quad-in': [0.11, 0, 0.5, 0], 'quad-out': [0.5, 1, 0.89, 1], 'quad-in-out': [0.45, 0, 0.55, 1],
  'cubic-in': [0.32, 0, 0.67, 0], 'cubic-out': [0.33, 1, 0.68, 1], 'cubic-in-out': [0.65, 0, 0.35, 1], 'quart-in': [0.5, 0, 0.75, 0], 'quart-out': [0.25, 1, 0.5, 1], 'quart-in-out': [0.76, 0, 0.24, 1],
  'quint-in': [0.64, 0, 0.78, 0], 'quint-out': [0.22, 1, 0.36, 1], 'quint-in-out': [0.83, 0, 0.17, 1], 'expo-in': [0.7, 0, 0.84, 0], 'expo-out': [0.16, 1, 0.3, 1], 'expo-in-out': [0.87, 0, 0.13, 1],
  'circ-in': [0.55, 0, 1, 0.45], 'circ-out': [0, 0.55, 0.45, 1], 'circ-in-out': [0.85, 0, 0.15, 1], 'back-in': [0.36, 0, 0.66, -0.56], 'back-out': [0.34, 1.56, 0.64, 1], 'back-in-out': [0.68, -0.6, 0.32, 1.6],
}
const KEYWORD = { linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1] }
/** Curves people pass around by value. */
const FAMOUS = [
  ...Object.entries(KEYWORD).map(([n, b]) => [b, n]), ...Object.entries(CSS).map(([n, b]) => [b, n]),
  [[0.4, 0, 0.2, 1], 'Material standard'], [[0, 0, 0.2, 1], 'Material decelerate'], [[0.4, 0, 1, 1], 'Material accelerate'], [[0.2, 0, 0, 1], 'Material 3 emphasized'],
  [[0.32, 0.72, 0, 1], 'iOS sheet'], [[0.165, 0.84, 0.44, 1], 'quart-out'], [[0.215, 0.61, 0.355, 1], 'cubic-out'], [[0.25, 0.46, 0.45, 0.94], 'quad-out'], [[0.19, 1, 0.22, 1], 'expo-out'], [[0.23, 1, 0.32, 1], 'quint-out'], [[0.77, 0, 0.175, 1], 'quart-in-out'], [[0.645, 0.045, 0.355, 1], 'cubic-in-out'], [[0.86, 0, 0.07, 1], 'quint-in-out'], [[1, 0, 0, 1], 'expo-in-out, hard'],
]
const num = n => String(round(n, 3)).replace(/^(-?)0\./, '$1.')
export const bezierText = b => `cubic-bezier(${b.map(num).join(', ')})`

/** Name of a cubic-bezier close to a well-known curve, or null. */
export function bezierName(b) {
  let best = null
  for (const [k, name] of FAMOUS) { const d = Math.max(...k.map((v, i) => Math.abs(v - b[i]))); if (d < 0.035 && (!best || d < best.d)) best = { d, name } }
  return best && (best.d < 0.006 ? best.name : `close to ${best.name}`)
}
function parseLinear(s) {
  const pts = s.slice(s.indexOf('(') + 1, s.lastIndexOf(')')).split(',').flatMap(p => {
    const v = p.trim().split(/\s+/), y = +v.find(x => !x.endsWith('%')), at = v.filter(x => x.endsWith('%')).map(x => parseFloat(x) / 100)
    return at.length ? at.map(x => ({ x, y })) : [{ x: null, y }]
  })
  if (!pts.length) return null
  pts[0].x ??= 0; pts.at(-1).x ??= 1
  for (let i = 1; i < pts.length; i++) if (pts[i].x === null) { let j = i; while (pts[j].x === null) j++; const a = pts[i - 1].x, n = j - i + 1; for (let k = i; k < j; k++) pts[k].x = a + (pts[j].x - a) * (k - i + 1) / n }
  return pts
}
/** Turns a CSS easing into {fn, name, css}. `duration` (ms) lets a linear() be read back as the spring that made it. */
export function readEasing(css, duration) {
  css = String(css || 'linear').trim()
  if (KEYWORD[css]) return { css, name: css, fn: css === 'linear' ? clamp01 : bezier(...KEYWORD[css]) }
  let m
  if ((m = css.match(/^cubic-bezier\(([^)]+)\)$/))) {
    const b = m[1].split(',').map(Number), name = bezierName(b)
    return { css: bezierText(b), name: name ? (KEYWORD[name] ? name : `${bezierText(b)} (${name})`) : bezierText(b), fn: bezier(...b) }
  }
  if ((m = css.match(/^steps?\(?(\d*)/)) && css.startsWith('step')) { const n = +m[1] || 1, start = /start|jump-both/.test(css); return { css, name: css, fn: t => clamp01((Math.floor(t * n) + (start ? 1 : 0)) / n) } }
  if (css.startsWith('linear(')) {
    const p = parseLinear(css)
    const fn = t => { if (t <= p[0].x) return p[0].y; for (let i = 1; i < p.length; i++) if (t <= p[i].x) { const a = p[i - 1], b = p[i]; return b.x === a.x ? b.y : a.y + (b.y - a.y) * (t - a.x) / (b.x - a.x) } return p.at(-1).y }
    const D = duration || 1000, s = Array.from({ length: 81 }, (_, i) => ({ t: i / 80 * D, v: fn(i / 80) }))
    const f = fitCurve(s, { from: 0, to: 1, exactStart: true })
    return { css, fn, fit: f, name: f && f.error < 0.03 ? `${f.name}, written as linear() with ${p.length} points` : `linear() with ${p.length} points` }
  }
  return { css, name: css, fn: clamp01 }
}

/** Unit-mass spring step response from rest. */
export const spring = (stiffness, damping) => {
  const w = Math.sqrt(stiffness), z = damping / (2 * w)
  return s => {
    if (s <= 0) return 0
    if (z < 0.9999) { const wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * s) * (Math.cos(wd * s) + z * w / wd * Math.sin(wd * s)) }
    if (z < 1.0001) return 1 - Math.exp(-w * s) * (1 + w * s)
    const r = Math.sqrt(z * z - 1), a = -w * (z - r), b = -w * (z + r)
    return 1 - (b * Math.exp(a * s) - a * Math.exp(b * s)) / (b - a)
  }
}
function minimise(f, x0, step, iters = 220) {
  const n = x0.length; let S = [x0, ...x0.map((_, i) => x0.map((v, j) => j === i ? v + step[i] : v))].map(x => ({ x, y: f(x) }))
  for (let k = 0; k < iters; k++) {
    S.sort((a, b) => a.y - b.y); if (S[n].y - S[0].y < 1e-9) break
    const c = x0.map((_, i) => S.slice(0, n).reduce((a, p) => a + p.x[i], 0) / n), at = m => { const x = c.map((v, i) => v + m * (S[n].x[i] - v)); return { x, y: f(x) } }
    const r = at(-1)
    if (r.y < S[0].y) { const e = at(-2); S[n] = e.y < r.y ? e : r } else if (r.y < S[n - 1].y) S[n] = r
    else { const q = at(0.5); if (q.y < S[n].y) S[n] = q; else S = S.map((p, i) => i ? { x: p.x.map((v, j) => (v + S[0].x[j]) / 2), y: 0 } : p).map((p, i) => i ? { x: p.x, y: f(p.x) } : p) }
  }
  return S.sort((a, b) => a.y - b.y)[0]
}

const CURVES = [
  ...Object.entries(KEYWORD).map(([n, b]) => ({ name: n, css: n, fn: n === 'linear' ? clamp01 : bezier(...b) })),
  ...Object.entries(OUT).flatMap(([n, out]) => [['in', inFrom(out)], ['out', out], ['in-out', ioFrom(out)]].map(([k, fn]) => ({ name: `${GSAP[n]}.${k === 'in-out' ? 'inOut' : k}`, css: bezierText(CSS[`${n}-${k}`]), fn }))),
]
export const namedCurve = name => CURVES.find(c => c.name === name)?.fn
/**
 * Recovers start, duration and curve from samples [{t (ms), v}] running from `from` to `to`.
 * The still samples on both sides bound the start and the end, which is what makes the duration trustworthy.
 * Returns {name, css, duration, start, error, kind, gap, seen, sure}: `error` is the RMS miss as a share of the travel.
 * A few frames near the end fit almost anything perfectly, so `sure` asks how much of the way was actually `seen`.
 */
export function fitCurve(samples, options = {}) {
  const f = fit(samples, options); if (!f) return null
  const { from = samples[0].v, to = samples.at(-1).v } = options, p = samples.map(s => (s.v - from) / (to - from)), seen = p.filter(v => v > 0.03 && v < 0.97).length, hole = Math.max(...p.slice(1).map((v, i) => Math.abs(v - p[i])))
  // Through a handful of points goes nearly any curve, a free one always, so a small error proves nothing there.
  const few = seen < ({ bezier: 8, spring: 8 }[f.kind] || 6)
  return { ...f, seen, few, sure: f.kind !== 'unknown' && !few && hole < 0.65 && f.error < 0.03 }
}
function fit(samples, { from = samples[0].v, to = samples.at(-1).v, exactStart = false, perFrame = false } = {}) {
  const span = to - from; samples = samples.filter(s => Number.isFinite(s.v)); if (!Number.isFinite(span) || !span || samples.length < 4) return null
  const p = samples.map(s => ({ t: s.t, v: (s.v - from) / span }))
  // Values arrive rounded, so a flat tail looks finished before it is. `res` is the smallest step we could have seen.
  const digits = Math.min(6, Math.max(...samples.slice(0, 60).map(s => (String(round(s.v, 6)).split('.')[1] || '').length))), res = Math.max(1e-6, 0.5 * 10 ** -digits / Math.abs(span))
  const first = p.findIndex(s => Math.abs(s.v) > res); if (first < 0) return null
  let last = p.length - 1; while (last > 0 && Math.abs(p[last].v - 1) <= res) last--
  const a0 = p[Math.max(0, first - 1)].t, a1 = p[first].t, b0 = p[last].t, b1 = p[Math.min(p.length - 1, last + 1)].t, ended = last < p.length - 1
  if (last - first < 2) return { name: 'too few frames to tell', css: null, duration: round((b0 + b1) / 2 - (a0 + a1) / 2, 0), start: round((a0 + a1) / 2, 0), error: null, kind: 'unknown', gap: round(a1 - a0, 0) }
  const use = p.slice(Math.max(0, first - 1), Math.min(p.length, last + 3)), W = b1 - a0
  const err = fn => Math.sqrt(use.reduce((s, q) => s + (fn(q.t) - q.v) ** 2, 0) / use.length)
  const out = (x, lo, hi) => x < lo ? lo - x : x > hi ? x - hi : 0
  // A curve may not be moving visibly while the samples stand still, nor stand still while they move.
  const timed = (fn, [t0, t1]) => { const f = t => fn(clamp01((t - t0) / Math.max(1, t1 - t0))); return err(f) + (exactStart ? Math.abs(t0 - a0) / W : out(t0, -1e9, a1) / W + out(Math.abs(f(a0)), 0, res * 2)) + out(t1, b0, ended ? 1e9 : b1 + W * 0.3) / W + (ended ? out(Math.abs(1 - f(b1)), 0, res * 2) : 0) }
  // Every named curve on a coarse grid first, then only the promising ones are refined.
  const grid = CURVES.map(c => { let b = { y: Infinity, x: [a0, b0] }; for (const i of [0, 0.5, 1]) for (const j of [0, 0.5, 1]) { const x = [a0 + (a1 - a0) * i, b0 + (b1 - b0) * j], y = timed(c.fn, x); if (y < b.y) b = { x, y } } return { c, ...b } }).sort((a, b) => a.y - b.y)
  const named = grid.slice(0, 6).map(g => { const r = minimise(x => timed(g.c.fn, x), g.x, [Math.max(4, (a1 - a0) / 3), Math.max(8, W * 0.1)], 120); return { c: g.c, x: r.x, y: r.y } }).sort((a, b) => a.y - b.y)[0]
  const done = (kind, name, css, t0, t1, error, more = {}) => ({ kind, name, css, start: round(t0, 0), duration: round(t1 - t0, 0), error: round(error, 4), gap: round(Math.max(a1 - a0, b1 - b0), 0), ...more })
  const asNamed = () => done('curve', named.c.name, named.c.css, ...named.x, named.y)
  if (named.y < 0.002 && !(perFrame && named.c.name === 'expo.out')) return asNamed()

  const peak = Math.max(...use.map(s => s.v)), mid = use.find(s => s.v >= 0.5)?.t ?? (a0 + b0) / 2, w0 = 1700 / Math.max(20, mid - a0)
  const sp = [[w0, 0.5], [w0, 0.95], [w0 * 1.3, 0.7]].map(([w, z]) => minimise(([t0, lw, z]) => { const w = Math.exp(lw), f = spring(w * w, 2 * Math.max(0.02, z) * w); return err(t => f((t - t0) / 1000)) + out(t0, exactStart ? a0 : a0 - 4, exactStart ? a0 : a1) / W + out(z, 0.05, 3) }, [exactStart ? a0 : (a0 + a1) / 2, Math.log(w), z], [exactStart ? 1 : 4, 0.3, 0.15], 200)).sort((a, b) => a.y - b.y)[0]
  // x += (target - x) * k every frame: no duration, an exponential approach. Common in hand-written scripts.
  const ex = minimise(([t0, lt]) => err(t => t < t0 ? 0 : 1 - Math.exp(-(t - t0) / Math.exp(lt))) + out(t0, a0 - 4, a1) / W, [a0, Math.log(W / 7)], [4, 0.4], 120)
  if (ex.y < 0.004 && (ex.y < named.y || perFrame) && ex.y <= sp.y * 1.5 + 0.0003) { const tau = Math.exp(ex.x[1]), k = 1 - Math.exp(-1000 / 60 / tau); return done('lerp', `lerp ${round(k, 3)} per frame at 60fps (the same curve as expo.out over ${round(tau * 6.93, -1)}ms)`, CURVES.find(c => c.name === 'expo.out').css, ex.x[0], ex.x[0] + tau * 6.93, ex.y, { lerp: round(k, 3), tau: round(tau, 0) }) }
  if (named.y < 0.006 && named.y <= sp.y * 2) return asNamed()
  const low = Math.min(...use.map(s => s.v)) < -0.004 ? -2 : 0, high = peak > 1.004 ? 3 : 1
  const freeErr = x => { const B = [clamp01(x[2]), x[3], clamp01(x[4]), x[5]]; return timed(bezier(...B), x) + out(x[2], 0, 1) + out(x[4], 0, 1) + out(x[3], low, high) + out(x[5], low, high) }
  const free = [[0.25, 0.1, 0.25, 1], [0.16, 1, 0.3, 1], [0.6, 0, 0.3, 1]].map(b => {
    let r = { x: [...named.x, ...b] }; for (const k of [1, 0.4, 0.15]) r = minimise(freeErr, r.x, [6, W * 0.12, 0.15, 0.15, 0.15, 0.15].map(v => v * k), 260); return r
  }).sort((a, b) => a.y - b.y)[0]
  const w = Math.exp(sp.x[1]), k = w * w, d = 2 * sp.x[2] * w
  const asSpring = () => done('spring', `spring(stiffness ${round(k, k < 50 ? 1 : 0)}, damping ${round(d, 1)}, mass 1)`, springCss(k, d, b0 - sp.x[0]), sp.x[0], b0, sp.y, { stiffness: round(k, 1), damping: round(d, 1), bounce: round(Math.max(0, 1 - sp.x[2]), 2) })
  const best = Math.min(named.y, sp.y, free.y)
  if (best < 0.05 && named.y <= Math.max(0.011, best * 1.3)) return asNamed()
  // A spring has two free numbers against the bezier's four, so it wins ties. Overshoot that a named curve can't explain is the giveaway.
  if (best < 0.05 && sp.y <= Math.max(0.012, free.y * 1.25) || (peak > 1.01 && peak < 2 && sp.y < 0.03)) return asSpring()
  if (best > 0.05 || free.y > 0.05) return { ...done('unknown', 'no single curve fits (chained or interrupted)', null, ...free.x.slice(0, 2), free.y), closest: named.c.name }
  const B = free.x.slice(2).map((v, i) => i % 2 ? v : clamp01(v)), n = bezierName(B)
  return done('bezier', bezierText(B) + (n ? ` (${n})` : ''), bezierText(B), free.x[0], free.x[1], free.y)
}
/** A spring as a CSS linear() that runs for `ms`. */
export function springCss(k, d, ms, n = 16) {
  const f = spring(k, d); return `linear(${Array.from({ length: n + 1 }, (_, i) => i === n ? 1 : round(f(i / n * ms / 1000), 3)).join(', ')})`
}
