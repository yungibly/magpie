// Watches a page move. Runs inside the page: as an init script for load and scroll motion
// (so it exists before any site script), or injected later for hovers and clicks.
// Two sources: the browser's own Animation objects, which carry exact timing, and
// inline-style writes, which is how GSAP, springs and hand-written loops leave a trace.
import { ATTR } from './handles.js'

function recorder(ATTR) {
  if (window.__mpRec) return
  const raf = window.__mp?.raf || window.requestAnimationFrame.bind(window), now = () => performance.now()
  const els = [], ids = new WeakMap(), idOf = e => { let i = ids.get(e); if (i === undefined) { ids.set(e, i = els.length); els.push(e) } return i }
  const SVG = ['d', 'transform', 'stroke-dashoffset', 'stroke-dasharray', 'points', 'cx', 'cy', 'r', 'x', 'y', 'x1', 'x2', 'y1', 'y2', 'width', 'height', 'opacity', 'offset', 'viewBox', 'gradientTransform']
  const CAP = 700 // moving elements followed at once
  let on = false, S, scratch
  const fresh = () => ({ t0: now(), frames: [], ticks: [], anims: [], refs: [], series: new Map(), classes: [], scrolls: [], texts: new Map(), tweens: [], dropped: 0, sig: 0, early: !document.body })
  S = fresh(); let seen = new WeakSet(), lastY = -1, tick = 0
  // Position of the page, whoever scrolls it. Other scrollers were marked by findScroller (core/scroll.js).
  const pos = () => { const e = document.querySelector('[data-mp-scroll]'); if (!e) return scrollY; const [kind, y0] = e.getAttribute('data-mp-scroll').split(':'); return kind === 'element' ? e.scrollTop : +y0 - e.getBoundingClientRect().top }
  /** What the stylesheets alone say: how it stood before a script's first write. Read when the recording is over. */
  const unscripted = list => {
    const held = list.map(([e, keys]) => ({ e, keys, was: e.getAttribute('style') })), base = new Map()
    // Transitions are off meanwhile, so nothing starts to move because of the question. (One that is running would be cut off, so those are not asked.)
    for (const { e, keys } of held) { e.style.setProperty('transition', 'none', 'important'); for (const k of keys) e.style.removeProperty(k) }
    for (const { e, keys } of held) { const c = getComputedStyle(e); base.set(e, Object.fromEntries(keys.map(k => [k, c.getPropertyValue(k)]))) }
    for (const { e, was } of held) e.setAttribute('style', `${was || ''};transition:none!important`); for (const { e, keys } of held) getComputedStyle(e).getPropertyValue(keys[0])
    for (const { e, was } of held) if (was === null) e.removeAttribute('style'); else e.setAttribute('style', was); return base
  }
  const place = e => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left), w: Math.round(r.width), h: Math.round(r.height), y: Math.round(pos()) } }

  const describeTimeline = tl => {
    if (!tl || tl === document.timeline) return null
    const view = typeof ViewTimeline !== 'undefined' && tl instanceof ViewTimeline
    return { kind: view ? 'view' : 'scroll', axis: tl.axis, source: tl.source === document.scrollingElement ? 'page' : tl.source ? idOf(tl.source) : null, subject: view && tl.subject ? idOf(tl.subject) : null }
  }
  const poll = t => {
    for (const a of document.getAnimations()) {
      if (seen.has(a)) continue
      seen.add(a)
      const e = a.effect, target = e?.target; if (!target) continue
      const T = e.getTiming(), str = v => typeof v === 'number' ? (v === Infinity ? 'infinite' : v) : String(v)
      S.anims.push({
        el: idOf(target), pseudo: e.pseudoElement || null, type: a.constructor.name, name: a.animationName || a.transitionProperty || a.id || '',
        duration: str(T.duration), delay: str(T.delay), easing: T.easing, iterations: str(T.iterations), direction: T.direction, fill: T.fill, rate: a.playbackRate,
        frames: e.getKeyframes().map(({ computedOffset, offset, easing, composite, ...p }) => ({ at: computedOffset, easing, ...p })),
        timeline: describeTimeline(a.timeline), range: a.rangeStart ? [a.rangeStart, a.rangeEnd].map(r => typeof r === 'string' ? r : r ? `${r.rangeName || ''} ${r.offset ?? ''}`.trim() : 'normal') : null,
        seen: t, state: a.playState, box: place(target),
      }); S.refs.push(a)
    }
  }
  const gsapPoll = () => {
    try {
      for (const w of window.gsap.globalTimeline.getChildren(true, true, false)) {
        if (seen.has(w)) continue
        seen.add(w)
        const v = {}; for (const [k, x] of Object.entries(w.vars)) if (!/^(on[A-Z]|id$|parent|callbackScope|immediateRender|overwrite|lazy|runBackwards|isStart|data)/.test(k)) v[k] = typeof x === 'function' ? '(function)' : k === 'scrollTrigger' ? { start: String(x.start ?? ''), end: String(x.end ?? ''), scrub: x.scrub ?? false, once: !!x.once, pin: !!x.pin } : k === 'startAt' ? JSON.parse(JSON.stringify(x, (q, y) => typeof y === 'function' || y?.nodeType ? undefined : y)) : typeof x === 'object' ? (x?.nodeType ? '(element)' : JSON.stringify(x, (q, y) => y?.nodeType ? undefined : y)?.slice(0, 80)) : x
        S.tweens.push({ els: w.targets().filter(x => x?.nodeType === 1).slice(0, 200).map(idOf), vars: v, duration: w.duration(), start: w.startTime(), t: now() })
      }
    } catch {}
  }
  // Writes made inside a frame belong to that frame's time; anything later (timers, events) gets the clock.
  let inFrame = false; const after = new MessageChannel(); after.port1.onmessage = () => { inFrame = false }
  // Each start() gets its own loop. One still waiting for its frame from before must not join in, or frames count double.
  let turn = 0
  const loop = (id, stamp) => {
    if (!on || id !== turn) return
    const t = now(); S.frames.push(t); S.ticks.push(stamp); inFrame = true; after.port2.postMessage(0)
    const at = pos(); if (at !== lastY) { S.scrolls.push([t, at]); lastY = at }
    poll(t); if (window.gsap?.globalTimeline && tick++ % 6 === 0) gsapPoll()
    raf(s => loop(id, s))
  }
  let y = 0
  const put = (e, key, v, old) => {
    const i = idOf(e); let s = S.series.get(i)
    if (!s) { if (S.series.size >= CAP) { S.dropped++; return } s = { box: place(e), p: {} }; S.series.set(i, s) }
    const t = inFrame ? S.frames.at(-1) : now()
    const q = s.p[key] ||= [[Math.max(S.t0, (S.frames.at(-2) ?? t - 16)), old, y]]
    if (q.at(-1)[1] !== v && q.length < 4000) q.push([t, v, y])
  }
  const observe = root => new MutationObserver(ms => {
    if (!on) return
    const done = new Set(); if (S.scrolls.length > 1) y = pos()
    for (const m of ms) {
      const e = m.target
      if (m.type === 'characterData' || m.type === 'childList') {
        const h = m.type === 'childList' ? e : e.parentElement
        if (!h || h.childElementCount || h.textContent.length > 40 || (m.type === 'childList' && !m.addedNodes.length)) continue
        const i = idOf(h), x = S.texts.get(i) || { first: m.type === 'characterData' ? m.oldValue : m.removedNodes[0]?.textContent ?? h.textContent, n: 0, t0: now() }
        x.last = h.textContent; x.n++; x.t1 = now(); S.texts.set(i, x); continue
      }
      const a = m.attributeName
      if (a === 'class') { const v = String(e.className?.baseVal ?? e.className); if (v !== m.oldValue && S.classes.length < 3000) S.classes.push({ el: idOf(e), t: now(), from: m.oldValue || '', to: v }); continue }
      if (a !== 'style') { if (/^(aria-|data-(state|open|active|visible|in|show))|^(open|hidden)$/.test(a)) { if (S.classes.length < 3000) S.classes.push({ el: idOf(e), t: now(), attr: a, from: m.oldValue ?? '(none)', to: e.getAttribute(a) ?? '(none)' }) } else if (SVG.includes(a) && e.ownerSVGElement) put(e, '@' + a, e.getAttribute(a), m.oldValue ?? ''); continue }
      if (done.has(e) || !e.style) continue
      done.add(e)
      const known = S.series.get(idOf(e)); let old = null
      const before = k => { if (old === null) { scratch ||= document.createElement('i'); scratch.style.cssText = m.oldValue || ''; old = scratch.style } return old.getPropertyValue(k) }
      const names = new Set(e.style); if (known) for (const k in known.p) if (k[0] !== '@') names.add(k)
      for (const k of names) { const v = e.style.getPropertyValue(k), q = known?.p[k]; if (q ? q.at(-1)[1] !== v : before(k) !== v) put(e, k, v, q ? undefined : before(k)) }
    }
  }).observe(root, { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true, attributeOldValue: true })

  // What asked for the motion. Wrapped, not replaced: the site sees the same behaviour.
  const IO = window.IntersectionObserver, watchers = []
  if (IO && !document.body) window.IntersectionObserver = class extends IO {
    constructor(cb, o) { super(cb, o); this.__i = watchers.push({ margin: o?.rootMargin || '0px', threshold: [].concat(o?.threshold ?? 0).slice(0, 6), els: new Set() }) - 1 }
    observe(e) { try { watchers[this.__i].els.add(e) } catch {} ; return super.observe(e) }
  }
  const attach = Element.prototype.attachShadow
  if (!document.body) Element.prototype.attachShadow = function (o) { const r = attach.call(this, o); if (o?.mode === 'open') observe(r); return r }
  observe(document)

  const short = e => { let c = String(e.className?.baseVal ?? e.className ?? '').trim().split(/\s+/).filter(x => x && !/[:[\]()/@!]/.test(x)); return e.localName + (e.id && !/\d{3}|:/.test(e.id) ? '#' + e.id : '') + (c.length ? '.' + c.slice(0, 2).join('.') : '') }
  const pathOf = e => { const p = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { if (x === document.body) { p.unshift('body'); break } let n = 1; for (let s = x; (s = s.previousElementSibling);) if (s.localName === x.localName) n++; p.unshift(`${x.localName}:nth-of-type(${n})`) } return p.join(' > ') || e.localName }
  // Names of elements known to move by themselves: nobody should wait for those to stop.
  // By name, because tickers and floating labels take turns; by place, for groups that arrive() saw changing. Never the target.
  // `moved` holds the very properties (name|property) seen moving, which are also the element's own business inside the target.
  const own = { names: new Set(), parts: [], near: null, moved: new Set() }
  const ignored = e => !!e && !(own.near && (own.near.contains(e) || e.contains(own.near))) && (own.names.has(short(e)) || own.parts.some(p => p.contains(e)))
  const selfish = (e, prop) => ignored(e) || (own.near !== e && own.moved.has(`${e && short(e)}|${String(prop).replace('@', '')}`))
  window.__mpRec = {
    own, ignored,
    get on() { return on }, pathOf, short, pos,
    start() { S = fresh(); seen = new WeakSet(); lastY = -1; y = pos(); if (!on) { on = true; const id = ++turn; raf(s => loop(id, s)) } },
    /** Marks what has already played as known, so only what comes next is reported. Endless ones stay reportable. */
    baseline(all) { for (const a of document.getAnimations()) if (all || (a.effect?.getTiming().iterations !== Infinity || a.playState !== 'running') && (!a.timeline || a.timeline === document.timeline)) seen.add(a) },
    stop() { if (on) poll(now()); on = false },
    /** Finite animations started since start() that are still going. */
    pending: near => S.refs.filter(a => !selfish(a.effect?.target, a.transitionProperty || a.animationName) && (!near || near.parentElement?.contains(a.effect?.target)) && (a.playState === 'running' || a.pending) && isFinite(a.effect?.getComputedTiming().endTime) && (!a.timeline || a.timeline === document.timeline)).length,
    /** [element, property] pairs scripts have written since start(). */
    writing: () => [...S.series].flatMap(([i, s]) => Object.entries(s.p).filter(([, q]) => q.length > 2).map(([k]) => [els[i], k])),
    now, active: () => document.getAnimations().filter(a => a.playState === 'running' && isFinite(a.effect?.getComputedTiming().endTime)).length,
    /** Time of the last scripted write, ignoring things that have been going for so long that they are clearly loops. */
    drawn: () => S.frames.length,
    /** Frames drawn since anything last changed. On a busy machine a pause in time is not yet a pause in motion. */
    since: () => { const t = window.__mpRec.lastWrite(); let n = 0; for (let i = S.frames.length - 1; i >= 0 && S.frames[i] > t; i--) n++; return n },
    lastWrite: () => Math.max(0, ...[...S.series].flatMap(([i, s]) => Object.entries(s.p).filter(([k]) => !selfish(els[i], k)).map(([, q]) => q).filter(q => q.at(-1)[0] - q[0][0] < 2500 || q.length < 60).map(q => q.at(-1)[0]))),
    /** Everything recorded, limited to `root` (an element) when given. Element facts come along so nothing else has to be asked for. */
    dump(root, tag) {
      const inside = e => !root || e === root || root.contains(e) || (e.getRootNode() instanceof ShadowRoot && root.contains(e.getRootNode().host))
      const used = new Set(), keep = i => { used.add(i); return true }
      S.anims.forEach((a, i) => { const x = S.refs[i]; a.start = typeof x.startTime === 'number' ? x.startTime : null; a.state = x.playState })
      const anims = S.anims.filter(a => (inside(els[a.el]) || (a.timeline?.subject != null && inside(els[a.timeline.subject]))) && keep(a.el))
      const series = [...S.series].filter(([i]) => inside(els[i])).map(([i, s]) => { keep(i); return { el: i, box: s.box, p: s.p } })
      const bare = unscripted([...S.series].filter(([i, s]) => inside(els[i]) && els[i].isConnected && els[i].style && !els[i].getAnimations().some(a => a.transitionProperty)).map(([i, s]) => [els[i], Object.keys(s.p).filter(k => k[0] !== '@' && k !== 'transition' && s.p[k].length > 2 && s.p[k][0][1] === '')]).filter(([, k]) => k.length).slice(0, 200))
      for (const s of series) s.base = bare.get(els[s.el])
      const up = e => root && e.contains(root)
      const classes = S.classes.filter(c => (inside(els[c.el]) || up(els[c.el])) && keep(c.el))
      const texts = [...S.texts].filter(([i, x]) => x.n > 3 && inside(els[i]) && keep(i)).map(([el, x]) => ({ el, ...x }))
      const tweens = S.tweens.map(w => ({ ...w, els: w.els.filter(i => inside(els[i]) && keep(i)) })).filter(w => w.els.length)
      const facts = {}; const order = new Map(); let n = 0
      for (const e of (root || document.documentElement).querySelectorAll('*')) order.set(e, n++)
      // Where it sits when its own offset is zero, so positions mean the same before and after it moved.
      const home = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); let dx = 0, dy = 0; try { const m = new DOMMatrix(c.transform); dx = m.m41; dy = m.m42; const t = c.translate === 'none' ? [] : c.translate.split(' ').map(parseFloat); dx += t[0] || 0; dy += t[1] || 0 } catch {} ; return { left: r.left - dx, top: r.top - dy, width: r.width, height: r.height } }
      if (tag) for (const i of used) window.__mpDiff.handle(els[i])
      for (const i of used) { const e = els[i], r = home(e), k = e.parentElement ? [...e.parentElement.children] : [e]
        facts[i] = { alive: ignored(e), h: e.getAttribute(ATTR), path: pathOf(e), name: short(e), tag: e.localName, text: (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40), order: order.get(e) ?? -1, ix: k.indexOf(e), sib: k.length, box: [r.left, r.top + pos(), r.width, r.height].map(Math.round), gsap: !!e._gsap, on: e.isConnected, up: up(e) || false } }
      const io = watchers.map(w => ({ margin: w.margin, threshold: w.threshold, els: [...w.els].filter(e => inside(e) || up(e)).slice(0, 200).map(e => { const i = idOf(e); return i }) })).filter(w => w.els.length)
      return { t0: S.t0, early: S.early, frames: S.frames, ticks: S.ticks, anims, series, classes, texts, tweens, scrolls: S.scrolls, io, facts, dropped: S.dropped, vh: innerHeight }
    },
  }
}
export const RECORDER = `(${recorder})(${JSON.stringify(ATTR)})`

/** Puts the recorder on a page that is already open. */
export const inject = page => page.evaluate(RECORDER)
export const dump = (page, selector) => page.evaluate(s => window.__mpRec.dump(s ? document.querySelector(s) : null), selector || null)

/** Which library is moving things, and what is drawn rather than laid out. Read inside the page. */
export const surroundings = (page, selector) => page.evaluate(s => {
  const root = (s && document.querySelector(s)) || document.documentElement, has = q => !!document.querySelector(q)
  const libs = []
  if (window.gsap || window.gsapVersions?.length) libs.push(`GSAP ${window.gsapVersions?.[0] || window.gsap?.version || ''}`.trim())
  else if ([...document.querySelectorAll('[style*="transform"],[style*="translate"]')].some(e => e._gsap)) libs.push('GSAP')
  if (window.ScrollTrigger || has('.pin-spacer')) libs.push('ScrollTrigger')
  if (window.MotionIsMounted || window.MotionHandoffAnimation || window.Motion || has('[data-projection-id],[data-framer-appear-id]')) libs.push('Motion (Framer Motion)')
  if (window.lenis || window.lenisVersion || has('html.lenis,.lenis')) libs.push('Lenis smooth scroll')
  if (window.LocomotiveScroll || has('[data-scroll-container]')) libs.push('Locomotive Scroll')
  if (window.anime) libs.push('anime.js'); if (window.lottie || window.bodymovin || has('lottie-player,dotlottie-player')) libs.push('Lottie')
  if (window.Webflow && has('[data-w-id]')) libs.push('Webflow interactions'); if (has('.swiper')) libs.push('Swiper'); if (window.barba) libs.push('Barba page transitions')
  if (window.__THREE__) libs.push(`three.js r${window.__THREE__}`); if (window.PIXI || window.__PIXI_APP__) libs.push('PixiJS'); if (window.BABYLON) libs.push('Babylon.js')
  // What a canvas draws is read by `magpie canvas`. Here it only matters where it is, to see on film whether it moves.
  // Many sites paint the whole page on one canvas that is not inside any section, so those behind the element count too.
  const R = root.getBoundingClientRect(), under = c => { const r = c.getBoundingClientRect(), k = getComputedStyle(c), w = Math.min(r.right, R.right) - Math.max(r.left, R.left), fixed = k.position === 'fixed' || !!c.closest('[style*="fixed"]'); return k.visibility === 'visible' && +k.opacity > 0.05 && w > R.width * 0.5 && (fixed ? r.height > innerHeight * 0.5 : Math.min(r.bottom, R.bottom) - Math.max(r.top, R.top) > R.height * 0.5) }
  const own = [...root.querySelectorAll('canvas'), ...(root.localName === 'canvas' ? [root] : [])], behind = [...document.querySelectorAll('canvas')].filter(c => !own.includes(c) && under(c))
  const canvases = [...own, ...behind].map(c => {
    const r = c.getBoundingClientRect(); let fixed = false; for (let e = c; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') fixed = true
    return { path: window.__mpRec?.pathOf(c), name: window.__mpRec?.short(c) || 'canvas', w: Math.round(r.width), h: Math.round(r.height), x: r.left, y: r.top + (fixed ? 0 : scrollY), fixed, behind: behind.includes(c) }
  }).filter(c => c.w > 8 && c.h > 8)
  const frames = [...root.querySelectorAll('iframe')].filter(f => { const r = f.getBoundingClientRect(); return r.width > 40 && r.height > 40 }).map(f => { try { return f.contentDocument ? null : new URL(f.src, location).host } catch { return 'cross-origin' } }).filter(Boolean)
  const videos = [...root.querySelectorAll('video')].filter(v => v.getBoundingClientRect().width > 40).map(v => ({ name: window.__mpRec?.short(v) || 'video', loop: v.loop, auto: v.autoplay, dur: isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null, w: Math.round(v.getBoundingClientRect().width), h: Math.round(v.getBoundingClientRect().height) }))
  return { libs, canvases, frames, videos }
}, selector || null)
