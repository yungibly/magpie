// Injected before any site script. Gives us a pause button for pages driven by
// requestAnimationFrame (GSAP, WebGL) and timers (carousels), which CSS-only pausing misses.
export const PAGE_RUNTIME = `(() => {
  if (window.__mp) return
  const raf = window.requestAnimationFrame.bind(window), caf = window.cancelAnimationFrame.bind(window)
  const si = window.setInterval.bind(window)
  let frozen = false, held = new Map(), n = 1e9
  window.requestAnimationFrame = cb => {
    if (frozen) { const id = ++n; held.set(id, cb); return id }
    return raf(t => { if (frozen) held.set(++n, cb); else cb(t) })
  }
  window.cancelAnimationFrame = id => { held.delete(id); caf(id) }
  window.setInterval = (fn, ms, ...a) => si((...x) => { if (!frozen) typeof fn === 'function' ? fn(...x) : (0, eval)(fn) }, ms, ...a)
  // A frozen page must not answer to anything but its own clock being let go: timer chains started earlier, scroll
  // handlers and intersection observers all wait for thaw. Timers set while frozen still run, so our own waits work.
  const st = window.setTimeout.bind(window), ct = window.clearTimeout.bind(window), late = new Map(), seen = []
  window.setTimeout = (fn, ms, ...a) => { const own = frozen; const id = st(() => { const go = () => typeof fn === 'function' ? fn(...a) : (0, eval)(fn); if (frozen && !own) late.set(id, go); else go() }, ms); return id }
  window.clearTimeout = id => { late.delete(id); ct(id) }
  if (window.IntersectionObserver) window.IntersectionObserver = class IntersectionObserver extends window.IntersectionObserver {
    constructor(cb, o) { super((entries, me) => { if (frozen) seen.push(() => cb.call(me, entries, me)); else cb.call(me, entries, me) }, o) } }
  window.addEventListener('scroll', e => { if (frozen) e.stopImmediatePropagation() }, true)
  const paused = new Set()
  // Resizing a canvas clears it, and while frozen nothing would redraw it. Hold the new size until thaw.
  const sized = new Map()
  for (const k of ['width', 'height']) { const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, k)
    Object.defineProperty(HTMLCanvasElement.prototype, k, { ...d, set(v) { if (frozen && this.isConnected) sized.set(this, { ...sized.get(this), [k]: v }); else d.set.call(this, v) } }) }
  Object.defineProperty(window, '__mp', { enumerable: false, value: {
    raf,
    get frozen() { return frozen },
    paused,
    freeze() { frozen = true
      for (const a of document.getAnimations()) if (a.playState === 'running' && !(window.ScrollTimeline && a.timeline instanceof ScrollTimeline)) { try { a.pause(); paused.add(a) } catch {} }
      for (const v of document.querySelectorAll('video')) if (!v.paused) { v.pause(); v.__mpPaused = true } },
    thaw() { frozen = false
      for (const [c, s] of sized) Object.assign(c, s); sized.clear()
      for (const a of paused) try { a.play() } catch {} ; paused.clear()
      for (const v of document.querySelectorAll('video')) if (v.__mpPaused) { v.play().catch(() => {}); delete v.__mpPaused }
      const h = [...held.values()]; held.clear(); for (const cb of h) window.requestAnimationFrame(cb)
      // Frozen again before its turn came (a busy page, a short thaw): wait for the next thaw instead of slipping through.
      const later = (key, go) => st(() => { if (frozen) late.set(key, go); else go() }, 0)
      const due = [...late, ...seen.splice(0).map(go => [Symbol(), go])]; late.clear(); for (const [key, go] of due) later(key, go)
      window.dispatchEvent(new Event('scroll')) },
  } })
})()`
