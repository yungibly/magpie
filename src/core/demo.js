// Renders a move's demo with and without its one <style data-move> block, and checks both halves are fair.
import sharp from 'sharp'
import { compare, sheet, size } from './image.js'
import { legible } from './legible.js'
import { apart, between, scrollOn } from './scrolled.js'
import { UserError, clip, round, steady } from './util.js'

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
 *   problems  has to be fixed    unfair  the pair proves little or is rigged, which a good reason can excuse    warnings  worth fixing
 */
export async function proveDemo(browser, html, { motion = false, only } = {}) {
  const { css, without } = splitDemo(html), out = { css, shots: { with: {}, without: {} }, reach: {}, problems: [], unfair: [], warnings: [], requests: new Set() }
  const health = {}, frames = {}, still = [], knobTest = {}
  const jobs = WIDTHS.map(async width => {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light', deviceScaleFactor: 2 })
    try {
      const load = h => loadDemo(ctx, h, out.requests)
      const hold = h => motion ? (/<\/title>/i.test(h) ? h.replace(/<\/title>/i, m => m + PAUSE) : PAUSE + h) : h
      const [pw, po] = [await load(hold(html)), await load(hold(without))]
      if (motion) {
        const ends = await Promise.all([pw, po].map(p => p.evaluate(HOLD))), end = Math.min(4000, Math.max(...ends))
        if (ends[0]) {
          const times = FRAMES.map(f => Math.round(end * f / 10) * 10)
          for (const [k, p] of [['with', pw], ['without', po]]) {
            const list = []; for (const t of times) { await p.evaluate(SEEK, t); list.push({ buf: await steady(async () => p.screenshot({ clip: await clipOf(p, width), fullPage: true, scale: 'css' })), label: `${k}, ${t} ms` }) }
            (frames[width] ??= {})[k] = list
          }
        } else { const film = await onTheWay(ctx, load, html, without); if (!film) still.push(width); else out.scrolls = true; frames[width] = film || Object.fromEntries(await Promise.all([['with', pw], ['without', po]].map(async ([k, p]) => [k, [{ buf: await photograph(p, width), label: `${k}, at rest` }]]))) }
        for (const k of ['with', 'without']) out.shots[k][width] = await sheet(frames[width][k], { cols: width > 600 ? 3 : 6 })
      } else for (const [k, p] of [['with', pw], ['without', po]]) out.shots[k][width] = await photograph(p, width)
      for (const [k, p] of [['with', pw], ['without', po]]) health[`${k}@${width}`] = await inspect(p, width)
      if (width === 1440) Object.assign(out, await describe(pw)); if (!motion) knobTest[width] = await testKnobs(pw, only, width) // some act only on a phone
    } finally { await ctx.close() }
  })
  await Promise.all(jobs)
  if (still.length === WIDTHS.length) out.problems.push('nothing moves with the block present, neither by itself nor while scrolling. A motion demo needs a CSS animation or transition (put data-move-hover on the element to hover), or something that answers to scrolling.')

  for (const width of WIDTHS) {
    const list = motion ? frames[width].with.map((f, i) => [f.buf, frames[width].without[i].buf]) : [[out.shots.with[width], out.shots.without[width]]]
    const r = await Promise.all(list.map(([a, b]) => compare(a, b, { threshold: SEEN }))), avg = k => round(r.reduce((s, x) => s + x[k], 0) / r.length, 4)
    // On the way down, what counts is where the two differ most: before something sticks and after it lets go, both halves are the same.
    const most = [...r].sort((a, b) => b.changed - a.changed)[0], of = k => out.scrolls ? round(most[k], 4) : avg(k)
    out.reach[width] = { changed: of('changed'), distance: of('distance'), structure: of('structure') }
  }
  // Two ways to be visible: a clear change somewhere, or a slight one over a large area. A quiet tint is the second kind.
  const pct = w => `${round(out.reach[w].changed * 100, 1)}%`, faint = w => out.reach[w].changed < 0.003 || out.reach[w].distance < 0.0008
  if (!motion && WIDTHS.every(faint) && await onlyScrolled(browser, html, without)) out.unfair.push('with and without look the same until the page is scrolled. That makes it a motion move: set "facet" to "motion", and it is photographed on the way down.')
  else if (WIDTHS.every(faint)) out.unfair.push(`with and without look the same (${pct(1440)} of the picture changes at 1440, ${pct(390)} at 390, by next to nothing). The demo has to show the decision at work.`)
  else if (out.reach[1440].changed < 0.01 && !out.scrolls) out.warnings.push(`only ${pct(1440)} of the picture changes at 1440. Crop the demo closer to the decision.`)
  else if (faint(390)) out.warnings.push('the move does nothing at 390. Adapt it, or say so in --fails.')
  for (const list of ['unfair', 'warnings']) {
    const said = new Map()
    for (const side of ['with', 'without']) for (const w of WIDTHS) for (const p of health[`${side}@${w}`][list]) { const key = side + (p.key || p), old = said.get(key); if (old) old.at.push(w); else said.set(key, { side, at: [w], text: p.text || p }) }
    for (const { side, at, text } of said.values()) out[list].push(`"${side}" at ${at.join(' and ')}: ${text}`)
  }
  for (const w of WIDTHS) if (health[`without@${w}`].chars < 0.6 * health[`with@${w}`].chars) out.unfair.push(`"without" at ${w} hides text that "with" shows. Removing the block must leave a working page.`)
  if (health['with@1440'].height > 1700 && !out.scrolls) out.warnings.push(`the demo is ${health['with@1440'].height}px tall at 1440. Under 1000 keeps the pair readable.`)
  if (out.declarations > 26) out.warnings.push(`the block has ${out.declarations} declarations. That is usually several decisions; keep the one that carries the claim.`)
  for (const k of Object.keys(knobTest[1440] || {})) if (WIDTHS.every(w => knobTest[w][k] < 0.0002)) out.warnings.push(`turning --${k} changes nothing visible at ${WIDTHS.join(' or ')}. Drop it or make the demo show it.`)
  out.requests = [...out.requests]

  const pair = w => [{ buf: out.shots.with[w], label: `with, ${w} wide` }, { buf: out.shots.without[w], label: `without, ${w} wide` }]
  // Both phones at one scale, or the shorter one looks like the bigger design.
  const phones = async () => { const h = (await Promise.all(pair(390).map(p => size(p.buf)))).map(s => s.height), width = Math.round(390 * Math.min(380 / 390, 1100 / Math.max(...h))); return Promise.all(pair(390).map(async p => ({ ...p, buf: await sharp(p.buf).resize({ width }).png().toBuffer() }))) }
  out.pair = motion ? await sheet([...frames[1440].with, ...frames[1440].without], { cols: 3 })
    : await join([await sheet(pair(1440), { cols: 1, width: 804 }), await sheet(await phones(), { cols: 2, width: 796 })])
  return out
}

/** Six moments on the way down, taken where the block does something of its own. Null when it does not answer to scrolling. */
async function onTheWay(ctx, load, html, without) {
  const [a, b] = [await load(html), await load(without)]
  try {
    const own = await apart(a, b); if (!own) return null
    const film = {}; for (const [k, p] of [['with', a], ['without', b]]) { film[k] = []; for (const y of between(own.from, own.to, 6)) { await scrollOn(p, own.at, y); film[k].push({ buf: await steady(() => p.screenshot({ scale: 'css' })), label: `${k}, scrolled ${y}px` }) } }
    return film
  } finally { await Promise.all([a.close(), b.close()]) }
}
async function onlyScrolled(browser, html, without) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  try { return !!await apart(await loadDemo(ctx, html), await loadDemo(ctx, without)) } finally { await ctx.close() }
}

/** OKLab distance from which a difference is counted. Half of what the eye picks up side by side. */
const SEEN = 0.008
export async function loadDemo(ctx, html, requests = new Set()) {
  const page = await ctx.newPage()
  await page.route('**/*', r => { const u = r.request().url(); if (u === HOST) return r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }); if (!/favicon\.ico$/.test(u)) requests.add(u); return r.abort() })
  await page.goto(HOST, { waitUntil: 'load', timeout: 30000 })
  await page.evaluate(() => document.fonts.ready.then(() => 1))
  const hover = await page.$('[data-move-hover]'); if (hover) await hover.hover()
  return page
}
export const photograph = async (p, width) => steady(async () => p.screenshot({ clip: await clipOf(p, width), fullPage: true, animations: 'disabled', scale: 'css' }))

export async function join(bufs, bg = '#d4d4d8') {
  const s = await Promise.all(bufs.map(size)), height = Math.max(...s.map(b => b.height)); let x = 0
  const comp = bufs.map((input, i) => { const left = x; x += s[i].width; return { input, left, top: 0 } })
  return sharp({ create: { width: x, height, channels: 3, background: bg } }).composite(comp).png().toBuffer()
}
const clipOf = (p, width) => p.evaluate(w => ({ x: 0, y: 0, width: w, height: Math.max(80, Math.min(2400, Math.ceil(document.documentElement.getBoundingClientRect().height, document.body.scrollHeight))) }), width)
const HOLD = () => { let end = 0; for (const a of document.getAnimations()) { if (a.timeline !== document.timeline) continue; a.pause(); const t = a.effect.getComputedTiming(); end = Math.max(end, isFinite(t.endTime) ? t.endTime : t.delay + t.duration) } return end }
const SEEK = t => { for (const a of document.getAnimations()) if (a.timeline === document.timeline) a.currentTime = t; return new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))) }

/** Share of pixels that are not exactly the same. Quick, for asking whether anything happened at all. */
async function touched(a, b) {
  const [x, y] = await Promise.all([a, b].map(i => sharp(i).removeAlpha().raw().toBuffer())); if (x.length !== y.length) return 1
  let n = 0; for (let i = 0; i < x.length; i += 3) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 2) n++; return n / (x.length / 3)
}
/** Changes each :root knob by a good margin and measures whether anything visible follows. */
async function testKnobs(page, only, width) {
  const knobs = (await describe(page)).knobs.filter(k => k.root && !k.derived && (!only || only.includes(k.name))).slice(0, 8), out = {}
  if (!knobs.length) return out
  const base = await photograph(page, width)
  for (const k of knobs) {
    const bent = k.value.replace(/-?\d*\.?\d+/g, n => +n === 0 ? '1' : String(round(+n * 1.6, 4)))
    if (bent === k.value) continue // a keyword; nothing to scale
    await page.evaluate(([n, v]) => document.documentElement.style.setProperty(n, v), ['--' + k.name, bent])
    out[k.name] = await touched(base, await photograph(page, width))
    await page.evaluate(n => document.documentElement.style.removeProperty(n), '--' + k.name)
  }
  return out
}

/** What the block declares: knobs, how much it sets, and which roles it touches (for spotting conflicts between moves). */
const describe = page => page.evaluate(`(${DESCRIBE})(${ROLE_OF})`)
/** What an element is for, in words that mean the same in every demo. data-role="…" in the markup wins. */
export const ROLE_OF = e => {
  if (e.dataset.role) return e.dataset.role
  const t = e.localName
  if (t === 'html' || t === 'body') return 'page'
  if (t === 'h1' || t === 'h2') return 'heading'
  if (/^h[3-6]$/.test(t)) return 'subheading'
  if (/^(button|summary)$/.test(t) || e.getAttribute('role') === 'button') return 'action'
  if (t === 'a' && !e.children.length) { const s = getComputedStyle(e); return /, 0\)$|transparent/.test(s.backgroundColor) && s.backgroundImage === 'none' && !parseFloat(s.borderLeftWidth) ? 'link' : 'action' }
  const pictures = 'img,svg,picture,video,canvas'
  if (e.closest(`${pictures},figure`) || (!e.textContent.trim() && e.querySelector(pictures))) return 'media' // with the wrappers that hold nothing else
  if (e.children.length && e.parentElement && [...e.parentElement.children].filter(s => s.localName === t && s.classList[0] === e.classList[0]).length > 1) return 'item'
  if (t === 'li' || t === 'article' || t === 'tr') return 'item'
  if (/^(p|blockquote|dd)$/.test(t)) return 'text'
  if (/^(ul|ol|dl|table|tbody)$/.test(t)) return 'list'
  if (/^(span|small|time|label|b|strong|em|dt|td|th)$/.test(t) || !e.children.length) return 'label'
  return /^(nav|header|footer)$/.test(t) ? t : 'section'
}
const DESCRIBE = role => {
  const sheet = document.querySelector('style[data-move]').sheet, knobs = new Map(), sets = {}, text = document.querySelector('style[data-move]').textContent; let declarations = 0
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const hex = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = [...cv.getImageData(0, 0, 1, 1).data]; return d[3] === 0 ? 'transparent' : '#' + d.slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('') + (d[3] < 255 ? ` at ${Math.round(d[3] / 2.55)}%` : '') }
  const visit = (list, live) => { for (const r of list) {
    if (r.cssRules?.length && !(r instanceof CSSStyleRule)) visit(r.cssRules, live && !(r instanceof CSSKeyframesRule) && (!(r instanceof CSSMediaRule) || matchMedia(r.media.mediaText).matches))
    if (!(r instanceof CSSStyleRule)) continue
    const els = live ? [...document.querySelectorAll(r.selectorText.replace(/::?(before|after|hover|focus[\w-]*|marker|selection)/g, '') || '*')].slice(0, 12) : [], root = /^(:root|html)$/.test(r.selectorText), extra = /::(?:before|after)/.exec(r.selectorText)?.[0] || ''
    const authored = r.cssText.replace(/^[^{]*\{/, '').split(';').filter(x => /:/.test(x) && !/^\s*--/.test(x)).length; declarations += authored
    for (const p of r.style) {
      if (p.startsWith('--')) { const v = r.style.getPropertyValue(p).trim(); if (!knobs.has(p)) knobs.set(p, { name: p.slice(2), value: v, root, derived: /var\(/.test(v), used: text.includes(`var(${p}`) }); continue }
      if (/^background-(position|size|repeat|attachment|origin)|^border-image|^animation-(timeline|range|composition|play|direction|iteration|fill)|^transition-behavior/.test(p)) continue
      for (const e of els) { const v = getComputedStyle(e, extra || null).getPropertyValue(p); if (p !== 'background-clip' || v !== 'border-box') (sets[role(e) + extra] ??= {})[p] = /color$|^fill$|^stroke$/.test(p) ? hex(v) : v }
    }
    if (r.cssRules?.length) visit(r.cssRules, live)
  } }
  visit(sheet.cssRules, true)
  const spacing = []
  for (const props of Object.values(sets)) for (const [p, v] of Object.entries(props)) if (/^(padding|margin|row-gap|column-gap)/.test(p)) for (const n of v.match(/\d+(\.\d+)?px/g) || []) if (parseFloat(n) >= 4) spacing.push(parseFloat(n))
  return { knobs: [...knobs.values()], sets, declarations, spacing: [...new Set(spacing)].sort((a, b) => a - b) }
}

/** Is this half a page a person could actually read? unfair: broken. warnings: readable, with effort. */
export async function inspect(page, width) {
  await page.evaluate(() => { for (const a of document.getAnimations()) try { a.finish() } catch {} })
  const h = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width, height: Math.min(3000, Math.max(900, h)) })
  const r = await page.evaluate(INSPECT)
  const problems = [], warnings = [], words = await legible(page), quote = s => `"${clip(s, 40)}"`
  if (r.overflow > 1) problems.push(`the page scrolls sideways by ${r.overflow}px${r.culprit ? ` (${r.culprit})` : ''}`)
  if (r.chars < 12) problems.push('almost no visible text: it looks blank')
  if (r.unstyled) problems.push('text falls back to browser defaults. It should look like an ordinary, competent page')
  if (r.overlaps.length) problems.push(`text overlaps text: ${r.overlaps.slice(0, 2).map(([a, b]) => `"${clip(a, 28)}" on "${clip(b, 28)}"`).join(', ')}`)
  if (r.clipped.length) problems.push(`text is cut off: "${clip(r.clipped[0], 40)}"`)
  if (r.spilled.length) problems.push(`text runs out of its box: ${quote(r.spilled[0])}`)
  const gone = words.find(w => w.lost && w.by) || words.find(w => w.lost), dim = words.filter(w => w !== gone && !w.lost && w.text.length > 2).sort((a, b) => a.worst / a.need - b.worst / b.need)[0], at = n => `${round(n, n < 10 ? 1 : 0)}:1`
  if (gone) problems.push({ key: 'gone', text: gone.by ? `${gone.by} covers text: ${quote(gone.lost)} cannot be seen` : `${quote(gone.lost)} cannot be told from what lies under it` })
  if (dim && (dim.best < 2.4 || dim.worst < 1.5)) problems.push({ key: 'faint', text: `text is too faint to read: ${quote(dim.text)} at ${at(dim.worst)}` })
  else if (dim && dim.worst < dim.need) warnings.push({ key: 'dim', share: dim.worst / dim.need, text: `${quote(dim.text)} has a contrast of ${at(dim.worst)}${dim.best > dim.worst * 1.15 ? ` at its worst spot ("${dim.at}", ${at(dim.best)} at its best)` : ''}. Text this size needs ${dim.need}:1` })
  return { unfair: problems, warnings, chars: r.chars, height: h }
}
/** Words lying on words in the window as it stands now, without touching its size or place. */
export const collisions = async page => (await page.evaluate(INSPECT)).overlaps
const INSPECT = () => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), cache = new Map()
  const rgba = c => { if (!cache.has(c)) { cv.clearRect(0, 0, 1, 1); cv.fillStyle = '#000'; cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; cache.set(c, [d[0], d[1], d[2], d[3] / 255]) } return cache.get(c) }
  const solid = e => { const s = getComputedStyle(e); return rgba(s.backgroundColor)[3] > 0.9 || s.backgroundImage !== 'none' || /^(img|video|canvas)$/.test(e.localName) }
  /** The nearest box around the text that can be seen as one, unless something between them is placed by hand. */
  const boxOf = e => { for (let n = e; n && n !== document.body; n = n.parentElement) { const s = getComputedStyle(n), side = p => parseFloat(s[`border${p}Width`]) > 0 && rgba(s[`border${p}Color`])[3] > 0.1; if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.display === 'inline') { if (s.overflowX !== 'visible') return null; continue } if (rgba(s.backgroundColor)[3] > 0.5 || s.boxShadow !== 'none' || (side('Left') && side('Right'))) return n; if (/absolute|fixed/.test(s.position) || s.transform !== 'none' || s.translate !== 'none' || parseFloat(s.marginLeft) < 0 || parseFloat(s.marginRight) < 0) return null } return null }
  const lines = [], clipped = [], spilled = []; let chars = 0, fallback = 0
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  while (w.nextNode()) {
    const n = w.currentNode, t = n.data.trim(), e = n.parentElement; if (!t || /^(script|style|title)$/.test(e.localName) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const rg = document.createRange(); rg.selectNodeContents(n); const rs = [...rg.getClientRects()].filter(r => r.width > 1 && r.height > 1); if (!rs.length) continue
    const s = getComputedStyle(e); chars += t.length
    if (/^"?(Times New Roman|serif)/i.test(s.fontFamily)) fallback += t.length
    for (const r of rs) { const pad = Math.max(0, (r.height - parseFloat(s.fontSize)) / 2); lines.push({ t, e, x0: r.left, x1: r.right, y0: r.top + pad, y1: r.bottom - pad }) }
    const holder = boxOf(e), hb = holder?.getBoundingClientRect(); if (hb && rs.some(r => r.right > hb.right + 3 || r.left < hb.left - 3 || r.bottom > hb.bottom + r.height * 0.5)) spilled.push(t)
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
  return { overflow, culprit, chars, unstyled: fallback > chars / 2, overlaps, clipped, spilled }
}
