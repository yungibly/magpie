import { round, sleep, steady, clip, UserError } from '../core/util.js'
import { ATTR, sel } from '../core/handles.js'
import { openCss, resolveVars } from '../core/css.js'
import { frames } from '../core/page.js'
import { size, sheet } from '../core/image.js'
import sharp from 'sharp'
import { beat, enter, title, plain, dehash, outFile, put, keep, clampBox } from '../core/behaviour.js'
import { RECORDER } from '../core/behaviour-record.js'
import { DIFFER, fold, asMoves } from '../core/behaviour-diff.js'
import { recipe, ms, staggerText, certainty, curveText, fitText, lasts } from '../core/behaviour-recipe.js'
import { pins, pinLines, pinData } from '../core/behaviour-pins.js'
import { atRest } from '../core/scroll.js'

const STATES = ['hover', 'focus', 'press', 'click', 'scroll']
const usage = `magpie act <handle> hover|focus|press|click|scroll [--ref name]
magpie act <section> --scan [--max N]

Puts an element into a state with real input and reports only what changed: which properties, on which
elements (itself, children, siblings), over what duration, delay and curve, as written in the CSS.
Saves a before/after image. Links are not followed, forms are not submitted, and the state is undone.

  scroll           scrolls the page one screen and back up a little; good for headers and sticky parts
  scroll --into    starts with the element just below the screen and brings it in
  --scan           tries hover and focus on every interactive element in a section and reports each
                   distinct behaviour once (--max limits how many are tried, default 24)
  --ref            also save the result into a reference`

export default {
  name: 'act', group: 'explore', summary: 'Hover, focus, press, click or scroll something and see exactly what changes.', usage,
  flags: { bool: ['into', 'scan'] },
  async run(ctx) {
    const { args, flags, print } = ctx, state = args[1]
    if (!flags.scan && !STATES.includes(state)) throw new UserError(`${state ? `"${state}" is not a state.` : 'Which state?'} Use one of: ${STATES.join(', ')}. Or --scan to try everything in a section.`)
    const { page, session, handle, about, leave, come } = await enter(ctx, 'magpie act <handle> hover', { settled: true })
    const stage = await openStage(page, come)
    try {
      if (flags.scan) return await scan(ctx, stage, { session, handle, about })
      const r = await perform(stage, handle, state, { into: flags.into })
      const file = r.before && put(outFile(ctx, session, `act-${handle}-${state}.png`), await pair(r))
      const data = machine(handle, state, r, file)
      keep(ctx, 'act', `${handle} ${state}`, data, file ? [file] : [])
      print([`${title(handle, about)}  ${state}  (${r.how})`, '', ...report(r), ...(file ? ['', `image ${file}`] : [])].join('\n'), data)
    } finally { await stage.close(); await leave() }
  },
}

async function openStage(page, come) {
  await page.evaluate(`${RECORDER};${DIFFER}`)
  const css = await openCss(page), vp = page.viewportSize() || await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const stage = {
    page, css, vp,
    async park(h) {
      // A resting place for the pointer that touches nothing.
      const p = await page.evaluate(([s, w, h]) => { const t = document.querySelector(s), ok = (x, y) => { const e = document.elementFromPoint(x, y); return !e || (!t?.contains(e) && !e.closest('a,button,[role=button],input,summary,label') && getComputedStyle(e).cursor !== 'pointer') }; const c = [[w - 2, h - 2], [1, h - 2], [w - 2, h / 2], [1, h / 2], [w - 2, 1], [1, 1], [w / 2, h - 2], [w * 0.02, h * 0.3], [w * 0.98, h * 0.3]]; return c.find(([x, y]) => ok(x, y)) || [w - 2, h - 2] }, [h ? sel(h) : 'body', vp.width, vp.height])
      await page.mouse.move(...p); return p
    },
    async calm({ min = 380, max = 2600, still = 170 } = {}) {
      // Done when nothing has changed for a while, counted in time and in frames. `max` is for things that never stop; it only
      // counts once enough frames were drawn to tell, because a slow machine needs longer for the same move.
      const t0 = Date.now(); let quiet = t0, s = { n: 0 }
      while (Date.now() - t0 < max || (s.n < 100 && Date.now() - t0 < 15000)) {
        s = await page.evaluate(() => { const R = window.__mpRec; return { p: R.pending(), w: performance.now() - R.lastWrite(), f: R.since(), n: R.drawn() } })
        if (s.p || s.w < 90 || s.f < 6) quiet = Date.now()
        if (s.n >= 8 && Date.now() - t0 >= min && Date.now() - quiet >= still) return true
        await sleep(45)
      }
      return false
    },
    snap: (h, k) => page.evaluate(([s, k]) => { (window.__mpAct ||= {})[k] = window.__mpDiff.take(s) }, [sel(h), k]),
    /** Two looks with nothing happening tell what moves by itself. */
    async baseline(h, gap = 160) { await stage.snap(h, 'a'); await stage.record(); await beat(page, gap); await stage.snap(h, 'a2'); return page.evaluate(() => { const m = window.__mpAct; m.noise = window.__mpDiff.noise(m.a, m.a2, window.__mpRec.writing()); m.a = m.a2; return m.noise.size }) },
    async record() { await page.evaluate(() => { window.__mpRec.start(); window.__mpRec.baseline(true) }); await frames(page) }, // so there is a still frame before anything happens
    diff: (h, from = 'a', to = 'b') => page.evaluate(([s, f, t]) => { const m = window.__mpAct; return window.__mpDiff.diff(s, m[f], m[t], m.noise) }, [sel(h), from, to]),
    async motion() {
      const d = await page.evaluate(A => { const R = window.__mpRec; R.stop(); const d = R.dump(null, true), q = {}; for (const [e, k] of window.__mpAct.noise) { const h = e.getAttribute(A); if (h) q[h] = [...k] } return { ...d, busy: q } }, ATTR)
      const own = (i, prop) => !d.busy[d.facts[i]?.h]?.includes(prop)
      d.series = d.series.map(s => ({ ...s, p: Object.fromEntries(Object.entries(s.p).filter(([k]) => own(s.el, k))) })).filter(s => Object.keys(s.p).length)
      return { d, r: recipe(d) }
    },
    // Viewport only, never a clip beyond it: a taller capture resizes the page and would set off the very changes being measured.
    async shot() { let tries = 0; const buf = await steady(() => { tries++; return page.screenshot({ animations: 'allow', caret: 'hide' }) }); stage.retaken = tries > 1; return buf },
    /** The picture that goes with a snapshot. If it took more than one try, the snapshot is checked again: what it shows may have gone by then. */
    async shotOf(h, k, out) {
      const buf = await stage.shot(); if (!stage.retaken) return buf
      await stage.snap(h, 'late'); if ((await stage.diff(h, k, 'late')).list.some(x => !x.alive)) out.notes.push('The after picture came a moment late: something had already changed again. The changes listed are from the right moment.')
      return buf
    },
    async close() { await page.evaluate(() => { window.__mpGuard?.off(); window.__mpRec?.stop(); if (window.__mpRec) { window.__mpRec.own.names.clear(); window.__mpRec.own.moved.clear(); window.__mpRec.own.parts = []; window.__mpRec.own.near = null } delete window.__mpAct }).catch(() => {}); await css.close() },
  }
  // What moves before anyone touches the page moves by itself. Many such things pause for seconds, so some time is played ahead.
  await stage.record(); await beat(page, 250)
  if (await page.evaluate(() => !!window.__mp?.fast)) for (let i = 0, far = 0; i < 4 && far < 4000; i++) far += await page.evaluate(() => window.__mp.fast(6000, { cap: 1300 }))
  await beat(page, 150)
  const d = await page.evaluate(() => { window.__mpRec.stop(); return window.__mpRec.dump(null, true) }), r = recipe(d), kinds = [...d.series.map(x => [x.el, Object.keys(x.p)]), ...[...r.once, ...r.loops].flatMap(o => o.els.map(e => [e, o.moves.map(m => m.css)]))]
  // Inside the target only the very properties that were already moving are left out: the rest may well be its answer.
  stage.moved = new Set(kinds.flatMap(([e, props]) => props.map(p => `${d.facts[e]?.name}|${p?.replace('@', '')}`)))
  await page.evaluate(([names, moved, list]) => { const { own } = window.__mpRec; own.names = new Set(names); own.moved = new Set(moved); own.parts = list.map(s => document.querySelector(s)).filter(Boolean) },
    [kinds.map(([e]) => d.facts[e]?.name).filter(Boolean), [...stage.moved], (come?.moves || []).flatMap(m => m.handles).map(sel)])
  return stage
}

/** Not the element, not in it, and not holding it. */
const apart = rel => !['self', 'inside', 'around'].includes(rel)
/** A point on the element that a real pointer would hit, or what covers it. */
const aim = (page, h) => page.evaluate(s => {
  const e = document.querySelector(s); let r = [...e.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height)[0]
  if (!r || r.width < 1 || r.height < 1) r = [...e.querySelectorAll('*')].map(x => x.getBoundingClientRect()).find(q => q.width > 4 && q.height > 4)
  if (!r) return { empty: true }
  const W = innerWidth, H = innerHeight, root = e.getRootNode(), at = (x, y) => (root.elementFromPoint ? root : document).elementFromPoint(x, y); let own = null, any = null, through = null
  const call = e => ({ h: window.__mpDiff.handle(e), name: window.__mpRec.short(e) })
  for (const fy of [0.5, 0.3, 0.7, 0.15, 0.85]) for (const fx of [0.5, 0.3, 0.7, 0.12, 0.88]) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy; if (x < 0 || y < 0 || x >= W || y >= H) continue
    const hit = at(x, y); if (hit && hit !== e && hit.contains(e)) through ||= { x, y, on: hit } // a picture that lets the pointer through to the card around it
    if (!hit || !(e === hit || e.contains(hit))) continue
    any ||= { x, y }; const inner = hit.closest('a,button,[role=button],input'); if (!own && (!inner || inner === e || inner.contains(e))) own = { x, y }
  }
  const p = own || any, rect = [r.left, r.top, r.width, r.height]; if (p) return { ...p, rect }; if (through) return { ...through, through: call(through.on), on: undefined, rect }
  const x = r.left + r.width / 2, y = r.top + r.height / 2, c = at(x, y); if (!c) return { covered: true, x, y, rect }
  // Lists are full of parts that look alike, so what covers it is named together with the whole it belongs to.
  let whole = c; while (whole.parentElement && whole.parentElement !== document.body && !whole.parentElement.contains(e)) whole = whole.parentElement
  return { covered: { ...call(c), whole: whole === c ? null : call(whole), text: (whole.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40) }, x, y, rect }
}, sel(h))
const cover = c => c === true ? 'the edge of the screen' : `${c.h} ${plain(c.name)}${c.whole ? ` in ${c.whole.h} ${plain(c.whole.name)}` : ''}${c.text ? ` "${clip(c.text, 32)}"` : ''}`
/** Scrolls to where the element lies free. Where rows are sticky and pile up, being on screen is not enough. */
const uncover = (page, h) => page.evaluate(s => {
  const e = document.querySelector(s), back = scrollY, root = e.getRootNode(), go = y => scrollTo({ top: y, behavior: 'instant' })
  // Something may always lie over it, like the link of the card it is in. Then the place that counts is where only that does.
  const kin = x => { let n = 0; while (x && !x.contains(e)) x = x.parentElement; for (; x; x = x.parentElement) n++; return n }
  const free = () => { const r = e.getBoundingClientRect(); let n = 0, near = 0; for (const fy of [0.15, 0.5, 0.85]) for (const fx of [0.12, 0.5, 0.88]) { const hit = (root.elementFromPoint ? root : document).elementFromPoint(r.left + r.width * fx, r.top + r.height * fy); if (hit && (hit === e || e.contains(hit))) n++; else if (hit) near = Math.max(near, kin(hit)) } return n ? 1000 + n : near }
  // Its own place on the page only shows at the top, where nothing is stuck yet.
  go(0); const r = e.getBoundingClientRect(), home = r.top + scrollY + r.height / 2; let best = 0, at = back
  for (const f of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) { go(home - innerHeight * f); const n = free(); if (n > best) { best = n; at = scrollY } if (n === 1009) break }
  go(at); return at !== back
}, sel(h))

const intoView = (page, h) => page.evaluate(s => { const e = document.querySelector(s), r = e.getBoundingClientRect(); if (r.top < 60 || r.bottom > innerHeight - 30) { const y = r.height > innerHeight * 0.8 ? r.top + scrollY - 80 : r.top + scrollY - (innerHeight - r.height) / 2; scrollTo({ top: y, behavior: 'instant' }); return true } return false }, sel(h))

export async function perform(stage, h, state, { into = false, quick = false } = {}) {
  const { page, vp } = stage, out = { notes: [], how: 'real pointer', follows: null }
  if (state === 'scroll') return scrolled(stage, h, into, out)
  await page.evaluate(s => { window.__mpRec.own.near = document.querySelector(s) }, sel(h))
  // Scrolling may bring something under a resting pointer, so it is parked again once the page stands.
  await stage.park(h); if (await intoView(page, h)) await stage.park(h); await beat(page, quick ? 60 : 200)
  let target = h, forced = null, guard = null
  let p = await aim(page, h); if (p.covered && await uncover(page, h)) { await stage.park(h); await beat(page, quick ? 60 : 200); p = await aim(page, h) }
  if (p.empty) throw new UserError(`${h} has no size on screen right now, so it can't be ${state === 'focus' ? 'focused' : 'touched'}.`)
  if (state === 'press' || state === 'click') { if (p.covered) throw new UserError(`${h} is covered by ${cover(p.covered)}, so a real ${state} would land on that instead.`); await stage.record(); await page.mouse.move(p.x, p.y); await stage.calm({ max: 1500 }) }
  const moving = await stage.baseline(h, quick ? 90 : 160); if (moving && !quick) out.moving = moving
  out.before = await stage.shot(); if (stage.retaken) await stage.snap(h, 'a')
  await stage.record()
  try {
    if (state === 'press' || state === 'click') guard = await fence(page)
    if (state === 'hover') {
      if (p.covered) { out.how = `forced :hover, because ${cover(p.covered)} covers it`; forced = await force(stage, h, ['hover']) } else { if (p.through) out.how = `real pointer, which goes through it to ${p.through.h} ${plain(p.through.name)} around it`; await page.mouse.move(p.x, p.y); await page.mouse.move(p.x + 1, p.y) }
    } else if (state === 'focus') {
      out.how = 'keyboard focus'
      const f = await page.evaluate(([s, A]) => { const e = document.querySelector(s), q = 'a[href],button,input,select,textarea,summary,[tabindex]:not([tabindex="-1"])', t = e.matches(q) ? e : e.querySelector(q); if (!t) return null; window.__mpDiff.handle(t); return { h: t.getAttribute(A), off: t.disabled } }, [sel(h), ATTR])
      if (!f || f.off) throw new UserError(`${h} ${f ? 'is disabled' : 'has nothing that can take focus'}.`)
      if (f.h !== h) { target = f.h; out.notes.push(`Focus went to ${f.h}, the first focusable element inside.`) }
      await page.keyboard.press('Shift'); const seen = await page.evaluate(s => { const e = document.querySelector(s); e.focus({ focusVisible: true, preventScroll: true }); return e.matches(':focus-visible') }, sel(target))
      if (!seen) { forced = await force(stage, target, ['focus', 'focus-visible'], true); out.how = 'forced :focus-visible' }
    } else if (state === 'press') { out.how = 'pointer held down, compared with hovered'; await page.mouse.down() } else { out.how = 'real click'; await page.mouse.down(); await sleep(40); await page.mouse.up() }
    const settled = await stage.calm(state === 'click' ? { min: 700, max: 4000, still: 260 } : quick ? { min: 260, max: 1600, still: 110 } : {})
    if (!settled && await page.evaluate(s => window.__mpRec.pending(document.querySelector(s)), sel(h))) out.notes.push('It was still moving when the recording stopped.')
    await stage.snap(h, 'b')
    const d = await stage.diff(h), m = await stage.motion()
    out.after = await stage.shotOf(h, 'b', out)
    Object.assign(out, await explain(stage, h, d, m, state))
    if (state === 'hover' && !forced && m.d.series.length && !quick) {
      // What the hover set going moves whether the pointer does or not.
      const F = m.r.facts, busy = new Set(m.r.loops.flatMap(l => l.els.flatMap(e => l.exact ? l.moves.map(q => `${F[e].h}|${q.prop}`) : `${F[e].h}|${l.key.split('|')[1]}`)))
      out.follows = await follow(stage, h, busy)
      const led = new Set([...(out.follows?.across || []), ...(out.follows?.down || [])].map(m => `${m.h}|${m.pseudo || ''}|${m.prop}`))
      if (led.size) out.changes = out.changes.map(g => ({ ...g, moves: g.moves.filter(m => m.duration || !led.has(`${g.h}|${g.pseudo || ''}|${m.prop}`)) })).filter(g => g.moves.length)
    }

    // Undo, watching the way out: many designs leave at a different speed than they arrive.
    await stage.record()
    if (state === 'hover') { if (forced) await forced(); else await stage.park(h) }
    else if (state === 'focus') { await page.evaluate(() => document.activeElement?.blur()); if (forced) await forced() }
    else if (state === 'press') { await stage.park(h); await page.mouse.up() }
    await stage.calm(quick ? { min: 160, max: 1600, still: 90 } : { max: 2600 })
    const back = await stage.motion()
    if (state !== 'click') out.leaving = leaving(out.changes, back.r)
    let stayed = []
    const same = async () => {
      await stage.snap(h, 'c'); const x = await stage.diff(h, 'a', 'c'), mine = new Set(out.changes.flatMap(g => g.els)), list = x.list.filter(c => !(apart(c.rel) && c.alive) && !(c.rel === 'inside' && stage.moved.has(`${c.name}|${c.prop}`)))
      stayed = list.filter(c => mine.has(c.h) && apart(c.rel)).map(c => c.h)
      return x.gone ? 99 : list.filter(c => mine.has(c.h) || (state === 'click' && !c.layout && !['elsewhere', 'removed'].includes(c.rel))).length
    }
    if (quick) { if (out.changes.some(g => !['self', 'inside'].includes(g.rel))) for (let i = 0; i < 5 && await same(); i++) await beat(page, 200, 6) }
    else {
      // A press ends with the pointer away while its baseline was hovered, so there is nothing to compare it with.
      let left = state === 'press' ? undefined : await same()
      if (left && state === 'click') for (const how of ['Escape', 'again', 'outside']) {
        if (how === 'Escape') await page.keyboard.press('Escape')
        else if (how === 'again') { const q = await aim(page, h).catch(() => null); if (!q || q.covered || q.empty) continue; await page.mouse.click(q.x, q.y) }
        else await page.mouse.click(...await stage.park(h))
        // Keyboard use after a click lights up the focus ring, which would look like a leftover.
        await page.evaluate(() => { const w = window.__mpAct.a.active; if (document.activeElement !== w && document.activeElement !== document.body) document.activeElement?.blur() })
        await stage.calm({ min: 400 }); await page.mouse.move(p.x, p.y); await stage.calm({ min: 300 })
        left = await same(); if (!left) { out.undo = { Escape: 'Escape', again: 'a second click', outside: 'a click outside' }[how]; break }
      }
      if (state === 'hover') for (let i = 0; i < 3 && left; i++) { await beat(page, 400, 12); left = await same() }
      out.left = left && (state === 'hover' || state === 'focus') ? Math.max(0, left - stayed.length) : left
    }
    // Something apart from the target that doesn't go back was either switched on for good or moves by itself. Say so instead of guessing.
    if (state === 'hover' || state === 'focus') for (const g of out.changes) if (apart(g.rel) && g.els.some(x => stayed.includes(x))) g.stays = true
    if (state !== 'click') out.changes = out.changes.filter(g => !g.moves.every(idle)); out.changes.sort((a, b) => !!a.stays - !!b.stays)
    out.region = region(d, p.rect, vp)
  } finally { if (guard) { out.blocked = await guard(); await stage.park(h) } else if (forced) await forced() }
  await page.evaluate(() => { const y = window.__mpAct?.a?.y; if (y !== undefined && Math.abs(scrollY - y) > 2) scrollTo({ top: y, behavior: 'instant' }) })
  return out
}

/** Pseudo-classes held on the element and everything around it, as a real pointer would. */
async function force(stage, h, states, selfOnly) {
  const n = await stage.page.evaluate(([s, one]) => { const out = []; for (let e = document.querySelector(s); e; e = one ? null : e.parentElement) out.push(window.__mpDiff.handle(e)); return out }, [sel(h), !!selfOnly]), ids = []
  for (const x of n) { const id = await stage.css.nodeId(sel(x)); if (id) { ids.push(id); await stage.css.force(id, states) } }
  return async () => { for (const id of ids) await stage.css.force(id, []).catch(() => {}) }
}

/** Nothing leaves the page, nothing is submitted, nothing is written to a server while clicking. */
async function fence(page) {
  await page.evaluate(() => window.__mpGuard.on()); const log = []
  const onPop = p => { log.push({ kind: 'window', to: p.url() }); p.close().catch(() => {}) }; page.on('popup', onPop)
  const rule = r => { const q = r.request(); if (q.isNavigationRequest() && q.frame() === page.mainFrame()) { log.push({ kind: 'navigation', to: q.url() }); return r.abort('aborted') } if (!['GET', 'HEAD', 'OPTIONS'].includes(q.method())) { log.push({ kind: 'write', to: q.url() }); return r.abort('blockedbyclient') } return r.fallback() }
  await page.route('**/*', rule)
  return async () => { const inside = await page.evaluate(() => window.__mpGuard.off()).catch(() => []); await page.unroute('**/*', rule).catch(() => {}); page.off('popup', onPop); return [...inside, ...log] }
}

/** Joins the raw differences with their timing and with the CSS that asked for them. */
async function explain(stage, h, d, { r: seen }, state) {
  const r = { ...seen }, F = r.facts, groups = new Map(), covered = new Set(), s = sel(h)
  const rels = await stage.page.evaluate(([s, list, A]) => Object.fromEntries(list.map(x => { const e = document.querySelector(`[${A}="${x}"]`); return [x, e ? window.__mpDiff.rel(s, e) : 'elsewhere'] })), [s, [...new Set(Object.values(F).map(f => f.h))].filter(Boolean), ATTR])
  const colour = new Map(); for (const o of r.once) for (const e of o.els) for (const m of o.moves) if (m.css === 'color') colour.set(F[e].h + (o.pseudo || ''), `${m.from}→${m.to}`)
  for (const c of d.list) if (c.prop === 'color') { const m = asMoves(c)[0]; if (m) colour.set(c.h + (c.pseudo || ''), `${m.from}→${m.to}`) }
  const parentMove = new Set(r.once.flatMap(o => o.els.flatMap(e => o.moves.map(m => `${F[e].path}|${m.css}|${m.from}→${m.to}`))))
  const inherits = /^(color|fill|stroke|visibility|letter-spacing|font-|line-height|text-shadow|-webkit-text|caret|text-emphasis|text-decoration-color|column-rule|outline-color|border-.*color|stop-color|flood|lighting)/
  const add = (key, base, move) => { let g = groups.get(key); if (!g) groups.set(key, g = { ...base, moves: [] }); g.moves.push(move) }
  // Something else on the page may start by itself while we watch. Far from the target, a change needs a visible cause.
  const H = stage.vp.height, y0 = await stage.page.evaluate(() => window.__mpRec.pos()), offscreen = b => !b || b[1] + b[3] < y0 || b[1] > y0 + H
  const outside = r => r === 'elsewhere' || r === 'beside', delayed = o => (o.delay || 0) > 500 && !o.source.startsWith('script')
  const stray = o => o.els.every(e => rels[F[e].h] === 'inside' && o.moves.every(m => stage.moved.has(`${F[e].name}|${m.css}`))) || o.els.every(e => apart(rels[F[e].h]) && F[e].alive) || (o.els.every(e => outside(rels[F[e].h])) && state !== 'click' && delayed(o)) ||
    (o.els.every(e => rels[F[e].h] === 'elsewhere') && state !== 'click' && (offscreen(F[o.first].box) || (o.source !== 'css transition' && !o.trigger?.change)))
  r.once = r.once.filter(o => { if (!stray(o)) return true; for (const e of o.els) for (const m of o.moves) covered.add(`${F[e].h}|${o.pseudo || ''}|${m.css}`); return false })
  for (const o of r.once) {
    const f = F[o.first], id = f.h + (o.pseudo || ''); for (const e of o.els) for (const m of o.moves) covered.add(`${F[e].h}|${o.pseudo || ''}|${m.css}`)
    const changedHere = new Set(d.list.filter(c => c.h === f.h && (c.pseudo || '') === (o.pseudo || '')).map(c => c.prop))
    for (const m of o.moves) {
      const sig = `${m.from}→${m.to}`
      if (m.css !== 'color' && m.css !== 'background-color' && /color|fill|stroke/.test(m.css) && colour.get(id) === sig) continue
      if (inherits.test(m.css)) { const up = f.path.split(' > '); let hit = false; for (let i = up.length - (o.pseudo ? 0 : 1); i > 0 && !hit; i--) { const q = up.slice(0, i).join(' > '); hit = parentMove.has(`${q}|${m.css}|${sig}`) || (m.css !== 'color' && parentMove.has(`${q}|color|${sig}`)) } if (hit) continue }
      if (/^(-webkit-text|caret|text-emphasis|column-rule|perspective-origin|transform-origin|inline-size|block-size|border-(block|inline)|inset-|outline-color|outline-width|outline-offset|stop-color)/.test(m.css) && !changedHere.has(m.css)) continue
      add(id + '|' + o.n, { h: f.h, name: f.name, text: f.text, pseudo: o.pseudo, n: o.n, els: o.els.map(e => F[e].h), rel: o.n > 1 && rels[f.h] !== 'self' ? groupRel(o.els.map(e => rels[F[e].h])) : rels[f.h] }, { ...m, duration: o.duration, delay: o.delay || 0, ease: o.ease, stagger: o.stagger, source: o.source, error: o.error, sure: o.sure, seen: o.seen, mirrors: o.mirrors, cut: o.cut, slow: o.slow, least: o.least, most: o.most, late: o.late, few: o.few, exact: o.exact, brief: state === 'click' && !d.list.some(c => c.h === f.h && c.prop === m.css) })
    }
  }
  // An animation without an end is as much an answer as a transition: a pulse, a spin, a marquee that sets off.
  const going = new Map()
  for (const l of r.loops) {
    const o = { ...l, first: l.els[0], n: l.els.length, delay: l.delay || 0 }; if (stray(o)) { for (const e of o.els) for (const m of o.moves) covered.add(`${F[e].h}|${o.pseudo || ''}|${m.css}`); continue }
    const f = F[o.first]; if (!o.exact) { for (const e of o.els) going.set(`${F[e].h}|${l.key?.split('|')[1]}`, l.loop.text); continue }
    for (const e of o.els) for (const m of o.moves) covered.add(`${F[e].h}|${o.pseudo || ''}|${m.css}`)
    for (const m of o.moves) add(f.h + (o.pseudo || '') + '|' + o.n, { h: f.h, name: f.name, text: f.text, pseudo: o.pseudo, n: o.n, els: o.els.map(e => F[e].h), rel: o.n > 1 && rels[f.h] !== 'self' ? groupRel(o.els.map(e => rels[F[e].h])) : rels[f.h] }, { ...m, duration: o.duration, delay: o.delay, ease: o.ease, source: o.source, exact: true, loop: true, direction: o.direction })
  }
  const loose = new Map(), unseen = new Map(r.missed.map(m => [`${F[m.el].h}|${m.css}`, m.within]))
  for (const c of d.list) {
    if (covered.has(`${c.h}|${c.pseudo || ''}|${c.prop}`)) continue
    if (c.rel === 'elsewhere' && (c.box[1] > H || c.box[1] + c.box[3] < 0)) continue
    if (apart(c.rel) && c.alive || c.rel === 'inside' && stage.moved.has(`${c.name}|${c.prop}`)) continue
    if (c.prop === 'transform-origin' || (c.layout && !c.pseudo && !(c.rel === 'self' && /font|line|padding|gap/.test(c.prop)))) continue
    if (c.prop !== 'color' && c.prop !== 'background-color' && /color/.test(c.prop) && colour.get(c.h + (c.pseudo || '')) === `${asMoves(c)[0]?.from}→${asMoves(c)[0]?.to}`) continue
    const k = `${c.rel}|${c.name}|${c.pseudo || ''}|${c.prop}|${c.from}|${c.to}`; loose.set(k, [...(loose.get(k) || []), c])
  }
  for (const list of loose.values()) { const c = list[0]; for (const m of asMoves(c)) add(`${c.h || c.name}${c.pseudo || ''}|${list.length}`, { h: c.h, name: c.name, text: c.text, pseudo: c.pseudo, n: list.length, els: list.map(x => x.h), rel: c.rel, box: c.box }, { ...m, css: c.prop, duration: 0, going: going.get(`${c.h}|${m.prop}`), within: c.pseudo ? undefined : unseen.get(`${c.h}|${c.prop}`) }) }
  let changes = [...groups.values()].filter(g => g.moves.length)
  // Something that appears brings its insides with it; the outermost one tells the story.
  const appears = m => m.prop === '(element)' ? m.to === 'added' : m.prop === 'display' ? m.from === 'none' : m.prop === 'visibility' ? m.to === 'visible' : m.prop === 'opacity' ? m.from === '0' : m.css === 'clip-path' && /100%|^inset\(50%/.test(m.from) && !/100%/.test(m.to)
  for (const g of changes) { const b = g.box || Object.values(F).find(f => f.h === g.h)?.box; g.box = b; g.area = b ? Math.min(b[2], stage.vp.width) * Math.min(b[3], stage.vp.height) * Math.min(g.n, 6) : 0; g.appears = g.moves.some(appears) && g.area > 12000 }
  const shown = changes.filter(g => g.appears || g.moves.some(m => m.prop === '(element)')).map(g => g.h)
  if (shown.length) { const under = await stage.page.evaluate(([a, b, A]) => { const q = x => document.querySelector(`[${A}="${x}"]`), S = b.map(q).filter(Boolean); return a.filter(x => { const e = x && q(x); return e && S.some(s => s !== e && s.contains(e)) }) }, [changes.map(g => g.h), shown, ATTR]); changes = changes.filter(g => !(under.includes(g.h) && (g.moves.every(m => !m.duration) || g.moves.every(m => m.prop === 'opacity' && m.to === '0')))) }
  // The thing touched first, then whatever fills the most screen.
  const order = ['self', 'inside', 'sibling', 'beside', 'several', 'around', 'elsewhere', 'removed'], rank = g => g.rel === 'self' ? 1e9 : g.area * (g.appears ? 3 : g.moves.every(m => /color|radius/.test(m.prop)) ? 0.4 : 1) + (g.rel === 'inside' ? 4e4 : 0) - order.indexOf(g.rel); changes.sort((a, b) => rank(b) - rank(a))
  for (const g of changes) g.moves = fold(g.moves)
  for (const g of changes.slice(0, 8)) if (g.h) Object.assign(g, await source(stage, g).catch(() => ({})))
  const reflow = new Set(d.list.filter(c => c.layout && c.rel !== 'elsewhere').map(c => c.h)); for (const g of changes) reflow.delete(g.h)
  return { changes, reflowed: reflow.size, total: d.total }
}
const groupRel = list => new Set(list).size === 1 ? list[0] : 'several'

/** The rule that made the change and the transition as written, with its tokens. */
async function source(stage, g) {
  const id = await stage.css.nodeId(sel(g.h)); if (!id) return {}
  const a = await stage.css.authored(id, { inherited: false }), own = g.pseudo ? a.pseudo[g.pseudo.replace(/^::/, '')] || [] : a.own, want = new Set(g.moves.flatMap(m => /^@keyframes/.test(m.source) ? [m.css, 'animation', 'animation-name'] : m.css))
  const hits = own.filter(x => x.wins.some(w => want.has(w) || [...want].some(k => w.startsWith(k + '-') || (k === 'border-color' && /^border-.*color$/.test(w)))) && x.origin !== 'inline'), STATE = /:(hover|focus|focus-visible|focus-within|active)|\[(data-|aria-)/
  const pick = hits.filter(x => STATE.test(x.selector)).map(x => ({ selector: x.selector.split(/,(?![^(]*\))/).map(s => s.trim()).filter(s => STATE.test(s)).sort((p, q) => p.length - q.length)[0] || x.selector, prop: x.prop, value: x.value }))
  const by = !pick.length && g.moves.some(m => m.prop === 'outline' && / auto /.test(m.to)) ? ["the browser's default ring; the site styles no focus state here"] : [...new Map(pick.map(x => [x.selector, x])).values()].slice(0, 2).map(x => clip(dehash(x.selector), 90))
  const tr = own.filter(x => /^transition/.test(x.prop) && x.wins.length && x.prop !== 'transition-behavior'), text = tr.map(x => `${x.prop}: ${x.value}`), tok = [...new Set([...(g.moves.some(m => m.duration) ? tr : []).map(x => x.value), ...pick.map(x => x.value)].join(' ').match(/--[\w-]+/g) || [])]
  const vars = tok.length ? await resolveVars(stage.page, g.h, tok.map(t => `var(${t})`)) : {}
  return { by, transition: g.moves.some(m => m.duration) && text.some(t => t.includes('var(')) ? text.join('; ') : null, values: pick.filter(x => x.value.includes('var(')).map(x => `${x.prop}: ${x.value}`).slice(0, 4), tokens: Object.fromEntries(Object.entries(vars).filter(([, v]) => v).slice(0, 8)) }
}

/** Does it keep responding as the pointer moves across? Tilts, magnets, spotlights. */
async function follow(stage, h, busy) {
  const { page } = stage, spot = (fx, fy) => page.evaluate(([s, fx, fy]) => { const e = document.querySelector(s), r = e.getBoundingClientRect(), x = r.left + r.width * fx, y = r.top + r.height * fy, hit = document.elementFromPoint(x, y); return hit && e.contains(hit) ? [x, y] : null }, [sel(h), fx, fy])
  const look = async (a, b, ka, kb) => {
    for (const [f, k] of [[a, ka], [b, kb]]) { const p = await spot(...f); if (!p) return []; await page.mouse.move(...p, { steps: 3 }); await stage.calm({ min: 260, max: 1200, still: 100 }); await stage.snap(h, k) }
    const real = m => !m.n || Math.abs(m.n[1] - m.n[0]) > (/px$/.test(m.to + m.from) ? 0.6 : /deg$/.test(m.to + m.from) ? 0.4 : 0.01)
    return (await stage.diff(h, ka, kb)).list.filter(c => !c.layout && c.rel !== 'elsewhere').flatMap(c => asMoves(c).filter(m => real(m) && !busy.has(`${c.h}|${m.prop}`)).map(m => ({ h: c.h, name: c.name, pseudo: c.pseudo, ...m }))).slice(0, 6)
  }
  const across = await look([0.2, 0.5], [0.8, 0.5], 'l', 'r'), down = await look([0.5, 0.2], [0.5, 0.8], 't', 'd'); return across.length || down.length ? { across, down } : null
}

function leaving(changes, r) {
  const back = new Map(); for (const o of r.once) for (const e of o.els) for (const m of o.moves) back.set(`${r.facts[e].h}|${o.pseudo || ''}|${m.css}`, o)
  const diff = []; let n = 0, instant = 0
  for (const g of changes) for (const m of g.moves) {
    if (m.loop || m.going) continue
    const key = `${g.h}|${g.pseudo || ''}|`, o = back.get(key + m.css) || back.get(key + { 'border-color': 'border-top-color', 'border-radius': 'border-top-left-radius', padding: 'padding-top', margin: 'margin-top' }[m.css]); if (m.duration) n++; else instant++
    if (o && m.exact && (Math.abs(o.duration - m.duration) > Math.max(20, m.duration * 0.05) || o.ease.css !== m.ease.css || Math.abs((o.delay || 0) - m.delay) > 8)) diff.push({ h: g.h, pseudo: g.pseudo, prop: m.prop, duration: o.duration, delay: o.delay || 0, ease: o.ease, waited: m.delay > 8 })
    else if (!o && m.duration && m.exact) diff.push({ h: g.h, pseudo: g.pseudo, prop: m.prop, duration: 0 })
    else if (o && !m.duration && m.css) diff.push({ h: g.h, pseudo: g.pseudo, prop: m.prop, duration: o.duration, delay: o.delay || 0, ease: o.ease })
  }
  const once = new Map(); for (const l of diff) { const k = outText(l) + (l.h || ''); if (!once.has(k)) once.set(k, l) }
  return n || diff.length ? [...once.values()] : null
}

async function scrolled(stage, h, into, out) {
  const { page, vp } = stage, y0 = await page.evaluate(() => scrollY), about = { y: y0, ...await atRest(page, () => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { top: r.top + scrollY, h: r.height } }, sel(h))) }
  // Something sticky is watched from just before it sticks. By the time the page rests on it, that may be over.
  out.held = await pins(page, h); const own = out.held.find(p => p.h === h) || out.held.filter(p => p.around).at(-1)
  const start = into ? Math.max(0, about.top - vp.height - 20) : own ? Math.max(0, own.from - 60) : about.top > about.y + vp.height * 0.8 ? about.top - vp.height / 2 : Math.max(0, Math.min(about.y, about.top)), dist = into ? about.top - start - Math.max(0, (vp.height - about.h) / 2) : vp.height * 0.8
  out.how = into ? 'wheel, from just below the screen' : 'wheel'
  await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), start); await page.mouse.move(vp.width - 3, vp.height / 2); await beat(page, 500, 8)
  await stage.baseline(h); out.before = await stage.shot(); if (stage.retaken) await stage.snap(h, 'a'); await stage.record()
  const where = () => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return { y: Math.round(scrollY), top: Math.round(r.top), h: Math.round(r.height) } }, sel(h)), wheel = async d => { for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, d / 12); await sleep(35) } }
  const w0 = await where(); await wheel(dist); await stage.calm({ min: 500 }); await stage.snap(h, 'b'); const w1 = await where()
  const d = await stage.diff(h), m = await stage.motion(); out.after = await stage.shotOf(h, 'b', out)
  Object.assign(out, await explain(stage, h, d, m, 'scroll'))
  out.scrubbed = m.r.scrubbed.slice(0, 6).map(o => ({ h: m.r.facts[o.el].h, name: m.r.facts[o.el].name, moves: o.moves }))
  const travelled = w1.y - w0.y, moved = w1.top - w0.top
  out.scroll = { from: w0.y, to: w1.y, pinned: !!own || (travelled > 40 && Math.abs(moved) < travelled * 0.2), top: [w0.top, w1.top], held: pinData(out.held) }
  if (!travelled) out.notes.push('The page did not scroll; it may use its own scroller, or it is already at the end.')
  if (!into && travelled) {
    await stage.record(); await wheel(-Math.min(240, dist / 3)); await stage.calm({ min: 450 }); await stage.snap(h, 'u'); const w2 = await where(), u = await stage.diff(h, 'b', 'u'), mu = await stage.motion()
    out.up = { top: w2.top, changes: (await explain(stage, h, u, mu, 'scroll')).changes.filter(g => ['self', 'inside', 'around'].includes(g.rel)).slice(0, 4) }
  }
  await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), about.y); await beat(page, 200)
  out.region = into ? { x: 0, y: 0, width: vp.width, height: vp.height } : { x: 0, y: 0, width: vp.width, height: Math.min(vp.height, Math.max(260, w0.top + w0.h + 60)) }
  if (into && !out.changes.length) out.notes.push(`Nothing was triggered. One-time reveals may already have run in this session; "magpie motion ${h} --on scroll" watches a fresh copy.`)
  return out
}

function region(d, rect, vp) {
  const bs = d.list.filter(c => !c.layout && c.box[2] > 0 && c.box[3] > 0 && !(c.rel === 'elsewhere' && c.box[2] * c.box[3] > vp.width * vp.height * 0.7)).flatMap(c => [c.box, c.was].filter(Boolean)); bs.push(rect)
  const x0 = Math.max(0, Math.min(...bs.map(b => b[0])) - 24), y0 = Math.max(0, Math.min(...bs.map(b => b[1])) - 24), x1 = Math.min(vp.width, Math.max(...bs.map(b => b[0] + b[2])) + 24), y1 = Math.min(vp.height, Math.max(...bs.map(b => b[1] + b[3])) + 24)
  return { x: x0, y: y0, width: Math.max(40, x1 - x0), height: Math.max(30, y1 - y0) }
}
/** Before and after, enlarged when small enough that details would be lost. */
async function crops(r, target = 760) {
  const m = await size(r.before), c = clampBox(r.region, m), k = Math.min(3, Math.max(1, Math.floor(target / c.width)))
  return Promise.all([r.before, r.after].map(b => sharp(b).extract(c).resize({ width: c.width * k, kernel: 'lanczos3' }).png().toBuffer()))
}
async function pair(r) {
  const [a, b] = await crops(r), { width: w } = await size(a), cols = w * 2 + 36 <= 1600 || r.region.height > r.region.width * 0.8 ? 2 : 1
  return sheet([{ buf: a, label: 'before' }, { buf: b, label: 'after' }], { cols, width: Math.min(1600, cols * w + 12 * (cols + 1)), maxCell: 1000 })
}

const outText = l => l.duration ? `${ms(l.duration)} ${l.ease.name}${l.delay ? ` after ${ms(l.delay)}` : l.waited ? ', no delay' : ''}` : 'instantly'
const timing = m => m.loop ? `every ${ms(m.duration)} ${m.ease.name}${m.direction && m.direction !== 'normal' ? ' ' + m.direction : ''}${m.delay ? ` after ${ms(m.delay)}` : ''}, without end · ${m.source}` : m.going ? `keeps moving: ${m.going}` : m.duration ? [lasts(m), curveText(m), m.delay ? `after ${ms(m.delay)}` : '', m.brief ? 'and back again' : '', m.stagger ? staggerText(m.stagger) : '', m.exact ? '' : m.source + (fitText(m) && ', ' + fitText(m))].filter(Boolean).join(' ') : m.within ? `during one frame that took ${ms(m.within)}, so how it moved was not seen` : 'instant'
const head = g => `${(g.rel === 'inside' ? 'child' : g.rel).padEnd(9)} ${g.h || ''}${g.n > 1 ? ` ×${g.n}` : ''} ${plain(g.name)}${g.pseudo || ''}${g.text && g.text.length < 24 && g.rel !== 'self' ? ` "${g.text}"` : ''}`
/** A property that ends where it began and says nothing more, like a pointer coordinate jittering by a fraction. */
const idle = m => m.prop !== '(element)' && m.from === m.to && !m.brief && !m.loop
const quote = t => t ? `"${clip(t, 60)}"` : 'nothing'
const value = (g, m) => m.prop === '(text)' ? `text ${quote(m.from)} → ${quote(m.to)}` : m.prop === '(element)' ? `${m.to}${g.box ? ` ${g.box[2]}x${g.box[3]} at ${g.box[0]},${g.box[1]}` : ''}` : `${m.prop} ${[clip(m.from, 70), ...(m.via || []), clip(m.to, 90)].join(' → ')}`
const byTiming = g => { const by = new Map(); for (const m of g.moves.some(m => !idle(m)) ? g.moves.filter(m => !idle(m)) : g.moves) { const t = timing(m); by.set(t, [...(by.get(t) || []), m]) } return [...by] }
const size3 = g => g.appears && g.box ? `  (${g.box[2]}x${g.box[3]} appears)` : ''
/** One changed element in full. `said` keeps the same token or transition from being printed twice. */
function changeLines(g, max = 6, said = new Set()) {
  const out = [head(g) + size3(g) + (g.stays ? '  (stays after leaving: sticky, or it moves by itself)' : '')], fresh = x => !said.has(x) && said.add(x)
  for (const [t, list] of byTiming(g)) {
    for (const m of list.slice(0, max)) out.push(`  ${value(g, m)}   ${m !== list[0] ? '″' : t}`)
    if (list.length > max) out.push(`  +${list.length - max} more properties, same timing`)
  }
  if (g.by?.length) out.push(`  by ${g.by.join('  and  ')}`)
  const w = [g.transition, ...(g.values || [])].filter(Boolean).filter(fresh); if (w.length) out.push(`  written ${w.map(s => clip(s, 150)).join('; ')}`)
  const T = Object.entries(g.tokens || {}).filter(([k]) => w.some(x => clip(x, 150).includes(k))).filter(([k]) => fresh(k)); if (T.length) out.push(`  where ${T.map(([k, v]) => `${k} = ${clip(v, 60)}`).join(', ')}`)
  return out
}
/** The same on one line, for lists. */
const changeLine = g => `${head(g)}  ${byTiming(g).map(([t, l]) => `${l.slice(0, 3).map(m => value(g, m)).join(', ')}${l.length > 3 ? ` +${l.length - 3}` : ''}  ${t}`).slice(0, 3).join('; ')}${g.stays ? '  (stays after leaving)' : ''}`
function report(r) {
  const out = [], MAX = 8, said = new Set()
  for (const g of r.changes.slice(0, MAX)) out.push(...changeLines(g, 6, said))
  if (r.changes.length > MAX) out.push(`…and ${r.changes.length - MAX} more elements (--json has all)`)
  if (!r.changes.length && r.held?.length) out.push('No style changes, only the place.')
  else if (!r.changes.length && !r.follows) out.push('Nothing changed' + (r.reflowed ? ` except the layout of ${r.reflowed} element${r.reflowed > 1 ? 's' : ''}.` : '.'))
  else if (r.reflowed > 3) out.push(`${r.reflowed} other elements moved or resized as a result`)
  if (r.follows) { const f = (l, w) => l.slice(0, 3).map(m => `${m.h}${m.pseudo || ''} ${m.prop} ${clip(m.from, 40)} → ${clip(m.to, 40)}`).join('; ') + ` ${w}`; out.push('follows the pointer', ...(r.follows.across.length ? [`  ${f(r.follows.across, 'from 20% to 80% across')}`] : []), ...(r.follows.down.length ? [`  ${f(r.follows.down, 'from 20% to 80% down')}`] : [])) }
  for (const s of r.scrubbed || []) out.push(`tied to scroll  ${s.h} ${plain(s.name)}  ${s.moves.map(m => `${m.prop} ${m.from}→${m.to}`).join(', ')}`)
  if (r.scroll) out.push(`scrolled ${r.scroll.from} → ${r.scroll.to}px${r.held.length ? '' : r.scroll.pinned ? '; it stays pinned' : '; it moves with the page'} (top ${r.scroll.top[0]} → ${r.scroll.top[1]}px)`)
  if (r.held?.length) out.push('held in place', ...pinLines(r.held, 4))
  if (r.up) { out.push(`scrolling back up a little: ${r.up.changes.length ? '' : 'no change of state'}`.trim()); for (const g of r.up.changes) out.push(...changeLines({ ...g, by: null, transition: null, values: [], tokens: {} }, 3).map(l => '  ' + l)) }
  if (r.leaving?.length) out.push(`leaving differs: ${r.leaving.slice(0, 4).map(l => `${l.h}${l.pseudo || ''} ${l.prop} ${outText(l)}`).join('; ')}`)
  else if (r.leaving) out.push('leaving: the same in reverse')
  const b = r.blocked || [], away = b.filter(x => x.kind !== 'write' && x.kind !== 'form'); if (away.length) out.push(`blocked: it would have gone to ${clip(away[0].to, 100)}`)
  if (b.some(x => x.kind === 'form')) out.push('blocked: it would have submitted a form'); const w = b.filter(x => x.kind === 'write').length; if (w) out.push(`held back ${w} request${w > 1 ? 's' : ''} that would have sent data`)
  if (r.left !== undefined) out.push(r.left ? `not fully undone (${r.left} difference${r.left > 1 ? 's' : ''} remain${r.left > 1 ? '' : 's'}). "magpie open" the page again for a clean state.` : `undone${r.undo ? ` with ${r.undo}` : ''}`)
  if (r.moving) out.push(`ignored ${r.moving} element${r.moving > 1 ? 's that were already moving by themselves' : ' that was already moving by itself'}`)
  for (const n of r.notes) out.push(`note: ${n}`)
  return out
}
const machine = (handle, state, r, file) => ({ handle, state, how: r.how, changes: r.changes.map(g => ({ handle: g.h, element: g.name, pseudo: g.pseudo || undefined, relation: g.rel, count: g.n, staysAfterLeaving: g.stays || undefined, by: g.by, transition: g.transition || undefined, tokens: g.tokens, moves: g.moves.map(m => ({ prop: m.prop, from: m.from, via: m.via, to: m.to, iterations: m.loop ? 'infinite' : undefined, direction: m.loop ? m.direction : undefined, keepsMoving: m.going, durationMs: round(m.duration || 0, 0), unseenWithinMs: m.within ? round(m.within, 0) : undefined, delayMs: m.delay || 0, easing: m.ease ? { name: m.ease.name, css: m.ease.css, certainty: certainty(m) } : null, source: m.source, fitError: m.error ?? undefined, cutOff: m.cut || undefined, startUnseen: m.late ? true : undefined, stagger: m.stagger || undefined })) })), follows: r.follows || undefined, scroll: r.scroll, up: r.up?.changes.length ? r.up.changes.map(g => ({ handle: g.h, moves: g.moves.map(({ prop, from, to }) => ({ prop, from, to })) })) : undefined, leaving: r.leaving || undefined, blocked: r.blocked?.length ? r.blocked : undefined, undone: r.left === undefined ? undefined : !r.left, notes: r.notes, image: file || undefined })

const members = g => g.all.size
async function scan(ctx, stage, { session, handle, about }) {
  const { page } = stage, max = Math.min(60, +(ctx.flags.max || 24)), t0 = Date.now(), BUDGET = 48000
  const found = await page.evaluate(([s]) => {
    const root = document.querySelector(s), out = [], seen = new Set(), vis = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 6 && r.height > 6 && c.visibility !== 'hidden' && c.display !== 'none' && r.right > 0 && r.left < innerWidth }
    const add = e => { if (!seen.has(e) && vis(e)) { seen.add(e); out.push(e) } }, cls = e => String(e.className?.baseVal ?? e.className ?? '').trim()
    for (const e of root.querySelectorAll('a[href],button,[role=button],[role=tab],[role=switch],input:not([type=hidden]),select,textarea,summary,[tabindex]:not([tabindex="-1"])')) add(e)
    for (const e of root.querySelectorAll('*')) if (!seen.has(e) && getComputedStyle(e).cursor === 'pointer' && (!e.parentElement || getComputedStyle(e.parentElement).cursor !== 'pointer') && !e.closest('a[href],button')) add(e)
    const kinds = new Map(); for (const e of out) { const k = `${e.localName}|${cls(e).split(/\s+/).sort().join('.')}|${[...e.children].map(c => c.localName + '.' + cls(c).split(' ')[0]).join().slice(0, 200)}`; if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push({ h: window.__mpDiff.handle(e), name: window.__mpRec.short(e), text: (e.innerText || e.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 28) }) }
    return { total: out.length, kinds: [...kinds.values()] }
  }, [sel(handle)])
  if (!found.total) return ctx.print(`${title(handle, about)}: nothing interactive in here.`, { handle, behaviours: [] })
  // One of each kind first, then second samples to check that a kind really behaves as one.
  const queue = [...found.kinds.map(k => ({ k, i: 0 })), ...found.kinds.filter(k => k.length > 1).map(k => ({ k, i: 1 })), ...found.kinds.filter(k => k.length > 2 && !/[.#]/.test(k[0].name)).map(k => ({ k, i: 2 }))], results = []; let tried = 0, late = 0
  for (const { k, i } of queue) {
    if (tried >= max || Date.now() - t0 > BUDGET) { late++; continue }
    tried++
    for (const state of i ? ['hover'] : ['hover', 'focus']) {
      try { results.push({ ...k[i], state, r: await perform(stage, k[i].h, state, { quick: true }), k, second: i > 0 }) } catch (e) { if (!(e instanceof UserError)) results.push({ ...k[i], state, k, error: e.message.split('\n')[0] }) }
    }
  }
  const sigOf = r => JSON.stringify(r.changes.map(g => [g.rel, g.pseudo, g.moves.map(m => [m.prop, m.to, m.duration ? round(m.duration, -1) : 0]).sort()]).sort()), groups = new Map(), firsts = new Map(), mixed = new Set(), quiet = { hover: [], focus: [] }, odd = []
  // Lookalikes that behave differently (same tag, no class) only speak for themselves.
  for (const x of results) if (x.state === 'hover' && !x.error) { const s = sigOf(x.r); if (!firsts.has(x.k)) firsts.set(x.k, s); else if (firsts.get(x.k) !== s) mixed.add(x.k) }
  for (const x of results) {
    if (x.error) { odd.push(`${x.h} ${x.state}: ${x.error}`); continue }
    if (!x.r.changes.length) { if (!x.second || mixed.has(x.k)) quiet[x.state].push(x); continue }
    const k = x.state + sigOf(x.r); if (!groups.has(k)) groups.set(k, { ...x, all: new Set() }); for (const m of mixed.has(x.k) ? [x] : x.k) groups.get(k).all.add(m.h)
  }
  const list = [...groups.values()].sort((a, b) => a.state === b.state ? members(b) - members(a) : a.state === 'hover' ? -1 : 1), items = [], shown = list.slice(0, 8), out = [`${title(handle, about)}  scan  ${found.total} interactive element${found.total > 1 ? 's' : ''} of ${found.kinds.length} kind${found.kinds.length > 1 ? 's' : ''}, ${tried} tried`, '']
  const like = g => [...g.all]
  for (const [i, g] of shown.entries()) {
    const n = members(g); out.push(`${i + 1}. ${g.state}  ${g.h} ${plain(g.name)}${g.text ? ` "${g.text}"` : ''}${n > 1 ? `  and ${n - 1} like it (${like(g).filter(x => x !== g.h).slice(0, 5).join(' ')}${n > 6 ? ' …' : ''})` : ''}`)
    for (const c of g.r.changes.slice(0, 4)) out.push('   ' + changeLine(c)); if (g.r.changes.length > 4) out.push(`   …and ${g.r.changes.length - 4} more elements; "magpie act ${g.h} ${g.state}" has all`)
    if (g.r.leaving?.length) out.push(`   leaving differs: ${g.r.leaving.slice(0, 2).map(l => `${l.prop} ${outText(l)}`).join('; ')}`)
    const [a, b] = await crops(g.r, 380); items.push({ buf: a, label: `${i + 1} before  ${g.h}` }, { buf: b, label: `${i + 1} ${g.state}` })
  }
  if (list.length > shown.length) out.push(`…and ${list.length - shown.length} more behaviours (--json has all)`)
  if (!list.length) out.push('None of them change on hover or focus.')
  for (const s of ['hover', 'focus']) if (quiet[s].length) out.push(`no ${s} change: ${quiet[s].slice(0, 8).map(x => x.h).join(' ')}${quiet[s].length > 8 ? ` +${quiet[s].length - 8}` : ''}`)
  if (late) out.push(`${late} more samples were not tried (limit ${max} elements or ${BUDGET / 1000}s). Raise with --max.`)
  for (const o of odd.slice(0, 3)) out.push(`failed: ${o}`)
  const file = items.length ? put(outFile(ctx, session, `act-${handle}-scan.png`), await sheet(items, { cols: 4, maxCell: 420 })) : null
  if (file) out.push('', `image ${file}`)
  const data = { handle, total: found.total, kinds: found.kinds.length, tried, behaviours: list.map(g => ({ ...machine(g.h, g.state, g.r), text: g.text, count: members(g), like: like(g) })), still: { hover: quiet.hover.map(x => x.h), focus: quiet.focus.map(x => x.h) }, untried: late, image: file || undefined }
  keep(ctx, 'act', `${handle} scan`, data, file ? [file] : [])
  ctx.print(out.join('\n'), data)
}
