// Files the section needs: images, fonts, and frozen stand-ins for canvas and video. All stay inside the private ref folder.
import { writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { slug } from './util.js'
import { sizeOf, sortFiles } from './distil-pictures.js'
import { split } from './distil-css.js'
import { parseClass, GENERIC } from './distil-names.js'

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/gif': 'gif', 'font/woff2': 'woff2', 'font/woff': 'woff' }
const sniff = b => b.subarray(0, 4).toString('latin1') === 'wOF2' ? 'woff2' : b.subarray(0, 4).toString('latin1') === 'wOFF' ? 'woff' : b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : /ftypavi[fs]/.test(b.subarray(4, 12).toString('latin1')) ? 'avif' : b.subarray(0, 3).toString('latin1') === 'GIF' ? 'gif' : /<svg/i.test(b.subarray(0, 600).toString('utf8')) ? 'svg' : null

/**
 * Bytes of a resource the page already loaded, from the browser's own cache when it still has them. Otherwise asked for the way
 * the browser asks for pictures, or the site may hand out another format than the one photographed.
 */
export async function fetcher(page, cdp) {
  await cdp.send('Page.enable'); const { frameTree } = await cdp.send('Page.getResourceTree'), known = new Set(frameTree.resources.map(r => r.url))
  return async url => {
    if (url.startsWith('data:')) { const i = url.indexOf(','), h = url.slice(5, i), b = url.slice(i + 1); return Buffer.from(/;base64/.test(h) ? b : decodeURIComponent(b), /;base64/.test(h) ? 'base64' : 'utf8') }
    if (known.has(url)) try { const r = await cdp.send('Page.getResourceContent', { frameId: frameTree.frame.id, url }); const b = Buffer.from(r.content, r.base64Encoded ? 'base64' : 'utf8'); if (b.length) return b } catch {}
    if (url.startsWith('blob:')) return null
    try { const r = await page.context().request.get(url, { headers: { accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8', referer: page.url(), origin: new URL(page.url()).origin }, timeout: 15000 }); return r.ok() ? await r.body() : null } catch { return null }
  }
}

export class Assets {
  constructor(dir, get) { this.dir = dir; this.get = get; this.byUrl = new Map(); this.bytes = new Map(); this.names = new Set(); this.failed = []; mkdirSync(path.join(dir, 'assets'), { recursive: true }) }
  name(base, ext) { base = slug(base).slice(0, 32).replace(/-$/, '') || 'image'; let n = `${base}.${ext}`, i = 2; while (this.names.has(n)) n = `${base}-${i++}.${ext}`; this.names.add(n); return n }
  /** The bytes, fetched once and not yet saved. */
  peek(url) { if (!this.bytes.has(url)) this.bytes.set(url, this.get(url)); return this.bytes.get(url) }
  async add(url, hint, { font = false } = {}) {
    if (this.byUrl.has(url)) return this.byUrl.get(url)
    const p = (async () => {
      const b = await this.peek(url), ext = b && sniff(b)
      if (!ext) { this.failed.push(url); return null }
      const file = `assets/${font ? 'fonts/' : ''}${this.name(hint || path.basename(new URL(url, 'http://x').pathname).replace(/\.\w+$/, ''), ext)}`
      mkdirSync(path.dirname(path.join(this.dir, file)), { recursive: true }); writeFileSync(path.join(this.dir, file), b); return file
    })()
    this.byUrl.set(url, p); return p
  }
  put(buf, hint, ext) { const file = `assets/${this.name(hint, ext)}`; writeFileSync(path.join(this.dir, file), buf); return file }
}

const URLS = /url\("([^"]+)"\)/g
export const urlsIn = text => [...text.matchAll(URLS)].map(m => m[1]).filter(u => u[0] !== '#')

/** A file name worth reading: alt text, the element's own class, or the source file name when it is made of words. */
const nameHint = (n, url) => { const cls = (n.cls || '').split(/\s+/).map(parseClass).find(t => t && !GENERIC.has(t.name) && t.name !== 'image' && t.name !== 'img')?.name; let file = ''; try { file = decodeURIComponent(new URL(url).pathname.split('/').pop()).replace(/\.\w+$/, '') } catch {}
  return n.attrs.alt || (/^[a-z\d _-]{3,32}$/i.test(file) && !/[a-f\d]{8,}/i.test(file) ? file : '') || cls || 'image' }

/**
 * Downloads everything the tree refers to and points it at the local copies. Where the page changes pictures with the width, the
 * draft keeps that (n.art); of the same picture in several sizes it takes the largest.
 * Returns what the page showed: Map(id -> {width: {px: [w, h] of the file, as?: 'crop'|'other'|'unsure' than at the widest, in: local copy, of the largest file}}).
 */
export async function localise(doc, assets) {
  const jobs = [], shown = new Map()
  // Drawings, and files that could not be read: all we have is the proportions the browser reports.
  const byShape = async (n, list) => {
    const ratio = s => s.natural?.[1] ? s.natural[0] / s.natural[1] : 0, best = list.reduce((a, b) => (b.natural?.[0] || 0) > (a.natural?.[0] || 0) ? b : a), save = s => assets.add(s.url, nameHint(n, s.url))
    const f = await save(best); if (f) n.attrs.src = f; else n.missing = best.url
    if (list.some(s => ratio(s) && Math.abs(ratio(s) - ratio(best)) > ratio(best) * 0.03)) { n.art = {}; await Promise.all(list.filter(ratio).map(async s => { const f = await save(s); if (f) n.art[s.w] = f })) }
  }
  const choose = async (n, list) => {
    const full = await Promise.all(list.map(async s => { const buf = await assets.peek(s.url); return { ...s, buf, px: buf && await sizeOf(buf) } })), save = s => assets.add(s.url, nameHint(n, s.url))
    if (full.some(s => !s.px)) return false
    const sorted = await sortFiles(full), file = await save(sorted[0].head); if (!file) return false
    n.attrs.src = file; const at = {}, art = {}; for (const s of sorted) { const f = s.as ? await save(s.head) || file : file; art[s.w] = f; at[s.w] = { px: s.px, in: f, ...(s.as && { as: s.as }) } }
    if (sorted.some(s => s.as)) n.art = art; shown.set(n.id, at); return true
  }
  for (const n of doc.nodes.values()) {
    for (const d of n.decls) for (const u of urlsIn(d.text)) { if (u.startsWith('data:') && u.length < 400) continue
      jobs.push(assets.add(u, u.startsWith('data:') ? 'pattern' : '').then(f => { d.text = d.text.replace(`url("${u}")`, () => f ? `url("${f}")` : 'none') })) }
    if (n.src) {
      const list = Object.entries(n.src).map(([w, s]) => ({ w: +w, ...s })).filter(s => s.url).sort((a, b) => b.w - a.w); if (!list.length) continue
      n.src = null; jobs.push(choose(n, list).then(ok => ok || byShape(n, list)))
    }
  }
  await Promise.all(jobs); return shown
}

export const cleanFamily = f => { const n = f.trim().replace(/^["']|["']$/g, ''); return n.replace(/^__/, '').replace(/(_Fallback)?_[0-9a-f]{5,}$/i, (m, x) => x ? ' Fallback' : '').replace(/_/g, m => /^__/.test(f.replace(/["']/g, '')) ? ' ' : m) }
/** The @font-face rules this section's text really uses, with local files. */
export async function fonts(m, texts, assets) {
  const use = new Map() // family -> {weights, styles, chars}
  for (const t of texts) for (const raw of split(t.family, ',')) { const f = raw.replace(/^["']|["']$/g, ''), u = use.get(f) ?? { weights: new Set(), styles: new Set(), chars: new Set() }; u.weights.add(+t.weight); u.styles.add(t.style); for (const c of t.text) u.chars.add(c.codePointAt(0)); use.set(f, u) }
  const faces = m.css.fontFaces.map(f => ({ ...f, fam: (f['font-family'] || '').replace(/^["']|["']$/g, '') })).filter(f => use.has(f.fam)), out = []
  const inRange = (r, cs) => !r || r.split(',').some(x => { const q = x.trim().replace(/^U\+/i, ''); const [a, b] = q.includes('?') ? [q.replace(/\?/g, '0'), q.replace(/\?/g, 'F')] : q.split('-'); const lo = parseInt(a, 16), hi = parseInt(b ?? a, 16); for (const c of cs) if (c >= lo && c <= hi && c > 32) return true; return false })
  const span = w => { const t = split(w || '400').map(x => x === 'bold' ? 700 : x === 'normal' ? 400 : +x); return [t[0], t[1] ?? t[0]] }
  for (const fam of new Set(faces.map(f => f.fam))) {
    const u = use.get(fam), mine = faces.filter(f => f.fam === fam && inRange(f['unicode-range'], u.chars)), pick = new Set()
    for (const st of u.styles) for (const w of u.weights) {
      const pool = mine.filter(f => (f['font-style'] || 'normal').split(' ')[0] === st.split(' ')[0]), list = pool.length ? pool : mine; if (!list.length) continue
      const dist = f => { const [a, b] = span(f['font-weight']); return w >= a && w <= b ? 0 : w < a ? (w < 400 ? a - w + 1000 : a - w) : w > 500 ? w - b + (0) : w - b }
      const min = Math.min(...list.map(dist)); list.filter(f => dist(f) === min).forEach(f => pick.add(f))
    }
    // The same face is often declared twice (once per bundle).
    const seen = new Set(); for (const f of pick) { const k = [f['font-weight'], f['font-style'], f['unicode-range'], f.src].join('|'); if (!seen.has(k)) { seen.add(k); out.push(f) } }
  }
  const css = []
  for (const f of out) {
    const srcs = split(f.src || '', ','), web = srcs.find(s => /woff2/.test(s)) || srcs.find(s => /woff/.test(s)) || srcs.find(s => /url\(/.test(s)); let src = srcs.filter(s => /^local/.test(s)).join(', ')
    if (web) { const u = urlsIn(web)[0], file = u && await assets.add(u, `${cleanFamily(f.fam)}-${(f['font-weight'] || '400').replace(/\s+/g, '-')}${/italic/.test(f['font-style']) ? '-italic' : ''}`, { font: true }); if (file) src = `url("${file}")` }
    if (!src) continue
    const extra = ['font-weight', 'font-style', 'font-stretch', 'unicode-range', 'size-adjust', 'ascent-override', 'descent-override', 'line-gap-override', 'font-feature-settings'].filter(k => f[k] && f[k] !== 'normal' && !(k === 'font-weight' && f[k] === '400')).map(k => `${k}: ${f[k]}`)
    css.push(`@font-face { ${[`font-family: "${cleanFamily(f.fam)}"`, `src: ${src}`, ...extra].join('; ')} }`)
  }
  return { css: [...new Set(css)], families: new Map([...use.keys()].map(f => [f, cleanFamily(f)])), loaded: [...new Set(out.map(f => f.fam))] }
}
export const hash = b => createHash('sha1').update(b).digest('hex').slice(0, 8)
