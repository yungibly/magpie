// Reads a live section once per width: boxes, computed styles, text lines, the rules that apply, and a reference shot.
// Nothing after this step needs the live site.
import { LIB_SOURCE } from './distil-page.js'
import { PHASE_SOURCE } from './distil-phase.js'
import { placePseudos } from './distil-pseudo.js'
import { KEEP_SOURCE, note as remember, ready, here, regain } from './distil-keep.js'
import { arrive } from './arrive.js'
import { parseSheets, subject, specificity } from './distil-css.js'
import { freeze, thaw, frames } from './page.js'
import { sel } from './handles.js'
import { findScroller, scrollToY, position, shootBox, startOf } from './scroll.js'
import { sleep, steady, UserError } from './util.js'
import * as csstree from 'css-tree'
import sharp from 'sharp'

const HIDE = 'data-mp-off'
export const viewportFor = () => 900

const T = process.env.MAGPIE_TIME ? (l => { const n = Date.now(); console.error('  ' + l.padEnd(16), n - T.at, 'ms'); T.at = n }) : () => {}
T.at = Date.now()

/** Leaves the page thawed, scrolled where it was, at the last width. The caller puts it back to the session's size and settles it. */
export async function capture(page, handle, { widths, note = () => {}, session, store }) {
  const cdp = await page.context().newCDPSession(page), heads = []
  cdp.on('CSS.styleSheetAdded', e => heads.push(e.header))
  await page.evaluate(`window.__mpLib = ${LIB_SOURCE}; window.__mpPhase = ${PHASE_SOURCE}; window.__mpKeep = ${KEEP_SOURCE}`)
  if (!await remember(page, handle)) throw new UserError(`${handle} is not on the page any more: the site has replaced that part since.`)
  const root = sel(handle), snaps = [], shots = {}, frozen = {}, svgs = {}, notes = []
  let css, matched = [], names, moves = false, before = await page.evaluate(() => [scrollX, scrollY])
  try {
    await thaw(page) // an earlier command may have left it held
    await page.mouse.move(-50, -50) // or left the pointer on a card, which would then be photographed hovered
    await page.setViewportSize({ width: widths[0], height: viewportFor(widths[0]) })
    let scroll = await findScroller(page)
    await isolate(page, root)
    const one = async (i, seen) => {
      const w = widths[i]
      await page.setViewportSize({ width: w, height: viewportFor(w) })
      T('resize'); await calm(page, root, i ? 3000 : 5000); T('settle ' + w)
      // What fits in one screen when wide may need scrolling when narrow.
      if (i && scroll.kind === 'none' && await page.evaluate(() => (document.scrollingElement || document.documentElement).scrollHeight > innerHeight + 1)) scroll = await findScroller(page)
      if (!await here(page, handle)) { if (!await regain(page, handle)) return false; if (process.env.MAGPIE_DEBUG) console.error(`replaced on the way to ${w}`); await isolate(page, root); await calm(page, root, 3000) }
      await remember(page, handle); seen()
      // The shared step waits for parts that only mount after seconds in view, and says what goes on moving. It leaves the page held.
      const arrived = await arrive(page, handle, { session, store }); await thaw(page); T('arrive')
      // Seen where a visitor meets it: some headlines fade out as one scrolls on.
      const home = arrived?.at ?? startOf(await pageBox(page, root), viewportFor()); await reveal(page, root, scroll, home, arrived && !arrived.timedOut); T('reveal')
      const lies = await pageBox(page, root); if (beside(lies, w)) throw new UserError(besideText(handle, lies, widths, i))
      if (arrived?.moves.some(v => v.what !== 'states')) moves = true
      // Which values move, so that they can be put back at the other widths. A still section needs only a glance, a tall one several places.
      const watch = o => page.evaluate(([s, o]) => window.__mpPhase.watch(s, o), [root, o]), box = await pageBox(page, root), stops = !i && moves ? Math.min(4, Math.ceil(box.h / viewportFor() - 0.3)) : 1
      for (let k = 0; stops > 1 && k < stops; k++) { await scrollToY(page, scroll, box.y + (box.h - viewportFor()) * k / (stops - 1), { dwell: 0 }); await watch({ min: 2500, max: 4000, quiet: 1500 }) }
      if (stops > 1) await scrollToY(page, scroll, home, { dwell: 60 })
      await watch(i || stops > 1 ? { min: moves ? 600 : 400, max: 1500, quiet: 600 } : moves ? {} : { min: 400, max: 1500, quiet: 900 }); T('watch')
      await ready(page, handle)
      const { snap, shot, warn } = await photograph(page, root, scroll); T('snap+shot')
      if (!css) { css = await readCss(page, cdp, heads); names = null; T('css') }
      if (arrived) snap.arrived = { late: arrived.late, moves: arrived.moves, empty: arrived.empty, timedOut: arrived.timedOut, text: arrived.text }
      snap.moving = await page.evaluate(() => window.__mpPhase.report())
      snap.sig = snap.nodes.map(n => n.id + ':' + Object.entries(n.attrs).filter(([k]) => k !== 'style').map(([k, v]) => k + v).join('|')).join('\n')
      const same = snaps.find(s => s.sig === snap.sig)
      snap.hits = same ? same.hits : await matchRules(page, root, css, snap); T('match')
      if (!same) {
        names = usedVars(css, [...snaps, snap])
        snap.inlineVars = true
      }
      Object.assign(snap, await conditions(page, css, snap))
      const real = names.map(n => css.real.get(n) || n), plain = new Map(real.map((r, i) => [r, names[i]]))
      snap.vars = (await page.evaluate(([ids, n]) => window.__mpLib.vars(ids, n), [[...snap.up].reverse().concat(snap.nodes.filter(n => !snap.up.includes(n.id)).map(n => n.id)), real])).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).map(([k, v]) => [plain.get(k), v]))]); T('conds+vars')
      const still = await stills(page, root, scroll); T('stills')
      // Read right away: a page that re-renders itself may have replaced them by the next width.
      const ids = snap.nodes.filter(n => n.tag.toLowerCase() === 'svg' && !svgs[n.id]).map(n => n.id)
      const drawings = await page.evaluate(ids => Object.fromEntries(ids.filter(i => window.__mpLib.els[i]).map(i => [i, window.__mpLib.svgSource(window.__mpLib.els[i])])), ids)
      if (!await here(page, handle)) return // replaced on the way, so it was not one and the same section that was read
      if (warn) notes.push({ what: `at ${w}px, ${warn}`, why: 'the shot and the measurements may disagree there' })
      snaps.push(snap); shots[w] = shot; frozen[w] = still; Object.assign(svgs, drawings)
      await release(page); await unlay(page); await thaw(page); return true
    }
    // The site may put a fresh copy of the section in its place at any moment, also between measuring and photographing. Then what was read
    // at this width is worth nothing, whatever error it led to, and it is read again from the copy.
    for (let i = 0; i < widths.length; i++) for (let go = 1, met = !i && widths[0] === session?.viewport?.width; ; go++) {
      let fault = null; const done = await one(i, () => { met = true }).catch(e => { fault = e }); if (done) break
      const now = await here(page, handle), gone = () => new UserError(met ? swappedAway(widths, i) : vanished(widths, i)); if (done === false && !now) throw gone()
      if (now === null) throw /closed|crash|disconnected/i.test(fault?.message) ? fault : new UserError(`The page loaded itself anew while it was photographed, so nothing here can be trusted. Open it again: magpie open '${page.url().replace(/'/g, '%27')}'`)
      if (now && fault && (fault instanceof UserError || go > 1)) throw fault // once more for another error, since a section can be away for a moment only
      await release(page); await unlay(page); await thaw(page)
      if (!now && !await regain(page, handle)) throw gone()
      if (go === GOES) throw new UserError(`The site puts a new copy of the section in its place again and again at ${widths[i]}px: ${GOES} times while it was photographed. ${fewer(widths, i, 'Leave that width out')}, or take it once more: it may be calmer then.`)
      if (process.env.MAGPIE_DEBUG) console.error(`replaced at ${widths[i]}`, fault?.message.split('\n')[0] || '')
      await isolate(page, root)
    }
    const meta = await page.evaluate(() => ({ url: location.href, base: document.baseURI, title: document.title, lang: document.documentElement.lang, htmlSize: getComputedStyle(document.documentElement).fontSize, loaded: [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/^["']|["']$/g, '')) }))
    const behind = await page.evaluate(([s, H]) => { window.__mpLib.lay(); const r = document.querySelector(s)?.getBoundingClientRect(), out = []; if (!r) return out
      for (const e of document.querySelectorAll(`[${H}] canvas,[${H}] img,[${H}] video,canvas[${H}],img[${H}],video[${H}]`)) { const b = e.getBoundingClientRect(), a = Math.max(0, Math.min(r.right, b.right) - Math.max(r.left, b.left)) * Math.max(0, Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)); if (a > r.width * r.height * 0.1) out.push(e.tagName.toLowerCase()) } return out }, [root, HIDE])
    if (behind.length) notes.push({ what: `${behind.join(', ')} overlapping this section`, why: 'belongs to a neighbouring section, so it is hidden in the reference shots' })
    return { ...meta, widths, vh: viewportFor(), snaps, css, svgs, shots, frozen, notes, cdp }
  } finally {
    await page.evaluate(H => { document.querySelectorAll(`[${H}]`).forEach(e => e.removeAttribute(H)); document.getElementById('mp-off')?.remove() }, HIDE).catch(() => {})
    await release(page).catch(() => {}); await unlay(page).catch(() => {}); await thaw(page).catch(() => {})
    if (before) await page.evaluate(([x, y]) => scrollTo(x, y), before).catch(() => {})
  }
}

/** How often a width is read anew because the site replaced the section meanwhile. */
const GOES = 4
const fewer = (widths, i, say) => widths.length > 1 ? `${say}, e.g. --widths ${(i ? widths.slice(0, i) : widths.slice(1)).join(',')}` : 'Try another width with --widths'
const vanished = (widths, i) => `The section disappeared at ${widths[i]}px: the site renders different markup there. ${fewer(widths, i, 'Try fewer widths')}, or take its parent.`
const swappedAway = (widths, i) => `The site put something else in place of the section while it was photographed at ${widths[i]}px, so it could not be read to the end. Take its parent, or take it once more: it may be back then.`
/** Less than half of what a window could show of it is in the window. The rest cannot be photographed, and a strip is no reference. */
export const beside = (b, w) => b.w >= 1 && Math.min(w, b.x + b.w) - Math.max(0, b.x) < Math.min(w, b.w) / 2
const besideText = (handle, b, widths, i) => `${handle} lies beside the window at ${widths[i]}px: it starts at x ${Math.round(b.x)} and is ${Math.round(b.w)}px wide. take does not follow a page that moves sideways, so the shots would show a strip of it at most. ${i ? fewer(widths, i, 'Leave that width out') : 'Take the panel that is in view when the page opens'}.`
const release = page => page.evaluate(() => window.__mpPhase?.release()), unlay = page => page.evaluate(() => window.__mpLib?.unlay())

/** Waits for the section itself: a carousel elsewhere on the page must not hold us up. */
async function calm(page, root, limit) {
  const t0 = Date.now(); let last = '', since = t0
  while (Date.now() - t0 < limit) {
    const s = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return 'gone'; const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), e.querySelectorAll('*').length, [...e.querySelectorAll('img')].filter(i => !i.complete && i.loading !== 'lazy').length, document.fonts.status].join() }, root).catch(() => 'nav')
    if (s !== last) { last = s; since = Date.now() } else if (Date.now() - since >= 350) return
    await sleep(100)
  }
}

/** Hides everything that is neither the section, its ancestors nor its content, so overlays and neighbours stay out of the shots. */
const isolate = (page, root) => page.evaluate(([s, H]) => {
  const L = window.__mpLib; let e = document.querySelector(s); if (!e) return; document.querySelectorAll(`[${H}]`).forEach(e => e.removeAttribute(H)); document.getElementById('mp-off')?.remove()
  for (let p = L.parentOf(e); p; e = p, p = L.parentOf(p)) for (const k of p.children) if (k !== e && !k.contains(e)) k.setAttribute(H, '')
  const st = document.createElement('style'); st.id = 'mp-off'; st.textContent = `[${H}],[${H}] *,[${H}]::before,[${H}]::after,[${H}] *::before,[${H}] *::after{visibility:hidden!important;pointer-events:none!important}`
  document.head.append(st)
}, [root, HIDE])

/** The section's box in page coordinates, which stay the same however far we have scrolled, even if it is sticky or sits in something sticky. */
const pageBox = async (page, root) => { const at = await position(page), r = await page.evaluate(s => { const L = window.__mpLib, held = document.querySelector('[data-mp-laid]'); if (!held) L.lay(); const r = document.querySelector(s).getBoundingClientRect(); if (!held) L.unlay(); return { x: r.left, y: r.top, w: r.width, h: r.height } }, root); return { ...r, y: r.y + at } }

/** Walks through the section so lazy images load and entrance animations play out, and ends at `home`. */
async function reveal(page, root, scroll, home, walked) {
  const vh = viewportFor(), b = await pageBox(page, root)
  if (!walked) for (let y = 0, i = 0; y < b.h && i < 12; y += vh * 0.7, i++) await scrollToY(page, scroll, b.y - 80 + y, { dwell: 200 })
  await scrollToY(page, scroll, home, { dwell: 60 })
  // Let one-shot animations finish, but do not wait on loops.
  for (let i = 0; i < 12; i++) {
    const busy = await page.evaluate(s => { const e = document.querySelector(s); return e.getAnimations({ subtree: true }).some(a => { const t = a.effect?.getComputedTiming(); return a.playState === 'running' && t && t.endTime !== Infinity }) || [...e.querySelectorAll('img')].some(x => !x.complete) }, root)
    if (!busy && i > 2) break
    await sleep(150)
  }
  // Script-driven entrances do not show up above: wait until nothing in the section moves or fades any more. Loops run out the clock.
  const look = () => page.evaluate(s => window.__mpLib.measure(document.querySelector(s)), root)
  for (let i = 0, a = await look(); i < 6; i++) { await sleep(200); const b = await look(); if (!differ(a, b).n) break; a = b }
}

/**
 * Facts and picture have to show one layout, so: measure, shoot (scrolling, never beyond the viewport: see shootBox), measure again.
 * Anything that moved or changed colour in between means a site script reacted; let it finish and start over.
 */
async function photograph(page, root, scroll) {
  const look = () => page.evaluate(s => window.__mpLib.measure(document.querySelector(s)), root)
  let warn, out
  for (let go = 0; go < 3; go++) {
    if (go) { await release(page); await unlay(page); await thaw(page); await sleep(500) }
    // Resting first, so that what is remembered is the resting value; again afterwards, because putting values back may start transitions.
    await freeze(page); await page.evaluate(async () => { window.__mpLib.rest(document); await window.__mpPhase.hold(); window.__mpLib.rest(document); window.__mpLib.lay() }); await frames(page)
    const snap = await placePseudos(page, await page.evaluate(s => window.__mpLib.snap(document.querySelector(s), { ancestors: true }), root)), before = await look(), at = await position(page), box = await pageBox(page, root)
    if (box.w < 1 || box.h < 1) throw new UserError('That element has no visible box, so there is nothing to take.')
    const shot = await shootBox(page, scroll, { ...box, h: Math.min(box.h, MAX_H) }), during = await look()
    await scrollToY(page, scroll, at, { dwell: 60 })
    const now = await pageBox(page, root), changed = differ(before, await look()), drift = Math.max(...['x', 'y', 'w', 'h'].map(k => Math.abs(now[k] - box[k])))
    if (!shot) throw new UserError('The section could not be photographed: it cannot be scrolled into view.')
    snap.top = Math.round((box.y % 1) * 1000) / 1000; snap.from = Math.round((box.x % 1) * 1000) / 1000; snap.above = box.y // text snaps to whole pixels depending on where the section starts
    out = { snap, shot }
    if (!changed.n && drift < 1) { const linked = differ(before, during); if (linked.moved) out.warn = `${linked.moved} elements move with the scroll`; return out }
    warn = `the page kept changing while it was photographed: ${changed.n} elements differ${changed.by >= 1 ? `, by up to ${Math.round(changed.by)}px` : ''}${drift >= 1 ? `; the section itself moved ${Math.round(drift)}px` : ''}`
  }
  return { ...out, warn }
}
const MAX_H = 9000
/** How many elements two fingerprints disagree on, and by how many px at most. */
export function differ(a, b) {
  const at = new Map(b.map(x => [x[0], x])); let n = 0, moved = 0, by = 0
  for (const x of a) { const y = at.get(x[0]); if (!y) { n++; continue } const d = Math.max(...[1, 2, 3, 4].map(i => Math.abs(x[i] - y[i]))); if (d >= 1) { moved++; by = Math.max(by, d) } if (d >= 1 || x[5] !== y[5]) n++ }
  return { n: n + Math.max(0, b.length - a.length), moved, by }
}

/** The same picture shot on black and on white tells how see-through each pixel is. (Asking the browser for a transparent backdrop sometimes comes too late for the shot.) */
export async function unmatte(onBlack, onWhite) {
  const raw = b => sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }), [b, w] = await Promise.all([raw(onBlack), raw(onWhite)]), { width, height } = b.info, out = Buffer.alloc(width * height * 4)
  for (let i = 0, j = 0; j < out.length; i += 3, j += 4) {
    let a = 255 - Math.max(0, Math.min(w.data[i] - b.data[i], w.data[i + 1] - b.data[i + 1], w.data[i + 2] - b.data[i + 2])); if (a > 252) a = 255; else if (a < 3) a = 0
    out[j + 3] = a; if (a) for (let c = 0; c < 3; c++) out[j + c] = Math.min(255, Math.round(b.data[i + c] * 255 / a))
  }
  return sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer()
}

/** Bitmaps of what only a running page can draw: canvas, video, embedded frames. Each is shot alone, on transparency. */
async function stills(page, root, scroll) {
  const list = await page.evaluate(() => [...window.__mpLib.els.entries()].filter(([, e]) => e?.isConnected && /^(CANVAS|VIDEO|IFRAME|OBJECT|EMBED)$/.test(e.tagName) && (e.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? true)).map(([id]) => id))
  const out = {}, vh = viewportFor()
  for (const id of list.slice(0, 8)) {
    const where = () => page.evaluate(([id, s]) => { const r = window.__mpLib.els[id].getBoundingClientRect(), R = document.querySelector(s).getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height, x0: Math.max(0, r.left), x1: Math.min(innerWidth, r.right), y0: Math.max(r.top, R.top - 200), y1: Math.min(r.bottom, R.bottom + 200) } }, [id, root])
    let b = await where(); if (b.x1 - b.x0 < 4 || b.y1 - b.y0 < 4) continue
    b.y0 = Math.max(b.y0, -(await position(page))) // it may begin above the page, where nobody can look
    const W = Math.round(b.w), H = Math.round(b.h), dy = Math.max(0, Math.round(b.y0 - b.t)), h = Math.round(b.y1 - b.y0), parts = []
    // Inline, so it also reaches a video inside a shadow root, where page stylesheets do not.
    await page.evaluate(id => { const e = window.__mpLib.els[id], st = document.createElement('style'); st.id = 'mp-only'; window.__mpCss = e.getAttribute('style')
      for (const [k, v] of Object.entries({ visibility: 'visible', opacity: '1', filter: 'none', mask: 'none', 'border-radius': '0', 'box-shadow': 'none', 'mix-blend-mode': 'normal', transition: 'none' })) e.style.setProperty(k, v, 'important')
      st.textContent = '*,*::before,*::after{visibility:hidden!important}html,body{background:none!important}html{background:var(--mp-behind,#000)!important;color-scheme:only light!important}'; document.head.append(st) }, id)
    try {
      for (let y = 0; y < h;) { // one viewport at a time, like shootBox, but keeping transparency
        b = await where(); const top = await position(page) + b.t + dy + y; await scrollToY(page, scroll, h <= vh ? top - (vh - h) / 2 : top, { dwell: 60 })
        b = await where(); const sy = b.t + dy + y, part = Math.min(vh - sy, h - y); if (sy < -1 || part < 1) break
        const clip = { x: b.x0, y: Math.max(0, sy), width: b.x1 - b.x0, height: part }, on = async c => { await page.evaluate(c => document.documentElement.style.setProperty('--mp-behind', c), c); return steady(() => page.screenshot({ clip, animations: 'allow' })) }
        parts.push({ left: Math.max(0, Math.round(b.x0 - b.l)), top: dy + y, input: await unmatte(await on('#000'), await on('#fff')) }); y += part
      }
      if (parts.length && W * H < 4e7) out[id] = { width: W, height: H, png: await sharp({ create: { width: W, height: H, channels: 4, background: '#0000' } }).composite(await Promise.all(parts.map(async p => { const m = await sharp(p.input).metadata(); return { ...p, input: await sharp(p.input).extract({ left: 0, top: 0, width: Math.min(m.width, W - p.left), height: Math.min(m.height, H - p.top) }).toBuffer() } }))).png().toBuffer() }
    } catch (e) { if (process.env.MAGPIE_DEBUG) console.error('still', id, e.message) }
    await page.evaluate(id => { document.getElementById('mp-only')?.remove(); document.documentElement.style.removeProperty('--mp-behind'); if (!document.documentElement.getAttribute('style')) document.documentElement.removeAttribute('style'); const e = window.__mpLib.els[id]; window.__mpCss === null ? e.removeAttribute('style') : e.setAttribute('style', window.__mpCss) }, id)
  }
  return out
}

async function readCss(page, cdp, heads) {
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable'); await sleep(50)
  // DevTools lists sheets in load order; the cascade (and @layer) needs document order. Adopted sheets come last.
  const base = page.url(), sheets = (await Promise.all(heads.map(async (h, i) => {
    if (h.disabled || h.origin === 'injected' || h.origin === 'user-agent') return null
    const text = (await cdp.send('CSS.getStyleSheetText', { styleSheetId: h.styleSheetId }).catch(() => ({ text: '' }))).text
    if (!text || /^\s*\[data-mp-/.test(text)) return null // our own, or that of another command
    let own = { media: '', at: h.isConstructed ? 1e6 : -1 }
    if (h.ownerNode) try {
      const { object } = await cdp.send('DOM.resolveNode', { backendNodeId: h.ownerNode })
      own = (await cdp.send('Runtime.callFunctionOn', { objectId: object.objectId, functionDeclaration: 'function(){return {media:this.media||"",at:[...document.styleSheets].findIndex(s=>s.ownerNode===this),scope:this.getRootNode().host?window.__mpLib.idOf(this.getRootNode().host):0}}', returnByValue: true })).result.value
    } catch {}
    return { text, i, at: own.at, scope: own.scope, base: h.sourceURL && /^https?:/.test(h.sourceURL) ? h.sourceURL : base, media: own.media === 'all' ? '' : own.media }
  }))).filter(Boolean)
  sheets.forEach((s, i) => { if (s.at < 0) s.at = (sheets[i - 1]?.at ?? 0) + 0.001 })
  sheets.sort((a, b) => a.at - b.at || a.i - b.i)
  const css = parseSheets(sheets)
  // One entry per distinct subject selector; the browser matches them all in one go.
  const index = new Map(); css.queries = []
  css.uses = []
  css.rules.forEach((r, ri) => r.selectors.forEach(s => {
    const p = subject(s); if (!p) return
    let q = index.get(p.match); if (q === undefined) { q = css.queries.length; index.set(p.match, q); css.queries.push(p.match); css.uses.push([]) }
    css.uses[q].push({ rule: ri, pseudo: p.pseudo, sel: s })
  }))
  const sup = [...new Set(css.rules.flatMap(r => r.supports))]
  css.supports = new Map(await page.evaluate(l => l.map(c => { try { return [c, CSS.supports(c)] } catch { return [c, false] } }), sup))
  return css
}

/** element id -> [{rule, pseudo, spec}] for rules whose selector hits it. */
async function matchRules(page, root, css, { up, nodes }) {
  const scope = new Map(nodes.map(n => [n.id, n.scope || 0])) // a shadow root sees only its own sheets, and the page never sees inside
  const hits = await page.evaluate(([s, q, up]) => window.__mpLib.match(document.querySelector(s), q, up), [root, css.queries, up])
  const out = new Map(), touched = new Set()
  for (const [q, ids] of hits) for (const u of css.uses[q]) {
    const r = css.rules[u.rule]; if (r.supports.some(c => !css.supports.get(c))) continue
    touched.add(u.rule)
    const spec = specificity(u.sel)
    for (const id of ids) { if (r.scope !== undefined && r.scope !== scope.get(id)) continue; if (!out.has(id)) out.set(id, []); out.get(id).push({ rule: u.rule, pseudo: u.pseudo, spec }) }
  }
  // Drop declarations this browser does not understand, or their fallbacks would lose the cascade.
  const fresh = [...touched].filter(i => !css.rules[i].checked), pairs = new Map()
  for (const i of fresh) for (const d of css.rules[i].decls) if (!d.prop.startsWith('--')) pairs.set(d.prop + '\n' + d.value, [d.prop, d.value])
  const list = [...pairs.values()], ok = await page.evaluate(l => l.map(([p, v]) => CSS.supports(p, v)), list)
  const good = new Set(list.filter((_, i) => ok[i]).map(([p, v]) => p + '\n' + v))
  for (const i of fresh) { const r = css.rules[i]; r.decls = r.decls.filter(d => d.prop.startsWith('--') || good.has(d.prop + '\n' + d.value)); r.checked = true }
  return out
}

export const inlineDecls = text => { const out = []; if (!text) return out
  csstree.parse(text, { context: 'declarationList', parseValue: false, parseCustomProperty: false, onParseError() {} }).children.forEach(d => { if (d.type === 'Declaration') out.push({ prop: d.property.startsWith('--') ? d.property : d.property.toLowerCase(), value: d.value.value.trim(), important: !!d.important }) }); return out }

function usedVars(css, snaps) {
  const need = new Set(), grab = v => { for (const m of v.matchAll(/--[\w-]+/g)) need.add(m[0]) }, defs = new Map(), rules = new Set()
  for (const s of snaps) { for (const l of s.hits.values()) for (const h of l) rules.add(h.rule); for (const n of s.nodes) for (const d of inlineDecls(n.attrs?.style)) d.prop.startsWith('--') ? (defs.get(d.prop) ?? defs.set(d.prop, []).get(d.prop)).push(d.value) : grab(d.value) }
  for (const i of rules) for (const d of css.rules[i].decls) d.prop.startsWith('--') ? (defs.get(d.prop) ?? defs.set(d.prop, []).get(d.prop)).push(d.value) : /var\(/.test(d.value) && grab(d.value)
  for (const n of need) for (const v of defs.get(n) || []) if (v.includes('var(')) grab(v) // the set grows while we walk it
  return [...need]
}

/** Which @media texts hold now, and which @container texts hold for which element. */
async function conditions(page, css, snap) {
  const media = new Set(), cont = new Map()
  for (const [id, l] of snap.hits) for (const h of l) { const r = css.rules[h.rule]; r.media.forEach(m => media.add(m)); for (const c of r.container) (cont.get(c) ?? cont.set(c, new Set()).get(c)).add(id) }
  const list = [...media], ok = await page.evaluate(l => l.map(m => matchMedia(m).matches), list)
  const cq = [...cont].map(([c, ids]) => [c, [...ids]])
  const hold = !cq.length ? [] : await page.evaluate(cq => {
    const st = document.createElement('style'), L = window.__mpLib
    st.textContent = cq.map(([c], i) => `@property --mpc${i}{syntax:"*";inherits:false}@container ${c}{[data-mpc]{--mpc${i}:1!important}}`).join('\n'); document.head.append(st)
    const all = new Set(cq.flatMap(([, ids]) => ids)); for (const i of all) L.els[i].setAttribute('data-mpc', '')
    const r = cq.map(([, ids], i) => ids.filter(id => getComputedStyle(L.els[id]).getPropertyValue(`--mpc${i}`).trim() === '1'))
    for (const i of all) L.els[i].removeAttribute('data-mpc'); st.remove(); return r
  }, cq)
  return { media: new Map(list.map((m, i) => [m, ok[i]])), container: new Map(cq.map(([c], i) => [c, new Set(hold[i])])) }
}
