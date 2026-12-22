// What changed between two moments of a page, reduced to the changes someone made on purpose:
// inherited colours, currentColor echoes and reflow are consequences, not decisions.
import { ATTR } from './handles.js'
import { moves } from './behaviour-values.js'

function differ(ATTR) {
  if (window.__mpDiff) return
  const PAINT = 'transform translate rotate scale opacity filter backdrop-filter clip-path mask-image mask-position mask-size color background-color background-image background-position background-size border-top-color border-right-color border-bottom-color border-left-color border-top-width border-right-width border-bottom-width border-left-width border-top-left-radius border-top-right-radius border-bottom-right-radius border-bottom-left-radius outline-color outline-width outline-style outline-offset box-shadow text-shadow text-decoration-line text-decoration-color text-decoration-thickness text-underline-offset letter-spacing font-weight font-variation-settings font-style visibility display fill stroke stroke-width stroke-dashoffset stroke-dasharray fill-opacity stroke-opacity z-index mix-blend-mode position transform-origin'.split(' ')
  const LAYOUT = 'width height max-height min-height padding-top padding-right padding-bottom padding-left margin-top margin-right margin-bottom margin-left row-gap column-gap top right bottom left grid-template-rows grid-template-columns flex-grow font-size line-height'.split(' ')
  // The words an element holds itself are compared like a property: a button that says "Copied" has answered.
  const STYLES = [...PAINT, ...LAYOUT], ALL = [...STYLES, '(text)'], CAP = 7000
  const words = e => { let t = ''; for (const n of e.childNodes) if (n.nodeType === 3) t += n.data; return /^(script|style|noscript|template)$/.test(e.localName) ? '' : t.replace(/\s+/g, ' ').trim().slice(0, 200) }
  const INHERIT = new Set('color visibility letter-spacing font-weight font-variation-settings font-style fill stroke stroke-width stroke-dashoffset stroke-dasharray fill-opacity stroke-opacity text-shadow font-size line-height'.split(' '))
  const every = () => { const out = []; const walk = r => { for (const e of r.querySelectorAll('*')) { if (out.length >= CAP) return; out.push(e); if (e.shadowRoot) walk(e.shadowRoot) } }; walk(document); return out }
  const read = (e, p) => { const c = getComputedStyle(e, p); if (p && (c.content === 'none' || c.content === 'normal')) return null; const v = STYLES.map((k, i) => { const v = c.getPropertyValue(k); return i === 0 && v === 'matrix(1, 0, 0, 1, 0, 0)' ? 'none' : v }); v.push(p ? '' : words(e)); return v }
  const near = t => new Set([...(t.parentElement || t).querySelectorAll('*')].slice(0, 500).concat([...t.querySelectorAll('*')], [t]))
  const rel = (t, e) => e === t ? 'self' : t.contains(e) ? 'inside' : e.contains(t) ? 'around' : e.parentElement === t.parentElement ? 'sibling' : t.parentElement?.contains(e) ? 'beside' : 'elsewhere'
  const name = e => window.__mpRec.short(e)
  window.__mpDiff = {
    take(sel) {
      const t = document.querySelector(sel), base = new Map(), pseudo = new Map(), N = near(t)
      for (const e of every()) base.set(e, read(e))
      for (const e of N) for (const p of ['::before', '::after']) { const v = read(e, p); if (v) pseudo.set(e, { ...(pseudo.get(e) || {}), [p]: v }) }
      const rects = new Map(); for (const e of N) rects.set(e, e.getBoundingClientRect())
      return { base, pseudo, rects, y: scrollY, active: document.activeElement }
    },
    handle(e) { if (!e.hasAttribute(ATTR)) { window.__mpN = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${ATTR}^="e"]`)].map(x => +x.getAttribute(ATTR).slice(1) || 0)) + 1; e.setAttribute(ATTR, 'e' + window.__mpN) } return e.getAttribute(ATTR) },
    /** Changes from snapshot a to snapshot b, minus anything in `noise` (already moving on its own). */
    diff(sel, a, b, noise) {
      const t = document.querySelector(sel), out = [], ix = k => ALL.indexOf(k), C = ix('color'), changed = new Map()
      const consider = (e, p, x, y, px, py) => {
        if (!x || !y) { if (p && (x || y)) out.push({ e, p, prop: '(pseudo-element)', from: x ? 'present' : 'none', to: y ? 'present' : 'none' }); return }
        const O = k => [x[ix('outline-' + k)], y[ix('outline-' + k)]], seen = i => O('style')[i] !== 'none' && O('width')[i] !== '0px' && O('color')[i] !== 'rgba(0, 0, 0, 0)', ring = seen(0) !== seen(1)
        if (ring && !noise?.get(e)?.has((p || '') + 'outline-style')) { const v = i => !seen(i) ? 'none' : ['width', 'style', 'color'].map(k => O(k)[i]).join(' '); out.push({ e, p, prop: 'outline', from: v(0), to: v(1) }) }
        for (let i = 0; i < ALL.length; i++) {
          if (x[i] === y[i] || (ring && /^outline-(width|style|color)/.test(ALL[i]))) continue
          const k = ALL[i]; if (noise?.has(e) && noise.get(e).has((p || '') + k)) continue
          if (INHERIT.has(k) && px && py && px[i] === x[i] && py[i] === y[i]) continue
          if (i !== C && /color|fill|stroke$/.test(k) && x[i] === x[C] && y[i] === y[C]) continue
          const s = k.match(/^border-(\w+)-color/); if (s && y[ix(`border-${s[1]}-width`)] === '0px' && x[ix(`border-${s[1]}-width`)] === '0px') continue
          if (/^outline-(color|width|offset)/.test(k) && y[ix('outline-style')] === 'none' && x[ix('outline-style')] === 'none') continue
          if (k === 'text-decoration-color' && y[ix('text-decoration-line')] === 'none') continue
          if (k === 'transform-origin' && (x[ix('width')] !== y[ix('width')] || x[ix('height')] !== y[ix('height')])) continue
          if (y[ix('display')] === 'none' && k !== 'display') continue
          out.push({ e, p, prop: k, from: x[i], to: y[i], layout: i >= PAINT.length && i < STYLES.length })
        }
      }
      for (const [e, y] of b.base) {
        const x = a.base.get(e), q = e.parentElement
        if (!x) { if (!q || a.base.has(q)) { const r = e.getBoundingClientRect(); if (r.width * r.height > 60) out.push({ e, p: null, prop: '(element)', from: 'absent', to: 'added' }) } continue }
        consider(e, null, x, y, a.base.get(q), b.base.get(q))
      }
      for (const e of a.base.keys()) if (!b.base.has(e) && !e.isConnected && a.rects.has(e) && !(a.rects.has(e.parentElement) && !e.parentElement?.isConnected)) out.push({ e, p: null, prop: '(element)', from: 'present', to: 'removed' })
      for (const e of new Set([...a.pseudo.keys(), ...b.pseudo.keys()])) for (const p of ['::before', '::after']) consider(e, p, a.pseudo.get(e)?.[p], b.pseudo.get(e)?.[p], a.base.get(e), b.base.get(e))
      if (!t) return { gone: true, list: [] }
      const vis = x => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round) }
      return { total: out.length, list: out.slice(0, 400).map(({ e, p, ...o }) => ({ ...o, pseudo: p, h: e.isConnected ? this.handle(e) : null, rel: e.isConnected ? rel(t, e) : 'removed', name: name(e), alive: window.__mpRec.ignored(e), text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30), box: vis(e), was: a.rects.get(e) ? [a.rects.get(e).left, a.rects.get(e).top, a.rects.get(e).width, a.rects.get(e).height].map(Math.round) : null })) }
    },
    /** Things that differ between two snapshots taken with nothing happening. */
    noise(a, b, moving = []) { const m = new Map(), put = (e, k) => { if (!m.has(e)) m.set(e, new Set()); m.get(e).add(k) }; for (const [e, y] of b.base) { const x = a.base.get(e); if (x) y.forEach((v, i) => { if (v !== x[i]) put(e, ALL[i]) }) } for (const [e, o] of b.pseudo) for (const p in o) { const x = a.pseudo.get(e)?.[p]; if (x) o[p].forEach((v, i) => { if (v !== x[i]) put(e, p + ALL[i]) }) }
      const kebab = k => k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
      for (const n of document.getAnimations()) { const t = n.effect?.target; if (t && n.effect.getTiming().iterations === Infinity) for (const f of n.effect.getKeyframes()) for (const k in f) put(t, (n.effect.pseudoElement || '') + kebab(k)) }
      for (const [e, k] of moving) put(e, k); return m },
    rel: (sel, e) => rel(document.querySelector(sel), e),
  }

  // While clicking: nothing may leave the page or be submitted.
  let undo = null
  window.__mpGuard = {
    log: [],
    on() {
      if (undo) return
      const log = this.log = [], say = (kind, to) => { if (log.length < 20) log.push({ kind, to: String(to || '').slice(0, 160) }) }
      const click = ev => { const a = ev.composedPath().find(x => x.localName === 'a' && (x.href?.baseVal ?? x.href)); if (!a) return; const h = String(a.href?.baseVal ?? a.href); let u; try { u = new URL(h, location) } catch { return } if (u.protocol === 'javascript:') return; const here = u.origin === location.origin && u.pathname === location.pathname && u.search === location.search && u.hash; if (!here || a.target === '_blank') { ev.preventDefault(); say('link', u.href) } }
      const submit = ev => { ev.preventDefault(); ev.stopImmediatePropagation(); say('form', ev.target.action) }
      addEventListener('click', click, true); addEventListener('auxclick', click, true); addEventListener('submit', submit, true)
      const F = HTMLFormElement.prototype, s = F.submit, r = F.requestSubmit, o = window.open, p = history.pushState, q = history.replaceState
      F.submit = function () { say('form', this.action) }; F.requestSubmit = function () { say('form', this.action) }; window.open = u => { say('window', u); return null }
      history.pushState = (x, y, u) => say('route', u && new URL(u, location).href); history.replaceState = (x, y, u) => { if (u && new URL(u, location).pathname !== location.pathname) say('route', new URL(u, location).href); else q.call(history, x, y, u) }
      undo = () => { removeEventListener('click', click, true); removeEventListener('auxclick', click, true); removeEventListener('submit', submit, true); F.submit = s; F.requestSubmit = r; window.open = o; history.pushState = p; history.replaceState = q }
    },
    off() { undo?.(); undo = null; return this.log },
  }
}
export const DIFFER = `(${differ})(${JSON.stringify(ATTR)})`

const SIDES = { 'border-color': ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'], 'border-width': ['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width'], 'border-radius': ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'], padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'], margin: ['margin-top', 'margin-right', 'margin-bottom', 'margin-left'], gap: ['row-gap', 'column-gap'] }
/** Four equal sides read as one property. */
export function fold(list) {
  const out = [...list]
  for (const [short, sides] of Object.entries(SIDES)) {
    const hit = sides.map(s => out.find(m => m.prop === s))
    if (hit.every(Boolean) && new Set(hit.map(h => `${h.from}→${h.to}`)).size === 1) { out.splice(out.indexOf(hit[0]), 1, { ...hit[0], prop: short, css: short }); for (const h of hit.slice(1)) out.splice(out.indexOf(h), 1) }
  }
  return out
}
export const asMoves = c => c.prop[0] === '(' || c.prop === 'display' ? [{ prop: c.prop, from: c.from, to: c.to }] : moves(c.prop, c.from, c.to)
