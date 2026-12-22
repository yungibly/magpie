// Is a finished design its own thing, or too close to one of its sources?
// print() reduces a rendered page to a fingerprint; likeness() compares two, facet by facet, 0..1.
// Every score is weighted by how unusual the shared evidence is, so white pages, Inter, 8px steps and
// a centred hero never add up to a copy.
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { settle, warm } from './page.js'
import { COMMON_FONTS, distinctiveName, normValue, words } from './library.js'
import { READ_PICTURES, edgeLikeness, plainEdges, sameShape, shape, shapesIn } from './drawing.js'

export const VERSION = 4
export const LOOK = ['palette', 'type', 'layout', 'spacing'], LITERAL = ['copy', 'assets', 'code']
export const NEAR = 0.45, CLOSE = 0.7

// ---------- fingerprint

/** Renders an http(s) or file URL at 1440 and returns its fingerprint. offline: no network, for private refs. */
export async function print(browser, url, { offline = false, width = 1440, root } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' })
  try {
    const page = await ctx.newPage(), bodies = new Map(), css = []
    if (offline) await page.route(/^https?:/, r => r.abort())
    page.on('response', r => { const t = r.request().resourceType(); if (t === 'image') for (let q = r.request(); q; q = q.redirectedFrom()) bodies.set(q.url(), r); else if (t === 'stylesheet') css.push(r.text().catch(() => '')) })
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    if (res && res.status() >= 400) throw new Error(`${url} answered ${res.status()}`)
    await settle(page, { quiet: 500, limit: offline ? 3000 : 8000 })
    if (!offline) { await warm(page, { dwell: 120, max: 30 }); await settle(page, { quiet: 300, limit: 2500 }) }
    await page.evaluate(() => { for (const a of document.getAnimations()) try { a.finish() } catch {} })
    if (root) await page.evaluate(s => document.querySelector(s).setAttribute('data-ref-root', ''), root)
    const raw = await page.evaluate(COLLECT)
    const pictures = await readPictures(ctx, raw.pictures, bodies)
    for (const p of pictures) if (!p.mark) for (const [hex, share] of p.flat) raw.colours.push({ hex, role: 'drawing', weight: Math.min(p.w, raw.size.w) * p.h * share * 0.4 })
    const text = (await Promise.all(css)).join('\n') + raw.css
    const names = new Set([...raw.classes, ...(text.match(/--[a-zA-Z][\w-]+(?=\s*:)/g) || [])].filter(distinctiveName))
    const easings = new Set((text.match(/cubic-bezier\([^)]*\)|linear\([^)]{20,}\)/g) || []).map(normValue).filter(e => !COMMON_EASE.has(e)))
    // A picture that did not load was not compared. Whoever reads the verdict has to know.
    const unread = [...new Set([...pictures.filter(p => p.unread).map(p => p.unread), ...(await Promise.all(raw.broken.map(async u => await bytes(u, bodies).catch(() => null) ? null : u))).filter(Boolean)])]
    const { classes, css: _, broken, ...rest } = raw
    return { v: VERSION, url, ...rest, unread, pictures: pictures.map(({ flat, unread, ...p }) => p), names: [...names].slice(0, 4000), easings: [...easings] }
  } finally { await ctx.close() }
}
const sha = s => createHash('sha1').update(s).digest('hex').slice(0, 14)
const COMMON_EASE = new Set(['.4,0,.2,1', '.4,0,1,1', '0,0,.2,1', '.25,.1,.25,1', '.42,0,.58,1', '.42,0,1,1', '0,0,.58,1', '.16,1,.3,1', '.22,1,.36,1', '.19,1,.22,1', '.215,.61,.355,1', '.165,.84,.44,1', '.23,1,.32,1', '.65,0,.35,1', '.645,.045,.355,1', '.77,0,.175,1', '.87,0,.13,1', '.76,0,.24,1', '.33,1,.68,1', '.25,1,.5,1', '.5,1,.89,1', '.34,1.56,.64,1', '.2,0,0,1', '0,0,0,1', '.25,.46,.45,.94', '.455,.03,.515,.955', '1,0,0,1', '0,0,1,1', '.5,0,.75,0', '.32,0,.67,0', '.4,0,.6,1', '.2,0,.38,.9', '.6,0,.2,1', '.55,.085,.68,.53', '.55,.055,.675,.19', '.895,.03,.685,.22', '.755,.05,.855,.06', '.86,0,.07,1', '.95,.05,.795,.035', '.6,.04,.98,.335', '.075,.82,.165,1', '.785,.135,.15,.86', '.6,-.28,.735,.045', '.175,.885,.32,1.275', '.68,-.55,.265,1.55', '.32,.72,0,1', '.65,.05,.36,1', '.2,.8,.2,1', '.8,0,1,1', '.215,.61,.355,1', '.12,0,.39,0', '.61,1,.88,1', '.11,0,.5,0', '.64,0,.78,0', '.83,0,.17,1', '.7,0,.84,0', '0,.55,.45,1', '.85,0,.15,1', '.36,0,.66,-.56', '.68,-.6,.32,1.6', '.47,0,.745,.715', '.39,.575,.565,1', '.445,.05,.55,.95'].map(x => `cubic-bezier(${x})`))

/** Every picture on the page, inline or loaded: its outlines if it is drawn, where its edges fall, and its flat colours. */
async function readPictures(ctx, list, bodies) {
  const out = [], queue = [], seen = new Map(); let shapes = 0
  for (const im of list) {
    const { src, svg, d, video, ...p } = im, data = src ? await bytes(src, bodies).catch(() => null) : null, text = svg || (data && /^\s*(<\?xml|<!--|<!doctype|<svg)/i.test(data.subarray(0, 200).toString()) ? data.toString() : null)
    const same = `${data ? sha(data) : d ? d.join() : src} ${p.mark}`, first = seen.get(same); if (first) { if (p.w * p.h > first.w * first.h) Object.assign(first, { w: p.w, h: p.h }); continue }
    seen.set(same, p); p.key = /^https?:/.test(src) ? sha(src.split(/[?#]/)[0]) : null; p.file = data ? sha(data) : null
    // Lines in a hand-drawn illustration can run to thousands; the ones that say most are enough.
    p.shapes = (d ? d.map(shape) : text ? shapesIn(text) : []).filter(Boolean).sort((a, b) => b.weight - a.weight).filter((s, i, all) => !all.slice(Math.max(0, i - 40), i).some(o => sameShape(s, o))).slice(0, Math.max(0, Math.min(300, 1200 - shapes))); shapes += p.shapes.length
    if (!d && text) p.lib = p.lib || library(text)
    if (src && !video) p.unread = src // until something can be made of it, below
    out.push(p)
    const raster = !text && data && await sharp(data, { limitInputPixels: 1e8 }).resize(384, 384, { fit: 'inside', withoutEnlargement: true }).png().toBuffer().catch(() => data)
    if (text && text.length < 6e5) queue.push([p, `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`]); else if (raster && raster.length < 2e6) queue.push([p, `data:image/png;base64,${raster.toString('base64')}`])
  }
  const lab = await ctx.newPage()
  try { for (let i = 0; i < queue.length; i += 12) { const part = queue.slice(i, i + 12), read = await lab.evaluate(READ_PICTURES, part.map(([p, src]) => ({ src, w: p.w, h: p.h }))); part.forEach(([p], k) => Object.assign(p, read[k])) } } finally { await lab.close() }
  // One ink and hardly any height: a logo, whatever the box around it says.
  for (const p of out) if (p.edges || p.flat || p.shapes.length) delete p.unread
  return out.map(p => ({ flat: [], ...p, edges: p.edges && !plainEdges(p.edges) ? p.edges : null, mark: p.mark || (p.h <= 100 && p.flat?.length > 0 && p.flat.length <= 2) }))
}
async function bytes(src, bodies) {
  if (src.startsWith('data:')) { const i = src.indexOf(','); return /;base64/.test(src.slice(0, i)) ? Buffer.from(src.slice(i + 1), 'base64') : Buffer.from(decodeURIComponent(src.slice(i + 1))) }
  if (src.startsWith('file:')) { const f = fileURLToPath(src.split(/[?#]/)[0]); return existsSync(f) ? readFileSync(f) : null }
  return await bodies.get(src)?.body() || null
}
/** Drawn like the public icon sets: a standard grid and short numbers. Two sites sharing those have a library in common, not a designer. */
const library = text => /viewBox=["']0 (-960|0) (\d+) (15|16|20|24|32|48|256|512|640|960|1024)["']/.test(text) && !/\d\.\d{4}/.test(text)

/* Runs in the page. Reads the section marked data-ref-root if there is one, otherwise the body. */
const COLLECT = () => {
  const root = document.querySelector('[data-ref-root]') || document.body, R = root.getBoundingClientRect(), W = Math.max(1, R.width)
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), memo = new Map()
  const rgba = c => { if (!memo.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; memo.set(c, [d[0], d[1], d[2], d[3] / 255]) } return memo.get(c) }
  const hex = c => '#' + c.slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')
  const kids = e => { const list = e.shadowRoot ? [...e.shadowRoot.children] : e.localName === 'slot' && e.assignedElements().length ? e.assignedElements() : [...e.children]; return list.flatMap(k => /^(script|style|template|noscript|link|meta|title)$/.test(k.localName) ? [] : getComputedStyle(k).display === 'contents' ? kids(k) : [k]) }
  const px = v => Math.round(parseFloat(v) * 10) / 10 || 0
  const seen = (e, s, r) => s.display !== 'none' && s.visibility === 'visible' && +s.opacity > 0.05 && r.width > 0.5 && r.height > 0.5 && r.bottom + scrollY > 0 && r.right > 0 && r.left < innerWidth
  const ownText = e => { let t = ''; for (const n of e.childNodes) if (n.nodeType === 3) t += n.data; return t.replace(/\s+/g, ' ').trim() }

  const colours = new Map(), addColour = (c, role, weight) => { const v = rgba(c); if (v[3] < 0.5 || weight <= 0) return; const k = hex(v) + role, o = colours.get(k); o ? o.weight += weight : colours.set(k, { hex: hex(v), role, weight }) }
  const type = new Map(), spacing = new Map(), recipes = new Map(), shadows = new Set(), gradients = new Set(), classes = new Set(), pictures = [], text = [], loaded = new Set()
  const space = (role, prop, v) => { const n = px(v); if (n > 1 && n < 400) { const k = `${role} ${prop} ${n}`; spacing.set(k, (spacing.get(k) || 0) + 1) } }
  let count = 0
  /** Icons, badges and logo-row logos: small, or low and narrow. */
  const mark = r => Math.max(r.width, r.height) <= 64 || (Math.min(r.width, r.height) <= 48 && Math.max(r.width, r.height) <= 220)
  const load = (src, r, video) => { if (!src || src === 'none' || /^(#|about:)/.test(src) || r.width < 12 || r.height < 12) return; const u = new URL(src, document.baseURI).href, m = mark(r), k = u + m; if (loaded.has(k) || pictures.length >= 160) return; loaded.add(k); pictures.push({ src: u, w: Math.round(r.width), h: Math.round(r.height), mark: m, ...(video && { video }) }) }
  const loadFrom = (s, r) => { for (const v of [s.backgroundImage, s.maskImage, s.webkitMaskImage, s.content]) for (const m of (v || '').matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g)) load(m[1].replace(/\\(["\\])/g, '$1'), r) }
  const target = u => { const id = /^#(.+)/.exec(u.getAttribute('href') || u.getAttribute('xlink:href') || '')?.[1]; return id && u.getRootNode().getElementById?.(id) || (id && document.getElementById(id)) }
  const parts = (e, depth = 0) => [...e.querySelectorAll('*')].flatMap(k => { if (k.closest('defs,clipPath,mask,symbol') && !depth) return []; if (k.localName !== 'use') return [k]; const t = depth < 4 && target(k); return t ? [t, ...parts(t, depth + 1)] : [] })
  const outline = p => { const l = p.localName, d = l === 'path' ? p.getAttribute('d') : l === 'polygon' || l === 'polyline' ? `M${p.getAttribute('points')}${l === 'polygon' ? 'Z' : ''}` : null; return d && d.length > 8 ? d : null }
  /** A drawing as a file of its own: <use> written out, styles from the page turned into attributes. */
  const standalone = (e, r) => {
    const paint = (from, to, depth) => {
      if (from.localName === 'use') { const t = depth < 4 && target(from), g = document.createElementNS('http://www.w3.org/2000/svg', 'g'); if (t) { let c = t.cloneNode(true); paint(t, c, depth + 1); if (t.localName === 'symbol') { const v = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); if (t.getAttribute('viewBox')) v.setAttribute('viewBox', t.getAttribute('viewBox')); v.append(...c.childNodes); c = v } for (const a of ['width', 'height']) if (from.getAttribute(a)) c.setAttribute(a, from.getAttribute(a)); g.append(c) } g.setAttribute('transform', `${from.getAttribute('transform') || ''} translate(${parseFloat(from.getAttribute('x')) || 0} ${parseFloat(from.getAttribute('y')) || 0})`); to.replaceWith(g); return }
      const s = getComputedStyle(from), a = [...from.children], b = [...to.children]
      for (const [n, v] of [['fill', s.fill], ['stroke', s.stroke], ['stop-color', s.stopColor]]) if (v && v !== 'none' && !v.startsWith('url')) { const c = rgba(v); to.setAttribute(n, c[3] ? hex(c) : 'none') } else if (v === 'none') to.setAttribute(n, 'none')
      to.removeAttribute('class'); to.setAttribute('style', `stroke-width:${s.strokeWidth};opacity:${s.opacity};fill-opacity:${s.fillOpacity};${s.display === 'none' && !depth ? 'display:none;' : ''}${s.transform !== 'none' ? `transform:${s.transform};transform-origin:${s.transformOrigin};transform-box:${s.transformBox}` : ''}`)
      a.forEach((k, i) => paint(k, b[i], depth))
    }
    const c = e.cloneNode(true); paint(e, c, 0); c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); c.setAttribute('width', r.width); c.setAttribute('height', r.height); c.setAttribute('style', ''); return new XMLSerializer().serializeToString(c)
  }
  const visit = (e, inText) => {
    if (count > 9000) return; const s = getComputedStyle(e), r = e.getBoundingClientRect()
    if (s.display === 'none') return
    if (e.getAttribute('class')) for (const c of e.getAttribute('class').split(/\s+/)) if (c) classes.add(c)
    const ok = seen(e, s, r); if (ok) count++
    const list = kids(e), bg = rgba(s.backgroundColor)
    if (ok) {
      const area = Math.min(r.width, W) * r.height
      if (bg[3] > 0.5) addColour(s.backgroundColor, 'surface', area - list.reduce((n, k) => { const q = k.getBoundingClientRect(); return n + (rgba(getComputedStyle(k).backgroundColor)[3] > 0.5 ? Math.min(q.width * q.height, area) : 0) }, 0))
      if (s.backgroundImage.includes('gradient(')) { const g = s.backgroundImage.replace(/url\([^)]*\)/g, ''); gradients.add(g); const cs = g.match(/(?:rgba?|oklch|oklab|lab|lch|color|hsla?)\([^()]*\)/g) || []; for (const c of cs) addColour(c, 'surface', area / cs.length) }
      loadFrom(s, r); for (const p of ['::before', '::after']) { const q = getComputedStyle(e, p); if (q.content !== 'none' && q.content !== 'normal') loadFrom(q, r) }
      if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') addColour(s.borderTopColor, 'line', (r.width + r.height) * parseFloat(s.borderTopWidth))
      if (s.boxShadow !== 'none') shadows.add(s.boxShadow)
      const t = ownText(e), isMedia = /^(img|svg|video|canvas|picture|iframe)$/.test(e.localName)
      if (/^(img|video|object)$/.test(e.localName)) load(e.currentSrc && e.localName === 'img' ? e.currentSrc : e.poster || e.data || e.src, r, e.localName === 'video' && !e.poster)
      if (e.localName === 'svg' && r.width >= 12 && r.height >= 12 && pictures.length < 160) {
        const all = parts(e), d = all.map(outline).filter(Boolean), small = mark(r), big = !small && all.length < 3000 && standalone(e, r), nums = d.join(' '), box = (e.getAttribute('viewBox') || (e.querySelector('use') && target(e.querySelector('use'))?.getAttribute('viewBox')) || '').split(/[\s,]+/)
        if (d.length || !small) pictures.push({ d: d.slice(0, 1500), w: Math.round(r.width), h: Math.round(r.height), mark: small, lib: /^(15|16|20|24|32|48|256|512|640|960|1024)$/.test(box[3]) && !/\d\.\d{4}/.test(nums), ...(big && big.length < 6e5 && { svg: big }) })
        if (small) for (const p of all.slice(0, 20)) { const f = getComputedStyle(p).fill; if (/^(path|rect|circle|polygon|ellipse)$/.test(p.localName) && f !== 'none' && !f.startsWith('url')) { const b = p.getBoundingClientRect(); addColour(f, 'drawing', Math.min(b.width * b.height, r.width * r.height) * 0.4) } }
      }
      const size = parseFloat(s.fontSize), role = /^(section|header|footer|main|nav)$/.test(e.localName) || (r.width > 0.9 * W && r.height > 160) ? 'section' : /^(a|button)$/.test(e.localName) ? 'action' : t ? 'text' : /^(li|article)$/.test(e.localName) ? 'item' : 'box'
      if (t && !isMedia) {
        const ls = s.letterSpacing === 'normal' ? 0 : Math.round(parseFloat(s.letterSpacing) / size * 1000) / 1000, lh = s.lineHeight === 'normal' ? 0 : Math.round(parseFloat(s.lineHeight) / size * 100) / 100
        const k = [s.fontFamily.split(',')[0].replace(/["']/g, '').trim().toLowerCase(), Math.round(size * 10) / 10, s.fontWeight, ls, lh].join('|')
        type.set(k, (type.get(k) || 0) + t.length); addColour(s.color, 'text', t.length * size * size * 0.18)
      }
      if (!isMedia && e !== root) {
        space(role, 'pad-y', s.paddingTop); space(role, 'pad-y', s.paddingBottom); space(role, 'pad-x', s.paddingLeft); space(role, 'pad-x', s.paddingRight)
        if (!/auto/.test(s.marginTop)) { space(role, 'margin', s.marginTop); space(role, 'margin', s.marginBottom) }
        if (/flex|grid/.test(s.display)) { space(role, 'gap', s.rowGap); if (s.columnGap !== s.rowGap) space(role, 'gap', s.columnGap) }
        // The geometry of a box, without its colours: what survives when code is pasted and repainted.
        const rec = [], add = (n, v, dull) => { if (v && !dull.includes(v)) rec.push(`${n}:${v}`) }
        if (t) { add('size', s.fontSize, ['16px']); add('weight', s.fontWeight, ['400']); add('track', s.letterSpacing, ['normal']); add('lead', s.lineHeight, ['normal', '24px']) }
        add('pad', s.padding, ['0px']); add('radius', s.borderRadius, ['0px']); add('shadow', s.boxShadow.replace(/(rgba?|oklch|oklab|color|lab)\([^()]*\)/g, '').trim(), ['none']); add('border', s.borderTopWidth, ['0px'])
        if (/flex|grid/.test(s.display)) { add('gap', s.gap, ['normal']); add('dir', s.flexDirection, ['row']) }
        if (s.transform !== 'none') add('move', s.transform, []); if (s.clipPath !== 'none') add('clip', s.clipPath, []); if (s.maxWidth !== 'none' && /px/.test(s.maxWidth)) add('max', s.maxWidth, [])
        if (rec.length >= 5) recipes.set(rec.join(' '), (recipes.get(rec.join(' ')) || 0) + 1)
      }
      if (t && !inText && !isMedia) { const full = (e.innerText || t).replace(/\s+/g, ' ').trim(); if (full.length < 3000) { text.push(full); inText = true } }
    }
    if (e.localName !== 'svg') for (const k of list) visit(k, inText)
  }
  visit(root, false)

  // ---------- layout: sections, each reduced to leaves with a kind and a place, plus the nesting read in order
  const box = e => e.getBoundingClientRect(), shown = e => { const s = getComputedStyle(e); return seen(e, s, box(e)) }
  const bodySize = [...type].sort((a, b) => b[1] - a[1])[0]?.[0].split('|')[1] || 16
  const split = (e, depth = 0) => {
    const r = box(e), ks = kids(e).filter(k => shown(k) && box(k).height > 40 && getComputedStyle(k).position !== 'fixed'); if (depth > 14) return [e]
    if (ks.length === 1 && box(ks[0]).height >= 0.8 * r.height) return split(ks[0], depth + 1)
    if (r.height < 1200) return [e]
    const wide = ks.filter(k => box(k).width >= 0.6 * r.width && box(k).height >= 100), most = Math.max(0, ...wide.map(k => box(k).height)) >= 0.8 * r.height
    return most || (wide.length >= 2 && wide.reduce((n, k) => n + box(k).height, 0) >= 0.6 * r.height) ? wide.flatMap(k => split(k, depth + 1)) : [e]
  }
  /** A plain coloured box with nothing in it holds the place of a picture, unless it lies behind words or cannot be told from its ground. */
  const plate = (e, s, r) => {
    if (r.width < 60 || r.height < 60 || !(rgba(s.backgroundColor)[3] > 0.5 || s.backgroundImage.includes('gradient('))) return false
    let up = e.parentElement; while (up && rgba(getComputedStyle(up).backgroundColor)[3] < 0.5) up = up.parentElement
    if (!s.backgroundImage.includes('gradient(') && up && getComputedStyle(up).backgroundColor === s.backgroundColor) return false
    const p = e.parentElement, q = box(p); return !(/absolute|fixed/.test(s.position) && r.width * r.height > 0.8 * q.width * q.height && (p.innerText || '').trim())
  }
  const reduce = sec => {
    const S = box(sec), leaves = [], seq = []
    const leaf = (k, e) => { const r = box(e); leaves.push([k, ...[(r.left - S.left) / S.width, (r.top - S.top) / S.width, r.width / S.width, r.height / S.width].map(v => Math.round(v * 1000) / 1000)]); seq.push(k) }
    const go = (e, depth) => {
      if (leaves.length > 160 || !shown(e)) return; const s = getComputedStyle(e), r = box(e), t = ownText(e), boxed = rgba(s.backgroundColor)[3] > 0.1 || parseFloat(s.borderTopWidth) > 0 || s.boxShadow !== 'none'
      if (/^(img|svg|video|canvas|iframe|picture)$/.test(e.localName) || (/url\(/.test(s.backgroundImage) && !t && r.width > 60)) return r.width < 6 ? null : leaf(Math.max(r.width, r.height) <= 64 ? 'I' : 'M', e)
      if (/^(a|button)$/.test(e.localName) && r.height < 80 && r.width < 420 && (boxed || e.localName === 'button')) return leaf('A', e)
      if (t) return leaf(parseFloat(s.fontSize) >= Math.max(26, bodySize * 1.45) ? 'H' : (e.innerText || t).length > 60 ? 'T' : 'L', e)
      const ks = kids(e).filter(shown); if (!ks.length) return plate(e, s, r) ? leaf('M', e) : null
      if (boxed && r.width < 0.95 * S.width && r.height > 40) leaves.push(['S', ...[(r.left - S.left) / S.width, (r.top - S.top) / S.width, r.width / S.width, r.height / S.width].map(v => Math.round(v * 1000) / 1000)])
      if (ks.length === 1 || depth > 16) return ks.forEach(k => go(k, depth + 1))
      const a = box(ks[0]), b = box(ks[1]), row = b.left >= a.right - 4 && b.top < a.bottom
      seq.push(`${row ? 'row' : 'col'}${Math.min(ks.length, 9)}`); ks.forEach(k => go(k, depth + 1)); seq.push('/')
    }
    go(sec, 0); return { x: Math.round(S.left), y: Math.round(S.top + scrollY), w: Math.round(S.width), h: Math.round(S.height), leaves, seq: seq.slice(0, 260) }
  }
  const css = [...document.querySelectorAll('style')].map(s => { try { return s.sheet ? [...s.sheet.cssRules].map(r => r.cssText).join('\n') : '' } catch { return s.textContent } }).join('\n').slice(0, 3e6)
  return {
    size: { w: Math.round(R.width), h: Math.round(R.height) }, colours: [...colours.values()], type: [...type].map(([k, chars]) => { const [family, size, weight, ls, lh] = k.split('|'); return { family, size: +size, weight: +weight, ls: +ls, lh: +lh, chars } }),
    spacing: Object.fromEntries(spacing), recipes: Object.fromEntries([...recipes].sort((a, b) => b[1] - a[1]).slice(0, 500)), shadows: [...shadows], gradients: [...gradients].slice(0, 200), text,
    sections: split(root).map(reduce).filter(s => s.leaves.length > 0), classes: [...classes], pictures, css,
    broken: [...root.querySelectorAll('img')].filter(i => i.complete && !i.naturalWidth && (i.currentSrc || i.getAttribute('src')) && getComputedStyle(i).display !== 'none').map(i => i.currentSrc || i.src),
  }
}

// ---------- comparison

const sat = (n, steps) => steps[Math.min(n, steps.length - 1)]
const hexLab = h => { const [r, g, b] = [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s] }
const labDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** Colours that ship with frameworks: sharing one says nothing. */
const STOCK = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#0000ee', '#2563eb', '#3b82f6', '#1d4ed8', '#4f46e5', '#6366f1', '#7c3aed', '#8b5cf6', '#ef4444', '#dc2626', '#f97316', '#f59e0b', '#eab308', '#22c55e', '#16a34a', '#10b981', '#059669', '#14b8a6', '#06b6d4', '#0ea5e9', '#ec4899', '#f43f5e', '#0d6efd', '#198754', '#dc3545', '#ffc107', '#0f172a', '#1e293b', '#111827', '#1f2937', '#334155', '#374151'].map(hexLab)

/** The colours that give a page its character: greys, white and near-black left out (a tinted ground stays), close neighbours merged. */
export function character(p) {
  const total = p.size.w * Math.max(400, p.size.h), out = []
  for (const c of [...p.colours].sort((a, b) => b.weight - a.weight)) {
    const lab = hexLab(c.hex), chroma = Math.hypot(lab[1], lab[2]), ground = c.role === 'surface' && chroma >= 0.011 && c.weight / total > 0.15
    if (chroma < 0.03 && !ground) continue // a tinted ground counts only when it fills the page
    const w = Math.sqrt(c.weight / total) * (0.25 + Math.min(chroma, 0.25) * 5), near = out.find(o => labDist(o.lab, lab) < 0.025)
    if (near) near.w += w * 0.5; else out.push({ hex: c.hex, role: c.role, lab, w, stock: STOCK.some(s => labDist(s, lab) < 0.012) })
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 9)
}
function palette(a, b) {
  const A = character(a), B = character(b), m = d => Math.max(0, Math.min(1, (0.045 - d) / 0.03)), pairs = [], used = new Set()
  if (!A.length || !B.length) return { score: 0, why: A.length ? 'the source has no distinctive colour' : 'no distinctive colour in the design' }
  for (const x of A) { let best; for (const y of B) if (!used.has(y)) { const d = labDist(x.lab, y.lab); if (!best || d < best.d) best = { x, y, d } } if (best && m(best.d) > 0) { used.add(best.y); pairs.push(best) } }
  const share = (list, k) => pairs.reduce((s, p) => s + p[k].w * m(p.d), 0) / list.reduce((s, c) => s + c.w, 0), proof = pairs.reduce((s, p) => s + m(p.d) * (p.x.stock ? 0.15 : 1), 0)
  const score = Math.max(share(A, 'x'), share(B, 'y')) * Math.min(1, 0.15 + 0.28 * proof)
  pairs.sort((p, q) => q.x.w - p.x.w); const loud = [...pairs].sort((p, q) => Math.hypot(...q.y.lab.slice(1)) - Math.hypot(...p.y.lab.slice(1)))[0]
  return { score, loudest: loud?.y.hex, why: `${pairs.length} of its ${A.length} distinctive colours match${pairs.length ? `: ${pairs.slice(0, 4).map(p => p.x.hex === p.y.hex ? p.x.hex : `${p.x.hex} ~ ${p.y.hex}`).join(', ')}` : ''}` }
}

const PX = new Set([10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 30, 32, 36, 40, 48, 56, 60, 64, 72, 80, 96]), LEAD = new Set([0, 1, 1.1, 1.2, 1.25, 1.3, 1.33, 1.35, 1.4, 1.43, 1.45, 1.5, 1.55, 1.56, 1.6, 1.65, 1.7, 1.75, 1.8, 2]), TRACK = new Set([0, -0.01, -0.02, -0.025, -0.03, -0.05, 0.025, 0.05, 0.1])
const oddType = t => (PX.has(t.size) ? 0 : 0.3) + (t.ls === 0 ? 0 : TRACK.has(t.ls) ? 0.12 : 0.3) + (t.weight % 100 ? 0.3 : t.weight === 300 || t.weight >= 800 ? 0.1 : 0) + (LEAD.has(t.lh) ? 0 : 0.2)
function typeface(a, b) {
  const chars = p => p.type.reduce((s, t) => s + t.chars, 0) || 1, fams = p => { const n = chars(p), m = new Map(); for (const t of p.type) m.set(t.family, (m.get(t.family) || 0) + t.chars / n); return new Set([...m].filter(([, v]) => v > 0.05).map(([k]) => k)) }
  const fa = fams(a), fb = fams(b), family = [...fa].filter(f => fb.has(f) && !COMMON_FONTS.has(f)), hits = []
  const list = p => { const n = chars(p); return p.type.filter(t => t.chars / n > 0.002).map(t => ({ ...t, odd: oddType(t), w: Math.sqrt(t.chars / n) + Math.min(0.5, t.size / 120) })) }
  const A = list(a), B = list(b), same = (x, y) => Math.abs(x.size - y.size) <= 0.015 * y.size && Math.abs(x.weight - y.weight) <= 20 && Math.abs(x.ls - y.ls) <= 0.0025 && Math.abs(x.lh - y.lh) <= 0.025
  const cover = (P, Q, keep) => { let got = 0, all = 0; for (const x of P) { const w = x.w * (0.04 + x.odd); all += w; if (Q.some(y => same(x, y))) { got += w; if (keep && x.odd >= 0.2) hits.push(x) } } return all ? got / all : 0 }
  const recipe = Math.max(cover(A, B, true), cover(B, A)) * proof(hits.reduce((s, x) => s + x.odd, 0))
  const feel = scaleLikeness(a, b)
  const show = t => `${t.size}px/${t.weight}${t.ls ? ` ${t.ls}em` : ''}`
  return { score: Math.min(1, Math.max(0.95 * recipe, (family.length ? 0.5 : 0) + 0.5 * recipe, feel.score)), family, why: [family.length ? `same typeface (${family.slice(0, 2).join(', ')})` : '', hits.length ? `${hits.length} unusual text style${hits.length > 1 ? 's' : ''} identical: ${hits.sort((x, y) => y.w - x.w).slice(0, 3).map(show).join(', ')}` : '', feel.score > 0.3 ? `same feel at ${feel.tiers.join(' and ')} size: ratio to body, weight, tracking and leading all agree` : ''].filter(Boolean).join('; ') || 'no unusual text style in common' }
}

/** One strange size can be chance, three are a hand. Counted by how strange they are: 76px at -0.04em says more than 17px. */
const proof = odd => { const at = [0, 0.35, 0.6, 0.8, 0.95, 1], i = Math.min(4, Math.floor(odd / 0.4)); return odd >= 2 ? 1 : at[i] + (at[i + 1] - at[i]) * (odd / 0.4 - i) }

/** The same scale rebuilt with rounder numbers. Judged by relation to body size, and only as far as those relations are unusual. */
function scaleLikeness(a, b) {
  const tiers = p => { const total = p.type.reduce((s, t) => s + t.chars, 0), body = [...p.type].sort((x, y) => y.chars - x.chars)[0], big = p.type.filter(t => t.chars > 9 && t.size >= 1.15 * body?.size).sort((x, y) => y.size - x.size), small = p.type.filter(t => t.size <= 0.92 * body?.size && t.chars / total > 0.02).sort((x, y) => y.chars - x.chars)[0]; return { base: body?.size, display: big[0], heading: big.slice(1).sort((x, y) => y.chars - x.chars)[0], body, small } }
  const A = tiers(a), B = tiers(b), got = []; let sum = 0; if (!A.body || !B.body) return { score: 0, tiers: [] }
  for (const [k, w, usual] of [['display', 3, 3], ['heading', 2, 1.4], ['body', 1, 1], ['small', 1, 0.87]]) {
    const x = A[k], y = B[k]; if (!x || !y) continue
    const r = [x.size / A.base, y.size / B.base], leads = [x.lh || 1.2, y.lh || 1.2]
    if (Math.abs(Math.log(r[0] / r[1])) > 0.07 || Math.abs(x.weight - y.weight) > 60 || Math.abs(x.ls - y.ls) > 0.007 || Math.abs(leads[0] - leads[1]) > 0.07) continue
    const odd = Math.min(1, Math.abs(Math.log(r[1] / usual)) * 0.8 + (k === 'body' || k === 'small' ? Math.abs(y.weight - 400) : Math.min(Math.abs(y.weight - 700), Math.abs(y.weight - 600))) / 400 + Math.abs(y.ls + (k === 'display' ? 0.02 : 0)) / 0.05)
    got.push(k); sum += w * (0.3 + 0.7 * odd)
  }
  return { score: 0.75 * sum / 7, tiers: got }
}

const lcs = (a, b) => { const p = new Uint16Array(b.length + 1); for (const x of a) { let d = 0; for (let j = 1; j <= b.length; j++) { const t = p[j]; p[j] = x === b[j - 1] ? d + 1 : Math.max(p[j], p[j - 1]); d = t } } return p[b.length] }
/** Reads both sections in order and lines their boxes up, comparing kind, horizontal place and width. Height is left out on purpose: a heading that wraps once more pushes everything down without changing the composition. */
function sectionLikeness(a, b) {
  const wt = l => Math.sqrt(l[3] * l[4]) + 0.03, n = b.leaves.length, kind = k => k === 'T' ? 'L' : k
  let prev = new Float64Array(n + 1), all = 0; for (const l of a.leaves) all += wt(l); for (const l of b.leaves) all += wt(l)
  for (const x of a.leaves) {
    const row = new Float64Array(n + 1)
    for (let j = 1; j <= n; j++) {
      const y = b.leaves[j - 1]; let m = 0
      if (kind(x[0]) === kind(y[0])) {
        const text = /[HTL]/.test(x[0]), left = Math.abs(x[1] - y[1]), mid = Math.abs(x[1] + x[3] / 2 - y[1] - y[3] / 2), off = text ? Math.min(left, mid) : (left + mid) / 2, wide = Math.min(x[3], y[3]) / Math.max(x[3], y[3], 0.001)
        m = Math.max(0, 1 - off / 0.06) * (text ? 0.4 + 0.6 * wide : wide) * (/[MS]/.test(x[0]) ? Math.sqrt(Math.min(x[4], y[4]) / Math.max(x[4], y[4], 0.001)) : 1) * (wt(x) + wt(y))
      }
      row[j] = Math.max(prev[j], row[j - 1], prev[j - 1] + m)
    }
    prev = row
  }
  const place = prev[n] / all, order = 2 * lcs(a.seq, b.seq) / (a.seq.length + b.seq.length)
  return { score: 0.65 * place + 0.35 * order, place, order }
}
/** How much a section can tell us: a heading, a line and two buttons is everyone's hero. */
const detail = s => Math.max(0, Math.min(1, (new Set(s.seq).size - 3) / 6)) * Math.max(0, Math.min(1, (s.leaves.length - 10) / 14))
/** Is every box of this row found again in that one, in the same order and in the same column? */
function repeats(row, before) {
  const near = (x, y) => (x[0] === y[0] || /[TL]/.test(x[0]) && /[TL]/.test(y[0])) && Math.min(Math.abs(x[1] - y[1]), Math.abs(x[1] + x[3] - y[1] - y[3]), Math.abs(x[1] + x[3] / 2 - y[1] - y[3] / 2)) < 0.02
  const [few, many] = row.leaves.length <= before.leaves.length ? [row.leaves, before.leaves] : [before.leaves, row.leaves]; let prev = new Uint16Array(many.length + 1)
  for (const x of few) { const next = new Uint16Array(many.length + 1); many.forEach((y, j) => { next[j + 1] = Math.max(next[j], prev[j + 1], prev[j] + (near(x, y) ? 1 : 0)) }); prev = next }
  return prev[many.length] >= 0.75 * few.length
}
/** The rows of a list are each too plain to judge, but four of a kind are a design. Neighbours that repeat are read as one section. */
function joined(p) {
  const out = []
  for (const s of p.sections) {
    const last = out.at(-1)
    if (last && Math.abs(s.w - last.w) <= 0.02 * s.w && Math.abs(s.x - last.x) <= 0.02 * s.w && detail(s) < 0.5 && detail(last.row) < 0.5 && repeats(s, last.row)) { const down = (s.y - last.y) / last.w; last.leaves = [...last.leaves, ...s.leaves.map(l => [l[0], l[1], l[2] + down, l[3], l[4]])].slice(0, 200); last.seq = [...last.seq, ...s.seq].slice(0, 320); last.h = s.y + s.h - last.y; last.rows++; last.row = s } else out.push({ ...s, row: s, rows: 1 })
  }
  return out
}
function layout(a, b) {
  const rich = p => joined(p).map((s, n) => ({ ...s, n: n + 1, know: detail(s) })).filter(s => s.know > 0.05); let A = rich(a), B = rich(b), flip = false
  if (!A.length || !B.length) return { score: 0, why: 'sections too simple to compare: any page could share them' }
  if (A.length > B.length) { [A, B] = [B, A]; flip = true }
  const best = A.map(x => { const m = B.map(y => ({ y, ...sectionLikeness(x, y), know: Math.min(x.know, y.know) })).sort((p, q) => q.score * q.know - p.score * p.know)[0]; return { x, ...m } })
  const weight = best.reduce((s, m) => s + m.know, 0), score = best.reduce((s, m) => s + stretch(m.score) * m.know, 0) / weight * Math.min(1, Math.max(...best.map(m => m.know)) / 0.5), top = [...best].sort((p, q) => q.score * q.know - p.score * p.know)[0]
  return { score, raw: best.map(m => +m.score.toFixed(2)), why: `closest: design section ${flip ? top.y.n : top.x.n} and source section ${flip ? top.x.n : top.y.n}, ${Math.round(top.place * 100)}% of boxes line up, ${Math.round(top.order * 100)}% of the order` }
}
/** Unrelated sections still share about 0.3 to 0.45 by chance; map that to zero. */
const stretch = x => Math.max(0, Math.min(1, (x - 0.42) / 0.4))

const plainPx = n => n % 4 === 0 || [1, 2, 3, 5, 6, 10, 14, 15, 18, 22, 25, 26, 30, 50, 70, 90, 100, 150].includes(n)
function space(a, b) {
  const A = Object.entries(a.spacing), B = Object.entries(b.spacing); if (!A.length || !B.length) return { score: 0, why: 'nothing to compare' }
  const w = ([k, n]) => (plainPx(+k.split(' ')[2]) ? 0.12 : 1) * Math.sqrt(n), cover = (P, Q) => P.reduce((s, e) => s + (Q[e[0]] ? w(e) : 0), 0) / P.reduce((s, e) => s + w(e), 0)
  const odd = A.filter(([k]) => b.spacing[k] && !plainPx(+k.split(' ')[2])), both = Math.min(cover(A, b.spacing), cover(B, a.spacing)), shared = A.filter(([k]) => b.spacing[k]).length
  const score = Math.max(Math.max(cover(A, b.spacing), cover(B, a.spacing)) * sat(odd.length, [0, 0.2, 0.35, 0.5, 0.6, 0.7, 0.8, 0.9, 1]), both > 0.8 ? 0.65 * both * Math.min(1, shared / 25) : 0)
  return { score, why: odd.length ? `${odd.length} unusual measurement${odd.length > 1 ? 's' : ''} in common: ${[...new Set(odd.sort((x, y) => y[1] - x[1]).map(([k]) => k.replace(/ (?=[\d.]+$)/, ' ') + 'px'))].slice(0, 4).join(', ')}` : 'only ordinary steps in common' }
}

const STOCK_COPY = /all rights reserved|privacy policy|terms (of|and) (service|use|conditions)|cookie|skip to (main )?content|sign (up|in)|log ?in|get started|learn more|contact (us|sales)|subscribe to our|enter your email|follow us|back to top|find out more/
function copy(a, b) {
  const k = 5, grams = p => { const m = new Set(); for (const t of p.text) { const w = words(t); for (let i = 0; i + k <= w.length; i++) m.add(w.slice(i, i + k).join(' ')) } return m }
  const B = grams(b), whole = new Set(b.text.map(t => words(t).join(' ')).filter(t => t.split(' ').length >= 4)), hits = []
  let shared = 0; for (const t of new Set(a.text)) {
    const w = words(t); if (w.length < 4) continue; const j = w.join(' ')
    if (whole.has(j) && !(STOCK_COPY.test(j) && w.length < 12)) { shared += w.length; hits.push(t); continue }
    const mark = new Uint8Array(w.length); for (let i = 0; i + k <= w.length; i++) { const g = w.slice(i, i + k).join(' '); if (B.has(g) && !STOCK_COPY.test(g)) mark.fill(1, i, i + k) }
    const n = mark.reduce((s, x) => s + x, 0); if (n) { shared += n; hits.push(w.filter((_, i) => mark[i]).join(' ')) }
  }
  return { score: Math.min(1, shared / 18), shared, why: shared ? `${shared} words run the same as the source: "${hits.sort((x, y) => y.length - x.length)[0].slice(0, 70)}"` : 'no phrase in common' }
}

/**
 * Pictures. One recognisable drawing or image is enough to be too close, however it was recoloured, scaled or embedded.
 * Small marks (icons, logos in a row) count as a set: everyone has a chevron and the same three social logos.
 */
export function assets(a, b) {
  const theirs = b.pictures, outlines = theirs.flatMap(y => y.shapes.filter(s => s.weight)), big = [], marks = []
  for (const x of a.pictures) {
    const own = x.shapes.filter(s => s.weight), ink = own.reduce((s, q) => s + q.weight, 0), rough = x.shapes.reduce((s, q) => s + q.n, 0)
    const got = own.filter(s => outlines.some(o => sameShape(s, o))).reduce((s, q) => s + q.weight, 0)
    const twin = theirs.find(y => (x.key && x.key === y.key) || (x.file && x.file === y.file) || (x.edges && y.edges && edgeLikeness(x.edges, y.edges) > ALIKE && Math.abs(Math.log(x.ratio / y.ratio)) < 0.12) || (x.shapes.length > 0 && rough > 4 && x.shapes.length === y.shapes.length && x.shapes.every(s => y.shapes.some(o => sameShape(s, o)))))
    // Two sites with the same customers share their logos, whole or a few letters of them. Small against small counts towards the set only.
    if (x.mark && (twin ? twin.mark : got && theirs.every(y => y.mark || !y.shapes.some(o => o.weight && own.some(s => sameShape(s, o)))))) marks.push({ ...x, part: twin ? 1 : Math.min(1, got / ink) })
    else if (twin || got) big.push({ x, proof: twin && (twin.edges || ink) ? 0.8 : twin ? 0.3 : Math.min(0.8, 0.75 * got) })
  }
  const all = a.pictures.filter(p => p.mark), count = marks.reduce((s, m) => s + m.part * (m.lib ? 0.25 : 1), 0), set = count && steps(count, [0, 0.12, 0.3, 0.5, 0.72, 0.8, 0.9, 1]) * (0.4 + 0.6 * marks.length / all.length)
  const drawn = 1 - big.reduce((s, p) => s * (1 - p.proof), 1), most = big.sort((p, q) => q.proof - p.proof || q.x.w * q.x.h - p.x.w * p.x.h)[0]?.x
  return { score: 1 - (1 - drawn) * (1 - set), why: [big.length && `${big.length} picture${big.length > 1 ? 's' : ''} from the source (${big.length > 1 ? 'the clearest ' : ''}${most.w}x${most.h}px on your page)`, marks.length && `${marks.length} of your ${all.length} icons or small logos${big.length ? '' : ' also in the source'}`].filter(Boolean).join(', ') || 'nothing in common' }
}
const ALIKE = 0.9
const steps = (n, list) => { const i = Math.floor(n), v = k => list[Math.min(k, list.length - 1)]; return v(i) + (v(i + 1) - v(i)) * (n - i) }

const geometry = s => s.replace(/(rgba?|oklch|oklab|color|lab)\([^()]*\)/g, '').replace(/\s+/g, ' ').trim()
const stockShadow = s => { const layers = s.split(/,(?![^(]*\))/).map(geometry).filter(l => !/^0px 0px 0px 0px$/.test(l)); return !layers.length || layers.length === 1 && layers[0].match(/-?[\d.]+(?=px)/g)?.every(n => Number.isInteger(+n)) || layers.every(l => /^0px (1px 2px 0px|1px 3px 0px|1px 2px -1px|4px 6px -1px|2px 4px -[12]px|10px 15px -3px|4px 6px -[24]px|20px 25px -5px|8px 10px -6px|10px 10px -5px|25px 50px -12px|0px 0px \dpx)( inset)?$/.test(l)) }
function code(a, b) {
  const names = a.names.filter(n => new Set(b.names).has(n)), odd = v => !/^(pad|gap|max|border|radius):/.test(v) || (v.match(/[\d.]+(?=px)/g) || []).some(n => !plainPx(+n) && +n < 500)
  const recipes = Object.keys(a.recipes).filter(r => b.recipes[r] && r.split(/ (?=[a-z]+:)/).filter(odd).length >= 3)
  const signs = [...a.shadows.filter(s => b.shadows.includes(s) && !stockShadow(s)), ...a.gradients.filter(g => b.gradients.includes(g) && g.length > 60), ...a.easings.filter(e => b.easings.includes(e))]
  const score = 1 - (1 - sat(names.length, [0, 0.1, 0.25, 0.4, 0.5, 0.65, 0.8, 0.9, 1])) * (1 - sat(recipes.length, [0, 0.2, 0.4, 0.55, 0.7, 0.8, 0.9, 1])) * (1 - sat(signs.length, [0, 0.3, 0.5, 0.7, 0.85, 1]))
  return { score, why: [names.length && `${names.length} of its own names shared (${names.slice(0, 3).join(', ')})`, recipes.length && `${recipes.length} identical element recipe${recipes.length > 1 ? 's' : ''} (${recipes[0].slice(0, 70)})`, signs.length && `${signs.length} identical shadow, gradient or easing`].filter(Boolean).join('; ') || 'nothing distinctive in common' }
}

const MEASURES = { palette, type: typeface, layout, spacing: space, copy, assets, code }
/** What a page scores against itself: the most that anything could ever score against it. Small pages hold little evidence. */
const limits = new WeakMap(), limit = p => { if (!limits.has(p)) limits.set(p, Object.fromEntries(Object.entries(MEASURES).map(([k, f]) => [k, f(p, p).score]))); return limits.get(p) }
const ENOUGH = k => LITERAL.includes(k) ? NEAR : 0.5
/** Why a facet says nothing, seen from the page that has too little of it. */
const THIN = { palette: 'too few colours of its own', type: 'no unusual text styles', layout: 'too few parts, any page could share them', spacing: 'only ordinary steps', copy: 'hardly any text', assets: 'no pictures of its own', code: 'nothing unusual in the code' }
/**
 * a: the finished design. b: a source. A facet scores 1 when everything that could match does, so a page equals itself.
 * Where even an identical copy would not stand out, nothing can be said: score null, level 'unmeasured', and why names the side that is too thin.
 * That holds for agreement only. Little evidence that disagrees is still an answer: plain type took nothing from a source with type of its own,
 * and four boxes that stand elsewhere are another layout.
 */
export function likeness(a, b) {
  const f = {}, [la, lb] = [limit(a), limit(b)]
  for (const [k, measure] of Object.entries(MEASURES)) {
    const x = f[k] = measure(a, b), most = Math.min(la[k], lb[k])
    const mine = la[k] < ENOUGH(k), theirs = lb[k] < ENOUGH(k), apart = most > 0 ? x.score / most < NEAR && (k === 'layout' || !theirs) : k !== 'layout' && !theirs
    if ((mine || theirs) && !apart) { Object.assign(x, { raw: x.score, score: null, level: 'unmeasured', why: `${THIN[k]} (${mine && theirs ? 'both' : mine ? 'your page' : 'the source'})` }); continue }
    x.score = most > 0 ? Math.round(Math.min(1, x.score / most) * 100) / 100 : 0; x.level = x.score >= CLOSE ? 'close' : x.score >= NEAR ? 'near' : 'far'
  }
  return { facets: f, ...verdict(f) }
}
/** Material may never be shared. Of the four things that make a look, two from one source is the limit, as in mix. */
/** Would this page be more than inspired if the layout, which could not be measured, were the same? Ordinary colours, type or steps in common prove nothing either way. */
export const open = f => f.layout.level === 'unmeasured' && verdict(f).verdict === 'inspired' && verdict({ ...f, layout: { ...f.layout, level: 'close' } }).verdict !== 'inspired'
export function verdict(f) {
  const at = (list, l) => list.filter(k => f[k].level === l), taken = at(LITERAL, 'close'), brushed = at(LITERAL, 'near'), close = at(LOOK, 'close'), near = at(LOOK, 'near')
  const and = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0], thing = l => l.map(k => ({ copy: 'words', assets: 'pictures', code: 'code' })[k])
  const look = (close.length >= 3 || (close.length === 2 && near.length)) && `${and([...close, ...near])} all come from this one source`, stolen = taken.length && `its ${and(thing(taken))} ${taken.length > 1 || taken[0] !== 'code' ? 'are' : 'is'} in your page`
  if (look || stolen) return { verdict: 'too close', reason: [look, stolen].filter(Boolean).join(', and ') }
  if (brushed.length) return { verdict: 'leaning', reason: `some of its ${and(thing(brushed))} ${brushed.length > 1 || brushed[0] !== 'code' ? 'are' : 'is'} in your page` }
  if (close.length === 2 || (close.length === 1 && near.length >= 2) || near.length >= 3) return { verdict: 'leaning', reason: `${and([...close, ...near])} lean on this one source` }
  return { verdict: 'inspired', reason: close.length ? `only its ${close[0]} is close, which is within bounds` : 'nothing is close to it' }
}
