// One moment for every width. Script-driven loops (a slider that plays by itself, floating shapes, rotating texts) run on
// while we go from width to width, and a draft made from different moments would state their phase as if it were responsive design.
// So: watch the section stand at one width, note every value that changes by itself, and put those same values back at all other widths.
// CSS and Web Animations need no memory: rest() in the page library sets them to their first or last frame.

function phaseLib() {
  const L = window.__mpLib, PAINT = /^(transform|translate|scale|rotate|opacity|filter|backdrop-filter|clip-path|mask.*|color|background.*|fill.*|stroke.*|box-shadow|offset.*|visibility|will-change|z-index|animation.*|transition.*|--.*)$/
  const TURN = /(^|[-_])(active|current|selected|visible|hidden|open|closed|playing|paused|entered|entering|exiting|shown|show|on|off|prev|previous|next|done|completed?|state|index|step|animating|animated|inview|in-view)$/i
  const moving = new Map(), first = new Map(), reach = new Map(), now = new WeakMap(); let root, fresh = 0, undo = []
  const lines = t => { const m = new Map(); for (const d of (t || '').split(/;(?![^(]*\))/)) { const i = d.indexOf(':'); if (i > 0) m.set(d.slice(0, i).trim(), d.slice(i + 1).trim()) } return m }
  const attrsOf = e => { const o = {}; for (const a of e.attributes) if (!/^data-(mp|n$)/.test(a.name)) o[a.name] = a.value; return o }
  const all = (r = root) => { const out = []; const go = e => { out.push(e); const s = window.__mp?.shadow?.(e) || e.shadowRoot; for (const k of s ? s.children : []) go(k); for (const k of e.children) go(k) }; go(r); return out }
  const words = e => !e.children.length && e.childNodes.length ? e.textContent : null
  const beat = new Map() // element -> when it changed: {a: first, z: last, runs: separate stretches of change}
  const note = (e, key) => {
    const t = performance.now(), b = beat.get(e); if (!b) beat.set(e, { a: t, z: t, runs: 1 }); else { if (t - b.z > 400) b.runs++; b.z = t }
    const m = moving.get(e) ?? moving.set(e, new Map()).get(e); if (!m.has(key)) fresh = t; m.set(key, (m.get(key) || 0) + 1) }
  const changed = e => { const was = now.get(e), is = attrsOf(e); now.set(e, is); if (!was) return
    for (const k of new Set([...Object.keys(was), ...Object.keys(is)])) if (was[k] !== is[k]) { if (k !== 'style') { note(e, '@' + k); continue }
      const a = lines(was.style), b = lines(is.style); for (const p of new Set([...a.keys(), ...b.keys()])) if (a.get(p) !== b.get(p)) note(e, p) } }
  const place = e => { const r = e.getBoundingClientRect(), o = root.getBoundingClientRect(); return [r.left - o.left, r.top - o.top, r.right - o.left, r.bottom - o.top] }
  /** A loop, and not something that merely arrived while we were looking: it came back, went on for long, or had not stopped when we left. */
  let left = 0; const sure = new WeakSet(), loops = e => { const b = beat.get(e); if (!sure.has(e) && b && (b.runs > 1 || b.z - b.a > 2000 || left - b.z < 500)) sure.add(e); return sure.has(e) }
  const tops = (all = moving) => [...all.keys()].filter(e => { if (!e.isConnected || !root.contains(e) && !e.getRootNode().host) return false; for (let p = L.parentOf(e); p && p !== root; p = L.parentOf(p)) if (all.has(p)) return false; return e !== root })

  /** Looks at the standing page until nothing new has started to move for a while. Never longer than `max` ms. */
  async function watch(selector, { min = 2500, max = 7000, quiet = 2500 } = {}) {
    root = document.querySelector(selector); if (!root) return 0
    const els = all(); for (const e of els) now.set(e, attrsOf(e))
    const mo = new MutationObserver(list => { const seen = new Set(), text = new Set()
      for (const m of list) { if (m.type === 'attributes') { if (!/^data-mp/.test(m.attributeName)) seen.add(m.target) } else { const e = m.type === 'characterData' ? m.target.parentElement : m.target; if (e?.nodeType === 1) text.add(e); for (const k of m.addedNodes) if (k.nodeType === 1) for (const x of all(k)) if (!now.has(x)) now.set(x, attrsOf(x)) } }
      seen.forEach(changed); for (const e of text) note(e, words(e) !== null || !e.childNodes.length ? '#text' : '#kids') })
    const o = { subtree: true, attributes: true, childList: true, characterData: true }; mo.observe(root, o); for (const e of els) { const s = window.__mp?.shadow?.(e) || e.shadowRoot; if (s) mo.observe(s, o) }
    const t0 = performance.now(); fresh = t0
    for (;;) { const t = performance.now() - t0; if (t >= max || t >= min && (!moving.size || performance.now() - fresh > quiet)) break
      for (const a of root.getAnimations({ subtree: true })) { const e = a.effect?.target; if (!e || a.playState !== 'running' || (window.ScrollTimeline && a.timeline instanceof ScrollTimeline)) continue
        if (a.constructor.name === 'Animation') { for (const k of a.effect.getKeyframes()) for (const p in k) if (!/^(offset|computedOffset|easing|composite)$/.test(p)) note(e, '~' + p.replace(/[A-Z]/g, c => '-' + c.toLowerCase())) }
        else if (a.effect.getComputedTiming().iterations === Infinity) note(e, '%' + a.animationName) }
      for (const e of tops().slice(0, 300)) { const r = place(e), w = reach.get(e); reach.set(e, w ? [Math.min(w[0], r[0]), Math.min(w[1], r[1]), Math.max(w[2], r[2]), Math.max(w[3], r[3])] : r) }
      await new Promise(r => setTimeout(r, 100)) }
    mo.disconnect(); left = performance.now(); return [...moving.keys()].filter(loops).length
  }

  const path = e => { const out = []; for (let p = e; p && p !== root; p = L.parentOf(p)) { const l = p.parentNode?.children || []; let n = 0; for (const k of l) { if (k === p) break; if (k.tagName === p.tagName) n++ } out.push(p.tagName + n) } return out.join('<') }
  const kind = a => (a.class || '').split(/\s+/).filter(w => w && !TURN.test(w)).sort().join(' ')
  /** Elements in the same role: the same tags all the way up, the same classes. What one of them does, the others do in their turn. */
  const role = e => { const c = x => (x.getAttribute?.('class') || '').split(/\s+/).filter(w => w && !TURN.test(w)).sort().join('.'); return path(e).replace(/\d+(?=<|$)/g, '') + '|' + c(e) + '|' + c(e.parentElement || e) }
  function brothers() { const by = new Map(); for (const [e, keys] of moving) if (e.isConnected) { const r = role(e), s = by.get(r) ?? by.set(r, new Set()).get(r); for (const k of keys.keys()) s.add(k) } return e => by.get(role(e)) || new Set() }
  /** What was seen of one element goes over to the one in its place. */
  const inherit = (old, e) => { for (const m of [first, moving, beat, reach]) if (m.has(old)) { m.set(e, m.get(old)); m.delete(old) } if (sure.has(old)) sure.add(e) }
  /** Some pages build parts anew for every width. The new element in the same place is the old one as far as we are concerned: it takes over its number and its memory. */
  function adopt() {
    const gone = new Map(); for (const [e, was] of first) if (!e.isConnected && was.path && !gone.has(was.path)) gone.set(was.path, e)
    if (gone.size) for (const e of all()) { if (first.has(e)) continue; const p = path(e), old = gone.get(p); if (!old || kind(first.get(old).attrs) !== kind(attrsOf(e))) continue
      gone.delete(p); inherit(old, e); const id = L.ids.get(old); if (id !== undefined) { L.ids.set(e, id); L.els[id] = e } }
  }

  /** On a frozen page: what was seen moving goes back to where it was the first time we stood still. The rest is remembered for the next width. */
  async function hold() {
    adopt(); const like = brothers()
    const back = f => undo.push(f), size = all().length
    // Not everything has its turn while we watch. Brothers of a moving part move like it; and where loops run at all, a script that writes another
    // fading, turn, share or state now than before is showing another moment. Lengths and scales may be there to fit the width, so those need to be seen moving.
    const busy = [...moving.keys()].some(loops), bare = v => (v || '').replace(/-?[\d.]+(e-?\d+)?px/g, 'px').replace(/translate\w*\([^()]*\)|none/g, '').trim()
    const grown = v => { try { const m = new DOMMatrix(v || 'none'); return Math.hypot(m.a, m.b) } catch { return NaN } }
    const plain = (a, b) => !/\dpx|url\(/.test(`${a}${b}`.replace(/\b0px/g, '')), tokens = v => new Set((v || '').split(/\s+/).filter(Boolean)), turned = (a, b) => { const x = tokens(a), y = tokens(b), d = [...x].filter(w => !y.has(w)).concat([...y].filter(w => !x.has(w))); return d.length > 0 && d.every(w => TURN.test(w)) }
    if (busy) for (const e of all()) { const was = first.get(e); if (!was) continue
      const is = lines(e.getAttribute('style')), add = p => { (moving.get(e) ?? moving.set(e, new Map()).get(e)).set(p, 2); if (!beat.has(e)) beat.set(e, { a: 0, z: 0, runs: 2 }) }
      const peers = [...like(e)], kin = new Set(peers.map(p => p.replace(/^~/, '')))
      for (const p of new Set([...was.style.keys(), ...is.keys()])) { const a = was.style.get(p), b = is.get(p); if (a === b || moving.get(e)?.has(p)) continue
        if (kin.has(p) || (p === 'opacity' || p === 'rotate' || p === 'transform' && bare(a) !== bare(b) && Math.abs(grown(a) - grown(b)) < 0.02) || /^--/.test(p) && !/scale|width|height|size|ratio|col|vw|vh|fit/i.test(p) && a !== undefined && b !== undefined && plain(a, b)) add(p) }
      for (const k of peers) if (k[0] === '~' && !moving.get(e)?.has(k) && was.computed?.[k.slice(1)] !== undefined && was.computed[k.slice(1)] !== getComputedStyle(e).getPropertyValue(k.slice(1))) add(k)
      for (const k of new Set([...Object.keys(was.attrs), ...[...e.attributes].map(a => a.name)])) { if (k === 'style' || /^data-mp/.test(k) || moving.get(e)?.has('@' + k)) continue
        const a = was.attrs[k] ?? null, b = e.getAttribute(k); if (a === b) continue
        if (kin.has('@' + k) || k === 'class' && turned(a, b) || /^aria-(hidden|selected|current|expanded|pressed)$/.test(k) || /^data-/.test(k) && (TURN.test(k) || TURN.test(a ?? '') || TURN.test(b ?? ''))) add('@' + k) } }
    for (const [e, keys] of moving) { const was = first.get(e); if (!was || !e.isConnected) continue
      for (const [k, n] of keys) {
        if (k[0] === '%') continue
        if (k === '#text') { if (was.words !== null && words(e) !== null && e.textContent !== was.words) { const t = e.textContent; e.textContent = was.words; back(() => { e.textContent = t }) } continue }
        if (k === '#kids') { if (n < 2 || !was.kids || [...e.childNodes].some(c => was.nodes.includes(c)) && was.nodes.length === e.childNodes.length && was.nodes.every((c, i) => c === e.childNodes[i])) continue
          const mine = [...e.childNodes], put = was.kids.map(c => c.cloneNode(true)); e.replaceChildren(...put)
          const list = put.flatMap(c => c.nodeType === 1 ? all(c) : []), old = was.ids.map(i => L.els[i]); list.forEach((c, i) => { const id = was.ids[i]; if (id !== undefined) { L.els[id] = c; L.ids.set(c, id) } })
          back(() => { e.replaceChildren(...mine); was.ids.forEach((id, i) => { L.els[id] = old[i] }) }); continue }
        if (k[0] === '@') { const a = k.slice(1), is = e.getAttribute(a), want = was.attrs[a] ?? null; if (is === want) continue; want === null ? e.removeAttribute(a) : e.setAttribute(a, want); back(() => is === null ? e.removeAttribute(a) : e.setAttribute(a, is)); continue }
        const p = k[0] === '~' ? k.slice(1) : k; if (k[0] !== '~' && !PAINT.test(p) && n < 2) continue // set once: a measurement, not a loop
        if (k[0] !== '~' && keys.has('~' + p)) continue
        const want = k[0] === '~' ? was.style.get(p) ?? was.computed?.[p] : was.style.get(p), is = [e.style.getPropertyValue(p), e.style.getPropertyPriority(p)]; if (want === undefined && k[0] === '~') continue
        const [, v, imp] = want === undefined ? [] : want.match(/^([\s\S]*?)\s*(!important)?$/); if ((v ?? '') === is[0] && (k[0] !== '~' || is[1])) continue
        v === undefined ? e.style.removeProperty(p) : e.style.setProperty(p, v, k[0] === '~' || imp ? 'important' : ''); back(() => is[0] ? e.style.setProperty(p, ...is) : e.style.removeProperty(p))
      } }
    // Films stop at the same picture.
    await Promise.race([new Promise(r => setTimeout(r, 1200)), Promise.all(all().filter(e => e.tagName === 'VIDEO' && first.get(e)?.time !== undefined && Math.abs(e.currentTime - first.get(e).time) > 0.05).map(e => new Promise(ok => { const t = e.currentTime; back(() => { e.currentTime = t }); e.addEventListener('seeked', ok, { once: true }); e.currentTime = first.get(e).time })))])
    // A strip that runs past endlessly is shown from its start: the first moment that is not an accident, and what has gone by need not be drawn.
    for (const [e, keys] of moving) { if (first.has(e) || !e.isConnected || !keys.has('transform') || e.children.length < 4 || e.scrollWidth < (e.parentElement?.clientWidth || 1e9) * 1.15) continue
      const is = e.style.getPropertyValue('transform'), x = is.match(/^(?:translateX\(|translate\(|translate3d\()\s*-[\d.]+(?:px|%)(?:,\s*0(?:px|%)?)*\s*\)(?:\s*translateZ\(0(?:px)?\))?$/); if (x) { e.style.setProperty('transform', 'translateX(0px)'); back(() => e.style.setProperty('transform', is)) } }
    for (const e of all()) if (!first.has(e)) { const a = attrsOf(e), k = moving.get(e), was = { path: path(e), attrs: a, style: lines(a.style), words: words(e), ...(e.tagName === 'VIDEO' && { time: e.currentTime }) }; first.set(e, was)
      // Where some things move, others may only be seen moving at the next width, so where they all stand now is noted too.
      if (moving.size) { const c = getComputedStyle(e); was.computed = {}; for (const p of ['~transform', '~opacity', '~translate', '~rotate', '~scale', ...like(e)]) if (p[0] === '~') was.computed[p.slice(1)] = c.getPropertyValue(p.slice(1)) }
      if (!k) continue
      const inside = e.querySelectorAll('*'); if (k.has('#kids') && inside.length < size * 0.4 && !e.querySelector('canvas,video,iframe')) { was.nodes = [...e.childNodes]; was.kids = was.nodes.map(x => x.cloneNode(true)); was.ids = was.nodes.flatMap(x => x.nodeType === 1 ? all(x).map(L.idOf) : []) } }
  }
  const release = () => { for (const e of document.querySelectorAll('svg')) if (e.__mpSmil !== undefined) { e.setCurrentTime(e.__mpSmil); e.unpauseAnimations(); delete e.__mpSmil }
     for (const f of undo.reverse()) try { f() } catch {} ; undo = [] }

  /** The moving parts at this width: where they are, how far they were seen to reach beyond that, and what moves them. */
  function report() {
    const set = new Map([...moving].filter(([e]) => loops(e)))
    return tops(set).map(e => { const r = place(e), w = reach.get(e), a = first.get(e), svg = e.closest('svg'), known = svg && e !== svg ? svg : e, keys = [...moving.get(e).keys()]; if (r[2] - r[0] < 1 || r[3] - r[1] < 1) return null
      if (w && !e.__mpPad) e.__mpPad = [r[0] - w[0], r[1] - w[1], w[2] - r[2], w[3] - r[3]].map(x => Math.max(0, x)); const p = e.__mpPad || [0, 0, 0, 0]
      const box = (() => { for (let x = known; x && x !== root; x = L.parentOf(x)) { const b = x.getBoundingClientRect(); if (b.width >= 64 && b.height >= 64) return x } return known })()
      return { id: L.idOf(known), inSvg: known !== e, rect: r.map(Math.round), reach: [r[0] - p[0], r[1] - p[1], r[2] + p[2], r[3] + p[3]].map(Math.round), props: [...new Set(keys.map(k => k === '#kids' ? 'content' : k.replace(/^[@~#]/, '').replace(/^%.*/, 'a CSS loop')))].filter(k => !/^(transform-origin|will-change|style)$/.test(k)), box: L.idOf(box), boxRect: place(box).map(Math.round), name: String(a?.attrs.class ?? '') || String(box.className?.baseVal ?? box.className ?? '') } }).filter(Boolean)
  }
  return { watch, hold, release, report, inherit, kind }
}
export const PHASE_SOURCE = `(${phaseLib})()`
