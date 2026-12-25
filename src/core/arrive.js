// A section is often not finished when it comes into view: a canvas mounts seconds later, numbers count up, parts take
// turns. This waits until it has arrived, and notes what came late, what goes on changing, and where a picture is missing.
import sharp from 'sharp'
import { sel } from './handles.js'
import { inPage } from './scan.js'
import { atRest, calm, heldAt, hold, holdAt, markHeld, position, scrollToY, scrollerOf, shootScaled, startOf } from './scroll.js'
import { lab } from './seen.js'
import { sleep } from './util.js'

/**
 * Brings `target` (a handle or selector) into view on a live page, waits until nothing new has turned up for a while, watches
 * what it does by itself, and leaves the page held still, scrolled to it, where the most of it can be seen: some headlines fade
 * out as one scrolls on, some scenes only fade in. Call it before photographing or measuring a section.
 *   session, store   remember the result per handle and width (session.arrivals), so that the wait is paid once. A remembered
 *                    section is only waited for again when what arrived then is missing now, which is usually not the case.
 *   limit            the longest wait for something to turn up, in ms. Watching what repeats can add about 4 seconds.
 *   fresh            true: watch again even if remembered.
 * Returns {ms, at, late, moves, empty, timedOut, cached, text}
 *   at      page y where it is held
 *   late    [{what: 'canvas'|'video'|'image'|'svg'|'frame'|'part', handle, w, h, after}]                   after: ms in view
 *   moves   [{what: 'states', handles, states, every, whole} | {what: 'loop'|'marquee'|'canvas'|'video'|'script'|'text', handles, every?}]
 *           `whole` is false when the round was not seen to its end, so there may be more states. Times in ms.
 *   empty   [{x, y, w, h, why, sure}]  large places with nothing in them (page coordinates). `sure`: the page holds them open for something; if false it may just be space
 *   faint   [{handle, w, h}]  canvases that are there but show next to nothing
 *   text    the same as sentences, for printing
 */
export async function arrive(page, target, { session, store, limit = 6000, fresh = false } = {}) {
  const css = /^[se]\d+$/.test(target) ? sel(target) : target, sec = session?.sections?.find(s => s.handle === target), roots = [css, ...(sec?.also || []).map(sel)]
  const vp = await page.evaluate(() => ({ w: innerWidth, h: innerHeight,
    still: window.__mp?.staticPage && window.__mp.frozen && !window.__mp.plans.length &&
      !document.getAnimations().length && document.fonts.status === 'loaded' }))
  const key = `${target}@${vp.w}`, known = !fresh && session?.arrivals?.[key], scroll = await scrollerOf(page)
  const box = await atRest(page, () => inPage(page, (L, roots) => roots.map(s => document.querySelector(s)).filter(Boolean).reduce((a, e) => L.join(a, L.box(e.getBoundingClientRect())), null), roots)); if (!box) return null
  const start = sec ? startOf(box, vp.h) : await startIn(page, css, session, vp)
  if (known) {
    // Still as it was left: nothing to wait for.
    const ready = () => inPage(page, present, { roots, want: known.has }), at = known.at ?? start
    const held = await heldAt(page); if (held !== null && Math.abs(held - at) < 40 && await ready()) { if (Math.abs(await position(page) - at) > 2) await scrollToY(page, scroll, at, { dwell: 0 }); return { ...known, cached: true } }
    await thaw(page); await scrollToY(page, scroll, at, { dwell: 0 })
    for (const t0 = Date.now(); Date.now() - t0 < Math.min(limit, known.ms + 1500) && !await ready();) await sleep(120)
    await calm(page, { atLeast: 300, limit: 1500 }); await toStart(page, known); await freeze(page); await markHeld(page, at); return { ...known, cached: true }
  }
  const t0 = Date.now(), out = { ms: 0, late: [], moves: [], empty: [], faint: [], timedOut: false }
  // A tall section is watched from several places, because parts only start once they are in view.
  const n = Math.min(4, Math.max(1, Math.ceil(box.h / vp.h - 0.25)))
  const stops = Array.from({ length: n }, (_, i) => i ? box.y + (box.h - vp.h) * i / (n - 1) : start)
  if (!fresh && vp.still) {
    // open ruled out scripts, media, animations and pending resources.
    // Keep the same scroll, blank-space checks and arrival record.
    // As in the full watch, check for empty space at the final stop.
    const last = stops.at(-1)
    out.at = await scrollToY(page, scroll, last, { dwell: 0 })
    await hold(page)
    out.empty = await inPage(page, blanks, { roots })
    if (last !== start) {
      out.at = await scrollToY(page, scroll, start, { dwell: 0 })
      await hold(page)
    }
    await markHeld(page, out.at)
    return finish()
  }
  const cdp = await page.context().newCDPSession(page)
  try {
    const views = []
    const before = await page.evaluate(() => (window.__mp?.plans || []).length), share = n === 1 ? limit : Math.max(2200, limit / n)
    await inPage(page, watch, { roots })
    for (const y of stops) {
      await thaw(page); await scrollToY(page, scroll, Math.max(0, y), { dwell: 0 })
      const at = await position(page), t = Date.now(), clip = { x: Math.max(0, box.x), y: Math.max(0, box.y - at), width: Math.min(vp.w, box.w), height: 0 }; clip.height = Math.min(vp.h, box.y + box.h - at) - clip.y; if (clip.height < 8 || clip.width < 8) continue
      await page.evaluate(() => window.__mpWatch.stop())
      let peak = null, grew = Date.now(), dull = []
      for (;;) {
        const now = Date.now(), shot = await sample(page, cdp, clip), holes = await inPage(page, blanks, { roots })
        // Whatever fades or grows in makes more stand out from the ground than ever before. A loop does so only once.
        if (peak === null || shot.mass > peak * 1.03 + 0.001) { if (peak !== null) grew = now; peak = shot.mass }
        // Asked last: a picture that mounts while the holes are being looked for must count as new, not as no hole.
        const s = await page.evaluate(() => window.__mpWatch.poll()), sure = holes.some(h => h.sure), quiet = Math.min(now - grew, s.quiet)
        if (now - t >= share) { out.timedOut ||= s.pending > 0 || quiet < 300; break }
        if (!s.pending && quiet >= (sure ? share : holes.length ? Math.min(share, 1800) : 1100)) {
          // A canvas can be there long before it draws.
          dull = (await inPage(page, pictures, { roots })).filter(p => blank(shot, clip, { ...p.box, y: p.box.y - at }, p.words.map(w => ({ ...w, y: w.y - at })))); if (!dull.length || quiet >= share * 0.6) break
        }
        await sleep(150)
      }
      for (const p of dull) if (!out.faint.some(f => f.handle === p.handle)) out.faint.push({ handle: p.handle, w: p.box.w, h: p.box.h })
      // What happens by itself once everything is there.
      const a = await sample(page, cdp, clip); await sleep(350); const b = await sample(page, cdp, clip)
      const live = await page.evaluate(cells => window.__mpWatch.moving(cells), changed(a, b, clip)); out.moves.push(...live)
      views.push({ y: at, ...await inPage(page, visible, { roots }) })
    }
    // Turns are watched on the page's own clock, run ahead: half a minute of them takes a few seconds.
    const turns = await page.evaluate(before => window.__mpWatch.turns(before), before); if (turns) out.moves.push(turns)
    await calm(page, { atLeast: 200, limit: 1500 })
    Object.assign(out, await page.evaluate(() => window.__mpWatch.end())); out.empty = await inPage(page, blanks, { roots }); out.moves = merge(out.moves)
    // Back to where a visitor meets it, and looked at again there, because by now everything has arrived. Another stop is better
    // only if clearly more of the words or pictures shows and nothing is lost for it.
    out.at = views[0]?.y ?? start
    if (views.length > 1) {
      const go = async v => { await scrollToY(page, scroll, v.y, { dwell: 0 }); let now; for (const t = Date.now(); Date.now() - t < 2500;) { await calm(page, { atLeast: 300, limit: 800 }); now = await inPage(page, visible, { roots }); if (now.words >= v.words * 0.97 && now.pictures >= v.pictures * 0.97) break } return now }
      const first = await go(views[0]), more = (v, k, by) => v[k] > first[k] * 1.1 + by, kept = (v, k) => v[k] >= first[k] * 0.9
      const best = views.slice(1).filter(v => more(v, 'words', 8000) && kept(v, 'pictures') || more(v, 'pictures', 60000) && kept(v, 'words')).sort((a, b) => b.words + b.pictures - a.words - a.pictures)[0]; if (best) { await go(best); out.at = best.y }
    }
  } finally { await freeze(page); await markHeld(page, out.at ?? await position(page)); await cdp.detach().catch(() => {}) }
  return finish()

  async function finish() {
    out.ms = Date.now() - t0; out.has = await inPage(page, count, { roots }); out.text = say(out, box)
    if (session) (session.arrivals ||= {})[key] = out
    if (session && store) { const s = store.read('sessions', session.name, 'session.json'); if (s?.openedAt === session.openedAt) store.write({ ...s, arrivals: { ...s.arrivals, [key]: out } }, 'sessions', session.name, 'session.json') }
    return { ...out, cached: false }
  }
}

/** Where to hold the page for something inside a section: with the section, as long as it can be seen from there. */
async function startIn(page, css, session, vp) {
  const { box, sec, own } = await atRest(page, () => inPage(page, (L, s) => { const e = document.querySelector(s), p = e.closest('[data-mp^="s"]'), b = k => L.box(k.getBoundingClientRect()); return { box: b(e), own: e.getAttribute('data-mp'), sec: p && p !== e ? { handle: p.getAttribute('data-mp'), box: b(p) } : null } }, css))
  const known = session?.arrivals?.[`${own}@${vp.w}`]?.at; if (known !== undefined) return known
  if (sec) { const y = session?.arrivals?.[`${sec.handle}@${vp.w}`]?.at ?? startOf(sec.box, vp.h); if (box.y >= y && box.y + box.h <= y + vp.h) return y }
  return startOf(box, vp.h)
}
/** Holds the page where `target` is best seen, without waiting for anything to arrive. For measuring how it looks. */
export async function meet(page, css, { session } = {}) {
  const y = await startIn(page, css, session, await page.evaluate(() => ({ w: innerWidth, h: innerHeight }))), held = await heldAt(page); if (held === null || Math.abs(held - y) > 40) await holdAt(page, await scrollerOf(page), y); return y
}

/** Sections that hold a large place open for something that is not there: [{handle, why, w, h}]. Cheap, and the page may be frozen. */
export async function unfinished(page, sections) {
  const out = []; for (const s of sections) if (s.height >= 260) { const [e] = (await inPage(page, blanks, { roots: [s.handle, ...(s.also || [])].map(sel) })).filter(e => e.sure); if (e) out.push({ handle: s.handle, why: e.why, w: e.w, h: e.h }) }
  return out
}
/** The large canvases of each section, for telling from a photograph whether they had drawn anything: {handle: [{handle, box, words}]}. */
export async function canvases(page, sections) {
  const out = {}; for (const s of sections) { const l = await inPage(page, pictures, { roots: [s.handle, ...(s.also || [])].map(sel) }); if (l.length) out[s.handle] = l }
  return out
}
const freeze = page => page.evaluate(() => window.__mp?.freeze()), thaw = page => page.evaluate(() => window.__mp?.thaw())

/** A small picture of the clip as a grid of colours, with how much stands out from its commonest one. */
const sample = async (page, cdp, clip) => gridOf(await shootScaled(page, cdp, clip, 0.25), clip)
export async function gridOf(shot, clip) {
  const source = shot.raw ? sharp(shot.input, { raw: shot.raw }) : sharp(shot)
  const W = 48, H = Math.max(4, Math.round(48 * clip.height / clip.width)), { data: px } = await source.removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }), cells = [], n = new Map()
  for (let i = 0; i < px.length; i += 3) { const c = [px[i], px[i + 1], px[i + 2]], k = c.map(v => v >> 3).join(); cells.push(lab(c)); n.set(k, [(n.get(k)?.[0] || 0) + 1, cells.length - 1]) }
  const ground = cells[[...n.values()].sort((a, b) => b[0] - a[0])[0][1]]
  return { W, H, cells, mass: cells.reduce((a, c) => a + Math.min(0.4, dist(c, ground)), 0) / cells.length }
}
/** True when nothing but the ground can be seen inside `box`, leaving out the words over it. An even area that stands out from what is around it is something. Boxes in the coordinates of the clip. */
export function blank(grid, clip, box, words = []) {
  const around = [], inside = (b, x, y, m = 0) => x >= b.x - m && x <= b.x + b.w + m && y >= b.y - m && y <= b.y + b.h + m, l = [], m = clip.width / grid.W
  grid.cells.forEach((c, i) => { const x = clip.x + (i % grid.W + 0.5) * m, y = clip.y + (Math.floor(i / grid.W) + 0.5) * clip.height / grid.H; if (words.some(w => inside(w, x, y, m))) return; if (inside(box, x, y)) l.push(c); else if (inside(box, x, y, m * 2.5) && !inside(box, x, y, m * 0.6)) around.push(c) }); if (l.length < 12) return false
  const commonest = l => { const n = new Map(); for (const c of l) { const k = c.map(v => Math.round(v * 40)).join(); n.set(k, [...(n.get(k) || []), c]) } return [...n.values()].sort((a, b) => b.length - a.length)[0][0] }
  const ground = commonest(l); if (around.length >= 6 && dist(commonest(around), ground) > 0.03) return false
  return l.filter(c => dist(c, ground) > 0.03).length < l.length * 0.015
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
/** Where two samples differ, as boxes in viewport coordinates. */
const changed = (a, b, clip) => a.cells.flatMap((c, i) => (dist(c, b.cells[i]) > 0.012 ? [{ x: clip.x + (i % a.W + 0.5) * clip.width / a.W, y: clip.y + (Math.floor(i / a.W) + 0.5) * clip.height / a.H }] : []))

const merge = list => { const out = []; for (const m of list) { const o = out.find(o => o.what === m.what && (m.what === 'states' || Math.abs((o.every || 0) - (m.every || 0)) < 300)); if (o) o.handles = [...new Set([...o.handles, ...m.handles])]; else out.push({ ...m }) } return out }
const secs = ms => (ms >= 950 ? `${Math.round(ms / 100) / 10}s`.replace('.0s', 's') : `${Math.round(ms / 10) * 10}ms`)
function say(r) {
  const out = [], of = l => (l.length ? ` (${l.slice(0, 5).join(' ')}${l.length > 5 ? ` and ${l.length - 5} more` : ''})` : ''), late = r.late.filter(l => l.after >= 700)
  const kinds = new Map(); for (const l of late) kinds.set(l.what, [...(kinds.get(l.what) || []), l])
  const NAME = { canvas: 'a canvas', video: 'a video', image: 'an image', svg: 'a drawing', frame: 'an embedded page', part: 'a part' }
  for (const [what, l] of kinds) out.push(l.length === 1 ? `${NAME[what]} (${l[0].handle}, ${l[0].w}x${l[0].h}) arrived after ${secs(l[0].after)}` : `${l.length} ${what === 'part' ? 'parts' : what + 's'} arrived late, the last after ${secs(Math.max(...l.map(x => x.after)))}${of(l.map(x => x.handle))}`)
  for (const m of r.moves) {
    const who = of(m.handles), n = m.handles.length
    out.push(m.what === 'states' ? `changes by itself: ${m.whole ? '' : 'at least '}${m.states} states, one every ${secs(m.every)}${who}`
      : m.what === 'marquee' ? `runs past endlessly${m.every ? `, ${secs(m.every)} a round` : ''}${who}` : m.what === 'loop' ? `${n > 1 ? `${n} loops` : 'a loop'}${m.every ? ` of ${secs(m.every)}` : ''} in CSS${who}`
      : m.what === 'canvas' ? `a canvas keeps moving${who}` : m.what === 'video' ? `a video plays${m.every ? `, ${secs(m.every)} long` : ''}${who}` : m.what === 'text' ? `text keeps counting${who}` : `animated by script${who}`)
  }
  for (const e of r.empty) if (e.sure) out.push(`a picture is probably missing: ${e.w}x${e.h} with nothing in it, ${e.why}`)
  for (const f of r.faint) out.push(`a canvas (${f.handle}, ${f.w}x${f.h}) is there but shows next to nothing`)
  if (r.timedOut) out.push('still loading when the wait ended, so this may be incomplete')
  return out
}

// ---- in the page ------------------------------------------------------------------------------
/** How much of the section can be seen as the page stands, wherever the window is: area of words and of pictures, each as far as it is faded in. */
function visible(L, { roots }) {
  const fades = new Map(), fade = e => { if (!e || e === document.documentElement) return 1; if (!fades.has(e)) fades.set(e, fade(e.parentElement || e.getRootNode().host) * +getComputedStyle(e).opacity); return fades.get(e) }
  const out = { words: 0, pictures: 0 }; for (const s of roots) { const e = document.querySelector(s), t = e && L.tree(e); if (t) L.walk(t, n => { if (n.own) out.words += n.own.length * parseFloat(n.cs.fontSize) ** 2 / 2 * fade(n.e); if (n.media) out.pictures += n.area * fade(n.e) }) }
  return out
}
/** What is there to be seen, so that a later visit can tell whether anything is missing. */
function count(L, { roots }) {
  let canvas = 0, video = 0, image = 0; for (const s of roots) { const t = document.querySelector(s) && L.tree(document.querySelector(s), { text: false }); if (t) L.walk(t, n => { if (n.media === 'canvas') canvas++; if (n.media === 'video') video++; if (n.media === 'img' && (n.e.complete && n.e.naturalWidth)) image++ }) }
  return { canvas, video, image }
}
function present(L, { roots, want }) {
  let canvas = 0, video = 0, image = 0; for (const s of roots) { const t = document.querySelector(s) && L.tree(document.querySelector(s), { text: false }); if (t) L.walk(t, n => { if (n.media === 'canvas') canvas++; if (n.media === 'video') video++; if (n.media === 'img' && (n.e.complete && n.e.naturalWidth)) image++ }) }
  return canvas >= want.canvas && video >= want.video && image >= want.image * 0.8
}

/** The canvases that take up a good part of the section, with the words that lie over or under them. */
export function pictures(L, { roots }) {
  const nodes = roots.map(s => document.querySelector(s)).filter(Boolean).map(e => L.tree(e)).filter(Boolean), out = [], words = []; if (!nodes.length) return []
  const R = nodes.reduce((a, n) => L.join(a, n.box), null)
  for (const r of nodes) L.walk(r, n => { if (n.textBox) words.push(n.textBox); if (n.media === 'canvas' && n.box.w * n.box.h > R.w * R.h * 0.12) out.push(n) })
  return out.map(n => { let e = n.e; while (e.getRootNode() !== document) e = e.getRootNode().host; if (!e.hasAttribute('data-mp')) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll('[data-mp^="e"]')].map(x => +x.getAttribute('data-mp').slice(1) || 0)) + 1; e.setAttribute('data-mp', 'e' + window.__mpN) } const box = Object.fromEntries(Object.entries(n.box).map(([k, v]) => [k, Math.round(v)])); return { handle: e.getAttribute('data-mp'), box, words: words.filter(w => w.x < box.x + box.w && w.x + w.w > box.x && w.y < box.y + box.h && w.y + w.h > box.y) } })
}

/** Large places with nothing in them. `sure` when the page holds a space open there: a spacer, or something still invisible. */
function blanks(L, { roots }) {
  const nodes = roots.map(s => document.querySelector(s)).filter(Boolean).map(e => L.tree(e)).filter(Boolean); if (!nodes.length) return []
  const R = nodes.reduce((a, n) => L.join(a, n.box), null), C = 40, cols = Math.max(1, Math.round(R.w / C)), rows = Math.max(1, Math.round(R.h / C)); if (R.h < 260 || rows > 400) return []
  const full = new Uint8Array(cols * rows), held = [], mark = b => { for (let y = Math.max(0, Math.floor((b.y - R.y) / C)); y < Math.min(rows, Math.ceil((b.y + b.h - R.y) / C)); y++) for (let x = Math.max(0, Math.floor((b.x - R.x) / C)); x < Math.min(cols, Math.ceil((b.x + b.w - R.x) / C)); x++) full[y * cols + x] = 1 }
  const fade = e => { let o = 1; for (let p = e; p && p !== document.body; p = p.parentElement) o *= +getComputedStyle(p).opacity; return o }
  for (const r of nodes) L.walk(r, n => {
    const big = n.box.w * n.box.h > R.w * R.h * 0.12 && n.box.h > 160
    if (n.media) { if (fade(n.e) > 0.05 && !(n.media === 'img' && !n.e.naturalWidth)) mark(n.box); else if (big) held.push({ b: n.box, why: n.media === 'img' ? 'an image that has not loaded' : `a ${n.media} that is still invisible` }); return }
    if (n.textBox) mark(n.textBox); if (n.input) mark(n.box)
    if (n.own || !(n.bg || n.border || n.shadow || n.bgImage)) { if (big && !n.chars && !n.ink && n !== r) held.push({ b: n.box, why: n.cs.aspectRatio !== 'auto' ? `an empty spacer of fixed proportions (${n.cs.aspectRatio.replace(/^auto /, '').replace(/ /g, '')})` : 'an empty box holds the space', soft: n.cs.aspectRatio === 'auto' || /absolute|fixed/.test(n.cs.position) }) } else if (n.box.w * n.box.h < R.w * R.h * 0.5) mark(n.box)
    if (big && n.count > 1 && +n.cs.opacity < 0.05) held.push({ b: n.box, why: 'a part that is still invisible' })
  })
  // The tallest run of rows that is empty nearly all the way across.
  let best = null; for (let y = 0, from = -1; y <= rows; y++) { let n = 0; if (y < rows) for (let x = 0; x < cols; x++) n += full[y * cols + x]; const free = y < rows && n <= cols * 0.05; if (free && from < 0) from = y; if (!free && from >= 0) { if (!best || y - from > best[1] - best[0]) best = [from, y]; from = -1 } }
  if (!best) return []; const b = { x: R.x, y: R.y + best[0] * C, w: R.w, h: Math.min(R.h, best[1] * C) - best[0] * C }; if (b.h < Math.max(240, Math.min(R.h, L.vh) * 0.3)) return []
  const inside = held.filter(h => Math.min(h.b.y + h.b.h, b.y + b.h) - Math.max(h.b.y, b.y) > b.h * 0.6).sort((a, c) => !!a.soft - !!c.soft)[0], at = inside && !inside.soft ? inside.b : b
  if (!inside && b.h < 320) return []
  return [{ x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.w), h: Math.round(at.h), why: inside ? inside.why : 'only space', sure: !!inside && !inside.soft }]
}

/** Starts watching. window.__mpWatch then answers: stop() at each place, poll(), moving(cells), turns(plans before), end(). */
function watch(L, { roots }) {
  window.__mpWatch?.off()
  const els = roots.map(s => document.querySelector(s)).filter(Boolean), clock = () => performance.now(), KIND = { CANVAS: 'canvas', VIDEO: 'video', IMG: 'image', SVG: 'svg', IFRAME: 'frame' }
  const all = () => { const out = []; const dig = r => { for (const e of r.querySelectorAll('*')) { out.push(e); const s = window.__mp?.shadow?.(e); if (s) dig(s) } }; els.forEach(dig); return out }
  const see = e => { const r = e.getBoundingClientRect(); if (r.width < 24 || r.height < 24 || !e.isConnected) return null; let o = 1; for (let p = e; p && p !== document.body; p = p.parentElement || p.getRootNode().host) { const c = getComputedStyle(p); o *= +c.opacity; if (c.visibility === 'hidden' || c.display === 'none') return null } return o > 0.1 ? r : null }
  const there = e => (e.tagName !== 'IMG' || (e.complete && e.naturalWidth > 0)) && (e.tagName !== 'VIDEO' || e.readyState >= 2 || !e.currentSrc)
  const inWindow = r => r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
  const media = () => all().filter(e => KIND[e.tagName.toUpperCase()] && !(e.tagName.toLowerCase() !== 'svg' && e.parentElement?.closest('svg')) && !e.ownerSVGElement)
  const known = new Set(media().filter(e => there(e) && see(e))), fresh = new Set(), late = [], log = [], ticks = new Map(), texts = new Map()
  const name = e => { while (e.getRootNode() !== document) e = e.getRootNode().host; if (!e.hasAttribute('data-mp')) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll('[data-mp^="e"]')].map(x => +x.getAttribute('data-mp').slice(1) || 0)) + 1; e.setAttribute('data-mp', 'e' + window.__mpN) } return e.getAttribute('data-mp') }
  let t0 = clock(), mounted = t0, W0 = els[0].getBoundingClientRect(), lead = false
  const seen = new MutationObserver(l => {
    const t = clock()
    for (const m of l) {
      if (m.type === 'childList') { for (const a of m.addedNodes) if (a.nodeType === 1) fresh.add(a); if ([...m.addedNodes].some(a => a.nodeType === 3)) log.push({ t, e: m.target, k: 'text' }) } else if (m.type === 'characterData') { const e = m.target.parentElement; if (e) log.push({ t, e, k: 'text' }) } else if (!m.attributeName.startsWith('data-mp')) {
        const says = /^(class|aria-|data-|hidden|open|src|href|checked|selected|value|inert|disabled)/.test(m.attributeName); if (!says) { /* where something is and how it is painted, not what state it is in */ const x = ticks.get(m.target) || []; x.push(t); if (x.length > 60) x.shift(); ticks.set(m.target, x); if (m.attributeName !== 'style') continue }
        log.push({ t, e: m.target, k: m.attributeName, was: m.oldValue, now: m.target.getAttribute(m.attributeName) }) } }
    if (log.length > 6000) log.splice(0, 2000)
  })
  const o = { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true }; for (const e of els) { seen.observe(e, o); for (const k of e.querySelectorAll('*')) { const s = window.__mp?.shadow?.(k); if (s) seen.observe(s, o) } }
  // Something that is written to many times a second is an animation, not a change of state.
  const busy = (e, since) => (ticks.get(e) || []).filter(t => t > since).length
  const often = e => { const t = log.filter(x => x.e === e && x.k === 'text').map(x => x.t); return t.length > 6 && t.at(-1) - t.at(-7) < 1500 }
  return void (window.__mpWatch = {
    off() { seen.disconnect() },
    stop() { t0 = clock(); mounted = t0 },
    poll() {
      const now = clock(); let pending = 0
      for (const e of media()) { if (known.has(e)) continue; const r = e.getBoundingClientRect(); if (!there(e)) { if (r.width > 24 && r.height > 24 && inWindow(r)) pending++; continue } const b = see(e); if (!b || !inWindow(b)) continue; known.add(e); mounted = now; if (b.width * b.height >= 3000) late.push({ e, what: KIND[e.tagName.toUpperCase()], after: Math.round(now - t0) }) }
      for (const e of fresh) { fresh.delete(e); const b = see(e); if (!b || b.width * b.height < innerWidth * 60 || !inWindow(b)) continue; mounted = now; if (!late.some(l => e.contains(l.e)) && ![...known].some(k => e.contains(k))) late.push({ e, what: 'part', after: Math.round(now - t0) }) }
      return { quiet: now - mounted, pending }
    },
    moving(cells) {
      const out = [], now = clock(), done = new Set(), put = (what, e, every, more) => { const k = name(e), o = out.find(x => x.what === what && Math.abs((x.every || 0) - (every || 0)) < 300); if (o) { if (!o.handles.includes(k)) o.handles.push(k) } else out.push({ what, handles: [k], ...(every && { every }), ...more }) }
      for (const a of document.getAnimations()) {
        const e = a.effect?.target, T = a.effect?.getComputedTiming(); if (!e || !els.some(r => r.contains(e)) || T.iterations !== Infinity || a.playState !== 'running' || a.timeline !== document.timeline || !see(e)) continue; done.add(e)
        const f = a.effect.getKeyframes(), x = k => { const v = f[k]?.transform || ''; return +(/translate(?:X|3d)?\(\s*(-?[\d.]+)/.exec(v)?.[1] || /matrix\(.*?, .*?, .*?, .*?, (-?[\d.]+)/.exec(v)?.[1] || 0) }, far = Math.abs(x(0) - x(f.length - 1)) || (f.some(k => /translate/.test(k.translate || '') || k.translate) ? 1 : 0), wide = e.scrollWidth > (e.parentElement?.clientWidth || 1e9) * 1.15
        put(far && wide ? 'marquee' : 'loop', e, Math.round(T.duration))
      }
      for (const e of media()) if (e.tagName === 'VIDEO' && !e.paused && !e.ended && see(e)) put('video', e, Math.round((e.duration || 0) * 1000) || undefined)
      for (const e of media()) if (e.tagName === 'CANVAS' && see(e)) { const r = e.getBoundingClientRect(); const hit = cells.filter(c => c.x > r.left && c.x < r.right && c.y > r.top && c.y < r.bottom).length; if (hit) put('canvas', e) }
      // Moved by script: the outermost elements written to on nearly every frame.
      const run = [...ticks.keys()].filter(e => e.isConnected && !done.has(e) && busy(e, now - 900) >= 8 && see(e)), tops = run.filter(e => !run.some(p => p !== e && p.contains(e)))
      for (const e of tops.slice(0, 40)) { const wide = e.scrollWidth > (e.parentElement?.clientWidth || 1e9) * 1.15 && /translate|matrix/.test(e.style.transform); put(wide ? 'marquee' : 'script', e) }
      for (const e of new Set(log.filter(x => x.k === 'text' && x.t > now - 1500).map(x => x.e))) if (e.isConnected && often(e) && see(e)) put('text', e)
      return out
    },
    async turns(before) {
      const sign = e => [...e.attributes].filter(a => /^(class|aria-|data-(?!mp))/.test(a.name)).map(a => a.name + a.value).join('|'), start = new Map(all().map(e => [e, sign(e)]))
      const mark = clock(), soon = () => (window.__mp?.plans || []).filter(p => p.ms >= 700 && p.ms <= 15000), timed = document.getAnimations().some(a => { const e = a.effect?.target, T = a.effect?.getComputedTiming(); return e && els.some(r => r.contains(e)) && a.playState === 'running' && a.timeline === document.timeline && T.endTime !== Infinity && T.endTime - (a.currentTime || 0) > 900 })
      const flips = since => log.filter(x => x.t > since && x.k !== 'text' && x.k !== 'style' && x.was !== x.now && x.e.isConnected && busy(x.e, x.t - 900) < 8)
      if (!window.__mp?.fast || !(flips(t0 + 900).length || timed || (window.__mp.plans.length > before && soon().length))) return null
      // Moments at which something changed state, and who.
      const rounds = () => { const out = []; for (const x of flips(mark)) { const r = out.at(-1); if (r && x.t - r.t < 450) r.l.push(x); else out.push({ t: x.t, l: [x] }) } return out }
      await window.__mp.fast(30000, { cap: 2800, until: () => rounds().length >= 13 || (clock() - mark > 16000 && !rounds().length) })
      const R = rounds(); if (R.length < 2) return null
      // Siblings that take turns: the same change, handed from one child of a parent to the next.
      const teams = new Map(); for (const r of R) for (const x of r.l) { const p = x.e.parentElement; if (!p) continue; const T = teams.get(p) || { p, kids: new Set(), at: [] }; T.kids.add(x.e); if (T.at.at(-1) !== r.t) T.at.push(r.t); teams.set(p, T) }
      const T = [...teams.values()].filter(T => T.kids.size > 1 && T.at.length > 1).sort((a, b) => b.at.length - a.at.length || b.p.getBoundingClientRect().width - a.p.getBoundingClientRect().width)[0], at = T?.at || R.map(r => r.t), gaps = at.slice(1).map((t, i) => t - at[i]).sort((a, b) => a - b), every = gaps[gaps.length >> 1]
      if (every < 500 || (!T && (R.length < 4 || gaps.at(-1) > gaps[0] * 1.6))) return null // one thing that changed now and then is not a cycle
      const peers = T && [...T.p.children].filter(k => k.tagName === [...T.kids][0].tagName), states = T ? Math.max(T.kids.size, 2) : 2
      // Back to where it was, so that the picture taken next shows the first turn.
      const odd = () => { const g = peers.map(sign); return g.findIndex(x => g.filter(y => y === x).length === 1) }, list = T ? peers.filter(k => T.kids.has(k)).slice(0, 12) : [], home = T && peers.findIndex(k => start.get(k) !== undefined && peers.filter(q => start.get(q) === start.get(k)).length === 1)
      if (T && home >= 0 && odd() !== home) await window.__mp.fast(states * every + 1000, { cap: 2500, until: () => odd() === home })
      return { what: 'states', ...(T && home >= 0 && list.length === peers.length && { first: home }), states, every: Math.round(every / 100) * 100, whole: !!T && at.length > T.kids.size, handles: T ? list.map(name) : [...new Set(R.flatMap(r => r.l.map(x => x.e)))].slice(0, 4).map(name) }
    },
    end() {
      this.poll(); seen.disconnect(); const R = r => ({ w: Math.round(r.width), h: Math.round(r.height) }); delete window.__mpWatch
      return { late: late.filter(l => l.e.isConnected && see(l.e)).sort((a, b) => a.after - b.after).slice(0, 24).map(l => ({ what: l.what, handle: name(l.e), ...R(l.e.getBoundingClientRect()), after: l.after })) }
    },
  })
}

/** A section that takes turns is always left at the turn it was first seen in, so that two pictures of it agree. */
async function toStart(page, known) {
  const m = known.moves.find(m => m.first !== undefined); if (!m) return
  await page.evaluate(async ({ handles, first, states, every }) => {
    const at = () => { const l = handles.map(h => document.querySelector(`[data-mp="${h}"]`)); if (l.some(e => !e)) return first; const g = l.map(e => [...e.attributes].filter(a => /^(class|aria-|data-(?!mp))/.test(a.name)).map(a => a.name + a.value).join('|')); return g.findIndex(x => g.filter(y => y === x).length === 1) }
    if (at() !== first) await window.__mp.fast(states * every + 1000, { cap: 2500, until: () => at() === first })
  }, m)
}
