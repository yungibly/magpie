// The lab: one page holding the draft in an iframe per width. A change is applied everywhere at once and its effect
// on boxes, text lines and paint is measured in the page, so thousands of "is this line needed?" trials take seconds.
import sharp from 'sharp'
import { LIB_SOURCE } from './distil-page.js'
import { steady } from './util.js'

export function labPage(L) {
  const T = 0.2 // px of movement that counts as "the same"
  let S // state
  const D = () => performance.now()
  const wrap = (cond, css) => { if (!cond) return css; const p = cond.split(' { '); return p.join(' { ') + ' { ' + css + ' }'.repeat(p.length) }

  /** spec: {widths, height, reset, tokens, fonts, keyframes, rules:[{g,cond,decls:[{prop,text,unit}]}], tree} ; tree nodes: {id, tag, attrs, svg, g, kids, outer, root, pseudo} */
  async function mount(spec) {
    document.body.textContent = ''; S = { spec, frames: [], nodes: new Map(), rules: spec.rules, dead: 0, trials: 0, removed: [], tried: new Set() }
    const index = (n, parent) => { if (n.text !== undefined) return; n.parent = parent; S.nodes.set(n.id, n); n.kids.forEach(k => index(k, n)) }
    index(spec.tree, null)
    S.rules.forEach((r, i) => { r.i = i; r.decls.forEach(d => { d.on = true }) })
    S.groups = new Map(); for (const n of S.nodes.values()) if (n.g !== undefined) (S.groups.get(n.g) ?? S.groups.set(n.g, []).get(n.g)).push(n)
    S.byGroup = new Map(); for (const r of S.rules) (S.byGroup.get(r.g) ?? S.byGroup.set(r.g, []).get(r.g)).push(r)
    for (const w of spec.widths) {
      const f = document.createElement('iframe'); f.style.cssText = `position:absolute;left:0;top:0;border:0;width:${w}px;height:${spec.height}px;visibility:hidden`; document.body.append(f)
      const d = f.contentDocument; d.open(); d.write(`<!doctype html><html lang="en"><head><base href="${document.baseURI}"></head><body></body></html>`); d.close()
      const add = css => { const s = d.createElement('style'); s.textContent = css; d.head.append(s); return s }
      add(spec.fonts); add(spec.reset); const tok = add(spec.tokens); add(spec.keyframes || '')
      const main = add(S.rules.map(r => wrap(r.cond, `.g${r.g}{${css(r)}}`)).join('\n'))
      const F = { w, f, d, win: f.contentWindow, el: new Map(), rules: [], tok }
      const flat = l => { for (const r of l) r.selectorText ? F.rules.push(r) : flat(r.cssRules) }; flat(main.sheet.cssRules)
      if (F.rules.length !== S.rules.length) { const i = S.rules.findIndex((r, i) => !F.rules[i]?.selectorText.endsWith('.g' + r.g)); throw new Error(`A rule did not survive parsing: ${wrap(S.rules[Math.max(0, i - 1)].cond, css(S.rules[Math.max(0, i - 1)]))} / ${wrap(S.rules[i].cond, css(S.rules[i]))}`) }
      const make = n => {
        let e
        if (n.svg) { const h = d.createElement('div'); h.innerHTML = n.svg; e = h.firstElementChild; if (n.defs) { const x = d.createElement('div'); x.innerHTML = `<svg width="0" height="0" style="position:absolute;left:-99px">${n.defs}</svg>`; d.head.append(...x.childNodes) } }
        else if (n.tag === 'BODY') e = d.body; else e = d.createElement(n.pseudo ? 'i-' : n.tag.toLowerCase())
        for (const [k, v] of Object.entries(n.attrs || {})) try { e.setAttribute(k, v) } catch {}
        if (n.g !== undefined) e.setAttribute('class', 'g' + n.g)
        e.setAttribute('data-n', n.id); if (n.root) e.setAttribute('data-ref-root', '')
        F.el.set(n.id, e)
        if (!n.svg) for (const k of n.kids) e.append(k.text !== undefined ? d.createTextNode(k.text) : make(k))
        return e
      }
      const b = make(spec.tree); if (b !== d.body) d.body.append(b)
      S.frames.push(F)
    }
    await Promise.all(S.frames.map(async F => {
      await Promise.all([...F.d.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r })))
      F.d.body.offsetWidth; await F.d.fonts.ready
      for (const x of F.d.fonts) if (x.status === 'unloaded' && spec.preload) await x.load().catch(() => {})
      L.rest(F.d)
    }))
    S.frames.forEach(rebase); S.big = S.frames.reduce((s, F) => s + F.base.size, 0) > 700
    return { size: S.frames.map(F => { const r = rootEl(F).getBoundingClientRect(); return [r.width, r.height] }) }
  }
  const css = r => r.decls.filter(d => d.on).map(d => `${d.prop}:${d.at ?? d.text}`).join(';')
  const rootEl = F => F.d.querySelector('[data-ref-root]')
  const write = r => { const t = css(r); for (const F of S.frames) F.rules[r.i].style.cssText = t }

  // ---- what can be seen
  const clear = c => c === 'transparent' || /^rgba\(.*, 0\)$|\/ 0\)$/.test(c) // rgb(0, 0, 0) is black, not clear
  const SIDES = ['top', 'right', 'bottom', 'left']
  const ownText = e => { for (const k of e.childNodes) if (k.nodeType === 3 && /\S/.test(k.nodeValue)) return true; return e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' }
  /** Everything about this element's look that is not position. '' when it paints nothing itself. */
  function paint(F, e) {
    const c = F.win.getComputedStyle(e), g = p => c.getPropertyValue(p), out = []
    if (g('display') === 'none') return ''
    const repl = L.REPLACED.has(e.tagName)
    let box = false
    if (!clear(g('background-color'))) { box = true; out.push(g('background-color'), g('background-clip')) }
    if (g('background-image') !== 'none') { box = true; out.push(['image', 'size', 'position-x', 'position-y', 'repeat', 'clip', 'origin', 'attachment', 'blend-mode'].map(k => g('background-' + k)).join('|')) }
    for (const s of SIDES) if (g(`border-${s}-width`) !== '0px' && !/none|hidden/.test(g(`border-${s}-style`))) { const col = g(`border-${s}-color`); out.push(s, g(`border-${s}-width`), g(`border-${s}-style`), col); if (!clear(col)) box = true }
    if (g('border-image-source') !== 'none') { box = true; out.push(g('border-image')) }
    if (g('box-shadow') !== 'none') { box = true; out.push(g('box-shadow')) }
    if (g('backdrop-filter') !== 'none') { box = true; out.push(g('backdrop-filter')) }
    if (repl) out.push(g('object-fit'), g('object-position'), e.tagName === 'svg' ? g('fill') + g('stroke') + g('color') + g('stroke-width') : '')
    if (box || repl || g('overflow-x') !== 'visible') { const r = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(k => g(`border-${k}-radius`)).join(' '); if (!/^(0px ?){4}$/.test(r)) out.push(r) }
    if (ownText(e)) out.push('T', ['color', '-webkit-text-fill-color', '-webkit-text-stroke-width', '-webkit-text-stroke-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'font-feature-settings', 'font-variation-settings', 'font-variant-numeric', 'font-variant-ligatures', 'font-variant-caps', 'letter-spacing', 'text-transform', 'text-shadow', 'font-optical-sizing', 'text-overflow'].map(g).join('|'))
    // What is typed into a field has no box of its own to measure: it moves with the padding.
    if (repl && ownText(e)) out.push('field', g('padding'), g('line-height'), g('text-align'), e.tagName === 'TEXTAREA' ? g('resize') : '')
    if (g('text-decoration-line') !== 'none') out.push(g('text-decoration'), g('text-underline-offset'))
    if (g('display').includes('list-item') && g('list-style-type') !== 'none') out.push('li', g('list-style-type'), g('list-style-position'), g('color'))
    if (g('opacity') !== '1') out.push('o' + g('opacity'))
    for (const p of ['filter', 'clip-path', 'mask-image', 'transform', 'rotate', 'scale', 'perspective']) if (g(p) !== 'none') out.push(p, g(p), p === 'mask-image' ? g('mask-size') + g('mask-position') + g('mask-repeat') + g('mask-composite') + g('mask-clip') + g('mask-origin') : p === 'transform' && !/^matrix\(1, 0, 0, 1,/.test(g(p)) ? g('transform-origin') : '') // a pure shift has no pivot
    // Painted or cut to the content box, padding shows: a hairline edge is often a mask over 1px of it.
    if (out.length && ['background-clip', 'background-origin', 'mask-clip', 'mask-origin'].some(k => g(k).includes('content-box'))) out.push(g('padding'))
    if (g('mix-blend-mode') !== 'normal') out.push(g('mix-blend-mode'))
    if (g('visibility') !== 'visible') out.push('hidden')
    // A running loop is part of the look even though we hold it on its first frame.
    if (g('animation-name') !== 'none') out.push('anim', g('animation-name'), g('animation-duration'), g('animation-delay'), g('animation-timing-function'), g('animation-direction'))
    if (!out.length) return ''
    return (box ? 'B' : repl ? 'R' : ownText(e) ? 'T' : '-') + out.join('¦')
  }
  const tracked = F => { const out = []; for (const [id, e] of F.el) { const n = S.nodes.get(id); if (!n || n.outer) continue; out.push([id, e]) } return out }
  const beyond = e => e.tagName === 'svg' && e.getAttribute('overflow') === 'visible' ? L.drawn(e) : null // an svg of a single pixel may draw a lot
  /** Positions of everything visible, relative to the section. */
  function boxes(F) {
    const R = rootEl(F).getBoundingClientRect(), O = { x: R.left, y: R.top }, m = new Map()
    m.set('root', [R.left, 0, R.width, R.height])
    for (const [id, e] of F.track) {
      const p = F.paint.get(id)
      if (p && p[0] !== 'T' && p[0] !== '-') { const d = beyond(e), r = d ? { left: d[0], top: d[1], width: d[2] - d[0], height: d[3] - d[1] } : e.getBoundingClientRect(); m.set(id, r.width || r.height ? [r.left - O.x, r.top - O.y, r.width, r.height] : [0, 0, 0, 0]) }
      if (F.text.has(id)) { let i = 0; for (const k of e.childNodes) if (k.nodeType === 3 && /\S/.test(k.nodeValue)) { const r = L.textRect(k, O); m.set(id + 't' + i++, r || []) } else if (k.nodeType === 3) i++ }
    }
    return m
  }
  function rebase(F) {
    F.track = tracked(F); F.paint = new Map(); F.text = new Set()
    for (const [id, e] of F.track) { F.paint.set(id, paint(F, e)); if (ownText(e) && !L.REPLACED.has(e.tagName)) F.text.add(id) }
    F.base = boxes(F); F.clip = new Map(); for (const [id, e] of F.track) F.clip.set(id, clips(F, id, e))
  }
  const same = (a, b) => { if (!a || !b || a.length !== b.length) return a === b; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > T) return false; return true }
  const inner = (F, id, fn) => { const e = F.el.get(id); for (const [k, r] of F.base) { const j = typeof k === 'string' ? +k.split('t')[0] || k.split('t')[0] : k; if (j === id || j === 'root') continue; const x = F.el.get(j); if (x && e.contains(x)) fn(r, j) } }
  /** Where this element's overflow cuts content off, side by side, and whether it rounds a child's corners. '' if it does neither. */
  function clips(F, id, e) {
    const c = F.win.getComputedStyle(e); if (c.overflowX === 'visible' && c.overflowY === 'visible' && c.clipPath === 'none') return ''
    const R = e.getBoundingClientRect(), o = rootEl(F).getBoundingClientRect(), x0 = R.left - o.left, y0 = R.top - o.top, x1 = x0 + R.width, y1 = y0 + R.height, cut = [0, 0, 0, 0]; let round = false
    if (!R.width && !R.height) return ''
    const radii = ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius'].map(k => c[k]).join(' '), curved = !/^(0px ?){4}$/.test(radii)
    inner(F, id, (r, j) => { if (r[2] < 0.5 || r[3] < 0.5) return
      if (r[0] < x0 - 0.6) cut[0] = 1; if (r[1] < y0 - 0.6) cut[1] = 1; if (r[0] + r[2] > x1 + 0.6) cut[2] = 1; if (r[1] + r[3] > y1 + 0.6) cut[3] = 1
      if (curved && 'BR'.includes(F.paint.get(j)?.[0]) && (r[0] < x0 + 6 || r[0] + r[2] > x1 - 6) && (r[1] < y0 + 6 || r[1] + r[3] > y1 - 6)) round = true })
    const at = [x0, y0, x1, y1].map((v, i) => cut[i] ? Math.round(v) : '-')
    return cut.some(Boolean) || round ? `${at} ${round ? radii : ''} ${c.clipPath === 'none' ? '' : c.clipPath}` : ''
  }
  let hot = 0
  /** On big sections, a look at the immediate neighbourhood settles most trials that are going to fail. */
  function near(ids, skip) {
    for (const F of S.frames) { const O = rootEl(F).getBoundingClientRect(), b = F.base.get('root'); if (Math.abs(O.height - b[3]) > T || Math.abs(O.width - b[2]) > T) return false
      let n = 0; const o = { x: O.left, y: O.top }, seen = new Set()
      for (const id of ids) { if (n++ > 12) break; const e = F.el.get(id); if (!e?.isConnected) continue
        for (const x of [e, e.parentElement, e.previousElementSibling, e.nextElementSibling, e.firstElementChild, e.lastElementChild]) { if (!x || seen.has(x)) continue; seen.add(x); const j = L_id(x), r0 = F.base.get(j); if (skip?.has(j)) continue
          if (r0) { const r = x.getBoundingClientRect(); if (!same(r0, r.width || r.height ? [r.left - o.x, r.top - o.y, r.width, r.height] : [0, 0, 0, 0])) return false }
          if (F.text.has(j)) { let i = 0; for (const k of x.childNodes) if (k.nodeType === 3 && /\S/.test(k.nodeValue)) { if (!same(F.base.get(j + 't' + i++), L.textRect(k, o) || [])) return false } else if (k.nodeType === 3) i++ } } } }
    return true
  }
  const L_id = x => { const v = x.getAttribute('data-n'); return v === null ? undefined : /^\d+$/.test(v) ? +v : v }
  /** Is the page still the same everywhere, looking closely at `ids`? */
  function unchanged(ids, { skip } = {}) {
    S.trials++
    if (S.big && !near(ids || [], skip)) return false
    for (let q = 0; q < S.frames.length; q++) {
      const F = S.frames[(q + hot) % S.frames.length], fail = () => { hot = (q + hot) % S.frames.length; return false }
      if (ids) for (const id of ids) { const e = F.el.get(id); if (!e?.isConnected || skip?.has(id) || !F.paint.has(id)) continue; const p = paint(F, e), o = F.paint.get(id); if (p !== o) return fail(); if (F.clip.get(id) && clips(F, id, e) !== F.clip.get(id)) return fail() }
      const now = boxes(F)
      for (const [k, r] of F.base) { const id = typeof k === 'string' && k !== 'root' ? (k.includes('::') ? k.replace(/t\d+$/, '') : +k.split('t')[0]) : k; if (skip?.has(id)) continue; if (!same(r, now.get(k))) return fail() }
    }
    return true
  }
  /**
   * After an undone trial the page must match the baseline again. If it does not, by less than a pixel, the browser has merely settled
   * (text is shaped a hair differently after its first relayout) and the baseline is stale: measure anew. Returns true if it did.
   */
  function restale() {
    let stale = false
    for (const F of S.frames) { const now = boxes(F); for (const [k, r] of F.base) if (!same(r, now.get(k))) { const q = now.get(k); if (!q || r.some((v, i) => Math.abs(v - q[i]) > 1)) return false; stale = true } }
    if (stale) { S.frames.forEach(rebase); S.settled = (S.settled || 0) + 1 }
    return stale
  }
  const below = ids => { const out = new Set(ids); for (const id of ids) { const go = n => n.kids.forEach(k => { if (k.id !== undefined) { out.add(k.id); go(k) } }); const n = S.nodes.get(id); n && go(n) } return out }
  const FLOWS = new Set(INHERIT_LIST)
  /** Turns declarations off; keeps them off only if nothing visible changes at any width. */
  function drop(list, soft) {
    const rules = new Set(list.map(x => x[0])), g = [...rules][0].g, members = (S.groups.get(g) || []).map(n => n.id)
    list.forEach(([, d]) => { d.on = false }); rules.forEach(write)
    const ok = unchanged(list.some(([, d]) => FLOWS.has(d.prop) || d.prop.startsWith('--')) ? below(members) : members)
    if (!ok) { list.forEach(([, d]) => { d.on = true }); rules.forEach(write); if ((S.settled || 0) < 6 && (S.fails = (S.fails || 0) + 1) % (S.big ? 60 : 8) === 1 && restale()) return drop(list, soft) } else { S.dead += list.length; for (const [r, d] of list) S.removed.push({ r, d, soft, ids: members }) }
    return ok
  }
  // Tried first: lines that most often do nothing. Tried last: the ones a reader would expect to carry the layout.
  const LAST = ['font-size', 'gap', 'row-gap', 'column-gap', 'max-width', 'grid-template-columns', 'display', 'padding-top', 'padding-left', 'padding-bottom', 'padding-right', 'margin-top', 'margin-bottom', 'flex-direction', 'font-family', 'color', 'background-color']
  const FIRST = ['z-index', 'isolation', 'min-width', 'min-height', 'height', 'width', 'flex-shrink', 'flex-grow', 'flex-basis', 'align-self', 'justify-self', 'order', 'position', 'top', 'right', 'bottom', 'left', 'vertical-align', 'white-space', 'text-align', 'align-content', 'justify-items', 'overflow-x', 'overflow-y', 'box-sizing', 'max-height', 'float']
  const weight = p => FIRST.includes(p) ? FIRST.indexOf(p) - 100 : LAST.includes(p) ? 100 - LAST.indexOf(p) : 0
  const STACK = new Set(['z-index', 'isolation', 'position'])
  function prune({ budget = 30000, only } = {}) {
    const t0 = D(); let left = 0
    for (const [g, rules] of S.byGroup) {
      if (only && !only.has(g)) continue
      const members = (S.groups.get(g) || []).filter(n => S.frames[0].el.get(n.id)?.isConnected); if (!members.length) continue
      // A shorthand stands or falls as one, so "padding: 24px" never turns into three odd sides.
      const units = new Map()
      // Font smoothing shows on a Mac only, where we are not looking; it stays once, on the body. So does the page colour, which we do not measure.
      const mac = members[0].tag === 'BODY'
      for (const r of rules) for (const d of r.decls) if (d.on && !d.fixed && !(mac && /^(-webkit-font-smoothing|background)/.test(d.prop))) { const k = `${r.i}|${/^font|^line-height|^background-|^border-image/.test(d.prop) ? d.prop : (d.prop.match(/^border-(top|right|bottom|left)-(width|style|color)$/)?.[1] || d.unit)}`; (units.get(k) ?? units.set(k, []).get(k)).push([r, d]) }
      // Everything of one property across conditions first: a whole decision may be idle.
      const byProp = new Map(); for (const u of units.values()) { const k = u.map(x => x[1].prop).join(); (byProp.get(k) ?? byProp.set(k, []).get(k)).push(u) }
      const list = [...byProp.values()].sort((a, b) => weight(a[0][0][1].prop) - weight(b[0][0][1].prop))
      // Most lines of most groups are idle, so try them all at once and halve on failure.
      const sweep = (l, soft) => {
        if (!l.length) return
        if (D() - t0 > budget) { left += l.length; return }
        if (drop(l.flat(2), soft)) return
        if (l.length === 1) { if (l[0].length > 1) for (const u of l[0]) drop(u, soft); return }
        const h = l.length >> 1; sweep(l.slice(0, h), soft); sweep(l.slice(h), soft)
      }
      // Boxes cannot tell who is painted on top. Take stacking lines out on trust; the pixel check afterwards puts back what mattered.
      const trust = us => us.flat().some(x => STACK.has(x[1].prop))
      sweep(list.filter(us => !trust(us)), false); sweep(list.filter(trust), true)
    }
    return { trials: S.trials, dead: S.dead, left, ms: Math.round(D() - t0) }
  }

  // ---- markup
  const live = n => S.nodes.has(n.id)
  const visibleIn = id => S.frames.some(F => { const o = rootEl(F).getBoundingClientRect(); let e = F.el.get(id); const rs = []; if (F.base.has(id)) rs.push(F.base.get(id)); for (const [k, r] of F.base) if (typeof k === 'string' && k !== 'root' && (k.includes('::') ? k.replace(/t\d+$/, '') : +k.split('t')[0]) === id) rs.push(r)
    return rs.some(r => { let [x0, y0, x1, y1] = [Math.max(r[0], 0), Math.max(r[1], 0), Math.min(r[0] + r[2], o.width), Math.min(r[1] + r[3], o.height)]
      let free = F.win.getComputedStyle(e).position // what is placed absolutely is not cut off before its containing block
      for (let p = e.parentElement; p && p !== F.d.body; p = p.parentElement) { const c = F.win.getComputedStyle(p), turned = ['transform', 'translate', 'rotate', 'scale', 'filter', 'backdropFilter', 'perspective'].some(k => c[k] && c[k] !== 'none'), holds = turned || free !== 'fixed' && c.position !== 'static' || !/absolute|fixed/.test(free); if (holds) free = c.position; if (c.opacity === '0' || c.visibility === 'hidden' && F.win.getComputedStyle(e).visibility === 'hidden') return false; if (holds && (c.overflowX !== 'visible' || c.overflowY !== 'visible')) { const q = p.getBoundingClientRect(); x0 = Math.max(x0, q.left - o.left); y0 = Math.max(y0, q.top - o.top); x1 = Math.min(x1, q.right - o.left); y1 = Math.min(y1, q.bottom - o.top) } }
      const c = F.win.getComputedStyle(e); if (c.opacity === '0' || c.visibility === 'hidden') return false
      return x1 - x0 > 0.4 && y1 - y0 > 0.4 && !(r[2] <= 1.5 && r[3] <= 1.5) }) })
  const any = (n, f) => f(n) || n.kids.some(k => k.id !== undefined && any(k, f))
  const forget = n => { S.nodes.delete(n.id); for (const F of S.frames) { F.el.delete(n.id); F.paint.delete(n.id); F.clip.delete(n.id); for (const k of [...F.base.keys()]) if (k === n.id || (typeof k === 'string' && k !== 'root' && k.replace(/t\d+$/, '') === String(n.id))) F.base.delete(k) } n.kids.forEach(k => k.id !== undefined && forget(k)) }
  const detach = n => { const p = n.parent, i = p.kids.indexOf(n), back = S.frames.map(F => { const e = F.el.get(n.id), m = F.d.createComment(''); e.replaceWith(m); return [m, e] }); p.kids.splice(i, 1); return () => { p.kids.splice(i, 0, n); back.forEach(([m, e]) => m.replaceWith(e)) } }
  const retrack = () => { for (const F of S.frames) F.track = F.track.filter(([id]) => S.nodes.has(id)) }
  function remove(ns) { const skip = new Set(), all = n => { skip.add(n.id); n.kids.forEach(k => k.id !== undefined && all(k)) }; ns.forEach(all)
    const undo = ns.map(detach); if (unchanged(null, { skip })) { ns.forEach(forget); retrack(); regroup(); return true } undo.reverse().forEach(u => u()); return false }
  const regroup = () => { S.groups = new Map(); for (const n of S.nodes.values()) if (n.g !== undefined) (S.groups.get(n.g) ?? S.groups.set(n.g, []).get(n.g)).push(n) }

  /** Removes elements nobody can see at any width. Returns how many, and how many of those were merely off-screen content. */
  function sweepHidden() {
    let hidden = 0, off = 0; const count = n => 1 + n.kids.reduce((s, k) => s + (k.id !== undefined ? count(k) : 0), 0)
    const go = n => { const more = new Map(); for (const k of [...n.kids].reverse()) { // from the end, so that taking one away moves none of the others
      if (k.id === undefined) continue; if (k.outer || k.root || any(k, x => visibleIn(x.id))) { go(k); continue }
      const c = count(k), content = any(k, x => S.frames.some(F => F.text.has(x.id) || F.paint.get(x.id)?.[0] === 'R')); if (remove([k])) { hidden += c; if (content) { off += c; more.set(k.tag, (more.get(k.tag) || 0) + 1) } } }
      // A strip of logos or cards that runs out of view: say how long it really is.
      for (const [tag, c] of more) if (c > 2 && n.kids.filter(k => k.tag === tag).length > 1) n.more = c }
    go(S.spec.tree); return { hidden, off }
  }
  const paints = n => S.frames.some(F => F.paint.get(n.id))
  /** Dissolves wrappers. Works on whole groups so siblings keep one shape. */
  function unwrap({ budget = 15000 } = {}) {
    const t0 = D(); let gone = 0
    gone += hollow()
    for (let again = true, round = 0; again && round < 4 && D() - t0 < budget; round++) { again = false
      // Elements without any style of their own have nothing in common, so they are tried by kind: a bare span with words in it must not save every bare wrapper.
      const kinds = [...S.groups].flatMap(([g, l]) => { if ((S.byGroup.get(g) || []).some(r => r.decls.some(d => d.on))) return [[g, null]]; const by = new Map(); for (const n of l) { const k = [n.tag, n.cls, n.parent?.g].join('|'); (by.get(k) ?? by.set(k, []).get(k)).push(n) } return [...by.values()].map(x => [g, x]) })
      for (const [g, some] of kinds) {
        if ((S.byGroup.get(g) || []).some(r => r.decls.some(d => d.at))) continue // it sticks when the page is scrolled
        const ns = (some || S.groups.get(g) || []).filter(live); if (!ns.length || ns[0].tag === 'BODY' || ns.some(n => n.root || n.pseudo || n.svg || /^(IMG|INPUT|BUTTON|A|LI|TEXTAREA|SELECT|BR|TR|TD|TBODY)$/.test(n.tag))) continue
        if (ns.some(n => n.kids.length === 0)) { if (ns.every(n => n.kids.length === 0) && !ns.some(paints) && remove(ns)) { gone += ns.length; again = true } continue }
        if (ns.some(n => S.frames.some(F => F.text.has(n.id)) && n.parent.kids.length > 1 && !/^(SPAN|STRONG|EM|B|I)$/.test(n.tag))) continue
        if (/^(H\d|P|UL|OL|BLOCKQUOTE|FIGURE|FORM|SECTION|ARTICLE|NAV|HEADER|FOOTER)$/.test(ns[0].tag) && !(ns.every(n => n.kids.length === 1 && n.kids[0].id !== undefined && /^(UL|OL|H\d|SECTION)$/.test(n.kids[0].tag)))) continue
        if (!ns.some(paints) && dissolve(ns)) { gone += ns.length; again = true; continue }
        // One child each, all alike: let the pair become one element carrying both sets of lines.
        const cs = ns.map(n => n.kids.length === 1 && n.kids[0].id !== undefined && !n.kids[0].pseudo ? n.kids[0] : null)
        if (cs.every(Boolean) && new Set(cs.map(c => c.g)).size === 1 && S.groups.get(cs[0].g).length === cs.length && !cs[0].root) {
          if (fuse(ns, cs, true) || fuse(ns, cs, false)) { gone += ns.length; again = true }
        }
      } }
    return { gone, ms: Math.round(D() - t0) }
  }
  /** <p><span>words</span></p>, where the span adds nothing: the words move up. */
  function hollow() {
    let n = 0
    for (const k of [...S.nodes.values()]) {
      const p = k.parent; if (!p || p.id === undefined || p.outer || k.root || k.pseudo || k.svg || !/^(SPAN|DIV|FONT)$/.test(k.tag) || p.kids.length !== 1 || !S.nodes.has(p.id) || !/^(P|H\d|DIV|SPAN|LI|A|BUTTON|STRONG|EM)$/.test(p.tag) || S.frames.some(F => !F.text.has(k.id) || F.paint.get(k.id)?.[0] !== 'T')) continue
      if ((S.byGroup.get(k.g) || []).some(r => r.decls.some(d => d.on && !FLOWS.has(d.prop)))) continue
      const back = S.frames.map(F => { const e = F.el.get(k.id), up = F.el.get(p.id), ch = [...e.childNodes]; e.replaceWith(...ch); return [e, up, ch] })
      const ok = S.frames.every((F, i) => { const O = rootEl(F).getBoundingClientRect(), o = { x: O.left, y: O.top }; let j = 0
        const look = paint(F, back[i][1]).split('¦'), want = F.paint.get(k.id).split('¦'), kept = (F.paint.get(p.id) || '').split('¦')
        if (!want.slice(1).every(w => look.includes(w)) || !kept.slice(1).every(w => look.includes(w)) || Math.abs(O.height - F.base.get('root')[3]) > T) return false
        for (const t of back[i][2]) if (t.nodeType === 3) { if (/\S/.test(t.nodeValue) && !same(F.base.get(k.id + 't' + j), L.textRect(t, o) || [])) return false; j++ }
        return true }) && unchanged(null, { skip: new Set([k.id]) })
      if (ok) { p.kids = k.kids; p.kids.forEach(x => { if (x.id !== undefined) x.parent = p }); p.cls = `${p.cls || ''} ${k.cls || ''}`.trim(); k.kids = []; forget(k); n++ } else for (const [e, up, ch] of back) { up.replaceChildren(e); e.append(...ch) }
    }
    if (n) { retrack(); S.frames.forEach(rebase); regroup() }
    return n
  }
  const locked = g => new Set((S.byGroup.get(g) || []).flatMap(r => r.decls.filter(d => d.on && d.fixed).map(d => d.prop)))
  function dissolve(ns) {
    if (locked(ns[0].g).size) return false // it holds its place in the stack
    const undo = ns.map(n => { const p = n.parent, i = p.kids.indexOf(n), marks = S.frames.map(F => { const e = F.el.get(n.id), ch = [...e.childNodes]; const m = F.d.createComment(''); e.replaceWith(m, ...ch); return [e, m, ch] })
      p.kids.splice(i, 1, ...n.kids); n.kids.forEach(k => { if (k.id !== undefined) k.parent = p })
      return () => { p.kids.splice(i, n.kids.length, n); n.kids.forEach(k => { if (k.id !== undefined) k.parent = n }); marks.forEach(([e, m, ch]) => { m.replaceWith(e); e.append(...ch) }) } })
    const skip = new Set(ns.map(n => n.id)), ids = below(ns.flatMap(n => n.kids.filter(k => k.id !== undefined).map(k => k.id)))
    // Bare text moving into the parent changes whose text it is; only elements may move.
    const textMoves = ns.some(n => n.kids.some(k => k.text !== undefined && /\S/.test(k.text)))
    if (!textMoves && unchanged(ids, { skip })) { for (const n of ns) { const k = n.kids; n.kids = []; forget(n); n.kids = k } S.frames.forEach(F => F.d.querySelectorAll('*').length); retrack(); regroup(); return true }
    undo.reverse().forEach(u => u()); return false
  }
  /** Parent and only child become one element (the child's tag unless it is a plain div/span). childWins decides clashes. */
  function fuse(ns, cs, childWins) {
    const pg = ns[0].g, cg = cs[0].g, pr = S.byGroup.get(pg) || [], cr = S.byGroup.get(cg) || []
    if (S.groups.get(pg).length !== ns.length) return false
    const pl = locked(pg), cl = locked(cg); if (pl.size && cl.size || (childWins ? pl : cl).size && [...(childWins ? pl : cl)].some(p => (childWins ? cr : pr).some(r => r.decls.some(d => d.on && d.prop === p)))) return false
    const vis = n => S.frames.some(F => 'BR'.includes(F.paint.get(n.id)?.[0] || 'x')); if (ns.some(vis) && cs.some(vis)) return false
    // Write the parent's lines into the child's rules (creating condition slots needs a remount, so require the slot to exist).
    const has = new Set(cr.flatMap(r => r.decls.filter(d => d.on).map(d => d.prop))), ph = new Set(pr.flatMap(r => r.decls.filter(d => d.on).map(d => d.prop))), before = cr.map(r => [r, [...r.decls], r.decls.map(d => d.on)])
    for (const r of pr) { const on = r.decls.filter(d => d.on); if (!on.length) continue; const slot = cr.find(x => x.cond === r.cond); if (!slot) { before.forEach(([r, d]) => { r.decls = d }); return false }
      for (const d of on) { if (childWins && has.has(d.prop)) continue; slot.decls.push({ ...d, on: true, unit: `p${d.unit}` }) } }
    if (!childWins) for (const r of cr) r.decls.forEach((d, i) => { if (i < before.find(b => b[0] === r)[1].length && ph.has(d.prop)) d.on = false })
    cr.forEach(write)
    const undo = ns.map(n => { const c = n.kids[0], p = n.parent, i = p.kids.indexOf(n), back = S.frames.map(F => { const e = F.el.get(n.id), x = F.el.get(c.id); e.replaceWith(x); return [e, x] }); p.kids[i] = c; c.parent = p
      return () => { p.kids[i] = n; c.parent = n; back.forEach(([e, x]) => { x.replaceWith(e); e.append(x) }) } })
    const skip = new Set([...ns, ...cs].map(n => n.id)), F0 = S.frames
    // The fused element must look like whichever of the two was painted, in the same place.
    const painted = ns.some(paints) && !cs.some(vis) ? ns : cs
    const okFuse = () => F0.every(F => ns.every((n, i) => { const src = painted[i].id, e = F.el.get(cs[i].id), want = F.paint.get(src) || '', other = F.paint.get(painted === ns ? cs[i].id : n.id) || '', now = paint(F, e)
      if (want[0] === 'B' || want[0] === 'R') { const o = rootEl(F).getBoundingClientRect(), r = e.getBoundingClientRect(); if (!same(F.base.get(src), [r.left - o.left, r.top - o.top, r.width, r.height])) return false }
      return other && want ? [...want.slice(1).split('¦'), ...other.slice(1).split('¦')].sort().join() === now.slice(1).split('¦').sort().join() : now.slice(1) === (want || other).slice(1) }))
    const textsOk = () => F0.every(F => { const now = boxes(F); return cs.every(c => [...F.base].filter(([k]) => typeof k === 'string' && k.replace(/t\d+$/, '') === String(c.id) && k !== 'root').every(([k, r]) => same(r, now.get(k)))) })
    const ids = below(cs.map(n => n.id)); if (unchanged(ids, { skip }) && okFuse() && textsOk()) {
      for (const n of ns) { const k = n.kids; n.kids = []; forget(n); n.kids = k }
      for (const [i, c] of cs.entries()) { if (/^(DIV|SPAN)$/.test(c.tag) && !/^(DIV|SPAN)$/.test(ns[i].tag)) c.retag = ns[i].tag; c.cls = `${c.cls || ''} ${ns[i].cls || ''}`.trim(); c.label ||= ns[i].label }
      S.byGroup.delete(pg); S.frames.forEach(rebase); regroup(); return true }
    undo.reverse().forEach(u => u()); before.forEach(([r, d, on]) => { r.decls = d; d.forEach((x, i) => { x.on = on[i] }) }); cr.forEach(write); return false
  }
  /** Headline split into a span per word or letter for an animation: put the sentence back together if it sits the same. */
  function joinText() {
    let n = 0; const flat = x => x.kids.every(k => k.text !== undefined || (/^(SPAN|DIV|BR|I|B|EM)$/.test(k.tag) && !k.pseudo && k.tag !== 'BR' && !paintsBox(k) && flat(k)))
    const paintsBox = k => S.frames.some(F => 'BR'.includes(F.paint.get(k.id)?.[0] || 'x')), cnt = x => x.kids.reduce((s, k) => s + (k.id !== undefined ? 1 + cnt(k) : 0), 0), str = x => x.kids.map(k => k.text !== undefined ? k.text : str(k)).join('')
    const styles = x => new Set(S.frames.flatMap(F => { const o = []; const go = y => { if (F.text.has(y.id)) o.push(F.w + F.paint.get(y.id)); y.kids.forEach(k => k.id !== undefined && go(k)) }; go(x); return o })).size
    const go = x => { if (x.id === undefined) return
      if (x.kids.length && cnt(x) >= 3 && flat(x) && styles(x) <= S.frames.length) {
        const union = F => { const o = rootEl(F).getBoundingClientRect(); let a = [1e9, 1e9, -1e9, -1e9]; const tw = F.d.createTreeWalker(F.el.get(x.id), 4); for (let t; (t = tw.nextNode());) { if (!/\S/.test(t.nodeValue)) continue; const r = L.textRect(t, { x: o.left, y: o.top }); if (r) a = [Math.min(a[0], r[0]), Math.min(a[1], r[1]), Math.max(a[2], r[0] + r[2]), Math.max(a[3], r[1] + r[3])] } return a }
        const was = S.frames.map(union), ids = new Set(); const all = k => { if (k.id !== undefined) { ids.add(k.id); k.kids.forEach(all) } }; x.kids.forEach(all)
        for (const joiner of ['', ' ']) {
          const text = (joiner ? x.kids.map(k => k.text !== undefined ? k.text : str(k)).join(' ') : str(x)).replace(/\s+/g, ' ').trim(), saved = S.frames.map(F => { const e = F.el.get(x.id), c = [...e.childNodes]; e.textContent = text; return [e, c] })
          const ok = S.frames.every((F, i) => { const u = union(F); return u.every((v, j) => Math.abs(v - was[i][j]) < 1.6) }) && unchanged(null, { skip: new Set([...ids, x.id]) })
          if (ok) { x.kids.forEach(k => k.id !== undefined && forget(k)); x.kids = [{ text }]; S.frames.forEach(rebase); regroup(); n++; return }
          saved.forEach(([e, c]) => e.replaceChildren(...c))
        }
      }
      x.kids.forEach(go) }
    go(S.spec.tree); return n
  }

  // ---- pixel check, driven from outside: show one frame, take a picture, restore what turns out to matter
  function show(i, y) { S.frames.forEach((F, j) => { F.f.style.visibility = i === j ? 'visible' : 'hidden' }); const F = S.frames[i], r = rootEl(F).getBoundingClientRect(), top = r.top + F.win.scrollY; F.win.scrollTo({ top: top + y, behavior: 'instant' })
    const q = rootEl(F).getBoundingClientRect(); return { x: Math.max(0, q.left), y: q.top + y, w: Math.min(q.width, F.w - Math.max(0, q.left)), h: q.height, vh: F.win.innerHeight } }
  /** cells: per frame, the changed 16px squares as [x, y] in section coordinates. Puts back removed lines whose elements lie there. */
  function blame(cells) {
    const hits = (F, id, list) => { const e = F.el.get(id); if (!e?.isConnected) return false; const o = rootEl(F).getBoundingClientRect(), rs = [e, ...e.querySelectorAll('*')].map(x => x.getBoundingClientRect()); return list.some(([x, y]) => rs.some(r => r.left - o.left < x + 16 && r.right - o.left > x && r.top - o.top < y + 16 && r.bottom - o.top > y)) }
    const lying = S.removed.filter(x => !x.d.on && !S.tried.has(x) && S.byGroup.get(x.r.g)?.includes(x.r) && S.frames.some((F, i) => cells[i].length && x.ids.some(id => hits(F, id, cells[i]))))
    let back = lying.filter(x => x.soft)
    if (!back.length && lying.length) { // not a question of stacking: suspect the smallest element on the spot
      const area = x => Math.min(...x.ids.flatMap(id => S.frames.map(F => { const r = F.el.get(id)?.getBoundingClientRect(); return r?.width ? r.width * r.height : 1e9 }))), g = lying.map(x => [area(x), x]).sort((a, b) => a[0] - b[0])[0][1].r.g
      back = lying.filter(x => x.r.g === g)
    }
    if (back.length) { for (const x of back) { x.d.on = true; S.tried.add(x); S.dead-- } S.last = back; new Set(back.map(x => x.r)).forEach(write); return { back: back.length, soft: !!back[0].soft, what: back.slice(0, 40).map(x => `${x.ids[0]} ${x.r.cond} ${x.d.prop}:${x.d.text}`) } }
    return { back: 0 }
  }
  /** For debugging: what the page differs in right now from what was recorded. */
  const diffNow = () => S.frames.flatMap(F => { const now = boxes(F), o = []; for (const [k, r] of F.base) if (!same(r, now.get(k))) o.push(`${F.w} ${k} ${r.map(v => Math.round(v * 10) / 10)} -> ${now.get(k)?.map(v => Math.round(v * 10) / 10)}`); for (const [id, e] of F.track) { const p = paint(F, e); if (p !== F.paint.get(id)) o.push(`${F.w} ${id} ${F.paint.get(id)} => ${p}`) } return o })
  /** The last guess did not help: take those lines out again. */
  const undoBlame = () => { for (const x of S.last || []) { x.d.on = false; S.dead++ } new Set((S.last || []).map(x => x.r)).forEach(write) }
  /** The lines last put back, and a switch for some of them: outside, pictures decide which of them were needed. */
  const keepBlame = () => { S.kept = [...(S.kept || []), ...S.last]; S.last = [] }, restored = () => (S.kept || []).length
  /** What the pictures asked for stays, whatever the boxes say later. */
  const lockKept = () => { for (const x of S.kept || []) if (x.d.on) x.d.fixed = true; S.kept = []; S.tried.clear() }
  const flip = (from, to, on) => { const l = S.kept.slice(from, to); for (const x of l) { if (x.d.on !== on) S.dead += on ? -1 : 1; x.d.on = on } new Set(l.map(x => x.r)).forEach(write) }
  const snapshot = props => S.frames.map(F => L.snap(F.d.body.querySelector('[data-ref-root]'), { attrs: false, ...(props && { props }) }))
  const outerInfo = () => S.frames.map(F => { const r = rootEl(F).getBoundingClientRect(); return [r.left, r.width, r.height] })
  /** A long drawing becomes a picture file, and pictures are held to the width of their box. Would that make this one smaller? */
  const squeezed = e => { if (!e?.isConnected) return false; const w = e.getBoundingClientRect().width, was = e.style.maxWidth; e.style.maxWidth = '100%'; const now = e.getBoundingClientRect().width; e.style.maxWidth = was; return now < w - 0.1 }
  const result = () => { for (const n of S.nodes.values()) { if (n.svg) n.bound = S.frames.some(F => squeezed(F.el.get(n.id))); let c; for (const F of S.frames) { const e = F.el.get(n.id); if (!e?.isConnected) continue; c = F.win.getComputedStyle(e); if (c.display !== 'none') break } if (c) { n.disp = c.display; n.inline = /^inline|^contents/.test(c.display); if (/pre|break-spaces/.test(c.whiteSpaceCollapse + c.whiteSpace)) n.pre = true } }
    const strip = n => n.text !== undefined ? { text: n.text } : { ...n, parent: undefined, kids: n.kids.map(strip) }; return { tree: strip(S.spec.tree), rules: S.rules.filter(r => S.groups.has(r.g)).map(r => ({ g: r.g, cond: r.cond, decls: r.decls.filter(d => d.on).map(({ prop, text, unit }) => ({ prop, text, unit })) })), trials: S.trials } }
  return { mount, diffNow, show, blame, undoBlame, keepBlame, lockKept, restored, flip, prune, unwrap, sweepHidden, joinText, snapshot, outerInfo, result, get S() { return S } }
}

/** Opens a lab page on a private origin whose files come from `dir`. */
export async function openLab(browser, serve, inherited, width = 0) {
  const page = await browser.newPage({ viewport: { width: Math.max(1600, width), height: 1000 } })
  await serve(page)
  await page.goto('http://magpie.test/lab.html')
  await page.evaluate(`window.L = ${LIB_SOURCE}; window.lab = (${String(labPage).replace('INHERIT_LIST', JSON.stringify(inherited))})(window.L)`)
  return page
}

/** Pictures of the draft at every width, as raw pixels. */
export async function labShots(page, widths) {
  const out = []
  for (let i = 0; i < widths.length; i++) {
    const parts = []; let s, W, H
    for (let y = 0; ;) { s = await page.evaluate(([i, y]) => lab.show(i, y), [i, y]); W ??= Math.max(1, Math.floor(s.w)); H ??= Math.max(1, Math.min(9000, Math.floor(s.h))); const h = Math.floor(Math.min(s.vh - s.y, H - y)); if (h < 1 || s.y < -1) break
      const b = await steady(() => page.screenshot({ clip: { x: s.x, y: Math.max(0, s.y), width: W, height: h }, animations: 'allow', caret: 'hide' })); parts.push(await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true })); y += h; if (y >= H) break }
    out.push({ w: parts[0]?.info.width ?? 0, data: Buffer.concat(parts.map(p => p.data)) })
  }
  return out
}
/** 16px squares that differ visibly between two sets of pictures, per width: [x, y, by how much]. */
export function changedCells(a, b) {
  return a.map((p, i) => { const q = b[i], seen = new Map(), n = Math.min(p.data.length, q.data.length) / 3
    if (p.w !== q.w) return [[0, 0, 1e6]]
    for (let k = 0; k < n; k++) { const j = k * 3, d = Math.max(Math.abs(p.data[j] - q.data[j]), Math.abs(p.data[j + 1] - q.data[j + 1]), Math.abs(p.data[j + 2] - q.data[j + 2])); if (d > 5) { const c = ((k % p.w) >> 4) + ',' + (((k / p.w) | 0) >> 4); const s = seen.get(c); if (s) { s[0]++; s[1] += d } else seen.set(c, [1, d]) } }
    return [...seen].filter(([, s]) => s[0] > 1).map(([c, s]) => [...c.split(',').map(v => v * 16), s[1]]) })
}
// A square that is off by a hair can still lose a line. So it counts how many squares there are, and by how much they are off.
export const squares = c => c.reduce((s, x) => s + x.length, 0), hurt = c => c.flat().reduce((s, x) => s + x[2], 0)
/** Is b clearly nearer to the first pictures than a? And is b as near as a, but for a few pale pixels? */
export const better = (a, b) => squares(b) <= squares(a) * 0.9 || hurt(b) <= hurt(a) * 0.9, asGood = (a, b) => squares(b) <= squares(a) + 2 && hurt(b) <= hurt(a) + 300
