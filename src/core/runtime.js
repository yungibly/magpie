// Injected before any site script. Gives us a pause button for pages driven by
// requestAnimationFrame (GSAP, WebGL) and timers (carousels), which CSS-only pausing misses.
export const PAGE_RUNTIME = `(() => {
  if (window.__mp) return
  const raf = window.requestAnimationFrame.bind(window), si = window.setInterval.bind(window)
  // Every frame callback waits in our own queue, so it can be held back while frozen and run early by skip().
  let frozen = false, queue = new Map(), due = null, asked = false, n = 1e9, ahead = 0
  const run = t => { due = queue; queue = new Map(); for (const [id, cb] of due) { due.delete(id); try { cb(t + ahead) } catch (e) { window.reportError ? reportError(e) : console.error(e) } } due = null }
  const ask = () => { if (!asked && !frozen) { asked = true; raf(t => { asked = false; if (!frozen) run(t) }) } }
  window.requestAnimationFrame = cb => { if (typeof cb !== 'function') return raf(cb); queue.set(++n, cb); ask(); return n }
  window.cancelAnimationFrame = id => { queue.delete(id); due?.delete(id) }
  const clock = performance.now.bind(performance), date = Date.now.bind(Date)
  performance.now = () => clock() + ahead; Date.now = () => Math.round(date() + ahead)
  // What the page has planned: id -> {at: due on the page's clock, ms, every, go}. Lets fast() bring it forward, and tells what is about to happen.
  const plans = new Map(), now = () => clock() + ahead
  window.setInterval = (fn, ms, ...a) => { const go = () => { if (!frozen) typeof fn === 'function' ? fn(...a) : (0, eval)(fn) }, p = { at: now() + (+ms || 0), ms: +ms || 0, every: true, go }, id = si(() => { p.at = now() + p.ms; go() }, ms); if (!frozen) plans.set(id, p); return id }
  const ci = window.clearInterval.bind(window); window.clearInterval = id => { plans.delete(id); late.delete(id); ci(id) }
  // A frozen page must not answer to anything but its own clock being let go: timer chains started earlier, scroll
  // handlers and intersection observers all wait for thaw. Timers set while frozen still run, so our own waits work.
  const st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window), late = new Map(), seen = []
  window.setTimeout = (fn, ms, ...a) => { const own = frozen, go = () => typeof fn === 'function' ? fn(...a) : (0, eval)(fn), id = st(() => { plans.delete(id); if (frozen && !own) late.set(id, go); else go() }, ms); if (!own) plans.set(id, { at: now() + (+ms || 0), ms: +ms || 0, go: () => { plans.delete(id); ct(id); go() } }); return id }
  window.clearTimeout = id => { plans.delete(id); late.delete(id); ct(id) }
  if (window.IntersectionObserver) window.IntersectionObserver = class IntersectionObserver extends window.IntersectionObserver {
    constructor(cb, o) { super((entries, me) => { if (frozen) seen.push(() => cb.call(me, entries, me)); else cb.call(me, entries, me) }, o) } }
  window.addEventListener('scroll', e => { if (frozen) e.stopImmediatePropagation() }, true)
  // Runs with WebGL drawing switched off; call the result to switch it on again.
  const blind = () => { const was = [], none = () => {}; for (const p of [window.WebGLRenderingContext, window.WebGL2RenderingContext].map(c => c?.prototype).filter(Boolean)) for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) if (Object.hasOwn(p, k)) { was.push([p, k, p[k]]); p[k] = none } return () => { for (const [p, k, f] of was) p[k] = f } }
  const paused = new Set()
  // Remember closed shadow roots, so that what they draw can at least be seen and counted.
  const shut = new WeakMap(), attach = Element.prototype.attachShadow
  Element.prototype.attachShadow = function (o) { const r = attach.call(this, o); if (o?.mode === 'closed') shut.set(this, r); return r }
  // Resizing a canvas clears it, and while frozen nothing would redraw it. Hold the new size until thaw.
  const sized = new Map()
  for (const k of ['width', 'height']) { const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, k)
    Object.defineProperty(HTMLCanvasElement.prototype, k, { ...d, set(v) { if (frozen && this.isConnected) sized.set(this, { ...sized.get(this), [k]: v }); else d.set.call(this, v) } }) }
  Object.defineProperty(window, '__mp', { enumerable: false, value: {
    raf,
    get frozen() { return frozen },
    paused,
    shadow: e => e.shadowRoot || shut.get(e) || null,
    freeze() { frozen = true
      for (const a of document.getAnimations()) if (a.playState === 'running' && !(window.ScrollTimeline && a.timeline instanceof ScrollTimeline)) { try { a.pause(); paused.add(a) } catch {} }
      for (const v of document.querySelectorAll('video')) if (!v.paused) { v.pause(); v.__mpPaused = true } },
    thaw() { frozen = false
      for (const [c, s] of sized) Object.assign(c, s); sized.clear()
      for (const a of paused) try { a.play() } catch {} ; paused.clear()
      for (const v of document.querySelectorAll('video')) if (v.__mpPaused) { v.play().catch(() => {}); delete v.__mpPaused }
      if (queue.size) ask()
      // Frozen again before its turn came (a busy page, a short thaw): wait for the next thaw instead of slipping through.
      const later = (key, go) => st(() => { if (frozen) late.set(key, go); else go() }, 0)
      const back = [...late, ...seen.splice(0).map(go => [Symbol(), go])]; late.clear(); for (const [key, go] of back) later(key, go)
      window.dispatchEvent(new Event('scroll')) },
    // Fast-forward: runs the page's frame loop for that much of its own time without drawing, so that a heavy
    // WebGL page that manages three frames a second here still finishes its easing. Returns how far it got.
    skip(ms, cap = 1200) {
      if (frozen || !queue.size) return 0
      const t0 = clock(), draw = blind()
      let far = 0; try { while (far < ms && queue.size && clock() - t0 < cap) { ahead += 50 / 3; far += 50 / 3; run(clock()) } } finally { draw() }
      return far },
    // The same for everything the page does by itself: frames, timers and CSS animations move on together, with real frames
    // in between so that observers, events and loading keep up. For watching half a minute of a page in a few seconds.
    async fast(ms, { cap = 3000, until } = {}) {
      const t0 = clock(), draw = blind(); let far = 0
      try {
        while (!frozen && far < ms && clock() - t0 < cap) {
          for (let i = 0; i < 6; i++) {
            ahead += 50 / 3; far += 50 / 3
            for (const p of [...plans.values()]) if (p.at <= now()) { if (p.every) p.at = now() + p.ms; try { p.go() } catch (e) { console.error(e) } }
            if (queue.size) run(clock())
          }
          for (const a of document.getAnimations()) if (a.playState === 'running' && a.timeline === document.timeline) try { const end = a.effect.getComputedTiming().endTime; a.currentTime = Math.min((a.currentTime || 0) + 100, end) } catch {}
          await new Promise(r => raf(() => st(r, 0))); if (until?.()) break
        }
      } finally { draw() }
      return far },
    /** Timers the page has set and that have yet to go off: [{in, ms, every}]. */
    get plans() { return [...plans.values()].map(p => ({ in: Math.round(p.at - now()), ms: p.ms, every: !!p.every })) },
  } })
})()`
