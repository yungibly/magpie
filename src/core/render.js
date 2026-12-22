// Renders a local document (draft.html, clean.html) at given widths, in the same still state the reference was taken in.
import { readFileSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { LIB_SOURCE } from './distil-page.js'
import { shootBox } from './scroll.js'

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

/** Renders `file` at each width. Returns [{width, shot, snap}] where snap is the same shape the capture uses. */
export async function render(browser, file, widths, { height = 900, root = '[data-ref-root]', snap = true, html, tops = {} } = {}) {
  const dir = path.dirname(path.resolve(file)), name = path.basename(file)
  return Promise.all(widths.map(async width => {
    const page = await browser.newPage({ viewport: { width, height } })
    try {
      const blocked = await serve(page, dir, html ? { [name]: html } : {})
      await page.goto(ORIGIN + name, { waitUntil: 'load' })
      await page.evaluate(`window.__mpLib = ${LIB_SOURCE}`)
      if (tops[width]) await page.addStyleTag({ content: `html{padding-top:${tops[width]}px!important}` })
      const found = await page.evaluate(async s => { await document.fonts.ready; await Promise.all([...document.images].map(i => i.decode?.().catch(() => {}))); window.__mpLib.rest(document); window.__mpLib.lay(); return !!document.querySelector(s) }, root)
      const sel = found ? root : 'body'
      // Same camera as the reference: scroll and stitch, never past the viewport, so vh units and resize handlers stay put.
      const look = () => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height } }, sel)
      const facts = snap ? await page.evaluate(s => window.__mpLib.snap(document.querySelector(s)), sel) : null, box = await look()
      const shot = await shootBox(page, { kind: 'document' }, { ...box, w: Math.max(1, box.w), h: Math.max(1, Math.min(9000, box.h)) }, { dwell: 20 }), now = await look()
      return { width, found, blocked, shot, snap: facts, moved: Math.max(...['x', 'y', 'w', 'h'].map(k => Math.abs(now[k] - box[k]))) }
    } finally { await page.close() }
  }))
}
