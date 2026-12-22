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
    if (!e) return null
    if (!e.hasAttribute(A)) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll(`[${A}^="e"]`)].map(x => +x.getAttribute(A).slice(1) || 0)) + 1; e.setAttribute(A, 'e' + window.__mpN) }
    return { handle: e.getAttribute(A) }
  }, [target, isHandle, ATTR])
  if (h?.bad) throw new UserError(`"${target}" is not a valid selector or handle.`)
  if (!h) throw new UserError(isHandle ? `Handle ${target} is not on the page any more (it may have re-rendered). Run "magpie look" to get fresh handles.` : `Nothing matches "${target}".`)
  return h.handle
}
/** Gives every element under root a handle, in document order. Returns the count. Existing handles are kept. */
export const tagAll = (page, rootSel) => page.evaluate(([s, A]) => {
  const root = document.querySelector(s); let n = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${A}^="e"]`)].map(x => +x.getAttribute(A).slice(1) || 0)), c = 0
  for (const e of root.querySelectorAll('*')) { if (!e.hasAttribute(A)) e.setAttribute(A, 'e' + ++n); c++ }
  window.__mpN = n; return c
}, [rootSel, ATTR])
