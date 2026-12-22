// Shared by sweep, act and motion: getting onto the page, naming things, filming, saving.
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { freeze, settle, thaw } from './page.js'
import { atRest } from './scroll.js'
import { arrive } from './arrive.js'
import { ATTR, resolve, sel } from './handles.js'
import { sheet } from './image.js'
import { sleep, clip, UserError } from './util.js'

/**
 * The session's page at its own viewport with the target resolved to a handle.
 * Pages are held frozen between commands, even if the last one was killed before it could do that. With `live` the page
 * runs, and leave() holds it still again. With `settled` the section around the target has finished arriving, and `come` says
 * what in it goes on changing by itself.
 */
export async function enter(ctx, usage, { live = true, settled = false } = {}) {
  const { args, flags, store } = ctx
  if (!args[0]) throw new UserError(`Which element? ${usage}`)
  const session = store.session(flags.session), ref = flags.ref ? store.ref(flags.ref) : null
  const b = await ctx.browser(), page = await b.page(session), vp = session.viewport || { width: 1440, height: 900 }
  const now = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, frozen: !!window.__mp?.frozen })), resized = now.width !== vp.width || now.height !== vp.height
  // Interrupted commands must not leave a page running or at another width: it would slow down everything after it.
  const extra = [], bail = () => {
    // The command itself is still running; from here on its calls wait for ever, or it would resize against us.
    const own = { evaluate: page.evaluate.bind(page), setViewportSize: page.setViewportSize.bind(page) }; for (const k of ['evaluate', 'setViewportSize', 'screenshot', 'goto']) page[k] = () => new Promise(() => {})
    console.error('Interrupted. Putting the page back.'); console.error = () => {}
    Promise.race([putBack(own, vp, { limit: 1500 }).then(() => Promise.all(extra.map(f => f()))), sleep(4500)]).catch(() => {}).then(() => process.exit(143))
  }
  process.once('SIGTERM', bail); process.once('SIGINT', bail)
  if ((live && !settled) || resized) {
    await thaw(page); if (resized) await page.setViewportSize(vp)
    // Letting go delivers everything that was held back: scroll handlers, observers, timers. Let that pass before anyone measures.
    await beat(page, 250); if (resized) await settle(page, { quiet: 400, limit: 4000 })
    await ended(page)
    if (!live) await freeze(page)
  } else if (!now.frozen) await freeze(page)
  const handle = await resolve(page, args[0]); let come = null
  if (settled) {
    const section = await page.evaluate(s => document.querySelector(s).closest('[data-mp^="s"]')?.getAttribute('data-mp'), sel(handle))
    come = await arrive(page, section || handle, { session, store }); if (live) { await thaw(page); await beat(page, 250); await ended(page) }
  }
  return { b, page, come, onInterrupt: f => extra.push(f), session, ref, vp, handle, about: await atRest(page, () => about(page, handle)), scroll: session.scroll || { kind: 'document' }, leave: () => freeze(page).catch(() => {}) }
}

/**
 * Returns a page to its own size and holds it still. Sites mount different parts at different widths and those
 * animate in, so the page has to run for a moment first: frozen too early, they would stay invisible.
 * It must happen before disconnecting, because an emulated width ends with the connection that set it.
 */
export async function putBack(page, vp, { limit = 4000 } = {}) {
  await thaw(page); await page.setViewportSize(vp); await beat(page, 100, 4, limit)
  await settle(page, { quiet: 400, limit }); await ended(page, limit * 2)
  await freeze(page)
}

/**
 * Waits for time and for frames. A busy machine may draw nothing for a while, and then time alone proves nothing.
 * `limit` only guards against a page that draws nothing at all.
 */
export const beat = (page, ms, n = 4, limit = 8000) => Promise.race([sleep(limit + 2000), page.evaluate(([ms, n, limit]) => new Promise(done => {
  const raf = window.__mp?.raf || requestAnimationFrame, t0 = performance.now(); let k = 0
  const f = () => { const t = performance.now() - t0; ++k >= n && t >= ms || t > limit ? done() : raf(f) }; raf(f)
}), [ms, n, limit])])
/** Waits until the finite animations that are running now have ended. New ones that start meanwhile are the page's own life. */
const ended = (page, limit = 8000) => page.evaluate(limit => Promise.race([new Promise(r => setTimeout(r, limit)), Promise.allSettled(document.getAnimations().filter(a => a.playState === 'running' && (!a.timeline || a.timeline === document.timeline) && isFinite(a.effect?.getComputedTiming().endTime)).map(a => a.finished))]).then(() => {}), limit)

/** Short facts about an element, used in headings and to find it again on another page. */
export const about = (page, handle) => page.evaluate(([s]) => {
  const e = document.querySelector(s), r = e.getBoundingClientRect(), cls = String(e.className?.baseVal ?? e.className ?? '').trim().split(/\s+/).filter(Boolean), p = []
  for (let x = e; x && x !== document.documentElement; x = x.parentElement) { if (x === document.body) { p.unshift('body'); break } let n = 1; for (let q = x; (q = q.previousElementSibling);) if (q.localName === x.localName) n++; p.unshift(`${x.localName}:nth-of-type(${n})`) }
  const plain = cls.filter(c => !/[:[\]()/@!]/.test(c))
  return { path: p.join(' > ') || e.localName, tag: e.localName, id: e.id, cls, name: e.localName + (e.id && !/\d{3}|:/.test(e.id) ? '#' + e.id : '') + plain.slice(0, 2).map(c => '.' + c).join(''), text: (e.innerText || e.getAttribute('aria-label') || e.alt || '').replace(/\s+/g, ' ').trim().slice(0, 80), y: Math.round(r.top + scrollY), h: Math.round(r.height), w: Math.round(r.width), scrollY }
}, [sel(handle)])
/** Class names without the build hash that CSS modules add. */
export const dehash = s => String(s).replace(/\.[\w-]+/g, c => c.replace(/^\._?(?=[\w-]*[\dA-Z])[A-Za-z0-9][A-Za-z0-9_-]{4,6}_(?=[a-z])/, '.').replace(/-sc-[a-z0-9]+-\d+$/, '').replace(/__(?=[\w-]*[\dA-Z])(?![A-Z][a-z]+$)[A-Za-z0-9_-]{5,6}$/, ''))
/** An element name short enough to read: id if it has one, otherwise one or two classes. */
export const plain = name => { const s = dehash(name), c = s.split('.'); return c[0].includes('#') ? c[0] : s.length > 38 && c.length > 2 ? `${c[0]}.${c[1]}` : s }
export const title = (handle, a) => `${handle} ${plain(a.name)}${a.text ? ` "${clip(a.text, 36)}"` : ''}`

/** Finds the same element on a freshly loaded copy of the page and gives it the same handle. */
export const locate = (page, handle, a) => page.evaluate(([h, a, A]) => {
  const score = e => { const c = new Set(String(e.className?.baseVal ?? e.className ?? '').split(/\s+/)), hit = a.cls.filter(x => c.has(x)).length; return (a.id && e.id === a.id ? 2 : 0) + (a.cls.length ? hit / a.cls.length : c.size > 1 ? 0 : 0.6) + (a.text && (e.textContent || '').replace(/\s+/g, ' ').includes(a.text.slice(0, 24)) ? 0.7 : 0) }
  let e = null, best = 0; try { e = document.querySelector(a.path); best = e ? score(e) + 0.1 : 0; if (e && !a.id && !a.cls.length && !a.text) best = 1 } catch {} // nothing to compare but its place, as with a bare canvas
  if (best < 1.6) for (const x of document.getElementsByTagName(a.tag)) { const s = score(x); if (s > best + 1e-6) { best = s; e = x } }
  if (best < 0.9) return null
  if (!e) return null
  e.setAttribute(A, h); const r = e.getBoundingClientRect(); return { top: r.top + scrollY, height: r.height, width: r.width }
}, [handle, a, ATTR]).catch(() => null)

/** Records what the compositor shows, with times on the page's own clock. */
export async function camera(page) {
  const cdp = await page.context().newCDPSession(page), shots = []
  cdp.on('Page.screencastFrame', f => { if (shots.length < 900) shots.push({ wall: f.metadata.timestamp * 1000, y: f.metadata.scrollOffsetY, data: f.data }); cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {}) })
  const vp = page.viewportSize() || { width: 1440, height: 900 }
  return {
    start: () => cdp.send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: vp.width, maxHeight: vp.height, everyNthFrame: 1 }),
    async stop() { await cdp.send('Page.stopScreencast').catch(() => {}); const o = await page.evaluate(() => performance.timeOrigin); const out = shots.map(({ data, wall, y }) => ({ t: wall - o, y, buf: Buffer.from(data, 'base64') })); await cdp.detach().catch(() => {}); shots.length = 0; return out },
  }
}

/** Picks the frames where the picture changes: equal shares of the total change, first and last kept. */
export async function pickFrames(shots, { from, to, box, n = 8 }) {
  let list = shots.filter(s => s.t >= from - 60 && s.t <= to + 90); const before = shots.filter(s => s.t < from - 60).at(-1); if (before) list.unshift({ ...before, t: Math.max(before.t, from - 60) })
  if (!list.length) return []
  if (list.length > 90) { const k = list.length / 90; list = list.filter((_, i) => Math.floor(i / k) !== Math.floor((i - 1) / k)) }
  const small = await Promise.all(list.map(async s => { const m = await sharp(s.buf).metadata(), c = clampBox(box, m); return sharp(s.buf).extract(c).resize(72, 48, { fit: 'fill' }).greyscale().raw().toBuffer() }))
  // Root of the change, so one hard cut doesn't use up every frame, plus a little for time passing.
  const step = small.map((b, i) => { let d = 0; if (i) for (let k = 0; k < b.length; k++) d += Math.max(0, Math.abs(b[k] - small[i - 1][k]) - 2); return Math.sqrt(d) }), all = step.reduce((a, b) => a + b, 0), long = list.at(-1).t - list[0].t || 1
  const sum = [0]; for (let i = 1; i < list.length; i++) sum.push(sum[i - 1] + (all ? step[i] / all : 0) + 0.25 * (list[i].t - list[i - 1].t) / long)
  const total = all ? sum.at(-1) : 0, keep = new Set([0, list.length - 1])
  if (total > 0) for (let k = 1; k < n - 1; k++) { const i = sum.findIndex(v => v >= total * k / (n - 1)); if (i >= 0) keep.add(i) }
  return [...keep].sort((a, b) => a - b).map(i => list[i])
}
/** Does the picture inside a page box change over time? true, false, 'few' when too few pictures were taken to tell, or null when it was never in view. `box`: {x, y, w, h, fixed}. */
export async function drawsMotion(shots, box) {
  // Only frames at one scroll position can be compared, so take the position that was filmed longest.
  const by = new Map(); for (const s of shots) { const k = Math.round(s.y); by.set(k, [...(by.get(k) || []), s]) }
  const at = [...by].filter(([y]) => box.fixed || (box.y - y < 880 && box.y + box.h - y > 20)).sort((a, b) => b[1].length - a[1].length)[0]; if (!at) return null
  const [y, all] = at, list = all.filter((_, i) => i % Math.ceil(all.length / 12) === 0), small = []
  for (const s of list) { const m = await sharp(s.buf).metadata(), top = box.y - (box.fixed ? 0 : y), y0 = Math.max(0, top), y1 = Math.min(m.height, top + box.h), x0 = Math.max(0, box.x), x1 = Math.min(m.width, box.x + box.w); if (y1 - y0 < 8 || x1 - x0 < 8) return null; small.push(await sharp(s.buf).extract(clampBox({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, m)).resize(64, 40, { fit: 'fill' }).greyscale().raw().toBuffer()) }
  // Being painted, or pushed down by a late font, changes a picture once or twice. Something that moves keeps changing.
  let times = 0; for (let i = 1; i < small.length; i++) { let d = 0; for (let k = 0; k < small[i].length; k++) d += Math.abs(small[i][k] - small[i - 1][k]); if (d / small[i].length > 0.05) times++ }
  return times && small.length < 5 ? 'few' : times >= 3 && times >= (small.length - 1) * 0.4
}
export function clampBox(b, m) {
  const left = Math.max(0, Math.min(m.width - 8, Math.floor(b.x))), top = Math.max(0, Math.min(m.height - 8, Math.floor(b.y)))
  return { left, top, width: Math.max(8, Math.min(m.width - left, Math.ceil(b.width))), height: Math.max(8, Math.min(m.height - top, Math.ceil(b.height))) }
}
/** Labelled strip of crops. Columns follow the shape of the crop so small subjects stay large. */
export async function filmstrip(frames, box, label) {
  const items = []
  for (const f of frames) { const m = await sharp(f.buf).metadata(); items.push({ buf: await sharp(f.buf).extract(clampBox(box, m)).png().toBuffer(), label: label(f) }) }
  const r = box.width / box.height, cols = Math.min(items.length, r > 5 ? 2 : r > 1.2 ? 3 : r > 0.7 ? 4 : 5)
  return sheet(items, { cols })
}

/** Where images go: beside the reference when --ref is given, otherwise with the session. */
export function outFile(ctx, session, name) {
  return ctx.flags.ref ? ctx.store.file('refs', ctx.flags.ref, 'behaviour', name) : ctx.store.file('sessions', session.name, 'shots', name)
}
export const put = (file, buf) => { writeFileSync(file, buf); return file }
/** Adds one result to ref.behaviour without touching anything else in ref.json. Read again right before writing. */
export function keep(ctx, kind, key, data, images = []) {
  if (!ctx.flags.ref) return
  const dir = path.join(ctx.store.home, 'refs', ctx.flags.ref), r = ctx.store.ref(ctx.flags.ref)
  r.behaviour = { ...(r.behaviour || {}) }
  r.behaviour[kind] = { ...(r.behaviour[kind] || {}), [key]: { ...data, images: images.map(f => path.relative(dir, f)), at: new Date().toISOString() } }
  ctx.store.saveRef(r)
}
