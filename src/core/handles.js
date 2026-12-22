// Handles are the link between eyes and hands. "s3" is a section, "e41" an element. The same
// handle names a box in a screenshot, a line in an outline, and a node whose CSS we can read.
// They live on the page as data-mp="…", so any command can find them again.
import { UserError } from './util.js'
export const ATTR = 'data-mp'
export const sel = h => `[${ATTR}="${h}"]`

/** Accepts a handle (s3, e41) or any CSS selector, and guarantees the match carries a handle. */
export async function resolve(page, target) {
  if (!target) throw new UserError('Which element? Pass a handle such as s3 or e41 from "magpie look", or a CSS selector.')
  const isHandle = /^[se]\d+$/.test(target)
  const h = await page.evaluate(([t, isH, A]) => {
    let e; try { e = document.querySelector(isH ? `[${A}="${t}"]` : t) } catch { return { bad: true } }
    if (!e && isH) { const n = +t.slice(1), s = window.__mpLost?.[t]?.section; return { gone: { lost: window.__mpLost?.[t], had: n <= ((t[0] === 's' ? window.__mpS : window.__mpN) || 0), width: innerWidth, away: !!window.__mpHome && window.__mpHome !== innerWidth, url: location.href, section: s && document.querySelector(`[${A}="${s}"]`) ? s : '' } } }
    if (!e) return null
    if (!e.hasAttribute(A)) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll(`[${A}^="e"]`)].map(x => +x.getAttribute(A).slice(1) || 0)) + 1; e.setAttribute(A, 'e' + window.__mpN) }
    return { handle: e.getAttribute(A) }
  }, [target, isHandle, ATTR])
  if (h?.bad) throw new UserError(`"${target}" is not a valid selector or handle.`)
  if (h?.gone) throw new UserError(gone(target, h.gone))
  if (!h) { const full = await inFull(page, target); if (full) return resolve(page, full); throw new UserError(`Nothing matches "${target}".`) }
  return h.handle
}
/** Class names without the build hash that CSS modules add. Other commands print them this way, so resolve() takes them too. */
export const dehash = s => String(s).replace(/\.[\w-]+/g, c => c.replace(/^\._?(?=[\w-]*[\dA-Z])[A-Za-z0-9][A-Za-z0-9_-]{4,6}_(?=[a-z])/, '.').replace(/-sc-[a-z0-9]+-\d+$/, '').replace(/__(?=[\w-]*[\dA-Z])(?![A-Z][a-z]+$)[A-Za-z0-9_-]{5,6}$/, ''))
/** A selector with shortened names (".hero" for ".index_hero__aB3dE") as the page has them, or null if it has no such names. */
async function inFull(page, target) {
  const all = await page.evaluate(() => [...new Set([...document.querySelectorAll('[class]')].flatMap(e => [...e.classList]))]), has = new Set(all); let hit = false
  const css = target.replace(/\.(-?[A-Za-z_][\w-]*)/g, (m, n) => { const full = has.has(n) ? [] : all.filter(c => /^[\w-]+$/.test(c) && dehash('.' + c) === m); if (!full.length) return m; hit = true; return full.length > 1 ? `:is(${full.map(c => '.' + c).join(',')})` : '.' + full[0] })
  return hit ? css : null
}
/** Why a handle does not answer, as far as that is known, and the command that gives new ones. */
function gone(h, { lost, had, width, away, url, section }) {
  const why = lost ? `${h} is not on the page any more: the site took that part out, or put another in its place, when the page was laid out at ${lost.width} wide. The page was not reloaded.`
    : had ? `${h} is not on the page any more: the site has replaced that part since. The page was not reloaded.` : `There is no ${h} on this page as it was last loaded.`
  const again = `magpie open '${url.replace(/'/g, '%27')}' --width ${width}` // single quotes, because the address is the site's and may hold $(…)
  if (away) return `${why} For handles that last at ${width} wide, open it at that width: ${again}`
  if (h[0] === 's' || lost?.section && !section) return `${why} For new handles: ${again}`
  return `${why} For new handles: magpie look ${section || '<section>'}`
}
/** Gives every element under root a handle, in document order. Returns the count. Existing handles are kept. */
export const tagAll = (page, rootSel) => page.evaluate(([s, A]) => {
  const root = document.querySelector(s); let n = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${A}^="e"]`)].map(x => +x.getAttribute(A).slice(1) || 0)), c = 0
  for (const e of root.querySelectorAll('*')) { if (!e.hasAttribute(A)) e.setAttribute(A, 'e' + ++n); c++ }
  window.__mpN = n; return c
}, [rootSel, ATTR])
