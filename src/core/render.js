// Renders a local document (draft.html, clean.html) at given widths, in the same still state the reference was taken in.
import { readFileSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { LIB_SOURCE } from './distil-page.js'
import { shootBox } from './scroll.js'
import { placePseudos } from './distil-pseudo.js'

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif', woff2: 'font/woff2', woff: 'font/woff', mp4: 'video/mp4' }
export const ORIGIN = 'http://magpie.test/'
/** Serves a folder on a private origin, so fonts and iframes behave as on a real site. Everything else is refused: a draft must stand alone. */
export async function serve(page, dir, virtual = {}) {
  const blocked = []
  await page.route('**/*', r => {
    const u = r.request().url()
    if (!u.startsWith(ORIGIN)) { if (!/^(data|blob|about):/.test(u)) blocked.push(u); return /^(data|blob|about):/.test(u) ? r.continue() : r.abort() }
    const rel = decodeURIComponent(new URL(u).pathname.slice(1))
    if (rel in virtual) return r.fulfill({ contentType: 'text/html', body: virtual[rel] })
    const f = path.resolve(dir, rel); if (!f.startsWith(path.resolve(dir) + path.sep) || !existsSync(f) || !statSync(f).isFile()) return r.fulfill({ status: 404, body: '' })
    return r.fulfill({ contentType: TYPES[path.extname(f).slice(1)] || 'application/octet-stream', body: readFileSync(f) })
  })
  return blocked
}

/** Opens a local document the way a visitor finds it, at the top and unscrolled, but with its motion at rest. */
export async function openAt(browser, file, width, { height = 900, html } = {}) {
  const page = await browser.newPage({ viewport: { width, height } }), name = path.basename(file), blocked = await serve(page, path.dirname(path.resolve(file)), html ? { [name]: html } : {})
  await page.goto(ORIGIN + name, { waitUntil: 'load' })
  await page.evaluate(`window.__mpLib = ${LIB_SOURCE}`)
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.decode?.().catch(() => {}))); window.__mpLib.rest(document) })
  return { page, blocked }
}

/**
 * Renders `file` at each width. Returns [{width, shot, snap, stuck, opened}] where snap is the same shape the capture uses.
 * Sticky parts are measured and shot where they are laid out, as in the reference. stuck: those that sit elsewhere as soon as the
 * page is opened. shot is null if nothing of the section lies in the window; box says where it is. If `minor(width, part)` does not wave them all through, `opened` is a shot with the others where a visitor finds them.
 */
export async function render(browser, file, widths, { height = 900, root = '[data-ref-root]', snap = true, html, tops = {}, lefts = {}, minor = () => false } = {}) {
  return Promise.all(widths.map(async width => {
    const { page, blocked } = await openAt(browser, file, width, { height, html })
    try {
      const found = await page.evaluate(s => !!document.querySelector(s), root), sel = found ? root : 'body'
      const stuck = await page.evaluate(s => window.__mpLib.stuck(document.querySelector(s)), sel)
      // Text snaps to whole pixels, so the section has to start on the same fraction of a pixel as on the page, whatever room is above it.
      await page.evaluate(([s, top]) => { window.__mpLib.lay(); const y = document.querySelector(s).getBoundingClientRect().top + scrollY, d = (((top - y) % 1) + 1) % 1; if (d > 0.001 && d < 0.999) document.documentElement.style.setProperty('padding-top', `${d}px`, 'important') }, [sel, tops[width] || 0])
      // A section that draws itself at another size is not snapped to whole pixels at all, to neither side. The browser rounds off whatever
      // is around it, so only a shift of its own counts.
      if (lefts[width] !== undefined) await page.evaluate(([s, left, top]) => {
        const e = document.querySelector(s), c = getComputedStyle(e), rest = v => { const d = ((v % 1) + 1) % 1; return d > 0.001 && d < 0.999 ? d : 0 }; if (/^(none|matrix\(1, 0, 0, 1,.*)$/.test(c.transform) || c.translate !== 'none') return
        document.documentElement.style.removeProperty('padding-top'); const r = e.getBoundingClientRect(); e.style.setProperty('translate', `${rest(left - r.left - scrollX)}px ${rest(top - r.top - scrollY)}px`, 'important')
      }, [sel, lefts[width], tops[width] || 0])
      // Same camera as the reference: scroll and stitch, never past the viewport, so vh units and resize handlers stay put.
      const look = () => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } }, sel)
      const facts = snap ? await placePseudos(page, await page.evaluate(s => window.__mpLib.snap(document.querySelector(s)), sel)) : null, box = await look()
      const shoot = () => shootBox(page, { kind: 'document' }, { ...box, w: Math.max(1, box.w), h: Math.max(1, Math.min(9000, box.h)) }, { dwell: 20 })
      const shot = await shoot(), now = await look(), out = stuck.filter(p => !minor(width, p)); let opened = null
      if (out.length) { await page.evaluate(l => window.__mpLib.hold(l), out); opened = await shoot() }
      return { width, found, blocked, shot, box, opened, stuck, snap: facts, moved: Math.max(...['x', 'y', 'w', 'h'].map(k => Math.abs(now[k] - box[k]))) }
    } finally { await page.close() }
  }))
}
