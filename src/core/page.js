import { sleep } from './util.js'
import { inPage } from './scan.js'
import { atRest, position, scrollToY, scrollerOf, shootBox, withoutFloating } from './scroll.js'

/** Two real frames, even while the page's own rAF is gated. */
export const frames = page => page.evaluate(() => new Promise(r => { const f = window.__mp?.raf || requestAnimationFrame; f(() => f(r)) }))
export const freeze = page => page.evaluate(() => window.__mp?.freeze())
export const thaw = page => page.evaluate(() => window.__mp?.thaw())

/** Resolves when layout height, image loading and fonts stop changing, or at the limit. */
export async function settle(page, { quiet = 600, limit = 8000 } = {}) {
  const t0 = Date.now(); let last = '', since = Date.now()
  while (Date.now() - t0 < limit) {
    const s = await page.evaluate(() => [document.documentElement.scrollHeight, document.querySelectorAll('*').length, [...document.images].filter(i => !i.complete).length, document.fonts.status].join()).catch(() => 'nav')
    if (s !== last) { last = s; since = Date.now() } else if (Date.now() - since >= quiet) return true
    await sleep(120)
  }
  return false
}

/** Scrolls through once so lazy content and reveal-on-scroll states have run, then returns to the top. */
export async function warm(page, { step = 0.7, max = 40, dwell = 180 } = {}) {
  const vh = await page.evaluate(() => innerHeight)
  for (let i = 0; i < max; i++) {
    const done = await page.evaluate(d => { scrollBy({ top: d, behavior: 'instant' }); return scrollY + innerHeight >= document.documentElement.scrollHeight - 4 }, vh * step)
    await sleep(dwell)
    if (done) break
  }
  await sleep(300)
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' })); await sleep(300)
}

/**
 * Screenshot of one element, brought into view and joined from viewport-sized pieces when it is taller. PNG buffer or null.
 * Works wherever the page scrolls (document, inner container, scripted) and puts the scroll position back.
 * Never relayouts the page, so what you measured is what you see. See shootBox for why that needs care.
 *   floating  'hide' (default): menus and widgets that float over the element are left out, and sticky parts inside it
 *             sit where they are laid out, so the picture shows the element and nothing else.
 *             'keep': as a visitor would see it, including a menu crossing it (repeated in every piece of a tall one).
 *   wake      true (default): if parts are still waiting for a scroll reveal, let the page run until they have arrived.
 *             false: photograph the page exactly as it is held now.
 *   also      selectors of siblings to include, for a section that has no wrapper of its own (session.sections[].also).
 */
export async function shootElement(page, selector, { pad = 0, maxHeight = 4000, floating = 'hide', wake = true, also = [] } = {}) {
  const scroll = await scrollerOf(page), back = await position(page)
  const shoot = async () => {
    const box = await atRest(page, () => inPage(page, (L, [s, pad, mh, also]) => {
      const e = document.querySelector(s); if (!e) return null
      const r = also.map(k => document.querySelector(k)).filter(Boolean).reduce((a, k) => L.join(a, L.box(k.getBoundingClientRect())), L.box(e.getBoundingClientRect())), x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad)
      return { x, y, w: Math.min(document.documentElement.clientWidth - x, r.w + pad * 2), h: Math.min(mh, r.h + pad * 2) }
    }, [selector, pad, maxHeight, also]))
    return !box || box.w < 1 || box.h < 1 ? null : shootBox(page, scroll, box, { wake })
  }
  try { return await (floating === 'hide' ? withoutFloating(page, selector, shoot) : shoot()) } finally { await scrollToY(page, scroll, back, { dwell: 60 }) }
}

/**
 * Gives the page a new viewport that outlives this command. Emulated sizes (setViewportSize alone) end when the
 * connection does, and a frozen page would then lay itself out again behind our back, so the window is resized too.
 */
export async function resize(page, { width, height }) {
  const c = await page.context().newCDPSession(page)
  try {
    const { windowId } = await c.send('Browser.getWindowForTarget')
    // Full Chromium includes its toolbar in window bounds, even headless. Older shells only support bounds.
    try { await c.send('Browser.setContentsSize', { windowId, width, height }) }
    catch { await c.send('Browser.setWindowBounds', { windowId, bounds: { width, height } }) }
  } catch {} finally { await c.detach().catch(() => {}) }
  await page.setViewportSize({ width, height })
}
