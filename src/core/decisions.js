// Reads a section and works out which design decisions it contains.
//   survey(page, handle)  facts about every visible element, gathered in one pass
//   read(facts)           adds roles (headline, card, button…) and queries over them; pure, so it can be tested
//   decide(facts, rules)  runs the rules in bland.js and returns candidate decisions
import { ATTR, sel } from './handles.js'

/** Computed properties we look at. Values equal to the default are not sent back. */
const PROPS = {
  display: 'block', position: 'static', 'flex-direction': 'row', 'justify-content': 'normal', 'align-items': 'normal', 'align-content': 'normal', 'text-align': 'start', 'align-self': 'auto', 'justify-self': 'auto', left: 'auto', top: 'auto',
  'grid-template-columns': 'none', 'grid-column-start': 'auto', 'grid-column-end': 'auto', 'grid-row-start': 'auto', 'grid-row-end': 'auto', 'row-gap': 'normal', 'column-gap': 'normal',
  'margin-top': '0px', 'margin-right': '0px', 'margin-bottom': '0px', 'margin-left': '0px', 'padding-top': '0px', 'padding-right': '0px', 'padding-bottom': '0px', 'padding-left': '0px',
  'max-width': 'none', isolation: 'auto', transform: 'none', translate: 'none', rotate: 'none', scale: 'none', 'z-index': 'auto', 'overflow-x': 'visible', 'pointer-events': 'auto',
  'font-family': '', 'font-size': '', 'font-weight': '', 'line-height': 'normal', 'letter-spacing': 'normal', 'text-transform': 'none', 'font-style': 'normal', 'text-wrap-style': 'auto',
  'font-variant-numeric': 'normal', 'font-feature-settings': 'normal', color: '', 'text-decoration-line': 'none', 'text-underline-offset': 'auto', 'text-decoration-thickness': 'auto', 'text-decoration-color': '', 'text-decoration-style': 'solid',
  'text-indent': '0px', 'hanging-punctuation': 'none', '-webkit-text-fill-color': '', 'background-clip': 'border-box', 'text-shadow': 'none', 'white-space-collapse': 'collapse', 'text-wrap-mode': 'wrap',
  'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'border-top-width': '0px', 'border-right-width': '0px', 'border-bottom-width': '0px', 'border-left-width': '0px',
  'border-top-color': '', 'border-right-color': '', 'border-bottom-color': '', 'border-left-color': '', 'border-top-left-radius': '0px', 'border-top-right-radius': '0px', 'border-bottom-right-radius': '0px', 'border-bottom-left-radius': '0px',
  'corner-shape': 'round', 'box-shadow': 'none', 'backdrop-filter': 'none', filter: 'none', 'mix-blend-mode': 'normal', 'background-blend-mode': 'normal', opacity: '1', 'mask-image': 'none', 'clip-path': 'none',
}
const COLOURS = ['color', '-webkit-text-fill-color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'text-decoration-color']

/** Facts about a section. Every element under it must already carry a handle (tagAll). */
export async function survey(page, handle, { limit = 4000 } = {}) {
  return page.evaluate(([rootSel, A, PROPS, COLOURS, limit]) => {
    const root = document.querySelector(rootSel), rr = root.getBoundingClientRect()
    const cv = document.createElement('canvas'); cv.width = cv.height = 1
    const g = cv.getContext('2d', { willReadFrequently: true }), seen = new Map()
    const rgba = c => { // any CSS colour, including oklch() and color(), to [r,g,b,a]
      if (seen.has(c)) return seen.get(c)
      let v; const m = c.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/)
      if (m) v = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
      else { g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], Math.round(d[3] / 2.55) / 100] }
      seen.set(c, v); return v
    }
    const read = cs => { const s = {}; for (const p in PROPS) { const v = cs.getPropertyValue(p); if (v !== PROPS[p] && v !== '') s[p] = COLOURS.includes(p) ? rgba(v) : v } return s }
    const box = r => [r.left - rr.left, r.top - rr.top, r.width, r.height].map(n => Math.round(n * 10) / 10)
    const els = [], index = new Map(); let skipped = 0
    /** Where a ::before or ::after that is positioned sits. The browser does not say, but it does give the offsets it used. */
    const holds = c => c.position !== 'static' || ['transform', 'translate', 'scale', 'rotate', 'filter', 'perspective', 'backdropFilter'].some(p => c[p] !== 'none') || /paint|layout|strict|content/.test(c.contain)
    const spot = (e, ps) => {
      let q = e; while (q.parentElement && !holds(getComputedStyle(q))) q = q.parentElement
      const n = v => parseFloat(v) || 0, sum = (...of) => of.reduce((a, p) => a + n(ps[p]), 0), qc = getComputedStyle(q), qr = q.getBoundingClientRect(), k = q.offsetWidth ? qr.width / q.offsetWidth : 1, inner = ps.boxSizing === 'border-box'
      const w = n(ps.width) + (inner ? 0 : sum('paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth')), h = n(ps.height) + (inner ? 0 : sum('paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth')), x = n(qc.borderLeftWidth) + n(ps.left) + n(ps.marginLeft), y = n(qc.borderTopWidth) + n(ps.top) + n(ps.marginTop)
      const part = (v, of) => (/%$/.test(v || '') ? n(v) / 100 * of : n(v)), [tx, ty] = ps.translate === 'none' ? [] : ps.translate.split(' '), [sx, sy = sx] = ps.scale === 'none' ? [1] : ps.scale.split(' ').map(Number), [ox, oy] = ps.transformOrigin.split(' ').map(n)
      const m = new DOMMatrix().scale(sx, sy).multiply(ps.transform === 'none' ? new DOMMatrix() : new DOMMatrix(ps.transform)), c = [[0, 0], [w, 0], [0, h], [w, h]].map(([u, v]) => new DOMPoint(u - ox, v - oy).matrixTransform(m)), xs = c.map(p => p.x + ox + x + part(tx, w)), ys = c.map(p => p.y + oy + y + part(ty, h)), l = Math.min(...xs), t = Math.min(...ys)
      return box({ left: qr.left + l * k, top: qr.top + t * k, width: (Math.max(...xs) - l) * k, height: (Math.max(...ys) - t) * k })
    }
    const walk = (e, parent, op) => {
      if (/^(script|style|template|noscript|option|br|wbr|source|track|link|meta)$/i.test(e.localName)) return
      const cs = getComputedStyle(e); if (cs.display === 'none') return
      op *= +cs.opacity
      const r = e.getBoundingClientRect(), svg = e.localName === 'svg', hidden = op < 0.04 || cs.visibility !== 'visible' || r.width < 0.5 && r.height < 0.5 || r.width <= 1.01 && r.height <= 1.01
      if (els.length >= limit) { skipped++; return }
      const x = { i: els.length, h: e.getAttribute(A), p: parent, tag: e.localName, r: box(r), s: read(cs) }
      if (hidden) x.hidden = true
      if (e.getAttribute('aria-hidden') === 'true') x.aria = true
      if (e.getAttribute('role')) x.role = e.getAttribute('role')
      if (e.inert) x.inert = true
      if (e.localName === 'a' && e.hasAttribute('href')) x.href = true
      const cls = typeof e.className === 'string' ? e.className.trim() : ''; if (cls) x.cls = cls.slice(0, 200); if (e.id) x.id = e.id
      if (!hidden && !svg && !e.childElementCount && /^(img|video|canvas)$/.test(e.localName)) x.media = true
      for (const k of ['before', 'after']) { const ps = getComputedStyle(e, '::' + k); if (ps.content !== 'none' && ps.content !== 'normal' && ps.display !== 'none') { const s = read(ps); s.width = ps.width; s.height = ps.height; s.content = ps.content.slice(0, 40); if (ps.position === 'absolute' && ps.visibility === 'visible' && !hidden) s.r = spot(e, ps); x[k] = s } }
      els.push(x); index.set(e, x.i)
      if (svg) { const q = e.querySelector('path,line,circle,rect,polyline,polygon'); if (q) { const c = getComputedStyle(q); x.icon = { stroke: c.stroke !== 'none' ? rgba(c.stroke) : null, fill: c.fill !== 'none' ? rgba(c.fill) : null, width: parseFloat(c.strokeWidth) || 0, vb: e.viewBox?.baseVal?.width || 0 } } return }
      for (const c of e.children) walk(c, x.i, op)
      if (e.shadowRoot) x.shadow = true
    }
    walk(root, -1, 1)
    const runs = [], tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), range = document.createRange()
    for (let n; (n = tw.nextNode());) {
      const t = n.data.replace(/\s+/g, ' ').trim(), o = index.get(n.parentElement); if (!t || o === undefined) continue
      if (els[o].hidden) continue
      range.selectNodeContents(n); const rects = range.getClientRects(); if (!rects.length) continue
      const b = range.getBoundingClientRect(); if (b.width < 1 || b.height < 1) continue
      runs.push({ el: o, text: t.slice(0, 240), n: t.length, r: box(b), lines: new Set([...rects].map(q => Math.round(q.top / 4))).size })
    }
    const fonts = {}, faces = {}; for (const f of document.fonts) { const name = f.family.replace(/["']/g, ''); (fonts[name] ||= []).push(f.weight); if (f.status !== 'error') (faces[name] ||= []).push([f.weight, f.style]) }
    let bg = [255, 255, 255, 1]; for (let e = root; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0.5) { bg = c; break } }
    // Is Inter installed or loaded here? If not, the generic face is whatever the system offers, and we should say so.
    const wide = f => { g.font = `40px ${f}`; return g.measureText('Generic Rag 0129').width }, inter = ['monospace', 'serif'].every(f => wide(`Inter, ${f}`) !== wide(f))
    // Weight numbers do not travel between fonts, so measure how thick a stem each one draws: the l, across its middle, in em.
    const ink = document.createElement('canvas'); ink.width = 160; ink.height = 24; const ig = ink.getContext('2d', { willReadFrequently: true }), stem = font => { ig.clearRect(0, 0, 160, 24); ig.font = font; ig.fillText('l', 40, 92); const d = ig.getImageData(0, 0, 160, 24).data; let sum = 0; for (let i = 3; i < d.length; i += 4) sum += d[i]; return sum / 255 / 24 / 200 }
    const stems = {}; for (const r of runs) { const s = els[r.el].s, k = `${s['font-family']}|${s['font-weight']}`; stems[k] ??= stem(`${s['font-weight']} 200px ${s['font-family']}`) }
    const plain = []; for (let w = 100; w <= 900; w += 50) plain.push([w, stem(`${w} 200px Inter, system-ui, sans-serif`)])
    return { inter, stems, plain, root: { w: Math.round(rr.width), h: Math.round(rr.height), y: Math.round(rr.top + scrollY), bg }, vw: innerWidth, vh: innerHeight, els, runs, fonts, faces, skipped }
  }, [sel(handle), ATTR, PROPS, COLOURS, limit])
}

// ---------------------------------------------------------------- colour
const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
export function lab([r, g, b]) {
  [r, g, b] = [lin(r), lin(g), lin(b)]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]
}
export function unlab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(v => Math.max(0, Math.min(255, 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055))))
}
export const light = c => lab(c)[0]
export const chroma = c => { const [, a, b] = lab(c); return Math.hypot(a, b) }
export const delta = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) }
export const hex = c => '#' + c.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, '0')).join('') + (c[3] < 1 ? Math.round(c[3] * 255).toString(16).padStart(2, '0') : '')
export const over = (c, bg) => { const a = c[3] ?? 1; return [0, 1, 2].map(i => c[i] * a + bg[i] * (1 - a)).concat(1) }

// ---------------------------------------------------------------- roles
export const px = v => parseFloat(v) || 0
const INLINE = /^(inline|contents)/
const mode = pairs => { const m = new Map(); for (const [k, w] of pairs) m.set(k, (m.get(k) || 0) + w); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] }

/** Turns raw facts into something a rule can ask questions of. With a shot of the section, colours behind things are seen rather than worked out. */
export function read(facts, shot, { kind } = {}) {
  const F = { ...facts }, { els } = F
  for (const e of els) { e.kids = []; e.get = p => e.s[p] ?? PROPS[p]; e.parent = els[e.p] || null; if (e.parent) e.parent.kids.push(e) }
  for (const e of els) for (const k of ['before', 'after']) if (e[k]?.r) { let last = e; while (last.kids.length) last = last.kids.at(-1); const s = e[k]; e[k] = { ...s, s, pseudo: k, parent: e, i: k === 'before' ? e.i + 0.1 : last.i + 0.5, get: p => s[p] ?? PROPS[p] } } // enough of an element to ask where it is and what it covers
  F.top = els[0]
  F.up = function* (e) { for (let q = e.parent; q; q = q.parent) yield q }
  F.under = e => { const out = []; const go = x => { for (const k of x.kids) { out.push(k); go(k) } }; go(e); return out }
  F.isIn = (e, a) => { for (let q = e; q; q = q.parent) if (q === a) return true; return false }
  F.area = e => e.r[2] * e.r[3]
  F.seen = e => !e.hidden && e.r[0] < F.root.w - 2 && e.r[0] + e.r[2] > 2 && e.r[1] < F.root.h - 1 && e.r[1] + e.r[3] > 1
  F.flow = e => F.seen(e) && !/absolute|fixed/.test(e.get('position'))
  F.ground = e => { let c = null; const st = []; for (let q = e; q; q = q.parent) { const b = q.s['background-color']; if (b && b[3] > 0.02) { st.push(b); if (b[3] > 0.95) { c = b; break } } } c ||= F.root.bg; for (const b of st.reverse()) c = over(b, c); return c }
  /**
   * The colour behind something as the picture shows it, which is right even over a canvas, a photo or a parent we never
   * looked at. For a box, its commonest colour; for a text block, the middle tone just outside the lettering.
   */
  F.behind = e => {
    if (!shot) return F.ground(e.el || e); if (e._behind) return e._behind
    const [x, y, w, h] = e.r, seen = [], look = (u, v) => { u |= 0; v |= 0; if (u >= 0 && v >= 0 && u < shot.width && v < shot.height) { const i = (v * shot.width + u) * 3; seen.push([shot.px[i], shot.px[i + 1], shot.px[i + 2], 1]) } }
    if (e.runs) { for (let u = 0; u <= 40; u++) { look(x + w * u / 40, y - 3); look(x + w * u / 40, y + h + 3) } for (let v = 0; v <= 10; v++) { look(x - 5, y + h * v / 10); look(x + w + 5, y + h * v / 10) }
      return (e._behind = seen.sort((a, b) => a[0] + a[1] + a[2] - b[0] - b[1] - b[2])[seen.length >> 1] || F.ground(e.el)) }
    const step = Math.max(1, Math.floor(Math.sqrt(w * h / 1500))), m = new Map(); for (let v = y; v < y + h; v += step) for (let u = x; u < x + w; u += step) look(u, v)
    for (const c of seen) { const k = (c[0] >> 3) << 10 | (c[1] >> 3) << 5 | c[2] >> 3, q = m.get(k); if (q) q.n++; else m.set(k, { n: 1, c }) }
    return (e._behind = [...m.values()].sort((a, b) => b.n - a.n)[0]?.c || F.ground(e))
  }
  /** The colour a run of text ends up as on screen, which differs from its CSS colour under blend modes and overlays. */
  F.tone = run => {
    const css = run.ink || run.o.s.color || [0, 0, 0, 1]; if (!shot) return hex(css)
    const [x, y, w, h] = run.r, line = px(run.o.get('font-size')) * 1.1, top = h > line * 1.6 ? y + h - line : y, back = F.behind({ runs: [run], r: [x, top, Math.min(w, 160), line] }); let best = null, far = 0
    for (let v = Math.max(0, top | 0); v < Math.min(shot.height, top + line); v++) for (let u = Math.max(0, x | 0); u < Math.min(shot.width, x + Math.min(w, 160)); u++) { const i = (v * shot.width + u) * 3, c = [shot.px[i], shot.px[i + 1], shot.px[i + 2], 1], d = delta(c, back); if (d > far) { far = d; best = c } }
    return hex(best && delta(best, over(css, back)) > 0.08 ? best : css)
  }
  /** The average colour of the ground: everything that is not text or picture. */
  F.mean = () => { if (!shot) return null; const skip = [...F.blocks.map(b => b.r), ...els.filter(e => e.media || e.kind === 'button').map(e => e.r)], sum = [0, 0, 0]; let n = 0
    for (let v = 4; v < shot.height; v += 16) for (let u = 4; u < shot.width; u += 16) { if (skip.some(([x, y, w, h]) => u >= x && u <= x + w && v >= y && v <= y + h)) continue; const i = (v * shot.width + u) * 3; for (let k = 0; k < 3; k++) sum[k] += shot.px[i + k]; n++ }
    return n ? sum.map(s => s / n).concat(1) : null }
  F.dark = e => light(F.behind(e)) < 0.5
  const line = (e, k) => px(e.get(`border-${k}-width`)) > 0 && (e.s[`border-${k}-color`]?.[3] ?? 0) > 0.02
  F.sides = e => ['top', 'right', 'bottom', 'left'].filter(k => line(e, k))
  F.fill = e => { const b = e.s['background-color']; return b && b[3] > 0.02 && delta(over(b, F.ground(e.parent || e)), e.parent ? F.ground(e.parent) : [0, 0, 0]) > 0.006 }
  F.boxed = e => F.fill(e) || F.sides(e).length === 4 || e.get('box-shadow') !== 'none' && !/^rgba\(0, 0, 0, 0\)/.test(e.get('box-shadow')) || e.get('background-image') !== 'none' && e.get('background-clip') !== 'text'

  // Drawn product shots and diagrams made of DOM are pictures, not layout: decisions inside them are not decisions about this section.
  for (const e of els) {
    if (e.parent?.art) { e.art = true; continue }
    if (e === F.top || e.hidden || F.area(e) < 9000) continue
    const inside = F.under(e); if (inside.length < 6) continue
    if ((e.aria || e.role === 'img' || e.inert || (e.get('pointer-events') === 'none' && e.parent?.get('pointer-events') !== 'none')) && !inside.some(k => /^h[1-3]$/.test(k.tag))) e.art = e.artRoot = true
  }
  /** Sets of siblings that repeat: cards in a grid, items in a row. */
  F.sets = els.filter(e => !e.art && F.seen(e)).map(e => ({ el: e, items: e.kids.filter(F.flow).filter(k => k.r[2] > 40 && k.r[3] > 16) })).filter(s => s.items.length > 1)
  F.beside = (a, b) => Math.min(a.r[1] + a.r[3], b.r[1] + b.r[3]) - Math.max(a.r[1], b.r[1]) > 0.4 * Math.min(a.r[3], b.r[3]) && (a.r[0] + a.r[2] <= b.r[0] + 2 || b.r[0] + b.r[2] <= a.r[0] + 2)

  /** Where something sits in the order of painting, as the browser works it out: one step per stacking context around it. */
  const context = e => e.get('z-index') !== 'auto' && (e.get('position') !== 'static' || /flex|grid/.test(e.parent?.get('display'))) || /fixed|sticky/.test(e.get('position')) || +e.get('opacity') < 1 || e.get('isolation') === 'isolate' || ['transform', 'translate', 'scale', 'rotate', 'filter', 'backdrop-filter', 'mask-image'].some(p => e.get(p) !== 'none') || e.get('mix-blend-mode') !== 'normal'
  const depth = e => { if (e._z) return e._z; const line = [...F.up(e)].reverse().concat(e), out = []; let own = null
    for (const q of line) { if (q === F.top) continue; if (context(q)) { out.push([parseInt(q.get('z-index')) || 0, 1, q.i]); own = null } else if (q.get('position') !== 'static') own = q.i }
    return (e._z = [...out, own === null ? [0, 0, e.i] : [0, 1, own], [0, 0, e.i]]) }
  F.above = (a, b) => { const p = depth(a), q = depth(b); for (let i = 0; i < Math.min(p.length, q.length); i++) for (let k = 0; k < 3; k++) if (p[i][k] !== q[i][k]) return p[i][k] > q[i][k]; return p.length > q.length }

  const button = e => (/^(button|summary)$/.test(e.tag) || e.href || e.role === 'button') && F.boxed(e) && e.r[3] >= 20 && e.r[3] <= 80 && e.r[2] <= 420
  for (const e of els) if (F.seen(e) && !e.art && button(e)) e.kind = 'button'

  // Text blocks: all the text that is set together, however many spans it was cut into.
  const blocks = new Map()
  for (const r of F.runs) {
    const o = els[r.el]; if (!F.seen(o)) continue
    let b = o, h = null
    for (let q = o; q; q = q.parent) if (/^h[1-6]$/.test(q.tag)) { h = q; break }
    if (h) b = h; else while (b.parent && INLINE.test(b.get('display')) && b.kind !== 'button' && b !== F.top) b = b.parent
    if (!blocks.has(b)) blocks.set(b, { el: b, runs: [] })
    blocks.get(b).runs.push({ ...r, o })
  }
  F.blocks = [...blocks.values()].map(b => {
    const main = b.runs.reduce((a, r) => (r.n > a.n ? r : a)), o = main.o, size = px(o.get('font-size')), xs = b.runs.map(r => r.r)
    const x0 = Math.min(...xs.map(r => r[0])), y0 = Math.min(...xs.map(r => r[1])), x1 = Math.max(...xs.map(r => r[0] + r[2])), y1 = Math.max(...xs.map(r => r[1] + r[3])), lh = o.get('line-height') === 'normal' ? size * 1.2 : px(o.get('line-height'))
    return { ...b, o, size, text: b.runs.map(r => r.text).join(' '), n: b.runs.reduce((a, r) => a + r.n, 0), r: [x0, y0, x1 - x0, y1 - y0], weight: +o.get('font-weight'), leading: lh / size, lines: Math.max(1, Math.round((y1 - y0) / lh)),
      em: o.get('letter-spacing') === 'normal' ? 0 : px(o.get('letter-spacing')) / size, caps: o.get('text-transform') === 'uppercase' || /[A-Z]{3}/.test(main.text) && main.text === main.text.toUpperCase() && /[A-Z]/.test(main.text),
      ink: o.s['-webkit-text-fill-color'] || o.s.color || [0, 0, 0, 1], art: !!b.el.art, family: o.get('font-family').split(',')[0].replace(/["']/g, '').trim(), inButton: b.el.kind === 'button' || [...F.up(b.el)].some(q => q.kind === 'button') }
  })
  const text = F.blocks.filter(b => !b.art)
  F.body = mode(text.filter(b => b.size >= 13 && b.size <= 20 && b.n > 24).map(b => [b.size, b.n])) || mode(text.filter(b => b.size >= 13 && b.size <= 20).map(b => [b.size, b.n])) || 16
  // The same words set twice in the same place are one text in two layers.
  const long = text.filter(b => b.n >= 12 && !b.inButton), hit = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))
  F.twins = []
  for (const b of long) for (const a of long) { if (a === b || a.twin || b.twin || a.text !== b.text || hit(a.r, b.r) < 0.6 * a.r[2] * a.r[3]) continue; const [over, under] = F.above(a.o, b.o) ? [a, b] : [b, a]; under.twin = over; over.pair = under; F.twins.push({ over, under }) }
  // What a text is depends on what is around it, not on its tag: the same style once in each of several neighbours is the title of repeated things.
  const holder = new Map(); for (const s of F.sets) if (s.items.length > 1) for (const b of text) { const i = s.items.find(i => F.isIn(b.el, i)); if (i) holder.set(b, [...(holder.get(b) || []), { s, i }]) }
  const alike = (a, b) => a.size === b.size && a.weight === b.weight && a.family === b.family
  for (const b of text) b.repeated = !b.twin && !b.pair && (holder.get(b) || []).some(({ s, i }) => { const others = s.items.filter(k => k !== i && text.some(q => alike(q, b) && Math.abs(q.n - b.n) < 60 && F.isIn(q.el, k))).length; return others >= 2 || others === 1 && s.items.length === 2 })
  const sizes = list => Math.max(0, ...list.filter(b => !b.inButton && b.n < 260).map(b => b.size)), big = sizes(text.filter(b => !b.repeated)) || sizes(text)
  for (const b of text) {
    const digits = (b.text.match(/[\d.,%$€£+]/g) || []).length / b.text.replace(/\s/g, '').length, tag = +(b.el.tag.match(/^h([1-6])$/)?.[1] || 0)
    b.role = b.inButton ? 'button' : b.size >= F.body * 1.4 && digits > 0.5 && b.n < 16 ? 'figure'
      : !tag && b.n > 40 && b.size > F.body * 1.05 && b.size < big * 0.6 ? 'lede'
      : b.size > Math.max(F.body * 1.25, 20) && b.n < 260 ? (b.size >= big * 0.92 && !b.repeated ? 'headline' : 'heading')
      : tag && tag <= 2 && b.n < 200 && !b.repeated && b.size >= big * 0.7 ? 'headline' : tag && (b.size >= F.body || !b.caps) || b.weight >= 550 && b.n < 60 && b.size >= F.body * 0.95 ? 'title'
      : b.caps && b.n < 40 || b.size < F.body && b.n < 32 && b.lines === 1 ? 'label' : b.size < F.body * 0.95 ? 'caption' : b.lines > 1 || b.n > 60 ? 'body' : 'line'
  }
  F.text = (...roles) => text.filter(b => roles.includes(b.role))
  const list = F.sets.some(s => s.items.length > 2 && s.items.every(i => i.r[3] > 60 && text.some(b => F.isIn(b.el, i))))
  F.hero = kind ? kind === 'hero' : big >= 40 && !list && (text.some(b => b.el.tag === 'h1') || F.root.y < 200 && F.root.h > 400)

  // The cards of a section are the outermost boxes that repeat. A box around them all is a panel; boxes inside one are its content.
  const has = e => F.under(e).some(k => k.media || k.tag === 'svg') || F.runs.some(r => F.isIn(els[r.el], e)), large = (e, [, , w, h] = e.r) => w >= 120 && h >= 72
  const same = (a, b) => Math.abs(a.r[2] / b.r[2] - 1) < 0.25 || Math.abs(a.r[3] / b.r[3] - 1) < 0.25
  const repeats = e => { let q = e; while (q.parent && q.parent !== F.top && q.parent.kids.filter(F.flow).length === 1) q = q.parent; return !!q.parent?.kids.some(k => k !== q && F.flow(k) && [k, ...F.under(k)].some(x => F.boxed(x) && large(x) && !x.art && same(x, e))) }
  for (const e of els) {
    if (e.art && !e.artRoot || !F.seen(e) || e.kind) continue
    const [, , w, h] = e.r, held = [...F.up(e)].some(q => /card|inset/.test(q.kind || ''))
    if (e.media || e.artRoot || e.tag === 'svg' || /^(img|video|canvas|iframe|picture)$/.test(e.tag)) e.kind = Math.max(w, h) <= 56 ? 'icon' : 'media'
    else if (/^(input|textarea|select)$/.test(e.tag) && F.boxed(e)) e.kind = 'field'
    else if (e !== F.top && F.boxed(e)) {
      if (h <= 44 && w <= 260 && F.runs.some(r => F.isIn(els[r.el], e))) e.kind = 'chip'
      else if (large(e) && F.area(e) < F.root.w * F.root.h * 0.8 && w < F.vw * 0.97) e.kind = held ? 'inset' : !has(e) ? 'panel' : repeats(e) || F.under(e).filter(k => F.boxed(k) && large(k) && repeats(k)).length < 2 ? 'card' : 'panel'
    }
  }
  F.kind = (...k) => els.filter(e => k.includes(e.kind))
  return F
}

/** A readable selector for people; the handles are what the tool itself uses. */
export function label(e) {
  const c = (e.cls || '').split(/\s+/).filter(x => /^[a-zA-Z][\w-]*$/.test(x) && x.length < 40).slice(0, 2)
  return e.tag + (e.id && /^[a-zA-Z][\w-]*$/.test(e.id) ? '#' + e.id : c.length ? '.' + c.join('.') : '')
}

const plainTargets = list => list.filter(t => t.el.h).map(t => ({ h: t.el.h, ...(t.pseudo && { pseudo: t.pseudo }), ...(t.soft && { soft: true }), ...(t.like && { like: t.like.h }), css: t.css }))
/** Runs every rule and normalises what comes back. Targets: [{h, pseudo?, css:{prop:value}}]. */
export function decide(facts, rules, { facets } = {}) {
  const F = facts.top ? facts : read(facts), out = [], failed = [], keys = new Map()
  for (const rule of rules) {
    if (facets && !facets.includes(rule.facet)) continue
    let found; try { found = rule.find(F) } catch (e) { failed.push({ rule: rule.id, error: e.message }); continue }
    for (const d of [found].flat().filter(Boolean)) {
      const targets = d.targets.filter(t => t.el.h && Object.keys(t.css).length); if (!targets.length && !d.places) continue
      const names = [...new Set(d.of.map(e => label(e)))], base = rule.id + (d.key ? ':' + d.key : ''), n = (keys.get(base) || 0) + 1; keys.set(base, n)
      out.push({ key: n > 1 ? `${base}#${n}` : base, facet: d.facet || rule.facet, title: d.title, why: rule.why, count: d.of.length, selector: names.slice(0, 3).join(', ') + (names.length > 3 ? `, +${names.length - 3}` : ''),
        of: d.of.map(e => e.h), probe: d.of.map(e => (F.blocks.find(b => b.el === e)?.o || e).h), props: d.props, targets: plainTargets(targets), ...(d.hold && { hold: d.hold }), ...(d.whole && { whole: true }), ...(d.strong && { strong: true }),
        ...(d.places && { places: d.places }), ...(d.keep && { keep: d.keep.map(e => e.h) }), ...(d.crops && { crops: d.crops }), ...(d.about && { about: d.about.map(e => e.h) }), ...(d.scope && { scope: d.scope.map(e => e.h) }), ...(d.withs && { withs: Object.fromEntries(Object.entries(d.withs).map(([k, v]) => [k, plainTargets(v)])) }),
        ...(d.instead && { instead: { ...d.instead, ...(d.instead.of && { of: d.instead.of.map(e => e.h) }), targets: plainTargets(d.instead.targets) } }), ...(d.rival && { rival: { ...d.rival, targets: plainTargets(d.rival.targets) } }) })
    }
  }
  return { decisions: out, failed }
}
