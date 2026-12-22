// Renders a move's demo with and without its one <style data-move> block, and checks both halves are fair.
import sharp from 'sharp'
import { compare, sheet, size } from './image.js'
import { UserError, clip, round } from './util.js'

const BLOCK = /<style\b[^>]*\bdata-move\b[^>]*>([\s\S]*?)<\/style>\s*/gi
const dedent = s => { const n = Math.min(...s.split('\n').filter(l => l.trim()).map(l => /^ */.exec(l)[0].length)); return s.replace(new RegExp(`^ {${n}}`, 'gm'), '') }
/** Splits a demo into its move and its generic base. Throws if there is not exactly one block. */
export function splitDemo(html) {
  const m = [...html.replace(/<!--[\s\S]*?-->/g, c => ' '.repeat(c.length)).matchAll(BLOCK)]
  if (m.length !== 1) throw new UserError(`The demo needs exactly one <style data-move> block; this one has ${m.length}. Everything the move does goes in that block, everything else in an ordinary <style>. Start from: magpie move new <file>`)
  const [full] = m[0], i = m[0].index
  return { css: dedent(html.slice(i, i + full.length).replace(BLOCK, '$1').replace(/^\n+|\s+$/g, '')), without: html.slice(0, i) + html.slice(i + full.length) }
}

export const WIDTHS = [1440, 390]
const HOST = 'https://demo.invalid/', FRAMES = [0.06, 0.16, 0.28, 0.42, 0.62, 1]
const PAUSE = '<style data-mp-pause>*,*::before,*::after{animation-play-state:paused!important}</style>'

/**
 * Renders both halves. Returns {shots:{with:{1440,390}, without}, pair, reach, knobs, sets, spacing, requests:[…], and three lists of sentences}:
 *   problems  the pair proves nothing    unfair  one half is broken, so the comparison is rigged    warnings  worth fixing
 */
export async function proveDemo(browser, html, { motion = false, only } = {}) {
  const { css, without } = splitDemo(html), out = { css, shots: { with: {}, without: {} }, reach: {}, problems: [], unfair: [], warnings: [], requests: new Set() }
  const health = {}, frames = {}
  const jobs = WIDTHS.map(async width => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light' })
    try {
      const load = async h => {
        const page = await ctx.newPage()
        await page.route('**/*', r => { const u = r.request().url(); if (u === HOST) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: h }); if (!/favicon\.ico$/.test(u)) out.requests.add(u); return r.abort() })
        await page.goto(HOST, { waitUntil: 'load', timeout: 30000 })
        await page.evaluate(() => document.fonts.ready.then(() => 1))
        const hover = await page.$('[data-move-hover]'); if (hover) await hover.hover()
        return page
      }
      const hold = h => motion ? (/<\/title>/i.test(h) ? h.replace(/<\/title>/i, m => m + PAUSE) : PAUSE + h) : h
      const [pw, po] = [await load(hold(html)), await load(hold(without))]
      if (motion) {
        const ends = await Promise.all([pw, po].map(p => p.evaluate(HOLD))), end = Math.min(4000, Math.max(...ends))
        if (!ends[0]) out.problems.push('nothing moves with the block present. Motion demos need a CSS animation or transition (put data-move-hover on the element to hover).')
        const times = FRAMES.map(f => Math.round(end * f / 10) * 10)
        for (const [k, p] of [['with', pw], ['without', po]]) {
          const list = []; for (const t of times) { await p.evaluate(SEEK, t); list.push({ buf: await p.screenshot({ clip: await clipOf(p, width), fullPage: true }), label: `${k}, ${t} ms` }) }
          (frames[width] ??= {})[k] = list
          out.shots[k][width] = await sheet(list, { cols: width > 600 ? 3 : 6 })
        }
      } else for (const [k, p] of [['with', pw], ['without', po]]) out.shots[k][width] = await p.screenshot({ clip: await clipOf(p, width), fullPage: true, animations: 'disabled' })
      for (const [k, p] of [['with', pw], ['without', po]]) health[`${k}@${width}`] = await inspect(p, width)
      if (width === 1440) Object.assign(out, await pw.evaluate(DESCRIBE), { knobTest: motion ? {} : await testKnobs(pw, only, width) })
    } finally { await ctx.close() }
  })
  await Promise.all(jobs)

  for (const width of WIDTHS) {
    const list = motion ? frames[width].with.map((f, i) => [f.buf, frames[width].without[i].buf]) : [[out.shots.with[width], out.shots.without[width]]]
    const r = await Promise.all(list.map(([a, b]) => compare(a, b))), avg = k => round(r.reduce((s, x) => s + x[k], 0) / r.length, 4)
    out.reach[width] = { changed: avg('changed'), distance: avg('distance'), structure: avg('structure') }
  }
  const pct = w => `${round(out.reach[w].changed * 100, 1)}%`
  if (WIDTHS.every(w => out.reach[w].changed < 0.003)) out.problems.push(`with and without look the same (${pct(1440)} of pixels change at 1440, ${pct(390)} at 390). The demo has to show the decision at work.`)
  else if (out.reach[1440].changed < 0.01) out.warnings.push(`only ${pct(1440)} of pixels change at 1440. Crop the demo closer to the decision.`)
  else if (out.reach[390].changed < 0.003) out.warnings.push('the move does nothing at 390. Adapt it, or say so in --fails.')
  const seen = new Set()
  for (const [k, h] of Object.entries(health)) for (const p of h.problems) { const key = k.split('@')[0] + p; if (!seen.has(key)) { seen.add(key); out.unfair.push(`"${k.replace('@', '" at ')}: ${p}`) } }
  for (const w of WIDTHS) if (health[`without@${w}`].chars < 0.6 * health[`with@${w}`].chars) out.unfair.push(`"without" at ${w} hides text that "with" shows. Removing the block must leave a working page.`)
  if (health['with@1440'].height > 1700) out.warnings.push(`the demo is ${health['with@1440'].height}px tall at 1440. Under 1000 keeps the pair readable.`)
  if (out.declarations > 26) out.warnings.push(`the block has ${out.declarations} declarations. That is usually several decisions; keep the one that carries the claim.`)
  for (const [k, v] of Object.entries(out.knobTest || {})) if (v < 0.0002) out.warnings.push(`turning --${k} changes nothing visible at 1440. Drop it or make the demo show it.`)
  out.requests = [...out.requests]

  const pair = w => [{ buf: out.shots.with[w], label: `with, ${w} wide` }, { buf: out.shots.without[w], label: `without, ${w} wide` }]
  out.pair = motion ? await sheet([...frames[1440].with, ...frames[1440].without], { cols: 3 })
    : await join([await sheet(pair(1440), { cols: 1, width: 804 }), await sheet(pair(390), { cols: 2, width: 796, maxCell: 1100 })])
  return out
}

async function join(bufs, bg = '#d4d4d8') {
  const s = await Promise.all(bufs.map(size)), height = Math.max(...s.map(b => b.height)); let x = 0
  const comp = bufs.map((input, i) => { const left = x; x += s[i].width; return { input, left, top: 0 } })
  return sharp({ create: { width: x, height, channels: 3, background: bg } }).composite(comp).png().toBuffer()
}
const clipOf = (p, width) => p.evaluate(w => ({ x: 0, y: 0, width: w, height: Math.max(80, Math.min(2400, Math.ceil(document.documentElement.getBoundingClientRect().height, document.body.scrollHeight))) }), width)
const HOLD = () => { let end = 0; for (const a of document.getAnimations()) { if (a.timeline !== document.timeline) continue; a.pause(); const t = a.effect.getComputedTiming(); end = Math.max(end, isFinite(t.endTime) ? t.endTime : t.delay + t.duration) } return end }
const SEEK = t => { for (const a of document.getAnimations()) if (a.timeline === document.timeline) a.currentTime = t; return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }

/** Changes each :root knob by a good margin and measures whether anything visible follows. */
async function testKnobs(page, only, width) {
  const knobs = (await page.evaluate(DESCRIBE)).knobs.filter(k => k.root && !k.derived && (!only || only.includes(k.name))).slice(0, 8), out = {}
  if (!knobs.length) return out
  const base = await page.screenshot({ clip: await clipOf(page, width), fullPage: true, animations: 'disabled' })
  for (const k of knobs) {
    const bent = k.value.replace(/-?\d*\.?\d+/g, n => +n === 0 ? '1' : String(round(+n * 1.6, 4)))
    if (bent === k.value) continue // a keyword; nothing to scale
    await page.evaluate(([n, v]) => document.documentElement.style.setProperty(n, v), ['--' + k.name, bent])
    out[k.name] = (await compare(base, await page.screenshot({ clip: await clipOf(page, width), fullPage: true, animations: 'disabled' }), { threshold: 0.003 })).changed
    await page.evaluate(n => document.documentElement.style.removeProperty(n), '--' + k.name)
  }
  return out
}

/** What the block declares: knobs, how much it sets, and which roles it touches (for spotting conflicts between moves). */
const DESCRIBE = () => {
  const sheet = document.querySelector('style[data-move]').sheet, knobs = new Map(), sets = {}, text = document.querySelector('style[data-move]').textContent; let declarations = 0
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const hex = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = [...cv.getImageData(0, 0, 1, 1).data]; return d[3] === 0 ? 'transparent' : '#' + d.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('') + (d[3] < 255 ? ` at ${Math.round(d[3] / 2.55)}%` : '') }
  const role = e => {
    if (e.dataset.role) return e.dataset.role
    const t = e.localName
    if (t === 'html' || t === 'body') return 'page'
    if (t === 'h1' || t === 'h2') return 'heading'
    if (/^h[3-6]$/.test(t)) return 'subheading'
    if (/^(button|summary)$/.test(t) || e.getAttribute('role') === 'button' || (t === 'a' && !e.children.length)) return 'action'
    if (/^(img|svg|picture|video|canvas|figure)$/.test(t)) return 'media'
    if (e.children.length && e.parentElement && [...e.parentElement.children].filter(s => s.localName === t && s.classList[0] === e.classList[0]).length > 1) return 'item'
    if (t === 'li' || t === 'article' || t === 'tr') return 'item'
    if (/^(p|blockquote|dd)$/.test(t)) return 'text'
    if (/^(ul|ol|dl|table|tbody)$/.test(t)) return 'list'
    if (/^(span|small|time|label|b|strong|em|dt|td|th)$/.test(t) || !e.children.length) return 'label'
    return /^(nav|header|footer)$/.test(t) ? t : 'section'
  }
  const visit = (list, live) => { for (const r of list) {
    if (r.cssRules?.length && !(r instanceof CSSStyleRule)) visit(r.cssRules, live && !(r instanceof CSSKeyframesRule) && (!(r instanceof CSSMediaRule) || matchMedia(r.media.mediaText).matches))
    if (!(r instanceof CSSStyleRule)) continue
    const els = live ? [...document.querySelectorAll(r.selectorText.replace(/::?(before|after|hover|focus[\w-]*|marker|selection)/g, '') || '*')].slice(0, 12) : [], root = /^(:root|html)$/.test(r.selectorText)
    const authored = r.cssText.replace(/^[^{]*\{/, '').split(';').filter(x => /:/.test(x) && !/^\s*--/.test(x)).length; declarations += authored
    for (const p of r.style) {
      if (p.startsWith('--')) { const v = r.style.getPropertyValue(p).trim(); if (!knobs.has(p)) knobs.set(p, { name: p.slice(2), value: v, root, derived: /var\(/.test(v), used: text.includes(`var(${p}`) }); continue }
      if (/^background-(position|size|repeat|attachment|origin)|^border-image|^animation-(timeline|range|composition|play|direction|iteration|fill)|^transition-behavior/.test(p)) continue
      for (const e of els) { const v = getComputedStyle(e).getPropertyValue(p); if (p !== 'background-clip' || v !== 'border-box') (sets[role(e)] ??= {})[p] = /color$|^fill$|^stroke$/.test(p) ? hex(v) : v }
    }
    if (r.cssRules?.length) visit(r.cssRules, live)
  } }
  visit(sheet.cssRules, true)
  const spacing = []
  for (const props of Object.values(sets)) for (const [p, v] of Object.entries(props)) if (/^(padding|margin|row-gap|column-gap)/.test(p)) for (const n of v.match(/\d+(\.\d+)?px/g) || []) if (parseFloat(n) >= 4) spacing.push(parseFloat(n))
  return { knobs: [...knobs.values()], sets, declarations, spacing: [...new Set(spacing)].sort((a, b) => a - b) }
}

/** Is this half a page a person could actually read? */
async function inspect(page, width) {
  await page.evaluate(() => { for (const a of document.getAnimations()) try { a.finish() } catch {} })
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width, height: Math.min(3000, Math.max(900, h)) })
  const r = await page.evaluate(INSPECT)
  const problems = []
  if (r.overflow > 1) problems.push(`the page scrolls sideways by ${r.overflow}px${r.culprit ? ` (${r.culprit})` : ''}`)
  if (r.chars < 12) problems.push('almost no visible text: it looks blank')
  if (r.unstyled) problems.push('text falls back to browser defaults. It should look like an ordinary, competent page')
  if (r.overlaps.length) problems.push(`text overlaps text: ${r.overlaps.slice(0, 2).map(([a, b]) => `"${clip(a, 28)}" on "${clip(b, 28)}"`).join(', ')}`)
  if (r.clipped.length) problems.push(`text is cut off: "${clip(r.clipped[0], 40)}"`)
  if (r.faint.length) problems.push(`text is too faint to read: "${clip(r.faint[0].text, 40)}" at ${round(r.faint[0].ratio, 1)}:1`)
  return { problems, chars: r.chars, height: h }
}
const INSPECT = () => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), cache = new Map()
  const rgba = c => { if (!cache.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; cache.set(c, [d[0], d[1], d[2], d[3] / 255]) } return cache.get(c) }
  const lum = ([r, g, b]) => { const f = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b) }
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1)
  const solid = e => { const s = getComputedStyle(e); return rgba(s.backgroundColor)[3] > 0.9 || s.backgroundImage !== 'none' || /^(img|video|canvas)$/.test(e.localName) }
  const ground = e => { const st = []; for (let n = e; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== 'none') return null; const c = rgba(s.backgroundColor); if (c[3] > 0) st.push(c); if (c[3] > 0.99) break } return st.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]) }
  const lines = [], faint = [], clipped = []; let chars = 0, fallback = 0
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) {
    const n = w.currentNode, t = n.data.trim(), e = n.parentElement; if (!t || /^(script|style|title)$/.test(e.localName) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const rg = document.createRange(); rg.selectNodeContents(n); const rs = [...rg.getClientRects()].filter(r => r.width > 1 && r.height > 1); if (!rs.length) continue
    const s = getComputedStyle(e); chars += t.length
    if (/^"?(Times New Roman|serif)/i.test(s.fontFamily)) fallback += t.length
    for (const r of rs) { const pad = Math.max(0, (r.height - parseFloat(s.fontSize)) / 2); lines.push({ t, e, x0: r.left, x1: r.right, y0: r.top + pad, y1: r.bottom - pad }) }
    const g = ground(e); if (g && t.length > 5) { const c = over(rgba(s.color), g), [a, b] = [lum(c), lum(g)].sort((x, y) => y - x), ratio = (a + 0.05) / (b + 0.05); if (ratio < 2.4) faint.push({ text: t, ratio }) }
    for (let p = e; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p); if (ps.overflowX === 'visible' && ps.overflowY === 'visible') continue; if (ps.textOverflow === 'ellipsis' || ps.webkitLineClamp !== 'none' || /auto|scroll/.test(ps.overflowX + ps.overflowY)) break; const b = p.getBoundingClientRect(); if (rs.some(r => r.right > b.right + 3 || r.left < b.left - 3 || r.bottom > b.bottom + r.height * 0.4 || r.top < b.top - r.height * 0.4)) { clipped.push(t); break } }
  }
  const overlaps = [], list = lines.slice(0, 500)
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j]; if (a.e === b.e) continue
    const x0 = Math.max(a.x0, b.x0), x1 = Math.min(a.x1, b.x1), y0 = Math.max(a.y0, b.y0), y1 = Math.min(a.y1, b.y1)
    if (x1 - x0 < 6 || y1 - y0 < 0.3 * Math.min(a.y1 - a.y0, b.y1 - b.y0)) continue
    // An opaque layer covering the lower text is a popover doing its job, not a collision.
    const at = document.elementsFromPoint((x0 + x1) / 2, (y0 + y1) / 2), top = at.findIndex(solid), see = l => { const k = at.findIndex(x => x === l.e || l.e.contains(x)); return k >= 0 && (top < 0 || k <= top) }
    if (see(a) && see(b)) overlaps.push([a.t, b.t])
  }
  const de = document.documentElement, overflow = de.scrollWidth - innerWidth; let culprit = ''
  if (overflow > 1) { const far = [...document.body.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).pop(); if (far) culprit = far.localName + (far.classList[0] ? '.' + far.classList[0] : '') }
  return { overflow, culprit, chars, unstyled: fallback > chars / 2, overlaps, clipped, faint }
}
