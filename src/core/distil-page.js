// Runs inside pages: the live one while capturing, and the draft's iframes while pruning and checking.
// Everything lives in one function because it is sent across as source text.
export const PROPS = `align-content align-items align-self animation-delay animation-direction animation-duration animation-iteration-count animation-name animation-timing-function appearance aspect-ratio
backdrop-filter background-attachment background-blend-mode background-clip background-color background-image background-origin background-position-x background-position-y background-repeat background-size
border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style border-bottom-width border-collapse border-image-source border-left-color border-left-style border-left-width
border-right-color border-right-style border-right-width border-spacing border-top-color border-top-left-radius border-top-right-radius border-top-style border-top-width bottom box-shadow box-sizing
clear clip-path color column-count column-gap column-width container-name container-type content corner-shape direction display fill fill-opacity filter flex-basis flex-direction flex-grow flex-shrink flex-wrap float
font-family font-feature-settings font-kerning font-optical-sizing font-size font-stretch font-style font-variant-caps font-variant-ligatures font-variant-numeric font-variation-settings font-weight
grid-auto-columns grid-auto-flow grid-auto-rows grid-column-end grid-column-start grid-row-end grid-row-start grid-template-areas grid-template-columns grid-template-rows
height hyphens inset isolation justify-content justify-items justify-self left letter-spacing line-height list-style-position list-style-type margin-bottom margin-left margin-right margin-top
mask-clip mask-composite mask-image mask-position-x mask-position-y mask-repeat mask-size max-height max-width min-height min-width mix-blend-mode object-fit object-position opacity order
outline-color outline-offset outline-style outline-width overflow-wrap overflow-x overflow-y padding-bottom padding-left padding-right padding-top perspective perspective-origin position right rotate row-gap scale
stroke stroke-width tab-size text-align text-decoration-color text-decoration-line text-decoration-style text-decoration-thickness text-indent text-overflow text-shadow text-transform text-underline-offset text-wrap-mode text-wrap-style
top transform transform-origin transform-style translate vertical-align visibility white-space-collapse width word-break word-spacing writing-mode z-index zoom
-webkit-box-orient -webkit-font-smoothing -webkit-line-clamp -webkit-text-fill-color -webkit-text-stroke-color -webkit-text-stroke-width`.split(/\s+/)

export const INHERITED = `border-collapse border-spacing color direction fill fill-opacity font-family font-feature-settings font-kerning font-optical-sizing font-size font-stretch font-style font-variant-caps font-variant-ligatures
font-variant-numeric font-variation-settings font-weight hyphens letter-spacing line-height list-style-position list-style-type overflow-wrap stroke stroke-width tab-size text-align text-indent text-shadow text-transform text-wrap-mode
text-wrap-style visibility white-space-collapse word-break word-spacing writing-mode -webkit-font-smoothing -webkit-text-fill-color -webkit-text-stroke-color -webkit-text-stroke-width cursor pointer-events text-rendering text-wrap white-space
font font-variant list-style font-synthesis text-size-adjust quotes text-underline-position font-palette text-underline-offset`.split(/\s+/)

export function pageLib(PROPS) {
  const REPLACED = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'INPUT', 'TEXTAREA', 'SELECT', 'OBJECT', 'EMBED', 'svg', 'PROGRESS', 'METER'])
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'TITLE', 'HEAD', 'BASE'])
  const PSEUDO = ['::before', '::after']
  const ids = new WeakMap(), els = []
  const idOf = el => { let i = ids.get(el); if (i === undefined) { i = el.dataset?.n !== undefined && el.ownerDocument !== document ? (isNaN(+el.dataset.n) ? el.dataset.n : +el.dataset.n) : els.length; ids.set(el, i); els[i] = el } return i }
  const kidsOf = el => {
    if (REPLACED.has(el.tagName)) return []
    const src = el.shadowRoot ? el.shadowRoot.childNodes : el.tagName === 'SLOT' && el.assignedNodes().length ? el.assignedNodes({ flatten: true }) : el.childNodes
    return [...src].filter(k => k.nodeType === 3 || (k.nodeType === 1 && !SKIP.has(k.tagName)))
  }
  const parentOf = el => el.assignedSlot || el.parentElement || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null)
  const r1 = n => Math.round(n * 100) / 100
  const textRect = (node, O) => {
    const R = node.ownerDocument.createRange(); R.selectNodeContents(node)
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, lines = 0, last = -1e9, from, to
    for (const r of R.getClientRects()) { if (!r.width && !r.height) continue
      if (r.top > last + 1.5) { lines++; last = Math.max(last, r.top + r.height * 0.5) }
      x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); from ??= r.left; to = r.right }
    // The box of a paragraph hides where its first line starts and its last line ends, so those are kept too.
    return lines ? [r1(x0 - O.x), r1(y0 - O.y), r1(x1 - x0), r1(y1 - y0), lines, r1(from - O.x), r1(to - O.x)] : null
  }
  // Unrendered elements report 0,0 of the viewport, which would seem to move as the page scrolls.
  const rectOf = (el, O) => { const r = el.getBoundingClientRect(); return !r.width && !r.height && !r.left && !r.top ? [0, 0, 0, 0] : [r1(r.left - O.x), r1(r.top - O.y), r1(r.width), r1(r.height)] }

  /**
   * How an element is stretched and turned where it is painted, by its own transform and those around it: [a, b, c, d] as in matrix(), without where that moves it.
   * Computed sizes do not know of it: type of 85px inside something drawn at half its size is 42px on the screen. known: a Map to look things up in again.
   */
  function turn(e, known) {
    if (!e || e.nodeType !== 1) return [1, 0, 0, 1]
    if (known.has(e)) return known.get(e)
    const up = turn(parentOf(e), known), c = getComputedStyle(e), none = v => !v || v === 'none'; let out = up
    if (!(none(c.transform) && none(c.scale) && none(c.rotate)) && !/^(inline|contents)$/.test(c.display)) {
      const r = none(c.rotate) ? [] : c.rotate.split(' '), s = none(c.scale) ? [] : c.scale.split(' '), m = new DOMMatrixReadOnly([r.length === 1 ? `rotate(${r[0]})` : r.length === 2 ? `rotate${r[0].toUpperCase()}(${r[1]})` : r.length ? `rotate3d(${r})` : '', s.length ? `scale(${s.slice(0, 2)})` : '', none(c.transform) ? '' : c.transform].join(' '))
      const [a, b, x, y] = up; out = [a * m.a + x * m.b, b * m.a + y * m.b, a * m.c + x * m.d, b * m.c + y * m.d]
    }
    known.set(e, out); return out
  }

  /** Everything we need to know about a subtree at the current width. Strings are pooled to keep the payload small. */
  function snap(root, { attrs = true, ancestors = false, props = PROPS } = {}) {
    const view = root.ownerDocument.defaultView, pool = [], at = new Map()
    const s = v => { let i = at.get(v); if (i === undefined) { i = pool.length; pool.push(v); at.set(v, i) } return i }
    const read = c => props.map(p => s(c.getPropertyValue(p)))
    const b = root.getBoundingClientRect(), O = { x: b.left, y: b.top }, nodes = [], turns = new Map()
    const visit = (el, isAnc) => {
      const id = idOf(el), cs = view.getComputedStyle(el), n = { id, tag: el.tagName, svg: el.namespaceURI === 'http://www.w3.org/2000/svg', rect: rectOf(el, O) }, laid = el.hasAttribute(LAID)
      if (laid) el.removeAttribute(LAID); n.cs = read(cs); if (laid) el.setAttribute(LAID, '') // placed as laid out, but still written down as sticky
      const t = turn(el, turns), k = Math.sqrt(Math.abs(t[0] * t[3] - t[1] * t[2])) * (el.currentCSSZoom || 1); if (Math.abs(k - 1) > 0.002 && k > 0.02) n.scale = Math.round(k * 1e4) / 1e4
      if (attrs) { n.attrs = {}; for (const a of el.attributes) if (!/^on|^data-(mp|n$)/.test(a.name)) n.attrs[a.name] = a.value.length > 4000 && a.name !== 'style' ? '' : a.value }
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { n.scroll = [el.scrollWidth, el.clientWidth, el.scrollHeight, el.clientHeight]; const x = Math.round(el.scrollLeft), y = Math.round(el.scrollTop); if (x || y) n.at = [x, y] }
      if (el.tagName === 'IMG') { n.src = el.currentSrc || el.src; n.natural = [el.naturalWidth, el.naturalHeight] }
      if (el.tagName === 'VIDEO') { n.src = el.currentSrc; n.poster = el.poster }
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') n.value = el.value
      if (el.shadowRoot) n.shadow = true
      const host = el.getRootNode().host; if (host) n.scope = idOf(host)
      for (const p of PSEUDO) { const c = view.getComputedStyle(el, p); if (c.content !== 'none' && c.content !== 'normal') (n.pseudo ??= {})[p] = read(c) }
      nodes.push(n)
      if (isAnc) return
      n.kids = []
      for (const k of kidsOf(el)) {
        if (k.nodeType === 1) { n.kids.push(idOf(k)); visit(k) }
        else { const v = k.nodeValue; if (/[^ \t\n\r\f]/.test(v)) n.kids.push({ text: v, r: textRect(k, O) }); else if (v) n.kids.push({ text: v, r: null }) }
      }
    }
    visit(root)
    const up = []
    if (ancestors) for (let e = parentOf(root); e; e = parentOf(e)) { up.push(idOf(e)); visit(e, true) }
    // What stands around the section may draw it larger, smaller or turned. laid: its size before that.
    const by = turn(parentOf(root), turns), odd = by.some((v, i) => Math.abs(v - [1, 0, 0, 1][i]) > 5e-4), c = odd && view.getComputedStyle(root), sum = l => l.reduce((n, p) => n + (parseFloat(c[p]) || 0), 0), own = (p, l, o) => { const v = parseFloat(c[p]); return v ? r1(v + (c.boxSizing === 'border-box' ? 0 : sum(l))) : o }
    return { width: view.innerWidth, vh: view.innerHeight, root: idOf(root), up, size: [r1(b.width), r1(b.height)], left: r1(b.left), ...(odd && { turn: by, laid: [own('width', ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'], root.offsetWidth), own('height', ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'], root.offsetHeight)] }), pool, nodes }
  }

  /** A quick fingerprint of the layout and look, to tell whether two moments show the same thing. */
  function measure(root) {
    const b = root.getBoundingClientRect(), O = { x: b.left, y: b.top }, out = []
    const visit = e => { const c = getComputedStyle(e); out.push([idOf(e), ...rectOf(e, O), [c.opacity, c.color, c.backgroundColor, c.transform, c.visibility].join()]); for (const k of kidsOf(e)) if (k.nodeType === 1) visit(k) }
    visit(root); return out
  }

  /** Which of our elements each selector hits. Unknown selectors are skipped, as the browser would. */
  function match(root, selectors, up = []) {
    const out = [], anc = up.map(i => els[i]), scopes = [root.getRootNode()]
    const seek = e => { if (e.shadowRoot) scopes.push(e.shadowRoot); for (const k of e.querySelectorAll('*')) if (k.shadowRoot) seek(k), k.shadowRoot.querySelectorAll('*').forEach(x => x.shadowRoot && seek(x)) }; seek(root)
    const known = e => ids.has(e)
    selectors.forEach((q, i) => { try {
      const hit = []
      for (const sc of scopes) for (const e of sc === scopes[0] ? root.querySelectorAll(q) : sc.querySelectorAll(q)) if (known(e)) hit.push(ids.get(e))
      for (const e of [root, ...anc]) if (e.matches(q)) hit.push(ids.get(e))
      if (hit.length) out.push([i, hit])
    } catch {} })
    return out
  }

  /** Values of custom properties per element, only where they differ from the parent. */
  function vars(list, names) {
    const out = [], seen = new Map()
    for (const id of list) { const c = getComputedStyle(els[id]), p = seen.get(parentOf(els[id])), mine = {}, diff = {}
      for (const n of names) { const v = c.getPropertyValue(n).trim(); mine[n] = v; if (!p || p[n] !== v) diff[n] = v }
      seen.set(els[id], mine); if (Object.keys(diff).length) out.push([id, diff]) }
    return out
  }

  // Sticky parts sit somewhere else for every scroll position. While laid, they are where they would be on a page never scrolled,
  // so that boxes and shots agree wherever we stand. Scrolling to the top instead would switch off what is only drawn or shown in view.
  const LAID = 'data-mp-laid'; let sheet
  function lay() {
    if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(`[${LAID}]{position:relative!important;inset:auto!important;isolation:isolate!important;transition:none!important}[${LAID}=held]{inset:var(--mp-y) auto auto var(--mp-x)!important}`) }
    const go = r => { if (!r.adoptedStyleSheets.includes(sheet)) r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet]
      const list = []; for (const e of r.querySelectorAll('*')) { if (getComputedStyle(e).position === 'sticky') list.push(e); if (e.shadowRoot) go(e.shadowRoot) } for (const e of list) e.setAttribute(LAID, '') }
    go(document)
  }
  function unlay() {
    if (!sheet) return
    const go = r => { for (const e of r.querySelectorAll('*')) { e.removeAttribute(LAID); if (e.shadowRoot) go(e.shadowRoot) } r.adoptedStyleSheets = r.adoptedStyleSheets.filter(s => s !== sheet) }
    go(document)
  }

  /**
   * The sticky parts of `root` that already stick although nobody has scrolled, with how far that takes them from where they are laid
   * out. need: how much more room above would set them at rest; 0 if room above cannot. from: how much there is. said: `top` as written, if one plain line says it.
   */
  function stuck(root) {
    const list = [], go = r => { for (const e of r.querySelectorAll('*')) { if (getComputedStyle(e).position === 'sticky') list.push(e); if (e.shadowRoot) go(e.shadowRoot) } }; go(root)
    const at = () => { const o = root.getBoundingClientRect(); return list.map(e => { const r = e.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.width, r.height, r.top + scrollY] }) }
    if (!list.length) return []
    const now = at(); lay(); const home = at(); unlay()
    const up = (e, f) => { for (let p = parentOf(e); p; p = parentOf(p)) if (f(p)) return p }, off = list.map((e, i) => [now[i][0] - home[i][0], now[i][1] - home[i][1]])
    const boxed = e => up(e, p => p !== document.body && p !== document.documentElement && /auto|scroll|hidden/.test(getComputedStyle(p).overflow))
    const said = e => { const l = [], read = (rules, own, cond) => { for (const r of rules) { let hit = own; if (r.selectorText) try { hit = own ? r.selectorText.startsWith('&') && !/[ >+~:]/.test(r.selectorText) : e.matches(r.selectorText) } catch { continue } if (hit && r.style?.top) l.push([r.style.top, cond]); if (r.cssRules && (hit || !r.selectorText)) read(r.cssRules, hit, true) } }
      for (const s of document.styleSheets) try { read(s.cssRules, false, false) } catch {} return l.length === 1 && !l[0][1] ? l[0][0] : null }
    // A part inside another one that sticks is carried along; only what it does on top of that is its own.
    return list.map((e, i) => { const h = list.indexOf(up(e, p => list.includes(p))), [dx, dy] = off[i].map((v, k) => v - (h < 0 ? 0 : off[h][k])), c = getComputedStyle(e), top = parseFloat(c.top)
      return { id: idOf(e), r: home[i].slice(0, 4).map(r1), dx: r1(dx), dy: r1(dy), by: ['top', 'bottom', 'left', 'right'].filter(k => c[k] !== 'auto').map(k => `${k}: ${r1(parseFloat(c[k]))}px`).join(', '), from: r1(root.getBoundingClientRect().top + scrollY), need: dy >= 1 && !boxed(e) ? r1(Math.max(0, top - home[i][4])) || 0 : 0, said: said(e) } }).filter(p => Math.abs(p.dx) >= 1 || Math.abs(p.dy) >= 1)
  }
  /** After lay(): puts these parts where stuck() found them, so that the camera may scroll past them. For pages thrown away afterwards. */
  function hold(parts) { for (const p of parts) { const e = els[p.id]; e.style.setProperty('--mp-x', `${p.dx}px`); e.style.setProperty('--mp-y', `${p.dy}px`); e.setAttribute(LAID, 'held') } }

  /** Puts running motion into a repeatable state: endless loops at their first frame, everything else at its end. */
  function rest(doc) {
    for (const a of doc.getAnimations()) try {
      const t = a.effect?.getComputedTiming()
      if (t && t.iterations === Infinity) { a.pause(); a.currentTime = 0 }
      // Tied to the scroll rather than to time: kept as it stands with the section in view.
      else if (t && a.timeline !== doc.timeline) a.pause()
      // Paused at the end: finish() would tell the page that it is done, and the page would go on to its next step.
      else if (t && a.playState !== 'finished') { a.pause(); a.currentTime = t.endTime }
    } catch {}
    // Animations written inside an svg have a clock of their own.
    for (const e of doc.querySelectorAll('svg')) if (e.querySelector('animate,animateTransform,animateMotion,set') && !e.ownerSVGElement) try { e.__mpSmil ??= e.getCurrentTime(); e.pauseAnimations(); e.setCurrentTime(0) } catch {}
  }

  /** A standalone copy of an inline svg: styles that came from the page's CSS are written onto the shapes. */
  /** The box [left, top, right, bottom] of all an svg draws if it reaches beyond the svg's own box and is not cut off there, otherwise null. */
  function drawn(svg) {
    if (getComputedStyle(svg).overflowX !== 'visible') return null
    const b = svg.getBoundingClientRect(); if (!b.width || !b.height) return null // of no size, it draws nothing
    let r = [b.left, b.top, b.right, b.bottom], more = false
    for (const e of svg.querySelectorAll('path,rect,circle,ellipse,line,polyline,polygon,text,image,use')) { if (e.closest('defs,symbol,clipPath,mask,pattern,marker')) continue
      const c = getComputedStyle(e), q = e.getBoundingClientRect(), k = e.getScreenCTM?.(), s = c.stroke === 'none' ? 0 : parseFloat(c.strokeWidth) / 2 * (k ? Math.sqrt(Math.abs(k.a * k.d - k.b * k.c)) : 1) || 0
      if (c.display === 'none' || !e.getClientRects().length || !q.width && !q.height) continue; const x = [q.left - s, q.top - s, q.right + s, q.bottom + s]
      if (x[0] < b.left - 0.3 || x[1] < b.top - 0.3 || x[2] > b.right + 0.3 || x[3] > b.bottom + 0.3) more = true // half of a hairline that runs along the edge
      r = [Math.min(r[0], x[0]), Math.min(r[1], x[1]), Math.max(r[2], x[2]), Math.max(r[3], x[3])] }
    return more ? r : null
  }
  function svgSource(svg) {
    const copy = svg.cloneNode(true), A = [svg, ...svg.querySelectorAll('*')], B = [copy, ...copy.querySelectorAll('*')], defs = []
    const P = { fill: 'rgb(0, 0, 0)', stroke: 'none', 'stroke-width': '1px', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0px', opacity: '1', 'fill-opacity': '1', 'stroke-opacity': '1', 'fill-rule': 'nonzero', 'clip-rule': 'nonzero', 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', transform: 'none', 'mix-blend-mode': 'normal', filter: 'none', mask: 'none', 'clip-path': 'none', display: 'inline', visibility: 'visible', 'font-size': '', 'font-family': '', 'font-weight': '', 'text-anchor': 'start' }
    const INH = new Set(['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'fill-opacity', 'stroke-opacity', 'fill-rule', 'clip-rule', 'visibility', 'font-size', 'font-family', 'font-weight', 'text-anchor'])
    A.forEach((e, i) => {
      const c = getComputedStyle(e), t = B[i], up = i ? getComputedStyle(e.parentElement || svg) : null
      for (const a of [...t.attributes]) if (/^(class|style|data-|on|aria-|role|tabindex|focusable|xmlns:xlink|xml:space|version)/.test(a.name)) t.removeAttribute(a.name); else if (/var\(/.test(a.value) && a.name in P) t.setAttribute(a.name, c.getPropertyValue(a.name))
      if (!i) return
      if (c.display === 'none' && !e.closest('defs,symbol,clipPath,mask,linearGradient,radialGradient,pattern,filter')) { t.setAttribute('display', 'none'); return }
      for (const p in P) {
        if (/^font|^text-anchor/.test(p) && !e.closest('text')) continue
        if (/^stop-/.test(p) && e.tagName !== 'stop') continue
        if (e.tagName === 'stop' && !/^stop-/.test(p)) continue
        const v = c.getPropertyValue(p), base = INH.has(p) ? (/^font|^text-anchor/.test(p) && e.tagName === 'text' ? getComputedStyle(svg) : up).getPropertyValue(p) : P[p] // a font set on a group reaches the text only through the text itself
        const own = e.getAttribute(p)
        if (own !== null) { const probe = own.trim(); if (/^url|currentcolor|inherit|var\(/i.test(probe) || !/^(fill|stroke|stop-color|opacity)$/.test(p)) continue }
        else if (v === base || p === 'display') continue
        // currentColor must stay live, or icons stop following their text colour.
        t.setAttribute(p, /^(fill|stroke)$/.test(p) && v === c.color && e.matches('*') && !own ? 'currentColor' : v)
      }
      if (e.tagName === 'use') { const h = e.getAttribute('href') || e.getAttribute('xlink:href') || ''; if (h[0] === '#') { const d = document.getElementById(h.slice(1)); if (d && !svg.contains(d)) defs.push(d.outerHTML) } else if (h) defs.push('external ' + h) }
    })
    // References such as fill="url(#g)" that live elsewhere in the document.
    for (const m of copy.outerHTML.matchAll(/url\(["']?#([^"')]+)/g)) { const d = document.getElementById(m[1]); if (d && !svg.contains(d) && !defs.includes(d.outerHTML)) defs.push(d.outerHTML) }
    const rootStyle = getComputedStyle(svg)
    // Drawing beyond its own box is a decision about the drawing. Said on the svg itself, it survives whatever becomes of the page's rules.
    if (drawn(svg) || rootStyle.overflowX === 'visible' && !svg.getClientRects().length) copy.setAttribute('overflow', 'visible'); else copy.removeAttribute('overflow')
    return { html: copy.outerHTML, defs, animated: !!svg.querySelector('animate,animateTransform,animateMotion') || (svg.getAnimations?.({ subtree: true }).length > 0), color: rootStyle.color }
  }
  return { els, ids, idOf, snap, measure, match, vars, rest, lay, unlay, stuck, hold, svgSource, drawn, parentOf, kidsOf, textRect, rectOf, REPLACED }
}
export const LIB_SOURCE = `(${pageLib})(${JSON.stringify(PROPS)})`
