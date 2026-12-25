// The whole page on one sheet: columns of the page in reading order, with section handles in the gutter.
import sharp from 'sharp'
import { sleep, steady } from './util.js'
import { thaw, freeze } from './page.js'
import { hold, revealed, scrollToY, shootView, wake, withoutFloating } from './scroll.js'
import { compare } from './image.js'
import { blank, gridOf } from './arrive.js'

const COLOURS = ['#d6246c', '#1d5fd6'], GUTTER = 36, GAP = 10, WIDE = 1600
const tag = (text, fill, { px = 13, h = 20 } = {}) => { const w = Math.round(text.length * px * 0.62 + 10); return { w, h, svg: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="4" fill="${fill}"/><text x="${w / 2}" y="${h / 2 + px * 0.36}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="${px}" font-weight="700" fill="#fff">${text}</text></svg>`) } }
export { tag }

/**
 * @param o {scroll, sections, axis, canvas, width, height, vh, given}
 * given: {handle: png} for sections already photographed, because what they show leaves again when they are out of view.
 * canvases, again: a section whose canvases (see arrive.js) came out blank is asked for once more with again(handle) -> png or null.
 * Returns {buf, scale, how, unseen:[handle], faded:[handle]}; the heading of a faded section was there but could not be seen. Pages with a fixed canvas, or that hijack scrolling, are
 * photographed by scrolling through them; the rest from one flat capture. Long scroll-driven sections are shown as moments.
 */
export async function overview(page, o) {
  const { scroll, sections, axis, width: W, height: H, vh } = o, budget = Date.now() + (o.budget || 45000), unseen = []
  const byView = axis === 'x' || o.canvas?.fixed || /virtual|element/.test(scroll.kind)
  // Which headings came into view, and which of them could be seen. Asked in the state each picture was taken in.
  const met = new Set(), shown = new Set(), look = async () => { for (const [h, on] of await page.evaluate(() => [...(window.__mpTitles || [])].flatMap(([h, e]) => { const r = e.getBoundingClientRect(); if (!e.isConnected || r.height < 2 || r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return []; let o = getComputedStyle(e).visibility === 'visible' ? 1 : 0; for (let p = e; p; p = p.parentElement || p.getRootNode().host) o *= +getComputedStyle(p).opacity; return [[h, o > 0.1]] }))) { met.add(h); if (on) shown.add(h) } }
  // Cut the page where sections start; bands that start together (a menu over a hero) share a segment.
  let segs = []
  if (axis === 'x') segs = sections.map(s => ({ tags: [s.handle], x: s.x, y0: 0, y1: vh, moments: 1 }))
  else {
    for (const s of sections) { const p = segs.at(-1); if (p && s.y - p.y0 < 40) { p.tags.push(s.handle); p.moments ||= s.moments } else segs.push({ tags: [s.handle], y0: s.y, moments: s.moments || 0 }) }
    if (!segs.length) segs.push({ tags: [], y0: 0, moments: 0 })
    segs[0].y0 = 0; segs.forEach((s, i) => { s.y1 = segs[i + 1]?.y0 ?? Math.max(H, s.y0 + 40) })
  }
  const tall = s => s.y1 - s.y0
  for (const s of segs) if (axis !== 'x') s.moments = (s.moments >= 1.8 && tall(s) > vh * 1.6) || (byView && tall(s) > vh * 4) ? Math.min(4, Math.max(2, Math.round(tall(s) / vh))) : 0
  if (axis !== 'x' && scroll.kind === 'none' && o.canvas?.share > 0.6) segs.forEach(s => { s.moments = 4; s.wheel = true })

  const drawn = segs.reduce((a, s) => a + (s.moments ? s.moments * vh : tall(s)), 0)
  let cols = 1, colW, scale
  for (; cols <= 6; cols++) { colW = Math.min(W, Math.floor((WIDE - GAP) / cols) - GUTTER - GAP); scale = colW / W; if (drawn * scale / cols <= 1500) break }
  cols = Math.min(cols, 6)
  const small = async buf => { const m = await sharp(buf).metadata(); return sharp(buf).resize({ width: Math.max(1, Math.round(m.width * scale)), kernel: 'lanczos3' }).flatten({ background: '#fff' }).png().toBuffer({ resolveWithObject: true }).then(r => ({ buf: r.data, w: r.info.width, h: r.info.height })) }

  const pieces = [] // {buf, w, h, tags, i, k?}
  for (const [i, s] of segs.entries()) { const b = !s.moments && axis !== 'x' && s.tags.length === 1 && o.given?.[s.tags[0]]; if (b) { pieces.push({ ...(await small(b)), tags: s.tags, i, y: s.y0 }); s.done = true } }
  if (!byView && segs.some(s => !s.moments && !s.done)) {
    // One viewport at a time, each shrunk at once, laid end to end and then cut where sections start.
    const flat = segs.filter(s => !s.moments && !s.done), parts = []
    const shot = async y => {
      const at = o.fixed ? 0 : Math.round(await scrollToY(page, scroll, y, { dwell: 40 }))
      if (!o.fixed) { await wake(page); await hold(page) }
      await look(); const top = Math.round(at * scale), full = Math.round((at + vh) * scale) - top, h = Math.max(1, Math.min(full, Math.round(H * scale) - top))
      parts.push({ input: await sharp(await steady(() => page.screenshot({ type: 'jpeg', quality: 92, animations: 'allow', caret: 'hide' }))).resize({ width: colW, height: full, fit: 'fill' }).extract({ left: 0, top: 0, width: colW, height: h }).png().toBuffer(), left: 0, top })
    }
    if (o.fixed) await shot(0)
    else await revealed(page, async () => {
      await shot(0)
      await withoutFloating(page, null, async () => { for (let y = vh; y < H; y += vh) if (flat.some(s => s.y1 > y && s.y0 < y + vh)) await shot(y) })
    })
    if (!o.fixed) await scrollToY(page, scroll, 0, { dwell: 60 })
    const long = await sharp({ create: { width: colW, height: Math.max(1, Math.round(H * scale)), channels: 3, background: '#fff' } }).composite(parts).raw().toBuffer({ resolveWithObject: true })
    for (const [i, s] of segs.entries()) if (!s.moments && !s.done) {
      const top = Math.round(s.y0 * scale), h = Math.min(long.info.height, Math.round(s.y1 * scale)) - top; if (h < 1) continue
      pieces.push({ buf: await sharp(long.data, { raw: long.info }).extract({ left: 0, top, width: colW, height: h }).png().toBuffer(), w: colW, h, tags: s.tags, i, y: s.y0 })
    }
  }
  const todo = segs.map((s, i) => ({ s, i })).filter(({ s }) => (byView && !s.done) || s.moments)
  if (todo.length) {
    const stops = [], take = async ({ s, i, k, n }, slow) => {
      if (Date.now() > budget) { if (!k) unseen.push(...s.tags); return }
      const from = axis === 'x' ? 0 : s.moments ? s.y0 + (tall(s) - vh) * k / Math.max(1, n - 1) : s.y0 + k * vh, to = Math.min(from, Math.max(0, H - vh))
      if (axis === 'x') await sideways(page, scroll, s.tags[0])
      const at = axis === 'x' ? 0 : await scrollToY(page, scroll, to, { dwell: 350 })
      if (axis !== 'x' && Math.abs(at - to) > vh * 0.6) { slow.push(i); if (!k) unseen.push(...s.tags); return }
      let b = (i > 0 || k > 0) && axis !== 'x' ? await withoutFloating(page, null, () => shootView(page), { pinned: !!s.moments }) : await shootView(page)
      await look(); if (!s.moments) { // keep only this segment's part of the view
        const top = Math.max(0, Math.round(from - at)), h = Math.round(Math.min(vh - top, s.y1 - from)); if (h < 4) return
        b = await sharp(b).extract({ left: 0, top, width: W, height: h }).png().toBuffer()
      }
      pieces.push({ ...(await small(b)), tags: k ? [] : s.tags, i, k: s.moments > 1 ? `${k + 1}/${n}` : '', y: from })
    }
    await thaw(page)
    for (const { s, i } of todo) {
      if (s.wheel) {
        let last = null
        for (let k = 0; k < s.moments && Date.now() < budget; k++) {
          if (k) { await page.mouse.move(W / 2, vh / 2); for (let j = 0; j < 8; j++) await page.mouse.wheel(0, 200); await sleep(1800) }
          const b = await shootView(page); if (last && (await compare(last, b)).changed < 0.03) break
          last = b; pieces.push({ ...(await small(b)), tags: k ? [] : s.tags, i, k: `${k + 1}`, y: k })
        }
        continue
      }
      const n = s.moments || Math.max(1, Math.ceil(tall(s) / vh - 0.05))
      for (let k = 0; k < n; k++) stops.push({ s, i, k, n })
    }
    // Every section once before any section twice, so a slow page still shows all of them when time runs out.
    const slow = []; for (const stop of stops.filter(t => !t.k)) await take(stop, slow)
    for (const stop of stops.filter(t => t.k && !slow.includes(t.i)).sort((a, b) => a.k - b.k || a.i - b.i)) await take(stop, slow)
    await scrollToY(page, scroll, 0, { dwell: 400 }); await freeze(page)
  }
  for (const p of pieces) {
    const s = segs[p.i], list = p.k || !p.tags.length || !o.again ? [] : p.tags.flatMap(t => o.canvases?.[t] || []); if (!list.length || Math.abs(p.h - tall(s) * scale) > 4) continue
    const clip = { x: 0, y: s.y0, width: W, height: tall(s) }, grid = await gridOf(p.buf, clip), dull = list.find(c => blank(grid, clip, c.box, c.words)); if (!dull) continue
    const b = await o.again(p.tags.at(-1)); if (b && p.tags.length === 1) Object.assign(p, await small(b))
  }
  pieces.sort((a, b) => a.i - b.i || a.y - b.y)
  return { buf: await sheet(pieces, segs, cols, colW), scale: Math.round(scale * 100) / 100, how: byView ? 'scrolled' : 'flat', moments: segs.some(s => s.moments), unseen, faded: [...met].filter(h => !shown.has(h) && !o.given?.[h]) }
}

/** Brings a panel of a sideways page to the middle by searching the scroll position. */
export async function sideways(page, scroll, handle) {
  const at = () => page.evaluate(h => { const r = document.querySelector(`[data-mp="${h}"]`).getBoundingClientRect(); return r.left + r.width / 2 - innerWidth / 2 }, handle)
  let y = await page.evaluate(() => scrollY), d = await at()
  for (let i = 0; i < 6 && Math.abs(d) > 8; i++) {
    const probe = i ? 0 : 100
    if (probe) { await scrollToY(page, scroll, y + probe * Math.sign(d) * (y < 100 && d < 0 ? 0 : 1), { dwell: 500 }); const y1 = await page.evaluate(() => scrollY), d1 = await at(); sideways.gain = Math.abs(d1 - d) > 5 ? (d - d1) / (y1 - y) : sideways.gain || 1; y = y1; d = d1 }
    await scrollToY(page, scroll, y + d / sideways.gain, { dwell: 700 })
    const y1 = await page.evaluate(() => scrollY); d = await at(); if (Math.abs(y1 - y) < 2) break; y = y1
  }
}

async function sheet(pieces, segs, cols, colW) {
  const place = colH => {
    const out = []; let c = 0, y = 0
    for (const p of pieces) {
      const gap = p.k ? 5 : 0; let from = 0
      while (from < p.h) {
        const left = p.h - from, room = colH - y
        if (left <= room) { out.push({ p, c, y, from, h: left }); y += left + gap; from = p.h } else if (!p.k && left > colH * 0.55 && room > colH * 0.22) { out.push({ p, c, y, from, h: Math.floor(room) }); from += Math.floor(room); c++; y = 0 } else if (y > 0) { c++; y = 0 } else { out.push({ p, c, y, from, h: Math.floor(Math.min(left, colH)) }); from += Math.floor(Math.min(left, colH)); if (from < p.h) { c++; y = 0 } else y = colH }
      }
    }
    return { out, used: c + 1 }
  }
  const total = pieces.reduce((a, p) => a + p.h + (p.k ? 5 : 0), 0) || 40
  let colH = Math.ceil(total / cols), plan = place(colH); while (plan.used > cols && colH < total) { colH = Math.ceil(colH * 1.04); plan = place(colH) }
  const height = Math.ceil(Math.max(40, ...plan.out.map(o => o.y + o.h))) + GAP * 2, width = plan.used * (colW + GUTTER + GAP) + GAP, comp = []
  const lastTag = new Map()
  for (const { p, c, y, from, h } of plan.out) {
    const x = GAP + c * (colW + GUTTER + GAP) + GUTTER, top = GAP + y, colour = COLOURS[p.i % 2]
    comp.push({ input: from || h < p.h ? await sharp(p.buf).extract({ left: 0, top: from, width: p.w, height: Math.max(1, h) }).png().toBuffer() : p.buf, left: x, top })
    comp.push({ input: { create: { width: 3, height: Math.max(1, h - 3), channels: 3, background: colour } }, left: x - 5, top })
    const names = from === 0 && p.tags.length ? p.tags : y === 0 && segs[p.i].tags.length ? [segs[p.i].tags.at(-1)] : []
    let ty = Math.max(top, lastTag.get(c) || 0)
    for (const t of names) { const g = tag(t, colour, { px: t.length > 3 ? 12 : 13 }); if (ty + g.h > height) break; comp.push({ input: g.svg, left: Math.max(0, x - 7 - g.w), top: ty }); ty += g.h + 2 }
    if (p.k) { const g = tag(p.k, '#71717a', { px: 10, h: 15 }); if (ty + g.h <= height) { comp.push({ input: g.svg, left: Math.max(0, x - 7 - g.w), top: ty }); ty += g.h + 2 } }
    lastTag.set(c, ty)
  }
  return sharp({ create: { width, height, channels: 3, background: '#e4e4e7' } }).composite(comp).png({ palette: false }).toBuffer()
}
