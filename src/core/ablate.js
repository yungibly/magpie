// The ablation engine: hold one section still, swap an override stylesheet in and out, and measure what each swap does.
import sharp from 'sharp'
import { ATTR, sel } from './handles.js'
import { shootBox, scrollToY, position, live } from './scroll.js'
import { sideways } from './overview.js'
import { lab, survey, read, decide } from './decisions.js'
import { UserError, steady } from './util.js'

const STILL = 'data-mp-still', MAX_HEIGHT = 2600, SIGNALS = ['SIGINT', 'SIGTERM']
const disturbed = () => { throw new UserError('Something else changed this page while it was being measured. Run one command at a time on a session, then try again.') }

/** Declarations that beat the page's own, including its !important ones. */
export const cssOf = targets => targets.map(({ h, pseudo, css }) => {
  const s = `[${ATTR}="${h}"]:not(#_#_#_)`, stroke = css['--mp-stroke'], br = css['--mp-br'] // two things that can only be said about descendants
  return `${s}${pseudo ? '::' + pseudo : ''}{${Object.entries(css).map(([p, v]) => `${p}:${v}!important`).join(';')}}` + (stroke ? `${s} *{stroke-width:${stroke}!important}` : '') + (br ? `${s} br{display:${br}!important}` : '')
}).join('\n')

/**
 * One set of overrides out of several decisions. When two of them want the same property of the same element, the last
 * painter used to win, and the other looked as if it did nothing. So a decision about how things relate (one lit, the rest
 * held back) beats one about a plain value (which grey), and a mere compensation (`soft`) beats neither. A relation made
 * by copying (`like`) copies whatever its model has become. `withs` holds extra overrides needed only beside another decision.
 * Returns {targets, places, shares: Map(decision -> [decisions it still collides with])}.
 */
export function compose(list) {
  const ids = new Set(list.map(d => d.key.replace(/[:#].*/, ''))), all = new Map(), shares = new Map()
  const share = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) if (!shares.get(x)?.includes(y)) shares.set(x, [...(shares.get(x) || []), y]) }
  for (const d of list) for (const t of [...d.targets, ...Object.entries(d.withs || {}).filter(([k]) => ids.has(k)).flatMap(([, v]) => v)]) {
    const id = `${t.h}|${t.pseudo || ''}`; if (!all.has(id)) all.set(id, { h: t.h, pseudo: t.pseudo, css: {} })
    const { css } = all.get(id), rank = t.soft ? 0 : d.strong || d.hold === 'parent' ? 2 : 1
    for (const [p, v] of Object.entries(t.css)) {
      const was = css[p]; if (was && was.d !== d && String(was.v) !== String(v) && was.rank === rank && rank && !t.like && !was.like) share(was.d, d)
      if (!was || rank >= was.rank) { delete css[p]; css[p] = { v, rank, d, like: t.like } }
    }
  }
  for (const t of all.values()) for (const [p, e] of Object.entries(t.css)) { const model = e.like && all.get(`${e.like}|`)?.css[p]; e.now = model && !model.like ? model.v : e.v }
  return { shares, places: list.flatMap(d => d.places || []), targets: [...all.values()].map(({ h, pseudo, css }) => ({ h, ...(pseudo && { pseudo }), css: Object.fromEntries(Object.entries(css).map(([p, e]) => [p, e.now])) })) }
}

/**
 * Prepares a section for repeated screenshots. Returns {apply({targets, places}), shoot(), close()}.
 * Nothing in the page's DOM changes: overrides live in an adopted stylesheet that close() removes.
 * Sticky parts are photographed where they are laid out: a tall section is scrolled through and joined, and a title that
 * followed along would be in every piece. Which parts are sticky is asked again for every version, since that may be what
 * it changes. passing() lets them go, to see what a version does while the section scrolls by.
 * A place {els: [{h, scale, past?: [left, top, right, bottom] of what hangs out of it}], into: (rect, state) => box | null} shrinks things together into a box, wherever they are positioned from.
 */
export async function stage(page, handle, { width = 1440, height = 900, scroll = { kind: 'document' }, axis } = {}) {
  const cdp = await page.context().newCDPSession(page)
  const job = { busy: null, leaving: false }
  const close = async () => {
    job.leaving = true; for (const s of SIGNALS) process.off(s, quit)
    await page.evaluate(() => window.__mpAb?.close()).catch(() => {}); await page.setViewportSize({ width, height }).catch(() => {}); await cdp.detach().catch(() => {})
  }
  // Put the page back even when interrupted. A screenshot in progress has to finish first: killed halfway, Chromium leaves the window at the size of the picture.
  const quit = sig => { job.leaving = true; Promise.race([job.busy, new Promise(r => setTimeout(r, 2500))]).catch(() => {}).then(close).finally(() => process.exit(sig === 'SIGINT' ? 130 : 143)) }
  for (const s of SIGNALS) process.once(s, quit)
  try { return await prepareStage(page, handle, { width, height, scroll, axis, cdp, job, close }) }
  catch (e) { await close(); throw e }
}

async function prepareStage(page, handle, { width, height, scroll, axis, cdp, job, close }) {
  const root = sel(handle)
  await page.setViewportSize({ width, height })
  const hold = () => page.evaluate(([root, A, STILL, height]) => {
    window.__mp?.freeze()
    window.__mpAb?.close()
    const el = document.querySelector(root), scroll = [scrollX, scrollY], quiet = new CSSStyleSheet(), over = new CSSStyleSheet(), still = new CSSStyleSheet()
    quiet.replaceSync('html{overflow-anchor:none!important;scroll-behavior:auto!important}*,*::before,*::after{transition:none!important;caret-color:transparent!important}[data-mp-away]{visibility:hidden!important}')
    // A pinned header would sit on top of the section once it is scrolled into view.
    const away = [...document.querySelectorAll('body *')].filter(e => !e.contains(el) && !el.contains(e) && /fixed|sticky/.test(getComputedStyle(e).position)); for (const e of away) e.setAttribute('data-mp-away', '')
    still.replaceSync(`[${STILL}]:not(#_#_#_#_){position:relative!important;inset:auto!important;isolation:isolate!important}`) // sticky parts are stacking contexts
    // A section that is itself pinned stays so while all of it fits in the window; a taller one would show its top in every piece.
    const nodes = [], roots = [document], deep = r => { for (const e of r.querySelectorAll('*')) { nodes.push(e); if (e.shadowRoot) { roots.push(e.shadowRoot); deep(e.shadowRoot) } } }; deep(el)
    if (el.offsetHeight > height) for (let p = el; p; p = p.parentElement) nodes.push(p)
    for (const r of roots) r.adoptedStyleSheets = [...r.adoptedStyleSheets, ...(r === document ? [quiet, over] : []), still]
    const sticky = () => nodes.filter(e => getComputedStyle(e).position === 'sticky')
    const ab = window.__mpAb = { over, held: [], pins: '', rest(on) {
      for (const e of ab.held) e.removeAttribute(STILL)
      const list = sticky(); ab.pins = list.map(e => { const c = getComputedStyle(e); return [nodes.indexOf(e), c.top, c.bottom, c.left, c.right] }).join(); ab.held = on ? list : []; for (const e of ab.held) e.setAttribute(STILL, '')
    }, close() { ab.rest(false); for (const r of roots) r.adoptedStyleSheets = r.adoptedStyleSheets.filter(s => s !== quiet && s !== over && s !== still); for (const e of away) e.removeAttribute('data-mp-away'); scrollTo({ left: scroll[0], top: scroll[1], behavior: 'instant' }); delete window.__mpAb } }
    ab.sticks = sticky().length > 0; ab.rest(true)
    ab.follows = ab.sticks || el.getAnimations({ subtree: true }).some(a => a.timeline && a.timeline !== document.timeline) || nodes.some(e => /fixed/.test(getComputedStyle(e).backgroundAttachment))
  }, [root, ATTR, STILL, height])
  const pinned = axis === 'x' || scroll.kind === 'virtual' // where scrolling is scripted, bring it into view once and leave it
  if (pinned) await live(page, async () => axis === 'x' ? sideways(page, scroll, handle) : scrollToY(page, scroll, await position(page) + await page.evaluate(r => document.querySelector(r).getBoundingClientRect().top, root)))
  await hold()
  // On a busy machine a picture can still be decoding when the first shot is taken.
  await page.evaluate(root => Promise.race([Promise.all([...document.querySelectorAll(root + ' img')].filter(i => i.complete).map(i => i.decode?.().catch(() => {}))), new Promise(r => setTimeout(r, 3000))]), root)
  const handles = await page.evaluate(([root, A]) => { const r = document.querySelector(root); return [r, ...r.querySelectorAll(`[${A}]`)].map(e => e.getAttribute(A)) }, [root, ATTR])
  let blocks = [], covers = []
  const state = async css => job.leaving ? new Promise(() => {}) : (await page.evaluate(async ([root, A, handles, blocks, covers, css, pinned]) => {
    const ab = window.__mpAb, R = document.querySelector(root); if (!ab || !R) return null
    if (css !== null) { ab.over.replaceSync(css); if (ab.sticks || ab.held.length || /sticky/.test(css)) ab.rest(true) }
    await new Promise(r => (window.__mp?.raf || requestAnimationFrame)(r))
    if (document.fonts.status === 'loading') await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2000))])
    const pane = document.querySelector('[data-mp-scroll="element"]'), y = R.getBoundingClientRect().top
    if (pinned) {} else if (pane?.contains(R)) pane.scrollTop += y; else scrollTo({ top: y + scrollY, behavior: 'instant' })
    const rr = R.getBoundingClientRect()
    const at = new Map([R, ...R.querySelectorAll(`[${A}]`)].map(e => [e.getAttribute(A), e])), rects = []
    for (const h of handles) { const r = at.get(h)?.getBoundingClientRect(); rects.push(...(r ? [r.left - rr.left, r.top - rr.top, r.width, r.height].map(Math.round) : [0, 0, 0, 0])) }
    // What a person would call broken: text on top of text, text cut off, columns squeezed to a word, pictures gone.
    const wrong = [], range = document.createRange(), T = [], lines = {}
    const legible = h => { const e = at.get(h); if (!e?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; range.selectNodeContents(e); return range.getBoundingClientRect().width >= 1 }
    for (const [h, box, n, copies] of blocks) { const e = at.get(h); if (!e) continue; range.selectNodeContents(e); const r = range.getBoundingClientRect(); if (r.width < 1) { if (!copies.some(legible)) wrong.push(['gone', h]); continue }
      const size = parseFloat(getComputedStyle(e).fontSize), t = { h, e, r, size }; T.push(t)
      if (r.right > Math.min(innerWidth, rr.right) + 3 || r.left < Math.max(0, rr.left) - 3) wrong.push(['cut off', h])
      const tops = [...range.getClientRects()].filter(q => q.width > 1).map(q => q.bottom).sort((a, b) => a - b); lines[h] = tops.filter((y, i) => !i || y - tops[i - 1] > size * 0.6).length
      if (r.width < size * 4.5 && r.height > size * 5) wrong.push(['squeezed', h])
      if (n > 130 && lines[h] > 1 && r.width / (size * 0.48) > 110) wrong.push(['runs to over 110 characters a line', h])
      const b = box && at.get(box)?.getBoundingClientRect(); if (b && (r.right > b.right + 4 || r.left < b.left - 4 || r.bottom > b.bottom + 6)) wrong.push(['spills out', h])
      for (let q = e.parentElement; q && R.contains(q); q = q.parentElement) if (/hidden|clip/.test(getComputedStyle(q).overflowY)) { const c = q.getBoundingClientRect(); if (r.right > c.right + 3 && r.left < c.right - 3 || r.left < c.left - 3 && r.right > c.left + 3 || r.bottom > c.bottom + 4 && r.top < c.bottom || r.top < c.top - 4 && r.bottom > c.top) { wrong.push(['clipped', h]); break } } }
    // What a box around it hides does not lie on anything.
    const shown = ({ e, r }) => { const v = { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; for (let q = e; q && R.contains(q); q = q.parentElement) { const s = getComputedStyle(q), c = /hidden|clip/.test(s.overflowX + s.overflowY) && q.getBoundingClientRect(); if (!c) continue; if (/hidden|clip/.test(s.overflowX)) { v.left = Math.max(v.left, c.left); v.right = Math.min(v.right, c.right) } if (/hidden|clip/.test(s.overflowY)) { v.top = Math.max(v.top, c.top); v.bottom = Math.min(v.bottom, c.bottom) } } return { ...v, width: v.right - v.left, height: v.bottom - v.top } }
    for (const t of T) t.v = shown(t)
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) { const a = T[i].v, b = T[j].v, w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
      if (w > 4 && h > 4 && w * h > 0.12 * Math.min(a.width * a.height, b.width * b.height) && !T[i].e.contains(T[j].e) && !T[j].e.contains(T[i].e)) wrong.push(['overlaps', T[i].h, T[j].h]) }
    for (const [h, m] of covers) { const t = T.find(t => t.h === h), q = at.get(m); if (!t || !q || getComputedStyle(q).visibility === 'hidden') continue; const a = t.r, k = q.getBoundingClientRect(), b = { left: k.left, top: k.top, right: k.right, bottom: k.bottom }
      for (let p = q.parentElement; p && R.contains(p); p = p.parentElement) if (/hidden|clip/.test(getComputedStyle(p).overflowY)) { const c = p.getBoundingClientRect(); b.left = Math.max(b.left, c.left); b.top = Math.max(b.top, c.top); b.right = Math.min(b.right, c.right); b.bottom = Math.min(b.bottom, c.bottom) }
      if (Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 0.12 * a.width * a.height) wrong.push(['ends up behind a picture', h, m]) }
    return { rects, lines, wrong: wrong.map(w => w.join(' ')), top: rr.top, clip: { x: Math.max(0, rr.left), y: rr.top + scrollY, width: Math.min(rr.width, innerWidth - Math.max(0, rr.left)), height: rr.height }, sx: scrollX, vh: innerHeight, pins: ab.pins, follows: ab.follows || !!ab.pins }
  }, [root, ATTR, handles, blocks, covers, css, pinned])) || disturbed()
  const spot = new Map(handles.map((h, i) => [h, i])), rect = (s, h) => { const i = spot.get(h) * 4; return i >= 0 && s.rects[i + 2] ? { x: s.rects[i], y: s.rects[i + 1], w: s.rects[i + 2], h: s.rects[i + 3] } : null }

  // Never photograph past the viewport: Chromium resizes the page to 1x1 and back for that, which re-runs a live page's
  // layout code. A section taller than the window is either given a taller window, once, or scrolled through and joined.
  let last = await state('')
  const shoot = () => (job.busy = take())
  const take = async () => {
    const { clip, top, vh, sx } = last, h = Math.min(MAX_HEIGHT, Math.max(1, Math.round(clip.height))), w = Math.max(1, Math.round(clip.width))
    const png = top >= -1 && top + h <= vh + 1
      ? Buffer.from((await steady(() => cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true, captureBeyondViewport: false, clip: { x: Math.round(clip.x + sx), y: Math.round(clip.y), width: w, height: h, scale: 1 } }))).data, 'base64')
      : await shootBox(page, scroll, { x: clip.x, y: await position(page) + top, w, h }) || disturbed()
    const { data: px, info } = await sharp(png).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
    return { png, px, width: info.width, height: info.height, rects: last.rects }
  }
  /** The window with the page scrolled to y and nothing held back. */
  const still = async (y, css) => {
    if (job.leaving) return new Promise(() => {})
    await page.evaluate(css => { const ab = window.__mpAb; ab.over.replaceSync(css); ab.rest(false) }, css)
    const png = await (job.busy = shootBox(page, scroll, { x: film.x, y, w: film.w, h: height })) || disturbed(), { data: px, info } = await sharp(png).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
    return { png, px, width: info.width, height: info.height, rects: [] }
  }
  let first = last, tall = false, film = null
  if (!pinned && scroll.kind === 'document' && (first.clip.height > height || first.top < 0)) {
    const before = await shoot()
    await page.setViewportSize({ width, height: Math.min(MAX_HEIGHT + 400, Math.ceil(first.clip.height * 1.25) + 40) })
    last = await state(null); const after = last.rects.every((v, i) => Math.abs(v - first.rects[i]) <= 1) && await shoot()
    if (after && diff(before, after).changed < 0.002) { first = last; tall = true } else { await page.setViewportSize({ width, height }); first = last = await state(null) }
  }
  return {
    handles, tall, get first() { return first }, get cut() { return first.clip.height > MAX_HEIGHT ? MAX_HEIGHT : null },
    /**
     * Text blocks to watch for breakage: [handle, handle of the box they must stay in, characters, handles of its copies in the
     * same place], and pairs [text, picture painted above it]. Returns a test: is something that is wrong now no fault of the version? It was so before, or the text could
     * not be read before either, as in a window that shows an interface scaled down.
     */
    async watch(list, over = []) { blocks = list; covers = over; last = first = await state('')
      const tiny = new Set(await page.evaluate(([A, list]) => list.filter(h => { const e = document.querySelector(`[${A}="${h}"]`), k = e?.offsetWidth ? e.getBoundingClientRect().width / e.offsetWidth : 1; return k < 0.85 && k * parseFloat(getComputedStyle(e).fontSize) < 10 }), [ATTR, list.map(b => b[0])]))
      const EDGE = /^(cut off|clipped|spills out|squeezed|gone) (\S+)/, already = new Set(first.wrong), cut = new Set(first.wrong.map(w => EDGE.exec(w)?.[2])); return w => { const [, how, h] = EDGE.exec(w) || []; return already.has(w) || !!h && (tiny.has(h) || how !== 'gone' && cut.has(h)) }
    },
    /** Applies overrides and puts things in their places. The result says what is wrong with it, and in `css` what was needed. */
    async apply({ targets, places = [] }) {
      last = await state(cssOf(targets)); const put = [], lost = []
      for (const p of places) {
        const now = p.els.map(e => rect(last, e.h)), seen = now.map((r, i) => { const [l, t, R, b] = p.els[i].past || [0, 0, 0, 0]; return r && { x: r.x - l, y: r.y - t, w: r.w + l + R, h: r.h + t + b } }).filter(Boolean); if (!seen.length) continue
        const x = Math.min(...seen.map(r => r.x)), y = Math.min(...seen.map(r => r.y)), w = Math.max(...seen.map(r => r.x + r.w)) - x, h = Math.max(...seen.map(r => r.y + r.h)) - y, to = p.into(q => rect(last, q), { x, y, w, h })
        if (!to) { lost.push(`cannot be placed ${p.els[0].h}`); continue }
        const k = Math.min(1, to.w / w, to.h / h), x1 = to.x + (to.w - w * k) / 2, y1 = to.y + (to.h - h * k) / 2
        p.els.forEach((e, i) => { if (now[i]) put.push({ h: e.h, more: p.css?.(k) || {}, k: k * (e.scale || 1), to: { x: x1 + (now[i].x - x) * k, y: y1 + (now[i].y - y) * k }, t: { x: 0, y: 0 } }) })
      }
      const moved = () => [...targets, ...put.map(m => ({ h: m.h, css: { ...m.more, scale: String(+m.k.toFixed(5)), translate: `${m.t.x.toFixed(1)}px ${m.t.y.toFixed(1)}px` } }))]
      // Where it lands depends on origins and transforms around it, so look, correct, and look again.
      if (put.length) { last = await state(cssOf(moved())); let from = last
        for (const m of put) { const r = rect(from, m.h); if (r) m.t = { x: m.to.x - r.x, y: m.to.y - r.y } }
        last = await state(cssOf(moved()))
        const off = m => { const r = rect(last, m.h); return r && (Math.abs(r.x - m.to.x) > 2 || Math.abs(r.y - m.to.y) > 2) }
        if (put.some(off)) { for (const m of put.filter(off)) { const a = rect(from, m.h), b = rect(last, m.h); for (const c of ['x', 'y']) if (Math.abs(b[c] - a[c]) > 1) m.t[c] *= (m.to[c] - a[c]) / (b[c] - a[c]) } last = await state(cssOf(moved())) }
        lost.push(...put.filter(off).map(m => `cannot be placed ${m.h}`)) }
      return (last = { ...last, wrong: [...last.wrong, ...lost], targets: moved() })
    },
    rect: h => rect(last, h),
    async clear() { last = await state(''); return last },
    shoot,
    /**
     * What a set of overrides does while the section scrolls by, with sticky parts free to stick. Finds the moment that
     * differs most from the original: {at: pixels into the section, a, b, m, box: the part of the window it fills}, or {why} it could not be done, or {looked}, the number of places without a difference.
     * Comes last: it leaves the window at its usual size, wherever it scrolled to.
     */
    async passing(css) {
      if (pinned) return { why: 'this page scrolls by script, so that could not be photographed' }
      if (!film) {
        await page.setViewportSize({ width, height }); last = await state('')
        const top = await position(page) + last.top, tall = last.clip.height, end = await page.evaluate(() => { const e = document.querySelector('[data-mp-scroll="element"]') || document.scrollingElement; return e.scrollHeight - e.clientHeight })
        const from = Math.max(0, top - height / 2), to = Math.min(end, top + tall - height / 4), n = Math.max(2, Math.min(10, Math.ceil((to - from) / (height / 2))))
        film = { top, tall, stops: to - from < 40 ? [] : Array.from({ length: n + 1 }, (_, i) => Math.round(from + (to - from) * i / n)), x: last.clip.x, w: Math.round(last.clip.width) }
        film.shots = []; for (const y of film.stops) film.shots.push(await still(y, ''))
      }
      if (!film.stops.length) return { why: 'there is no room to scroll here, so that could not be photographed' }
      let best = null
      for (const [i, y] of film.stops.entries()) { const a = film.shots[i], b = await still(y, css); if (a.height !== b.height) continue; const m = diff(a, b); if (m.score > (best?.m.score ?? 0)) best = { y, a, b, m } }
      if (!best || best.m.score < NOOP * 2) return { looked: film.stops.length }
      if (diff(best.a, await still(best.y, '')).score > best.m.score / 2) return { why: 'the section moves by itself while scrolling, so that could not be told apart' }
      const from = Math.max(0, Math.round(film.top - best.y)); return { at: Math.round(best.y - film.top), a: best.a, b: best.b, m: best.m, box: { x: 0, y: from, w: film.w, h: Math.min(height, Math.round(film.top + film.tall - best.y)) - from } }
    },
    close,
  }
}

const CELL = 16
/**
 * What a decision changed between two shots of the same elements, leaving out its knock-on effects. A heavier
 * heading that wraps pushes everything under it down, but only the heading has changed. So:
 *   - only the area of the decision's own targets (`scope`, indexes into rects) is counted;
 *   - each target is compared with itself in its new place;
 *   - with hold 'parent', a target is compared with the place it would have kept, so moving counts when moving is the point;
 *   - with hold 'gaps' or 'none', only the empty space itself counts: how much the gaps between targets, or the section's
 *     height, have changed. Otherwise a photograph that slides by a few pixels would outrank everything.
 * `score` is how much registers at a glance. It compares 16 and 48px patches by their average colour, so a heavier
 * heading reads as darker while letters that merely slid by a few pixels do not. It is a root mean square, so neither
 * a faint change over a large area nor a strong one in a corner wins alone. The rest are plain per-pixel numbers.
 */
export function diff(a, b, { parents, scope, hold = 'self' } = {}) {
  const n = a.rects.length / 4, dx = new Int16Array(n), dy = new Int16Array(n), held = new Uint8Array(n); let shifted = false, moved = a.height !== b.height || a.width !== b.width, far = 0
  if (parents) for (let i = 1; i < n; i++) {
    const p = Math.max(0, parents[i]), [ax, ay, aw, ah, bx, by, bw, bh] = [...a.rects.slice(i * 4, i * 4 + 4), ...b.rects.slice(i * 4, i * 4 + 4)]; if (ax !== bx || ay !== by || aw !== bw || ah !== bh) moved = true
    held[i] = hold !== 'none' && (held[p] || scope?.has(p) || (/parent|gaps/.test(hold) && scope?.has(i))) ? 1 : 0
    const own = aw && bw && !held[i]; dx[i] = own ? bx - ax : dx[p]; dy[i] = own ? by - ay : dy[p]
    if (dx[i] || dy[i]) shifted = true
    if (aw && bw) far = Math.max(far, Math.abs(by - ay), Math.abs(bx - ax))
  }
  const area = s => { if (!scope) return null; const cw = Math.ceil(s.width / CELL), ch = Math.ceil(s.height / CELL), m = new Uint8Array(cw * ch)
    for (let i = 0; i < n; i++) if (scope.has(i) || held[i]) { const [x, y, w, h] = s.rects.slice(i * 4, i * 4 + 4); if (w && h) for (let v = Math.max(0, Math.floor(y / CELL) - 1); v <= Math.min(ch - 1, Math.floor((y + h) / CELL) + 1); v++) m.fill(1, v * cw + Math.max(0, Math.floor(x / CELL) - 1), v * cw + Math.max(0, Math.min(cw, Math.floor((x + w) / CELL) + 2))) }
    return m }
  const go = (s, t, sign) => pass(s, t, shifted ? field(s, parents, dx, dy, sign) : null, area(s))
  const fwd = go(a, b, 1), back = moved ? go(b, a, -1) : fwd // seen from the other side too, or the place something moved to would be missed
  const m = (k, of) => (fwd[k] + back[k]) / (fwd[of] + back[of])
  const tone = Math.sqrt(m('soft2', 'cells')) * 0.4 + Math.sqrt(m('wide2', 'cells')) * 0.6, net = fwd.gross + back.gross ? m('net', 'gross') : 1
  // Where movement is not the point, change that is only text re-flowing counts for half. Padding is judged by the space it adds.
  const empty = px => 0.03 * Math.sqrt(px / a.height)
  const score = hold === 'none' ? empty(Math.abs(b.height - a.height)) : hold === 'gaps' ? empty(gaps(a, b, parents, scope)) : hold === 'parent' ? tone : tone * (0.5 + 0.5 * net)
  return { score, net, changed: m('changed', 'n'), distance: m('sum', 'n'), structure: m('ss', 'blocks'), touched: m('touched', 'cells'), pushed: far, height: b.height - a.height, grid: fwd.grid, gridB: back.grid, cw: Math.ceil(a.width / CELL), cwB: Math.ceil(b.width / CELL) }
}
/** How many pixels of vertical space opened or closed between neighbouring targets, each weighed by how wide it is. */
function gaps(a, b, parents, scope) {
  const last = new Map(); let sum = 0
  for (const i of [...scope].sort((p, q) => p - q)) { const [, ay, w, ah] = a.rects.slice(i * 4, i * 4 + 4), by = b.rects[i * 4 + 1], bh = b.rects[i * 4 + 3], p = parents[i]; if (!w || !ah) continue
    const was = last.get(p) || (p >= 0 && { a: a.rects[p * 4 + 1], b: b.rects[p * 4 + 1] }); if (was) sum += Math.abs((by - was.b) - (ay - was.a)) * w / a.width
    last.set(p, { a: ay + ah, b: by + bh }) }
  return sum
}
/** For every pixel of `s`, how far its element moved. Painted in document order, so the innermost element wins. */
function field(s, parents, dx, dy, sign) {
  const { width: W, height: H, rects } = s, fx = new Int16Array(W * H), fy = new Int16Array(W * H)
  for (let i = 1; i < dx.length; i++) {
    const p = Math.max(0, parents[i]); if (dx[i] === dx[p] && dy[i] === dy[p]) continue
    const x0 = Math.max(0, rects[i * 4]), y0 = Math.max(0, rects[i * 4 + 1]), x1 = Math.min(W, rects[i * 4] + rects[i * 4 + 2]), y1 = Math.min(H, rects[i * 4 + 1] + rects[i * 4 + 3])
    if (x1 > x0) for (let y = y0; y < y1; y++) { fx.fill(sign * dx[i], y * W + x0, y * W + x1); fy.fill(sign * dy[i], y * W + x0, y * W + x1) }
  }
  return { fx, fy }
}
const cache = new Map()
const lab3 = (r, g, b) => { const k = r << 16 | g << 8 | b; let v = cache.get(k); if (!v) { if (cache.size > 4e5) cache.clear(); cache.set(k, v = lab([r, g, b])) } return v }
function pass(a, b, f, area) {
  const { width: W, height: H, px: A } = a, B = b.px, W2 = b.width, H2 = b.height, cw = Math.ceil(W / CELL), ch = Math.ceil(H / CELL), grid = new Float32Array(cw * ch), tone = new Float32Array(cw * ch * 3)
  const bw = W >> 3, bh = H >> 3, dirty = new Uint8Array((bw + 1) * (bh + 1)), blank = filler(b); let changed = 0, sum = 0
  const look = (x, y) => (x >= 0 && y >= 0 && x < W2 && y < H2 ? (y * W2 + x) * 3 : -1)
  const at = (x, y) => { const i = y * W + x; return f ? look(x + f.fx[i], y + f.fy[i]) : look(x, y) }
  const same = (p, q) => (q < 0 ? A[p] === blank[0] && A[p + 1] === blank[1] && A[p + 2] === blank[2] : A[p] === B[q] && A[p + 1] === B[q + 1] && A[p + 2] === B[q + 2])
  const col = q => (q < 0 ? lab3(blank[0], blank[1], blank[2]) : lab3(B[q], B[q + 1], B[q + 2])), dist = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])
  for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p += 3) {
    const k = ((y / CELL) | 0) * cw + ((x / CELL) | 0); if (area && !area[k]) continue
    const q = at(x, y); if (same(p, q)) continue
    const u = lab3(A[p], A[p + 1], A[p + 2]); let v = col(q), d = dist(u, v)
    if (f && (f.fx[y * W + x] || f.fy[y * W + x])) { const w = col(look(x, y)), e = dist(u, w); if (e < d) { v = w; d = e } } // a backdrop that stayed put while the text over it moved
    if (d < 0.004) continue
    sum += d; if (d > 0.04) changed++
    grid[k] += d; for (let j = 0; j < 3; j++) tone[k * 3 + j] += u[j] - v[j]; dirty[(y >> 3) * (bw + 1) + (x >> 3)] = 1
  }
  let ss = 0; const C1 = 1e-4, C2 = 9e-4
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    if (!dirty[y * (bw + 1) + x]) { ss++; continue }
    let ma = 0, mb = 0, aa = 0, bb = 0, ab = 0
    for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { const X = x * 8 + u, Y = y * 8 + v, i = (Y * W + X) * 3, s = lab3(A[i], A[i + 1], A[i + 2])[0], t = col(at(X, Y))[0]; ma += s; mb += t; aa += s * s; bb += t * t; ab += s * t }
    ma /= 64; mb /= 64; const va = aa / 64 - ma * ma, vb = bb / 64 - mb * mb, c = ab / 64 - ma * mb
    ss += ((2 * ma * mb + C1) * (2 * c + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2))
  }
  let touched = 0, soft2 = 0
  for (let i = 0; i < grid.length; i++) { const f = grid[i] / 256, s = Math.hypot(tone[i * 3], tone[i * 3 + 1], tone[i * 3 + 2]) / 256; soft2 += s * s; grid[i] = s + f * 0.25; if (grid[i] > 0.01) touched++ }
  // The same at 48px patches, wider than a headline's letters. `net` is how much of the change is left when it is summed
  // over the whole area: a bolder heading adds ink, while a line that merely breaks elsewhere only moves it.
  let wide2 = 0, gross = 0; const all = [0, 0, 0]
  for (let y = 0; y < ch; y += 3) for (let x = 0; x < cw; x += 3) {
    const t = [0, 0, 0]; for (let v = y; v < Math.min(ch, y + 3); v++) for (let u = x; u < Math.min(cw, x + 3); u++) for (let j = 0; j < 3; j++) t[j] += tone[(v * cw + u) * 3 + j]
    const len = Math.hypot(...t); gross += len; for (let j = 0; j < 3; j++) all[j] += t[j]; wide2 += 9 * (len / (256 * 9)) ** 2
  }
  return { n: W * H, changed, sum, ss, blocks: Math.max(1, bw * bh), grid, touched, soft2, wide2, net: Math.hypot(...all), gross, cells: cw * ch }
}
/** The commonest colour: what "nothing here" looks like in this section. */
const filler = s => { if (s.blank) return s.blank; const m = new Map(); for (let i = 0; i < s.px.length; i += 3 * 97) { const k = s.px[i] << 16 | s.px[i + 1] << 8 | s.px[i + 2]; m.set(k, (m.get(k) || 0) + 1) } const k = [...m].sort((a, b) => b[1] - a[1])[0]?.[0] || 0; return (s.blank = [k >> 16, k >> 8 & 255, k & 255]) }

export const NOOP = 0.0004 // below this a change cannot be seen even when you know where to look
/** What decides the order: how much shows in the picture that is judged, at rest or, where that is all there is, while scrolling. */
const worth = d => (d.passing || d).m.score
/** The box a text block has to stay inside, if any. */
const container = b => { for (let q = b.el; q; q = q.parent) if (q.kind) return q.h; return null }
/** The same words set again in the same place, as for a layer over a picture: while one of them shows, nothing is gone. */
const copies = (F, b) => { const words = q => q.text.replace(/\s+/g, ''), [x, y, w, h] = b.r, own = words(b); return F.blocks.filter(q => q !== b && words(q) === own && Math.min(x + w, q.r[0] + q.r[2]) - Math.max(x, q.r[0]) > w / 2 && Math.min(y + h, q.r[1] + q.r[3]) - Math.max(y, q.r[1]) > h / 2).map(q => q.el.h) }
/**
 * Why another weight or style cannot be seen here: the page has no file for it. A browser fakes a bold or a slant that is
 * missing, but shows an upright as the italic and a light as the regular, so nothing changes and that proves nothing.
 */
function lacks(F, d) {
  const say = new Set(), slanted = s => /italic|oblique/.test(s), num = v => ({ normal: 400, bold: 700 })[v] || +v
  for (const { h, pseudo, css } of d.targets) {
    const e = F.els.find(e => e.h === h), to = css['font-style'], w = num(css['font-weight']); if (!e || pseudo || !to && !w) continue
    const name = (css['font-family'] || e.get('font-family')).split(',')[0].replace(/["']/g, '').trim(), all = F.faces?.[name]; if (!all) continue
    const style = to || e.get('font-style'), fits = all.filter(f => slanted(f[1]) === slanted(style)), has = fits.some(f => { const [a, b = a] = f[0].split(' ').map(num); return w >= a && w <= b })
    if (to && !slanted(to) && slanted(e.get('font-style')) && !fits.length) say.add(`${name} is there in italic only`)
    else if (w && w !== +e.get('font-weight') && !has) say.add(`${name} has no file for weight ${w}`)
  }
  return [...say].join(', and ')
}
/** Pictures that text could slide under. */
const lids = F => { const m = F.els.filter(e => (e.media || e.artRoot || e.tag === 'svg') && F.seen(e) && F.area(e) > 20000); return F.blocks.filter(b => !b.art && !b.twin).flatMap(b => m.filter(e => !F.isIn(b.el, e) && F.above(e, b.o)).map(e => [b.el.h, e.h])) }

/**
 * Finds a section's decisions, undoes each one in turn, and measures what that does.
 *   decisions  kept, by reach: {key, facet, title, …, reach, lift, shots:{with, without}, rival}
 *   idle       tried but nothing changed, with `lack` if that is only for want of a font file;  broken  the generic version did not hold together, so the comparison would be unfair
 *   bland      everything generic at once;  few  how much of the way back the strongest few take it
 *              An idea of the caller's own that shows more while scrolling than at rest has `passing`, see stage(). `m` stays the one at rest
 *   floor      the most an untouched section changed by itself: looked at twice before, once between and once after.
 *              Anything but ~0 means the page is still moving and the numbers include its movement
 * `tries(F)` returns decisions of the caller's own, {list}. They are measured like the rest and never dropped. With `known`,
 * a set of keys kept by an earlier run, only the tries are measured, against a generic version made of those.
 * `rivals` is how many of the strongest also get their rival, another good choice, photographed.
 */
export async function ablate(page, handle, { rules, facets, top = 12, few = 5, rivals = 6, view, kind, tries, known } = {}) {
  const st = await stage(page, handle, view), t0 = Date.now()
  try {
    const facts = await survey(page, handle), before = await st.shoot(), F = read(facts, before, { kind })
    const found = decide(F, rules, { facets }), { failed } = found, own = tries ? (await tries(F)).list : [], decisions = known ? own : [...found.decisions, ...own]
    const odd = await st.watch(F.blocks.filter(b => !b.art).map(b => [b.el.h, container(b), b.n, copies(F, b)]), lids(F)), was = st.first.lines, base = await st.shoot(), still = [diff(before, base)]
    const index = new Map(st.handles.map((h, i) => [h, i])), of = new Map(F.els.map(e => [e.h, e])), parents = st.handles.map((h, i) => { let p = of.get(h)?.parent; return p ? index.get(p.h) : i ? 0 : -1 })
    const scopeOf = d => new Set([...d.targets, ...(d.places || []).flatMap(p => p.els), ...(d.scope || []).map(h => ({ h }))].map(t => index.get(t.h)).filter(i => i !== undefined))
    const measure = (a, b, d) => diff(a, b, { parents, scope: scopeOf(d), hold: d.hold })
    const cropped = new Set(decisions.flatMap(d => d.crops || []).map(h => `clipped ${h}`)), faults = s => s.wrong.filter(w => !odd(w) && !cropped.has(w)).concat(s.clip.height > base.height * 1.8 + 320 ? ['nearly twice as tall'] : [])
    const blame = (d, bad) => broken.push({ title: d.title, key: d.key, fault: bad.replace(/ [se]\d+.*/, '') })
    /**
     * Applies one decision. New letterforms often add a line, and then the pair would show a line break instead, so a
     * heading that was wide enough before is made wide enough again.
     */
    const undo = async d => {
      const one = compose([d]); let s = await st.apply(one), bad = faults(s); const wraps = (d.keep || []).filter(h => s.lines[h] > was[h]); if (!wraps.length) return { s, bad }
      for (const k of [1.08, 1.2]) {
        const wide = wraps.map(h => ({ h, soft: true, css: { width: Math.ceil(st.rect(h).w * k) + 'px', 'max-width': 'none' } })), s2 = await st.apply(compose([{ ...d, targets: [...d.targets, ...wide] }]))
        if (!faults(s2).length && wraps.every(h => s2.lines[h] <= was[h])) { d.targets = [...d.targets, ...wide]; return { s: s2, bad: [] } }
      }
      return { s: (s = await st.apply(one)), bad: faults(s) }
    }

    const kept = [], idle = [], broken = []
    for (const d of decisions) {
      let { s, bad } = await undo(d); if (bad.length && d.instead) { Object.assign(d, d.instead); ({ s, bad } = await undo(d)) }
      if (bad.length && !d.own) { blame(d, bad[0]); continue }
      const shot = await st.shoot(), m = measure(base, shot, d); d.css = s.targets; if (bad.length) d.fault = bad[0].replace(/ [se]\d+.*/, '')
      const lack = m.score < NOOP && lacks(F, d); if (lack) d.lack = lack
      if (m.score < NOOP && !d.own) idle.push({ title: d.title, key: d.key, ...(lack && { lack }) }); else kept.push({ ...d, m, shot, none: m.score < NOOP, scrolls: s.pins !== st.first.pins || m.score < NOOP && s.follows })
      if (kept.filter(k => k.shot && !k.own).length > top) { kept.sort((a, b) => b.m.score - a.m.score); delete kept.findLast(k => k.shot && !k.own).shot } // a picture is 4MB or more; only the strongest are shown
    }
    kept.sort((a, b) => b.m.score - a.m.score); await st.clear(); still.push(diff(base, await st.shoot()))
    for (const d of kept.filter(d => d.shot && !d.own).slice(0, rivals)) {
      if (!d.rival) continue; const r = { ...d, withs: null, places: null, keep: null, ...d.rival }, { s, bad } = await undo(r); if (bad.length) continue
      const shot = await st.shoot(), m = measure(base, shot, r); if (m.score > 2 * NOOP && measure(d.shot, shot, r).score > 2 * NOOP) d.against = { title: r.title, shot, m, css: s.targets }
    }

    // Everything generic at once. Decisions join in order of reach; one that only breaks in company is left out.
    const plain = [], clash = [], stock = known ? found.decisions.filter(d => known.has(d.key)) : kept.filter(d => !d.own)
    for (const d of [...stock].sort((a, b) => (a.hold === 'parent') - (b.hold === 'parent'))) { const bad = faults(await st.apply(compose([...plain, d]))); (bad.length ? clash : plain).push(d) }
    const but = drop => compose(plain.filter(d => !drop.includes(d)))
    let bland = null, back = null
    if (plain.length > 1) {
      const all = compose(plain); await st.apply(all); bland = await st.shoot(); for (const [d, list] of all.shares) d.shares = list.map(x => x.key)
      for (const d of kept.filter(d => d.shot && !d.none)) if (d.own || plain.includes(d)) { const s = await st.apply(d.own ? compose([...plain, d]) : but([d])); d.lift = faults(s).length && !d.own ? null : measure(bland, await st.shoot(), d) }
      const lead = kept.filter(d => plain.includes(d)).slice(0, few)
      if (plain.length > few + 2) { await st.apply(but(lead)); back = { lead, shot: await st.shoot() } }
    }
    await st.clear(); still.push(diff(base, await st.shoot())); const floor = still.reduce((a, b) => (b.score > a.score ? b : a))
    // An idea about what sticks shows little or nothing at rest. Its reach stays what it is there; the pair is taken while scrolling.
    for (const d of kept.filter(d => d.own && d.scrolls)) { const p = await st.passing(cssOf(d.css)); if (!p.m) d.unseen = p; else if (p.m.score > d.m.score) { d.passing = p; d.none = false } }
    kept.sort((a, b) => worth(b) - worth(a))
    const gap = s => diff(base, s, { parents }).score // each part compared with itself, wherever it now sits
    return { F, base, kept, idle, broken, clash, failed, floor, index, seconds: (Date.now() - t0) / 1000, cut: st.cut, tall: st.tall,
      bland: bland && { shot: bland, ...diff(base, bland), closed: back && { by: back.lead, share: 1 - gap(back.shot) / gap(bland), shot: back.shot } } }
  } finally { await st.close() }
}
