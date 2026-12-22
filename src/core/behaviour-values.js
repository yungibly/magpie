// Turns style values into short, comparable text: "matrix(1,0,0,1,0,24)" -> translateY 24px.
import { round } from './util.js'

const N = String.raw`-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?`
const numRe = new RegExp(N, 'g')
export const tidy = (n, d = 2) => { const r = round(n, Math.abs(n) >= 100 ? Math.min(d, 1) : d); return Object.is(r, -0) ? 0 : r }

/** rgb()/rgba() to hex, or rgb(r g b/.12) when translucent. */
export function colour(v) {
  return String(v).replace(/rgba?\(([^()]+)\)/g, (all, body) => {
    const p = body.split(/[\s,/]+/).filter(Boolean).map(x => x.endsWith('%') ? parseFloat(x) / 100 : +x); if (p.length < 3 || p.some(Number.isNaN)) return all
    if (p[3] === 0) return 'transparent'
    const h = '#' + p.slice(0, 3).map(x => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join(''), s = h.replace(/^#(.)\1(.)\2(.)\3$/, '#$1$2$3')
    return p[3] === undefined || p[3] >= 1 ? s : `rgb(${p.slice(0, 3).map(x => Math.round(x)).join(' ')}/${String(round(p[3], 2)).replace(/^0\./, '.')})`
  }).replace(/color\(srgb ([^()]+)\)/g, (all, body) => { const p = body.split(/[\s/]+/).map(Number); return p.slice(0, 3).some(Number.isNaN) ? all : colour(`rgb(${p.slice(0, 3).map(x => x * 255).join(' ')}${p[3] !== undefined ? ' / ' + p[3] : ''})`) })
}
const numbers = v => String(v).replace(numRe, (m, i, all) => /[#\w-]/.test(all[i - 1] || '') && !/[(\s,]/.test(all[i - 1] || ' ') ? m : String(tidy(+m, 3)))
export const show = v => colour(/^(rgb|color)\(|[ ,](rgb|color)a?\(/.test(v) ? String(v).replace(/((?:rgba?|color)\([^()]*\))|([^()]+)/g, (m, c) => c ? c : numbers(m)) : numbers(v)).replace(/\s+/g, ' ').trim()
/** "rgb(0 0 0/.1) 0px 1px 2px 0px" the way people write it: "0 1px 2px rgb(0 0 0/.1)". Layers nobody can see are left out; a ring (0 0 0 2px) is not one of them. */
const shadow = v => v === 'none' ? v : split(show(v)).map(s => { const p = args(s), c = p.find(x => /^#|^rgb|^color|^transparent/.test(x)), l = p.filter(x => x !== c && x !== 'inset').map(x => x === '0px' ? '0' : x); if (l.length === 4 && l[3] === '0') l.pop(); return { seen: c !== 'transparent' && l.some(x => parseFloat(x)), text: [p.includes('inset') && 'inset', ...l, c].filter(Boolean).join(' ') } }).filter(s => s.seen).map(s => s.text).join(', ') || 'none'
const split = s => { const out = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(c); c = '' } else c += ch } return [...out, c].map(x => x.trim()).filter(Boolean) }

const args = s => { const out = []; let d = 0, c = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if ((ch === ',' || ch === ' ') && !d) { if (c.trim()) out.push(c.trim()); c = '' } else c += ch } if (c.trim()) out.push(c.trim()); return out }
const len = s => { const m = String(s).match(new RegExp(`^(${N})([a-z%]*)$`)); return m ? { n: +m[1], u: m[2] } : null }
function matrix(name, a) {
  const o = {}, put = (k, n, u = '', id = 0) => { if (Math.abs(n - id) > 1e-4) o[k] = { n, u } }
  if (name === 'matrix') {
    const [A, B, C, D, E, F] = a; const sx = Math.hypot(A, B), det = A * D - B * C, sy = sx ? det / sx : D, r = Math.atan2(B, A) * 180 / Math.PI
    put('translateX', E, 'px'); put('translateY', F, 'px'); put('rotate', r, 'deg')
    if (Math.abs(sx - sy) < 1e-3) put('scale', sx, '', 1); else { put('scaleX', sx, '', 1); put('scaleY', sy, '', 1) }
    const k = Math.atan2(A * C + B * D, det || 1) * 180 / Math.PI; put('skewX', k, 'deg')
  } else {
    put('translateX', a[12], 'px'); put('translateY', a[13], 'px'); put('translateZ', a[14], 'px')
    const sx = Math.hypot(a[0], a[1], a[2]), sy = Math.hypot(a[4], a[5], a[6]); if (Math.abs(sx - sy) < 1e-3) put('scale', sx, '', 1); else { put('scaleX', sx, '', 1); put('scaleY', sy, '', 1) }
    const m = v => v * 180 / Math.PI, ry = Math.asin(Math.max(-1, Math.min(1, -a[2] / (sx || 1)))); put('rotateY', m(ry), 'deg'); put('rotateX', m(Math.atan2(a[6], a[10])), 'deg'); put('rotate', m(Math.atan2(a[1], a[0])), 'deg')
  }
  return o
}
const AXES = ['X', 'Y', 'Z']
/** A transform (or translate/rotate/scale/filter value) as named channels {translateY:{n,u}, blur:{n,u}}, or null if it isn't one. */
export function channels(prop, value) {
  value = String(value ?? '').trim(); const o = {}
  if (!value || value === 'none') return o
  if (prop === 'translate') { args(value).forEach((x, i) => { const l = len(x); if (l) o[`translate${AXES[i]}`] = { n: l.n, u: l.u || 'px' } }); return o }
  if (prop === 'scale') { const a = args(value).map(len); if (a.some(x => !x)) return null; if (a.length > 1 && a[0].n !== a[1].n) { o.scaleX = a[0]; o.scaleY = a[1] } else o.scale = a[0]; return o }
  if (prop === 'rotate') { const a = args(value).map(len).filter(Boolean); if (a.length !== 1) return null; o.rotate = a[0]; return o }
  if (!['transform', 'filter', 'backdrop-filter'].includes(prop)) return null
  const re = /([\w-]+)\(((?:[^()]|\([^()]*\))*)\)/g; let m
  while ((m = re.exec(value))) {
    const [, fn, body] = m, a = args(body), L = a.map(len), add = (k, x) => { if (!x) return; if (o[k] && o[k].u !== x.u && (x.n || o[k].n)) k = `${k} (${x.u || 'number'})`; else if (o[k]) x = { n: k.startsWith('scale') ? o[k].n * x.n : o[k].n + x.n, u: x.u }; o[k] = x }
    if (fn === 'matrix' || fn === 'matrix3d') { const M = matrix(fn, a.map(Number)); for (const k in M) add(k, M[k]); continue }
    if (prop === 'transform' && L.some(x => !x)) return null
    if (fn === 'translate' || fn === 'translate3d') L.forEach((x, i) => (x.n || x.u === '%') && add(`translate${AXES[i]}`, { n: x.n, u: x.u || 'px' }))
    else if (fn.startsWith('translate')) add(fn, { n: L[0].n, u: L[0].u || 'px' })
    else if (fn === 'scale' || fn === 'scale3d') { if (L.length > 1 && L[0].n !== L[1].n) { add('scaleX', L[0]); add('scaleY', L[1]) } else add('scale', L[0]) }
    else if (fn === 'rotateZ') add('rotate', L[0]); else if (fn === 'skew') { add('skewX', L[0]); add('skewY', L[1]) } else if (fn === 'perspective') continue
    else if (L.length === 1 && L[0]) add(fn, L[0]); else return null
  }
  return o
}
const neutral = k => /^(scale|brightness|contrast|saturate|opacity)/.test(k) ? 1 : 0
const one = x => `${tidy(x.n, 3)}${x.n === 0 && x.u !== '%' ? '' : x.u}`
/** What moved between two values of a property: [{prop, from, to, n:[from,to]}] with untouched channels left out. */
export function moves(prop, from, to) {
  if (from === to) return []
  const a = channels(prop, from), b = channels(prop, to)
  if (a && b) {
    const out = []
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const u = (a[k] || b[k]).u, x = a[k] || { n: neutral(k), u }, y = b[k] || { n: neutral(k), u }
      if (Math.abs(x.n - y.n) > 1e-3 * Math.max(1, Math.abs(x.n)) || (x.u !== y.u && (x.n || y.n))) out.push({ prop: k, from: one(x), to: one(y), n: [x.n, y.n] })
    }
    return out
  }
  const say = /shadow$/.test(prop) ? shadow : show, f = say(from), t = say(to); return f === t ? [] : [{ prop, from: f, to: t, ...(isFinite(+from) && isFinite(+to) && from !== '' ? { n: [+from, +to] } : {}) }]
}
/** Splits a value into its non-numeric skeleton and its numbers, so two values of the same shape can be interpolated. */
export function skeleton(v) { const nums = []; const s = String(v).replace(numRe, m => { nums.push(+m); return '#' }); return { s, nums } }

/** "opacity 0->1, translateY 24px->0" */
export const movesText = (list, max = 5) => list.slice(0, max).map(m => `${m.prop} ${m.via ? [m.from, ...m.via, m.to].join('→') : `${m.from}→${m.to}`}`).join(', ') + (list.length > max ? `, +${list.length - max} more` : '')
export const ms = n => n >= 1000 ? `${round(n / 1000, 2)}s` : `${round(n, 0)}ms`
