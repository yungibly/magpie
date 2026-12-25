// One way to move through a page, whoever owns the scrolling: the document, an inner container, or a
// script that listens to the wheel and moves things by transform. Positions are "page y": pixels from
// the top of the content as laid out when nothing has been scrolled.
// This file must not import page.js: page.js builds shootElement on it.
import { sleep, steady } from './util.js'
import { inPage } from './scan.js'

/**
 * Finds what scrolls: {kind: 'document'|'element'|'virtual'|'none', height, gain}
 *   element   a container with overflow auto/scroll
 *   virtual   the wheel is hijacked; `gain` is how far one synthetic wheel event of 200 travels
 * The container or moving element is marked with data-mp-scroll so later commands find it again.
 */
export async function findScroller(page, { passive = false } = {}) {
  const s = await page.evaluate(() => {
    const d = document.scrollingElement || document.documentElement, vh = innerHeight, vw = innerWidth
    for (const e of document.querySelectorAll('[data-mp-scroll]')) e.removeAttribute('data-mp-scroll')
    const y0 = scrollY; scrollTo({ top: y0 ? 0 : 120, behavior: 'instant' }); const moves = Math.abs(scrollY - y0) > 20; scrollTo({ top: y0, behavior: 'instant' })
    const inner = [...document.querySelectorAll('body, body *')].filter(e => e !== d && e.scrollHeight > e.clientHeight + vh * 0.3 && e.clientWidth >= vw * 0.6 && e.clientHeight >= vh * 0.6 && /auto|scroll/.test(getComputedStyle(e).overflowY))
      .sort((a, b) => b.scrollHeight - a.scrollHeight)[0]
    if (moves && !(inner && inner.scrollHeight > d.scrollHeight * 1.5 && d.scrollHeight < vh * 1.5)) return { kind: 'document', height: d.scrollHeight, locked: /hidden|clip/.test(getComputedStyle(d).overflowY + (getComputedStyle(d).overflowY === 'visible' ? getComputedStyle(document.body).overflowY : '')) }
    if (inner) { inner.setAttribute('data-mp-scroll', 'element'); return { kind: 'element', height: inner.scrollHeight } }
    return null
  })
  const { locked, ...found } = s || {}
  if (s && !locked) return found
  // Nothing scrolls natively, or only a script could scroll it. Send wheel events and see whether something tall moves.
  const before = await tallThings(page)
  // Displacement requires an actual starting rectangle. Without one,
  // before[k] is always undefined, no matter how long we poll the page.
  if (passive && !before.length) return s ? found : { kind: 'none', height: await page.evaluate(() => Math.max(innerHeight, document.documentElement.scrollHeight)) }
  let last = null
  // A page still busy starting up ignores the wheel, so if something tall is there to be moved, ask again.
  for (let ask = 0; ask < (before.length ? 4 : 1) && !last; ask++) {
    await wheel(page, 5); await page.evaluate(() => window.__mp?.skip?.(1500))
    for (let i = 0, still = 0; i < 24 && still < 3; i++) {
      await sleep(200)
      const now = await tallThings(page), moved = now.map((t, k) => ({ k, d: before[k] ? before[k].y - t.y : 0, h: t.h })).filter(t => t.d > 8).sort((a, b) => b.h - a.h)[0]
      if (moved && last && Math.abs(moved.d - last.d) < 1.5) still++; else still = 0
      last = moved || last; if (last) last.asked = ask + 1
      if (!moved && i > 9) break
    }
  }
  if (!last && s) return found
  if (!last) return { kind: 'none', height: await page.evaluate(() => Math.max(innerHeight, document.documentElement.scrollHeight)) }
  const gain = Math.max(20, last.d / 5 / last.asked)
  const height = await page.evaluate(([k, y0, gain]) => { const e = document.querySelectorAll('[data-mp-tall]')[k]; e.setAttribute('data-mp-scroll', `virtual:${y0}:${gain}`); const r = e.getBoundingClientRect(); return Math.round(r.height + y0) }, [last.k, before[last.k].y, gain])
  await page.evaluate(() => { for (const e of document.querySelectorAll('[data-mp-tall]')) e.removeAttribute('data-mp-tall') })
  return { kind: 'virtual', height, gain }
}
/** What findScroller decided earlier, read back from the page itself. A page never examined counts as a plain document. */
export const scrollerOf = page => page.evaluate(() => { const [kind = 'document', , gain] = (document.querySelector('[data-mp-scroll]')?.getAttribute('data-mp-scroll') || 'document').split(':'); return { kind, ...(gain && { gain: +gain }) } })

const tallThings = page => page.evaluate(() => {
  let list = [...document.querySelectorAll('[data-mp-tall]')]
  if (!list.length) list = [...document.querySelectorAll('body *')].filter(e => e.offsetHeight > innerHeight * 1.3 && e.offsetWidth > innerWidth * 0.5).slice(0, 40).map(e => (e.setAttribute('data-mp-tall', ''), e))
  return list.map(e => { const r = e.getBoundingClientRect(); return { y: r.top, h: r.height } })
})
/** Many scripts clamp each wheel event, so distance comes from sending several. */
const wheel = (page, n) => page.evaluate(n => {
  const t = document.elementFromPoint(innerWidth / 2, innerHeight / 2) || document.body
  for (let i = 0; i < Math.abs(n); i++) t.dispatchEvent(new WheelEvent('wheel', { deltaY: 200 * Math.sign(n), clientX: innerWidth / 2, clientY: innerHeight / 2, bubbles: true, cancelable: true, composed: true, view: window }))
}, n)

export const position = page => inPage(page, L => -L.origin.y)

/** Moves so that page y sits at the top of the viewport. Returns where it actually got to. */
export async function scrollToY(page, scroll, y, { dwell = 250, limit = 9000 } = {}) {
  y = Math.max(0, Math.round(y))
  if (scroll.kind !== 'virtual') {
    if (scroll.kind === 'none') return 0
    await page.evaluate(([y, el]) => { const t = el && document.querySelector('[data-mp-scroll]'); t ? t.scrollTop = y : scrollTo({ top: y, behavior: 'instant' }) }, [y, scroll.kind === 'element'])
    await sleep(dwell); return position(page)
  }
  // Fast-forwarding the page's own easing is far quicker than waiting for it, where the page lets us.
  await page.evaluate(([y, gain, y0, limit]) => {
    const e = document.querySelector('[data-mp-scroll]'), at = () => y0 - e.getBoundingClientRect().top, t = document.elementFromPoint(innerWidth / 2, innerHeight / 2) || document.body
    if (!window.__mp?.skip) return null
    let p = at(), stuck = 0
    for (; Math.abs(y - p) > gain * 0.75 && stuck < 2 && limit-- > 0;) {
      const from = p, n = Math.round((y - p) / gain) || Math.sign(y - p)
      for (let i = 0; i < Math.min(400, Math.abs(n)); i++) t.dispatchEvent(new WheelEvent('wheel', { deltaY: 200 * Math.sign(n), clientX: innerWidth / 2, clientY: innerHeight / 2, bubbles: true, cancelable: true, composed: true, view: window }))
      for (let i = 0; i < 8; i++) { if (!window.__mp.skip(500)) break; const q = at(); if (Math.abs(q - p) < 1.5 && i) break; p = q }
      p = at(); stuck = Math.abs(p - from) < 4 ? stuck + 1 : 0
    }
    return p
  }, [y, scroll.gain, await page.evaluate(() => +document.querySelector('[data-mp-scroll]').getAttribute('data-mp-scroll').split(':')[1]), 10])
  const t0 = Date.now(); let at = await position(page), stuck = 0
  while (Math.abs(y - at) > scroll.gain * 0.75 && Date.now() - t0 < limit && stuck < 2) {
    const from = at; await wheel(page, Math.round((y - at) / scroll.gain) || Math.sign(y - at))
    for (let i = 0, p = at; i < 20 && Date.now() - t0 < limit; i++) { await sleep(200); at = await position(page); if (Math.abs(at - p) < 2 && i > 1) break; p = at }
    stuck = Math.abs(at - from) < 4 ? stuck + 1 : 0
  }
  await sleep(dwell); return at
}

/** Scrolls through once so lazy content and one-shot reveals have run, then returns to the top. */
export async function warmThrough(page, scroll, { max = 40, dwell = 160 } = {}) {
  if (scroll.kind === 'virtual') await scrollToY(page, scroll, 0, { dwell }) // finding out how it scrolls has moved it
  if (scroll.kind === 'virtual' || scroll.kind === 'none') return { stopped: false }
  const vh = await page.evaluate(() => innerHeight), top = y => scrollToY(page, scroll, y, { dwell })
  let y = 0, last = -1, i = 0
  for (; i < max; i++) { y += vh * 0.75; const at = await top(y); if (at <= last + 2) break; last = at }
  await sleep(250); await top(0); await sleep(250)
  return { stopped: i >= max }
}

/**
 * Runs fn with the page scrolled to its top and back again after. Page coordinates are only dependable there: further down,
 * sticky parts sit somewhere else than where they are laid out, piled up or pinned. Pages scrolled by script are left where they are.
 */
export async function atRest(page, fn) {
  const scroll = await scrollerOf(page), back = /document|element/.test(scroll.kind) ? await position(page) : 0; if (back < 1) return fn()
  await scrollToY(page, scroll, 0, { dwell: 0 }); try { return await fn() } finally { await scrollToY(page, scroll, back, { dwell: 0 }) }
}

/**
 * A held page looks the way it did where it last ran: a headline may fade out as one scrolls on, and is then gone from every
 * picture taken after. So it matters where a page is held. This is where a visitor first meets a box: at the top of the page if
 * it is on the opening screen, in the middle of the window if it fits there, else at its upper edge.
 */
export const startOf = (box, vh) => (box.y + box.h <= vh || box.y < vh * 0.5 ? 0 : Math.max(0, Math.round(box.h <= vh ? box.y - (vh - box.h) / 2 : box.y)))
/** Lets the page run at page y until it is calm and holds it there. */
export async function holdAt(page, scroll, y, o = {}) { await page.evaluate(() => window.__mp?.thaw()); await scrollToY(page, scroll, y, { dwell: 0 }); await calm(page, { atLeast: 300, limit: 1500, ...o }); await page.evaluate(() => window.__mp?.freeze()); await markHeld(page, y) }
/** Remembers where the page was held, until it runs again: thaw() sends a scroll event, which a frozen page never lets through. */
export const markHeld = (page, y) => page.evaluate(y => { if (window.__mpHeld === undefined) addEventListener('scroll', () => { window.__mpHeld = null }, true); window.__mpHeld = y }, y)
/** Where it was held, or null when it has run somewhere since. */
export const heldAt = page => page.evaluate(() => (window.__mp?.frozen ? window.__mpHeld ?? null : null))

/** Runs fn with the page live, then holds it still again. */
export async function live(page, fn) { await page.evaluate(() => window.__mp?.thaw()); try { return await fn() } finally { await page.evaluate(() => window.__mp?.freeze()) } }

/**
 * Waits, on a live page, until the browser has drawn (so observers have reported) and short animations and transitions
 * have run out. A condition rather than a fixed time, because a slow machine takes longer to get there.
 */
export const calm = (page, { atLeast = 150, limit = 4000 } = {}) => page.evaluate(async ([atLeast, limit]) => {
  const raf = window.__mp?.raf || requestAnimationFrame, frames = () => new Promise(r => raf(() => raf(r))), t0 = performance.now()
  const busy = () => document.getAnimations().some(a => { if (a.playState !== 'running' || a.timeline !== document.timeline) return false; const end = a.effect.getComputedTiming().endTime; return end !== Infinity && end - (a.currentTime || 0) < 3000 })
  for (let still = 0; (still < 2 || performance.now() - t0 < atLeast) && performance.now() - t0 < limit;) { await frames(); await new Promise(r => setTimeout(r, 40)); still = busy() ? 0 : still + 1 }
}, [atLeast, limit])

/** In the page: true when scrolling does not move the element, because it is in a fixed part or outside the container that scrolls. */
const staysPut = sel => {
  const t = document.querySelector(sel), a = document.querySelector('[data-mp-scroll]'), up = e => e.parentElement || e.getRootNode().host; if (!t || a && t.contains(a)) return false; if (a && !a.contains(t)) return true
  // Inside something transformed, "fixed" counts from there and scrolls along with it.
  const holds = c => [c.transform, c.translate, c.scale, c.rotate, c.perspective, c.filter, c.backdropFilter].some(v => v && v !== 'none') || /transform|filter|perspective/.test(c.willChange) || /paint|layout|strict|content/.test(c.contain) || (c.containerType || 'normal') !== 'normal'
  for (let p = t; p && p !== document.documentElement && p !== a;) { if (getComputedStyle(p).position === 'fixed') { do p = up(p); while (p && p !== document.documentElement && !holds(getComputedStyle(p))); if (!p || p === document.documentElement) return true } else p = up(p) }
  return false
}
/** What to scroll to see the target: nothing, when scrolling does not move it. The page is then at its top, where it was measured. */
export async function scrollerFor(page, sel) { const s = await scrollerOf(page); if (!await page.evaluate(staysPut, sel)) return s; await scrollToY(page, s, 0, { dwell: 0 }); return { kind: 'none' } }

/**
 * Runs fn with the target at rest: menus, chat buttons and other small fixed things that float over it are hidden, and every
 * sticky part of the page sits where atRest() measured it, wherever the page is scrolled. Not only those inside the target:
 * a row that pins is covered by the rows after it as soon as they catch up. Without a target sticky menus are kept, at their place.
 * Left alone: fixed parts that contain the target or are inside it, and large fixed layers (usually the backdrop).
 * If scrolling does not move the target, shootBox does not scroll to it either.
 *   pinned  leave sticky parts where the scroll has them and hide sticky menus: a moment of a scene that plays while it is pinned.
 */
export async function withoutFloating(page, target, fn, { pinned = false } = {}) {
  await page.evaluate(([sel, pinned]) => {
    const t = sel ? document.querySelector(sel) : document.body, H = document.body.scrollHeight
    if (!window.__mpHide) { window.__mpHide = new CSSStyleSheet(); window.__mpHide.replaceSync('[data-mp-hide],[data-mp-hide] *{visibility:hidden!important;transition:none!important}[data-mp-rest]{position:relative!important;inset:var(--mp-rest,auto) auto auto!important;isolation:isolate;transition:none!important}') }
    if (!document.adoptedStyleSheets.includes(window.__mpHide)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, window.__mpHide]
    const rest = [], own = e => sel && (t.contains(e) || e.contains(t))
    for (const e of document.querySelectorAll('body *')) {
      const c = getComputedStyle(e), p = c.position; if (p !== 'fixed' && p !== 'sticky' || e.matches('[data-mp-scroll]') || e.querySelector('[data-mp-scroll]')) continue
      const r = e.getBoundingClientRect(), menu = r.height < 200 && r.width > innerWidth * 0.5 && e.parentElement.offsetHeight > H * 0.4
      if (p === 'sticky' && !((sel || pinned) && menu && !own(e))) pinned || rest.push([e, parseFloat(c.top)])
      else if (!own(e) && (p === 'sticky' || r.width * r.height < innerWidth * innerHeight * 0.6)) e.setAttribute('data-mp-hide', '')
    }
    for (const [e] of rest) e.setAttribute('data-mp-rest', '')
    // One that is pinned from the start (a bar 16px from the top) never sits where the flow would put it.
    const a = document.querySelector('[data-mp-scroll=element]'), from = a ? a.getBoundingClientRect().top - a.scrollTop : -scrollY
    for (const [e, top] of rest) { const r = e.getBoundingClientRect(), lack = top - (r.top - from), b = lack > 0.5 && e.parentElement.getBoundingClientRect(), by = b ? Math.min(lack, b.bottom - r.bottom) : 0; if (by > 0.5) e.style.setProperty('--mp-rest', by + 'px') }
  }, [target, pinned])
  const put = target && await page.evaluate(staysPut, target); if (put) await page.evaluate(() => { window.__mpPut = true })
  try { return await fn() } finally { await page.evaluate(() => { delete window.__mpPut; for (const a of ['data-mp-hide', 'data-mp-rest']) for (const e of document.querySelectorAll(`[${a}]`)) { e.removeAttribute(a); if (e.style.getPropertyValue('--mp-rest')) { e.style.removeProperty('--mp-rest'); if (!e.getAttribute('style')) e.removeAttribute('style') } } }) }
}

/**
 * Makes a frozen page's picture depend on its state alone, not on when it was frozen: transitions and short animations go to
 * their end, whether scrolling set them off just now or freeze caught them half way. Loops are parked at their start, video held.
 */
export const hold = page => page.evaluate(async () => {
  if (!window.__mp?.frozen) return
  const caught = window.__mp.paused || new Set()
  for (let i = 0; i < 5; i++) {
    let n = 0
    for (const a of document.getAnimations()) {
      if (a.timeline !== document.timeline) continue
      const end = a.effect.getComputedTiming().endTime, short = end !== Infinity && end - (a.currentTime || 0) < 3000
      try { if (short && (a.playState === 'running' || caught.has(a))) { a.finish(); caught.delete(a); n++ } else if (a.playState === 'running') { a.pause(); if (!short) a.currentTime = 0; caught.add(a); n++ } } catch {}
    }
    await new Promise(r => window.__mp.raf(() => window.__mp.raf(r)))
    if (!n) break
  }
  for (const v of document.querySelectorAll('video')) if (!v.paused) { v.pause(); v.__mpPaused = true }
})

/**
 * Content still waiting for a scroll reveal would photograph as a hole. If there is any in view, let the page run until it has
 * arrived and hold it again. What arrived is remembered and kept in its revealed state (see `keep`), because many reveals
 * reverse on the way out. Things that stay hidden, such as inactive slides and tooltips, are remembered too and left alone.
 */
export async function wake(page) {
  const waiting = await page.evaluate(() => {
    if (!window.__mp?.frozen) return 0
    // What stayed hidden here may still come further on, so "stays hidden" counts for one place in the window only.
    const known = (window.__mpKnown ??= { shy: new WeakMap(), shown: new Map() }), list = [], shy = (e, r) => known.shy.has(e) && Math.abs(known.shy.get(e) - r.top) < innerHeight * 0.2
    for (const e of document.querySelectorAll('body *')) {
      const c = getComputedStyle(e); if (+c.opacity > 0.15 || c.display === 'none' || (c.pointerEvents === 'none' && c.position === 'absolute')) continue
      const r = e.getBoundingClientRect(); if (r.width < 40 || r.height < 12 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth || shy(e, r) || known.shown.has(e)) continue
      if (e.textContent.trim().length > 1 || /^(IMG|VIDEO|CANVAS|svg|PICTURE)$/.test(e.tagName) || e.querySelector('img,video,canvas,svg')) list.push(e)
    }
    known.waiting = list; return list.length
  })
  if (!waiting) return false
  // Until all have arrived, or nothing has moved for a while: then the rest were never going to.
  await live(page, async () => {
    let last = '', same = 0
    for (const t0 = Date.now(); Date.now() - t0 < 5000 && same < 4;) { await calm(page, { limit: 600 }); const now = await page.evaluate(() => window.__mpKnown.waiting.map(e => +(+getComputedStyle(e).opacity).toFixed(2)).join()); if (now.split(',').every(v => +v > 0.99)) break; same = now === last ? same + 1 : 0; last = now }
  })
  await page.evaluate(() => {
    const k = window.__mpKnown
    for (const e of k.waiting) { const c = getComputedStyle(e); if (+c.opacity <= 0.15) k.shy.set(e, e.getBoundingClientRect().top); else k.shown.set(e, Object.fromEntries(['opacity', 'transform', 'translate', 'scale', 'filter', 'clip-path', 'visibility'].map(p => [p, c.getPropertyValue(p)]))) }
    delete k.waiting
  })
  await keep(page, true); return true
}
/** Holds everything `wake` saw arrive in its revealed state, or lets it go. */
const keep = (page, on) => page.evaluate(on => {
  for (const [e, props] of window.__mpKnown?.shown || []) for (const p in props) {
    const was = (e.__mpWas ??= {})
    if (on) { if (!(p in was)) was[p] = [e.style.getPropertyValue(p), e.style.getPropertyPriority(p)]; e.style.setProperty(p, props[p], 'important') } else if (p in was) { was[p][0] ? e.style.setProperty(p, ...was[p]) : e.style.removeProperty(p); delete was[p] }
  }
}, on)
/** Runs fn with reveals allowed to arrive and stay. fn calls wake(page) wherever it stops. */
export async function revealed(page, fn) { await keep(page, true); try { return await fn() } finally { await keep(page, false) } }

/** The same at another scale, given a CDP session: letters are drawn again at that size, the page notices nothing. */
export async function shootScaled(page, cdp, clip, scale) {
  const at = await page.evaluate(() => [scrollX, scrollY]) // the protocol counts from the top of the document
  return Buffer.from((await steady(() => cdp.send('Page.captureScreenshot', { format: 'png', clip: { ...clip, x: clip.x + at[0], y: clip.y + at[1], scale }, optimizeForSpeed: true }))).data, 'base64')
}
async function shootLarge(page, clip, scale) { const c = await page.context().newCDPSession(page); try { return await shootScaled(page, c, clip, scale) } finally { await c.detach().catch(() => {}) } }
export const shootView = (page, clip) => steady(() => page.screenshot({ ...(clip && { clip }), animations: 'allow', caret: 'hide' }))

/**
 * Screenshot of a page-coordinate box {x, y, w, h}, scrolled through one viewport at a time and joined. PNG buffer or null.
 * Use this instead of Playwright's fullPage or a clip past the viewport: for those Chromium resizes the page to 1x1
 * and back, which lays everything out again, replays transitions and catches accordions mid-flight.
 * Leaves the page scrolled; shootElement puts it back. With {wake: true} it first lets scroll-reveals finish.
 * With {scale} the picture is enlarged; the box must then fit in one viewport.
 */
export async function shootBox(page, scroll, box, { dwell = 60, wake: rouse = false, scale = 1 } = {}) {
  const { default: sharp } = await import('sharp')
  const { vw, vh, put } = await page.evaluate(() => ({ vw: innerWidth, vh: innerHeight, put: !!window.__mpPut }))
  if (put) { await scrollToY(page, scroll, 0, { dwell }); scroll = { kind: 'none' } }
  const x = Math.max(0, Math.round(box.x)), width = Math.min(vw - x, Math.round(box.w)), height = Math.round(box.h), Y = Math.max(0, Math.round(box.y)), parts = []
  if (width < 1 || height < 1) return null
  const go = y => scrollToY(page, scroll, height <= vh ? Y - (vh - height) / 2 : Y + y, { dwell })
  const shoot = async () => {
    // Let everything arrive first, then photograph it all in one held state, so colours that follow the scroll cannot change mid-picture.
    if (rouse) { const home = await heldAt(page) ?? startOf(box, vh); let woke = 0; for (let y = 0; y < height; y += vh) { await go(y); woke += await wake(page) } if (woke) await holdAt(page, scroll, home, { limit: 2000 }) }
    for (let y = 0; y < height;) {
      const at = Math.round(await go(y)); await hold(page)
      const top = Y + y - at, h = Math.min(vh - top, height - y); if (top < 0 || h < 1) break
      parts.push({ left: 0, top: y, input: await (scale === 1 ? shootView(page, { x, y: top, width, height: h }) : shootLarge(page, { x, y: top, width, height: h }, scale)) }); y += h
    }
  }
  await (rouse ? revealed(page, shoot) : shoot())
  if (!parts.length) return null
  if (parts.length === 1 && height <= vh) return parts[0].input
  return sharp({ create: { width, height, channels: 3, background: '#fff' } }).composite(parts).png().toBuffer()
}
