// Pictures of a canvas over time, over the pointer's position and over scroll, taken from the page as it really runs.
import { Lost } from './gl-read.js'
import { compare, sheet } from './image.js'
import { position, scrollToY } from './scroll.js'
import { sleep } from './util.js'

const guard = (p, ms, other = null) => Promise.race([p.catch(() => other), sleep(ms).then(() => other)])
/** Lets `ms` of the page's time pass without drawing, then draws one frame and photographs it. */
async function frameAfter(site, c, ms, clocks) {
  let far = 0; for (let i = 0; i < 4 && far < ms - 20; i++) { const d = await guard(c.scope.evaluate(ms => __mpGl.run(ms, 2500), ms - far), 8000, 0); if (!d) break; far += d }
  const png = await guard(c.scope.evaluate(async ([n, bg, clocks]) => { const G = __mpGl, s = await G.next(n, 6000); let p = null; if (s && clocks?.length) try { p = (await G.draw(n, { set: clocks }, { png: true, bg }))?.png } catch {} p ||= s && await G.png(G.on(s, bg)); await G.tick(); return G.gone(n) ? 'lost' : p }, [c.n, c.bg, clocks]), 20000)
  if (png === 'lost') throw new Lost(); return png ? { buf: Buffer.from(png, 'base64'), far } : null
}
const go = page => guard(page.evaluate(() => window.__mpGl.hold(false)), 3000)
const strip = async (list, cols) => sheet(list.map(f => ({ buf: f.buf, label: f.label })), { cols })

export async function overTime(site, c, { few = false, at = few ? [0, 2000, 8000] : [0, 500, 1000, 2000, 4000, 8000], budget = 25000 } = {}) {
  const t0 = Date.now(), list = []; let last = 0
  for (const t of at) { if (list.length && Date.now() - t0 > budget) break; const f = await frameAfter(site, c, t - last); if (!f) break; list.push({ ...f, t, label: t ? `${t / 1000}s later` : 'start' }); last = t }
  if (list.length < 2) return null; for (const f of list.slice(1)) { const { heat, ...m } = await compare(list[0].buf, f.buf); f.m = m }
  return { list, short: at.length - list.length, sheet: await strip(list, 3), still: list.slice(1).every(f => f.m.distance < 0.0008) }
}
/** Five places for the pointer. `clocks` holds the values that follow time as they were at the start, so that only the pointer changes; whatever else runs on shows in `back`. */
export async function overPointer(site, c, { clocks, few = false, budget = 30000 } = {}) {
  const { page } = site, t0 = Date.now(), places = [[0.5, 0.5, 'pointer in the middle'], [0.12, 0.5, 'left'], [0.88, 0.5, 'right'], [0.5, 0.12, 'top'], [0.5, 0.88, 'bottom'], [0.5, 0.5, 'middle again']].slice(0, few ? 3 : 6), x0 = Math.max(2, c.x || 0), x1 = Math.min(1438, (c.x || 0) + (c.cw || 1440)), y0 = Math.max(2, c.top || 0), y1 = Math.min(898, (c.top || 0) + (c.ch || 900)), list = []
  for (const [u, v, label] of places) { if (list.length > 2 && Date.now() - t0 > budget) break; await go(page); await page.mouse.move(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, { steps: 5 }); const f = await frameAfter(site, c, 900, clocks); if (!f) break; list.push({ ...f, label }) }
  if (list.length < 3) return null; for (const f of list.slice(1)) { const { heat, ...m } = await compare(list[0].buf, f.buf); f.m = m }
  const back = list.length === 6 ? list.pop().m : null; return { list, back, short: places.length - list.length - (back ? 1 : 0), sheet: await strip(list, 3) }
}
/** The page's scroll range for a canvas that stays in view, or the stretch in which an ordinary one is visible. */
export async function overScroll(site, c, scroll, { width = 1440, height = 900, clocks, few = false, budget = 30000 } = {}) {
  const { page } = site, t0 = Date.now(), steps = few ? [0, 0.5, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1]; if (!scroll || scroll.kind === 'none') return null; const from = await position(page), end = Math.max(0, scroll.height - height), y0 = c.fixed ? 0 : Math.max(0, c.y - height * 0.7), y1 = c.fixed ? end : Math.min(end, c.y + c.ch - height * 0.3), list = []
  if (y1 - y0 < 100) return null
  for (const k of steps) { if (list.length > 1 && Date.now() - t0 > budget) break; const y = Math.round(y0 + (y1 - y0) * k); await go(page); await guard(scrollToY(page, scroll, y, { dwell: 120 }), 8000); const f = await frameAfter(site, c, 1200, clocks); if (f) list.push({ ...f, y, label: `scrolled to ${y}` }) }
  await go(page); await guard(scrollToY(page, scroll, from, { dwell: 60 }), 8000)
  if (list.length < 2) return null; for (const f of list.slice(1)) { const { heat, ...m } = await compare(list[0].buf, f.buf); f.m = m } return { list, short: steps.length - list.length, sheet: await strip(list, 3) }
}
