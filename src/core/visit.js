// Coming back to an open page: same session, same width, held still.
import { settle, freeze, thaw, resize } from './page.js'
import { inPage } from './scan.js'
import { seenBase } from './seen.js'
import { sleep } from './util.js'

/**
 * {session, page, changed, width, height, leave}: the current (or named) session's page at the width you need.
 * The window itself always keeps the session's size, and is put right here if a killed command left it otherwise.
 * Another width is only emulated on top, so it cannot outlive the command. Call leave() in a finally to go back to the
 * session's width while the page can still settle; without it a frozen page is laid out again when the connection ends.
 */
export async function visit(ctx, { width } = {}) {
  const session = ctx.store.session(ctx.flags.session), page = await (await ctx.browser()).page(session), usual = session.viewport
  const want = { width: width || usual.width, height: usual.height }, other = want.width !== usual.width
  const to = async set => { const had = await given(page); await thaw(page); await set(); await sleep(200); await settle(page, { quiet: 400, limit: 4000 }); await noteLost(page, had, usual.width); await freeze(page) }
  // Window decorations and minimum widths make outer dimensions unreliable. On a fresh connection the
  // inner size is native. With emulation still active, restore the window behind it before disconnecting.
  const off = await page.evaluate(({ width, height }) => innerWidth !== width || innerHeight !== height, usual)
  if (!off && page.viewportSize()) await resize(page, usual)
  if (off || other) await to(async () => { if (off) await resize(page, usual); if (other) await page.setViewportSize(want) })
  return { session, page, changed: off || other, ...want, leave: async () => { if (other) await to(() => page.setViewportSize(usual)) } }
}

/** Every handle on the page, with the section around it, and which load of the page this is. */
const given = page => page.evaluate(() => ({ load: performance.timeOrigin, list: [...document.querySelectorAll('[data-mp]')].map(e => [e.getAttribute('data-mp'), e.closest('[data-mp^="s"]')?.getAttribute('data-mp') || '']) }))
/**
 * Many sites draw other parts below some width, and the old ones leave with their handles. Notes on the page which left at which
 * width, so that resolve() can say so. Those that are back are struck off. After a reload nothing is known, and nothing is noted.
 */
const noteLost = (page, had, home) => page.evaluate(([had, home]) => {
  if (performance.timeOrigin !== had.load) return
  const lost = window.__mpLost ||= {}, now = new Set([...document.querySelectorAll('[data-mp]')].map(e => e.getAttribute('data-mp'))); window.__mpHome = home
  for (const h of Object.keys(lost)) if (now.has(h)) delete lost[h]
  for (const [h, section] of had.list) if (!now.has(h)) lost[h] = { width: innerWidth, section }
}, [had, home])

/** Body size, ink, face and base unit to state relationships against. Type may change with the width; the unit is the site's. */
export async function baseFor(page, session, changed) {
  const known = session.base?.unit ? session.base : null; if (known && !changed) return known
  const now = await seenBase(page, await inPage(page, L => L.base(L.tree(document.body)))); return known ? { ...now, unit: known.unit } : now
}
