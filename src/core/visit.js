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
  const to = async set => { await thaw(page); await set(); await sleep(200); await settle(page, { quiet: 400, limit: 4000 }); await freeze(page) }
  const now = await page.evaluate(() => [innerWidth, innerHeight, outerWidth, outerHeight].join()), off = now !== [usual.width, usual.height, usual.width, usual.height].join()
  if (off || other) await to(async () => { if (off) await resize(page, usual); if (other) await page.setViewportSize(want) })
  return { session, page, changed: off || other, ...want, leave: async () => { if (other) await to(() => page.setViewportSize(usual)) } }
}

/** Body size, ink, face and base unit to state relationships against. Type may change with the width; the unit is the site's. */
export async function baseFor(page, session, changed) {
  const known = session.base?.unit ? session.base : null; if (known && !changed) return known
  const now = await seenBase(page, await inPage(page, L => L.base(L.tree(document.body)))); return known ? { ...now, unit: known.unit } : now
}
