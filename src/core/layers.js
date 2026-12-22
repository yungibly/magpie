// What is painted over and under a piece of text, and how readable that leaves its words. A headline laid over itself with a
// drawing in between cannot be understood from its own CSS, and its contrast is only known on the screen.
import sharp from 'sharp'
import { sel } from './handles.js'
import { inPage } from './scan.js'
import { atRest, hold, position, scrollToY, scrollerFor, scrollerOf, shootBox, withoutFloating } from './scroll.js'
import { hex, lab } from './seen.js'

/**
 * {under, over, words}: what else is painted where the words are, each list from the bottom up, or null without words.
 *   under, over  [{handle, what: 'copy'|'canvas'|'video'|'image'|'drawing'|'gradient'|'picture'|'layer', blend, colour, part}]
 *                part: the share of the words it is met at, 1 for all of them
 *   words        [{t, x, y, w, h, ink}] in page coordinates and with the authored colour, for readable()
 */
export async function layers(page, handle) {
  const scroll = await scrollerOf(page), back = await position(page), box = await atRest(page, () => inPage(page, (L, s) => { const e = document.querySelector(s); return { ...L.box(e.getBoundingClientRect()), vh: innerHeight } }, sel(handle))); if (!(box.w > 0 && box.h > 0)) return null
  try { return await withoutFloating(page, sel(handle), async () => { await scrollToY(page, await scrollerFor(page, sel(handle)), Math.max(0, box.y - Math.max(0, (box.vh - box.h) / 2)), { dwell: 0 }); return await inPage(page, stack, sel(handle)) }) } finally { await scrollToY(page, scroll, back, { dwell: 0 }) }
}

/**
 * How well the words can be read, measured on the pixels with and without them: {typical, worst, word, ink, ground, unread} or null.
 * 1:1 is only said of words in the colour of what they stand on. Others that leave no trace in the picture are in `unread`: nothing
 * is known about them, and typical is null if there are no more than those.
 * `copies` are handles of further copies of the same words, which count as part of the lettering.
 */
export async function readable(page, handle, words, copies = [], { lines = 5 } = {}) {
  const rows = []; for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) { const r = rows.at(-1); if (r && Math.abs(r[0].y - w.y) < w.h * 0.5) r.push(w); else rows.push([w]) }
  const take = rows.length <= lines ? rows : Array.from({ length: lines }, (_, i) => rows[Math.round(i * (rows.length - 1) / (lines - 1))]), scroll = await scrollerOf(page), back = await position(page), spots = []
  const mark = on => page.evaluate(mute, [[handle, ...copies].map(sel), on])
  try {
    await withoutFloating(page, sel(handle), async () => {
      for (const r of take) {
        const x = Math.max(0, Math.min(...r.map(w => w.x)) - 2), h = Math.max(...r.map(w => w.h)), clip = { x, y: Math.max(0, r[0].y), w: Math.max(...r.map(w => w.x + w.w)) + 2 - x, h }, scale = Math.max(1, Math.min(6, Math.max(2, Math.ceil(110 / h)), 4000 / clip.w))
        const seen = await shootBox(page, scroll, clip, { scale }); await mark(true); const bare = await shootBox(page, scroll, clip, { scale }); await mark(false); await hold(page)
        if (seen && bare) spots.push(...await measure(seen, bare, r, clip, scale))
      }
    })
  } finally { await mark(false); await scrollToY(page, scroll, back, { dwell: 60 }) }
  if (!spots.length) return null
  const l = spots.filter(s => s.c).sort((a, b) => a.c - b.c), one = v => Math.round(v * 10) / 10, unread = [...new Set(spots.filter(s => !s.c).map(s => s.word))]; if (!l.length) return { typical: null, unread }
  return { typical: one(l[l.length >> 1].c), worst: one(l[0].c), word: l[0].word, ink: l[0].ink, ground: l[0].ground, ...(unread.length && { unread }) }
}

const lum = c => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const against = (a, b) => { const p = lum(a) + 0.05, q = lum(b) + 0.05; return p > q ? p / q : q / p }
const middle = l => l.sort((a, b) => a - b)[l.length >> 1]
/** In the page: takes the letters away and leaves everything they stand on, fills of the element itself included. */
function mute([list, on]) {
  if (!window.__mpMute) { window.__mpMute = new CSSStyleSheet(); window.__mpMute.replaceSync('[data-mp-mute],[data-mp-mute] *{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important;transition:none!important}[data-mp-mute=clip]{background:none!important}') }
  const others = document.adoptedStyleSheets.filter(s => s !== window.__mpMute); document.adoptedStyleSheets = on ? [...others, window.__mpMute] : others
  for (const s of list) { const e = document.querySelector(s); if (!e) continue; for (const k of [e, ...e.querySelectorAll('*')]) { const clip = getComputedStyle(k).webkitBackgroundClip === 'text'; if (on && (k === e || clip)) k.setAttribute('data-mp-mute', clip ? 'clip' : ''); else k.removeAttribute('data-mp-mute') } }
}

/** One line, letter by letter: contrast between the full colour of the strokes and what is there without them. */
async function measure(seen, bare, words, clip, scale) {
  const raw = b => sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }), [A, B] = await Promise.all([raw(seen), raw(bare)]), W = A.info.width, H = A.info.height, out = []; if (B.info.width !== W || B.info.height !== H) return out
  const at = (img, i) => [img.data[i], img.data[i + 1], img.data[i + 2]]
  for (const w of words) {
    const n = Math.max(1, Math.round(w.w / w.h)); let k = 0, traces = 0
    for (; k < n; k++) {
      const x0 = Math.max(0, Math.round((w.x - clip.x + w.w * k / n) * scale)), x1 = Math.min(W, Math.round((w.x - clip.x + w.w * (k + 1) / n) * scale)), px = []; let peak = 0
      for (let y = 0; y < H; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 3, a = at(A, i), b = at(B, i), d = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]); if (d > 12) { const p = lab(a), q = lab(b), e = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); px.push([e, a, b]); if (e > peak) peak = e } }
      const core = px.filter(p => p[0] > peak * 0.85); traces += px.length; if (core.length < 6 * scale) continue
      const mid = j => hex([0, 1, 2].map(c => middle(core.map(p => p[j][c])))); out.push({ c: middle(core.map(p => against(p[1], p[2]))), word: w.t, ink: mid(1), ground: mid(2) })
    }
    if (traces || w.t.length < 3 || w.w * scale * H < 400) continue
    // Not a trace of the word: it has the colour of its ground, or something keeps it from being seen.
    const x0 = Math.max(0, Math.round((w.x - clip.x) * scale)), x1 = Math.min(W, Math.round((w.x - clip.x + w.w) * scale)), l = []; for (let y = 0; y < H; y += 2) for (let x = x0; x < x1; x += 2) l.push(at(B, (y * W + x) * 3))
    const ground = l.length && [0, 1, 2].map(c => middle(l.map(p => p[c]))), own = /^#\w{6}$/.test(w.ink || '') && [1, 3, 5].map(i => parseInt(w.ink.slice(i, i + 2), 16))
    out.push(ground && own && against(own, ground) < 1.1 ? { c: against(own, ground), word: w.t, ink: w.ink, ground: hex(ground) } : { word: w.t })
  }
  return out
}

/** In the page: hit tests at the words, with everything made hittable for the moment. The browser knows the painting order. */
function stack(L, s) {
  const e = document.querySelector(s), same = k => L.clean(k.innerText || k.textContent || ''), text = same(e), words = []; if (!text || text.length > 700) return null
  const fade = k => { let o = 1; for (let p = k; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return o }
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), range = document.createRange()
  for (let n; (n = walk.nextNode()) && words.length < 140;) { const c = getComputedStyle(n.parentElement); if (c.visibility !== 'visible' || fade(n.parentElement) < 0.05) continue; for (const m of n.data.matchAll(/\S+/g)) { range.setStart(n, m.index); range.setEnd(n, m.index + m[0].length); const r = range.getClientRects()[0]; if (r?.width > 1 && r.height > 4) words.push({ t: m[0], r, by: n.parentElement, ...L.box(r) }) } }
  if (!words.length) return null
  const sheet = new CSSStyleSheet(); sheet.replaceSync('*,*::before,*::after{pointer-events:auto!important}'); const old = [...document.adoptedStyleSheets]; document.adoptedStyleSheets = [...old, sheet] // a copy, because the list itself is live
  // Labels clipped away for screen readers have a place but are never hit there.
  const shown = words.filter(({ r, by }) => { const x = r.left + r.width / 2, y = r.top + r.height / 2; return x < 0 || y < 0 || x >= innerWidth || y >= innerHeight || document.elementsFromPoint(x, y).includes(by) }); words.splice(0, words.length, ...shown)
  const blend = k => { for (let p = k; p && !p.contains(e); p = p.parentElement) { const b = getComputedStyle(p).mixBlendMode; if (b !== 'normal') return b } return '' }
  const KIND = { CANVAS: 'canvas', VIDEO: 'video', IMG: 'image', IFRAME: 'frame' }, met = new Map(); let points = 0
  const what = h => {
    if (fade(h) < 0.05) return null
    for (let p = h; p && !p.contains(e); p = p.parentElement) if (same(p) === text) { const t = [p, ...p.querySelectorAll('*')].filter(k => [...k.childNodes].some(n => n.nodeType === 3 && n.data.trim())), c = t.map(k => getComputedStyle(k)).find(c => c.color === getComputedStyle(p).color) || (t[0] && getComputedStyle(t[0])); return { el: p, what: 'copy', colour: c ? L.hex(c.color) : '' } }
    const svg = h.closest('svg'), c = getComputedStyle(h), b = L.rgba(c.backgroundColor); if (KIND[h.tagName]) return { el: h, what: KIND[h.tagName], solid: h.tagName === 'VIDEO' }; if (svg) return { el: svg.ownerSVGElement || svg, what: 'drawing' }
    if (c.webkitBackgroundClip !== 'text' && c.backgroundImage !== 'none') return { el: h, what: /gradient/.test(c.backgroundImage) ? 'gradient' : 'picture' }
    if (b[3] > 0.02) return { el: h, what: 'layer', colour: L.hex(b), solid: b[3] > 0.98 && fade(h) > 0.98 && !blend(h) }
    return c.backdropFilter && c.backdropFilter !== 'none' ? { el: h, what: 'layer', colour: c.backdropFilter } : null
  }
  const step = Math.max(1, Math.floor(words.length / 14))
  for (let i = 0; i < words.length; i += step) {
    const r = words[i].r, x = r.left + r.width / 2, y = r.top + r.height / 2; if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
    const hits = document.elementsFromPoint(x, y), me = hits.findIndex(h => h === e || e.contains(h)); if (me < 0) continue; points++; const here = new Set()
    for (let j = 0; j < hits.length; j++) {
      const h = hits[j]; if (h === e || e.contains(h)) continue
      if (h.contains(e)) { const c = getComputedStyle(h); if (j > me && (L.rgba(c.backgroundColor)[3] > 0.98 || c.backgroundImage !== 'none')) break; continue }
      const w = what(h); if (!w || here.has(w.el)) { if (w?.solid && j > me) break; continue } here.add(w.el)
      const m = met.get(w.el) || { ...w, blend: blend(w.el), over: 0, under: 0, rank: 0 }; m[j < me ? 'over' : 'under']++; m.rank += me - j; met.set(w.el, m); if (w.solid && j > me) break
    }
  }
  document.adoptedStyleSheets = old
  const tag = k => { while (k.getRootNode() !== document) k = k.getRootNode().host; if (!k.hasAttribute('data-mp')) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll('[data-mp^="e"]')].map(x => +x.getAttribute('data-mp').slice(1) || 0)) + 1; k.setAttribute('data-mp', 'e' + window.__mpN) } return k.getAttribute('data-mp') }
  const list = [...met.values()].sort((a, b) => a.rank / (a.over + a.under) - b.rank / (b.over + b.under)).map(m => ({ up: m.over >= m.under, handle: tag(m.el), what: m.what, ...(m.blend && { blend: m.blend }), ...(m.colour && { colour: m.colour }), part: Math.round((m.over + m.under) / points * 100) / 100 })).filter(m => m.what === 'copy' || m.part >= 0.1)
  const strip = l => l.map(({ up, ...m }) => m); return { under: strip(list.filter(m => !m.up)), over: strip(list.filter(m => m.up)), words: words.map(({ r, by, ...w }) => ({ ...w, ink: L.hex(getComputedStyle(by).webkitTextFillColor || getComputedStyle(by).color) })) }
}
