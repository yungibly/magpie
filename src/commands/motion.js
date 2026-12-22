import { existsSync } from 'node:fs'
import { round, sleep, UserError } from '../core/util.js'
import { ATTR, sel } from '../core/handles.js'
import { beat, enter, title, plain, locate, camera, drawsMotion, pickFrames, filmstrip, outFile, put, keep } from '../core/behaviour.js'
import { RECORDER, dump, surroundings } from '../core/behaviour-record.js'
import { clearOverlays, waitForLoader } from '../core/overlays.js'
import { findScroller, scrollToY, startOf } from '../core/scroll.js'
import { pins, pinLines, pinData } from '../core/behaviour-pins.js'
import { recipe, movesText, staggerText, ms, signature, certainty, curveText, fitText, lasts } from '../core/behaviour-recipe.js'

const canvas = h => h && existsSync(new URL('./canvas.js', import.meta.url)) ? `magpie canvas ${h}` : undefined
const usage = `magpie motion <handle> [--on load|scroll|idle] [--seconds N] [--ref name]

Records everything that moves in an element and explains it as a recipe: what, from and to, how long,
which curve, how staggered, and what sets it off; and what is held in place while the page scrolls. Uses a fresh copy of the page, so entrances and
one-time reveals are seen. Without --on it watches loading, then scrolling past, then sitting still.

  --on       watch only one of the three
  --seconds  longest time to watch each phase (default 6; idle 3)
  --ref      also save the result and film into a reference`

export default {
  name: 'motion', group: 'explore', summary: 'Record what moves in an element and explain it as a recipe to rebuild.', usage,
  flags: { bool: [] },
  async run(ctx) {
    const { flags, print } = ctx, on = flags.on, limit = Math.min(20, Math.max(1, +(flags.seconds || 6))) * 1000
    if (on && !['load', 'scroll', 'idle'].includes(on)) throw new UserError('--on takes load, scroll or idle.')
    const { b, page: home, session, vp, handle, about, scroll, onInterrupt, come } = await enter(ctx, 'magpie motion <handle>', { live: false, settled: !on || on === 'idle' })
    const turns = come?.moves.find(m => m.what === 'states')
    const page = await b.newPage(); onInterrupt(() => page.close().catch(() => {})); const result = { handle, on: on || 'all', phases: {}, notes: [] }, films = []
    try {
      await page.setViewportSize(vp)
      await page.addInitScript(`${RECORDER};window.__mpRec.start()`)
      const r = await watch(page, session.url, handle, about, { on, limit, fixed: !!flags.seconds, turn: turns?.every || 0, vp, result, scroll })
      result.around = await surroundings(page, r.root)
      for (const c of result.around.canvases.slice(0, 6)) for (const phase of ['idle', 'load', 'scroll']) {
        const p = r.phases[phase]; if (!p || c.moving === true) continue
        // Behind other things, a changing picture only says something about the canvas while nothing in front of it moves.
        if (c.behind) { const a = recipe(p.dump); if (a.once.length + a.loops.length + a.scrubbed.length + a.missed.length + a.texts.length) { c.unclear = true; continue } }
        const seen = await drawsMotion(p.shots.filter(s => !p.from || s.t > p.from), c); if (seen === 'few' || (seen === false && p.dump.frames.filter(t => !p.from || t > p.from).length < 8)) c.few = true; else c.moving = seen ?? c.moving
      }
      const blinks = new Set()
      for (const [phase, p] of Object.entries(r.phases)) {
        const a = recipe(p.dump); a.below = p.below; a.hidden = p.hidden; a.held = p.held || []; for (const l of a.loops) l.loop = p.closer?.[a.facts[l.el].path] || l.loop; result.phases[phase] = a
        // A first write is mostly a script setting the stage, so only what had been written before counts here.
        a.missed = a.missed.filter(m => { const k = `${a.facts[m.el].path}|${m.prop}`; return !m.bare && !blinks.has(k) && blinks.add(k) })
        const box = subject(a, p, vp)
        const span = phase === 'scroll' && !a.once.length && !a.scrubbed.length && !a.held.length ? null : active(a, p)
        if (span && box) { const f = await pickFrames(p.shots, { ...span, box, n: phase === 'idle' ? 6 : 9 }); if (f.length > 1) films.push({ phase, buf: await filmstrip(f, box, x => phase === 'scroll' ? `${ms(x.t - span.from)}  page at ${Math.round(x.y)}px` : `${x.t < span.from ? '-' : '+'}${ms(Math.abs(x.t - span.from))}`), frames: f.length, box }) }
      }
      await nameHandles(home, result); if (turns && result.phases.idle) { result.phases.idle.turns = turns; result.phases.idle.turnsText = come.text.find(t => t.startsWith('changes by itself')) }
    } finally { await page.close().catch(() => {}) }
    for (const f of films) f.file = put(outFile(ctx, session, `motion-${handle}-${f.phase}.png`), f.buf)
    const data = machine(result, films, session)
    keep(ctx, 'motion', handle, data, films.map(f => f.file))
    print(human(result, films, title(handle, about), vp), data)
  },
}

/** Drives the fresh page through the phases and returns raw recordings. */
async function watch(page, url, handle, about, { on, limit, fixed, turn, vp, result, scroll }) {
  const began = Date.now()
  const phases = {}, cam = await camera(page); let root = null
  const record = async (name, fn) => {
    await cam.start(); await fn(); await page.evaluate(() => window.__mpRec.stop()); const shots = await cam.stop()
    phases[name] = { shots, dump: await dump(page, root), y: await page.evaluate(() => window.__mpRec.pos()) }
  }
  // Quiet means that nothing changes any more, in time and in frames. `max` is for what never stops. A slow machine needs longer
  // for the same move, so unless --seconds was given it only counts once a fair number of frames was drawn.
  const quiet = async (max, still = 700, min = 1200) => {
    const t0 = Date.now(), look = () => page.evaluate(() => { const R = window.__mpRec; return { a: R.active(), w: performance.now() - R.lastWrite(), f: R.since(), n: R.drawn(), r: document.readyState } }).catch(() => ({ a: 1, n: 0 })), n0 = (await look()).n; let last = t0, n = 0
    while (Date.now() - t0 < max || (!fixed && n < max / 25 && Date.now() - t0 < max * 3)) {
      const s = await look(); n = s.n - n0; if (s.a || !(s.w >= still) || s.f < 6 || s.r !== 'complete') last = Date.now()
      if (Date.now() - last > 300 && Date.now() - t0 > min && n >= 8) return
      await sleep(120)
    }
  }
  const find = async () => { const at = await locate(page, handle, about); if (at) root = sel(handle); return at }
  let at = null
  await cam.start()
  const res = await page.goto(url, { waitUntil: 'commit', timeout: 30000 }).catch(e => { throw new UserError(`Could not reload ${url} for a clean recording: ${e.message.split('\n')[0]}`) })
  if (res && res.status() >= 400) result.notes.push(`The fresh copy answered ${res.status()}.`)
  const t0 = Date.now(); await page.mouse.move(vp.width - 2, vp.height - 2)
  while (Date.now() - t0 < 12000 && !(at = await find())) await sleep(150)
  if (!at) result.notes.push('The element was not found on a fresh load, so the whole page was watched.')
  // Behind a loading screen there is nothing to see yet; the entrance comes when it leaves.
  const loader = at ? await waitForLoader(page, { limit: 25000 }) : 'none', from = loader === 'gone' ? await page.evaluate(() => window.__mpRec.now()) - 1200 : undefined
  if (loader === 'gone') result.notes.push(`A loading screen covered the page for the first ${ms(from)}.`)
  if (loader === 'stuck') result.notes.push('A loading screen still covered the page after 25s, so the entrance behind it was not seen.')
  await quiet(limit)
  await page.evaluate(() => window.__mpRec.stop()); const shots = await cam.stop()
  at = await find() || at
  if (!on || on === 'load') phases.load = { shots, dump: await dump(page, root), y: 0, from, hidden: loader === 'stuck' }
  if (at && at.top > vp.height && phases.load && !on) phases.load.below = true
  if (on === 'load') return { phases, root }

  await clearOverlays(page).catch(() => {})
  if (scroll.kind !== 'document') scroll = await findScroller(page)
  const go = y => scrollToY(page, scroll, y, { dwell: 200 })
  if (scroll.kind !== 'document') at = await locate(page, handle, about) || at
  const offset = scroll.kind === 'document' ? 0 : await page.evaluate(() => window.__mpRec.pos()) - await page.evaluate(() => scrollY)
  const top = (at?.top ?? 0) + offset, height = at?.height ?? vp.height
  if (!on || on === 'scroll') {
    const cam2 = await camera(page), y0 = Math.max(0, top - vp.height * 1.05), dist = Math.min(top + height - y0, Math.max(vp.height * 1.6, 5200)), step = Math.max(45, Math.min(130, dist / 45))
    if (top + height - y0 > dist) result.notes.push(`Scrolled through the first ${Math.round(dist)}px of a ${Math.round(height)}px element.`)
    if (y0 > 0) { await page.evaluate(() => window.__mpRec.start()); await go(y0); await beat(page, 350, 6) }
    await page.mouse.move(vp.width - 2, vp.height / 2)
    await page.evaluate(() => { window.__mpRec.start(); window.__mpRec.baseline() }); await cam2.start()
    let reached = dist
    for (const dir of [1, -1]) {
      // In bursts, as a hand would: what keeps going through the pauses runs on time, what stops with them follows the scroll.
      // Beside heavy WebGL every wheel event takes long to land, so steps grow to fit the time, up to a point where reveals would be skipped.
      const t0 = Date.now(), most = vp.height * 0.45; let d = 0, k = 0, stride = step
      while (d < reached && Date.now() - t0 < 9000) {
        await page.mouse.wheel(0, stride * dir); d += stride; await sleep(34); if (dir > 0 && ++k % 9 === 0) await beat(page, 320, 6, 1000)
        const each = (Date.now() - t0) / Math.max(1, d / stride); if (k > 3 || dir < 0) stride = Math.min(most, Math.max(step, (reached - d) / Math.max(1, (7000 - (Date.now() - t0)) / each)))
      }
      if (dir > 0 && d < dist) { reached = d; result.notes.push(`This page draws slowly here, so only the first ${Math.round(d)}px were scrolled.`) }
      await beat(page, dir > 0 ? 250 : 0); await quiet(Math.min(limit, 2500), 250, 350)
    }
    await page.evaluate(() => window.__mpRec.stop()); const s = await cam2.stop()
    phases.scroll = { shots: s, dump: await dump(page, root), y: y0 }
    if (at && root) {
      phases.scroll.held = await pins(page, handle)
      if (await page.evaluate(s => { const e = document.querySelector(s); return !!(e?.closest('.pin-spacer') || e?.querySelector('.pin-spacer')) }, root)) result.notes.push('A script (ScrollTrigger) holds something here in place while the page scrolls. From where to where was not measured; the film shows it.')
    }
    // What stops while it is out of sight shows its speed only in pieces. If they don't add up, it is watched again kept in view.
    const D = recipe(phases.scroll.dump), closer = phases.scroll.closer = {}
    for (const l of D.loops.filter(l => l.loop && !l.loop.speed && !l.loop.period).slice(0, 2)) {
      const { path, box } = D.facts[l.el]; await go(Math.max(0, box[1] + box[3] / 2 - vp.height / 2)); await beat(page, 300, 6)
      await page.evaluate(() => { window.__mpRec.start(); window.__mpRec.baseline() }); await beat(page, 3000, 40, 9000); await page.evaluate(() => window.__mpRec.stop())
      const a = recipe(await dump(page, root)), seen = a.loops.find(o => o.loop && a.facts[o.el].path === path); if (seen?.loop.speed || seen?.loop.period) closer[path] = seen.loop
    }
    const y = phases.scroll.dump.scrolls; if (y.length < 4) result.notes.push('Wheel input did not scroll the page (it may use its own scroller).')
  }
  if (!on && Date.now() - began > 40000) result.notes.push('This page is slow to draw here, so it was not watched at rest. Add --on idle for that.')
  else if (!on || on === 'idle') {
    await go(startOf({ y: top, h: height }, vp.height)); await beat(page, 600, 8) // where a visitor first meets it
    const cam3 = await camera(page); await page.evaluate(() => { window.__mpRec.start(); window.__mpRec.baseline() }); await cam3.start()
    // Parts that take turns are watched until at least one has handed over.
    const time = Math.max(on === 'idle' ? Math.max(3000, limit) : 3000, fixed ? 0 : Math.min(9000, turn * 1.3)); await beat(page, time, 24, time * 3); await page.evaluate(() => window.__mpRec.stop()); const s = await cam3.stop()
    phases.idle = { shots: s, dump: await dump(page, root), y: await page.evaluate(() => window.__mpRec.pos()) }
  }
  return { phases, root }
}

/** Crop for the film: around the things that move, never smaller than is readable. */
function subject(a, p, vp) {
  const bs = [...a.once, ...a.scrubbed, ...(a.once.length || a.scrubbed.length ? [] : a.loops)].flatMap(o => o.els).map(i => a.facts[i]?.box).filter(b => b && b[2] > 1 && b[3] > 1)
  const seen = bs.map(([x, y, w, h]) => ({ x, y: y - p.y, w, h })).filter(b => b.x < vp.width && b.x + b.w > 0 && (p.dump.scrolls.length > 4 || (b.y < vp.height && b.y + b.h > 0)))
  if (!seen.length) return p.dump.scrolls.length > 4 || !bs.length ? { x: 0, y: 0, width: vp.width, height: vp.height } : null
  if (p.dump.scrolls.length > 4) return { x: 0, y: 0, width: vp.width, height: vp.height }
  const x0 = Math.min(...seen.map(b => b.x)), x1 = Math.max(...seen.map(b => b.x + b.w)), y0 = Math.min(...seen.map(b => b.y)), y1 = Math.max(...seen.map(b => b.y + b.h)), pad = 40
  const w = Math.max(480, x1 - x0 + pad * 2), h = Math.max(200, y1 - y0 + pad * 2), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const x = Math.max(0, Math.min(vp.width - w, cx - w / 2)), y = Math.max(0, Math.min(vp.height - h, cy - h / 2))
  return { x: Math.max(0, x), y: Math.max(0, y), width: Math.min(vp.width, w), height: Math.min(vp.height, h) }
}
/** The stretch of time worth filming. */
function active(a, p) {
  const f = p.dump.frames; if (!f.length) return null
  if (p.dump.scrolls.length > 4) { const s = p.dump.scrolls, turn = s.reduce((m, x) => x[1] > m[1] ? x : m, s[0]); return { from: s[0][0], to: turn[0] + 900 } }
  if (a.once.length) return { from: a.once[0].start, to: Math.min(f.at(-1), Math.max(...a.once.map(o => o.start + o.duration + (o.stagger?.spread || 0)))) }
  const lap = a.loops.map(l => l.loop?.period || +l.duration || 0).filter(x => x > 200).sort((x, y) => x - y)[0]
  const t0 = p.from ? f.find(t => t >= p.from) ?? f[0] : f[0]
  return a.loops.length || p.dump.frames.length ? { from: t0, to: Math.min(f.at(-1), t0 + (lap || 4000)) } : null
}

/** Elements were recorded on another copy of the page; give their twins here a handle the agent can use. */
async function nameHandles(page, result) {
  const want = new Map(); for (const a of Object.values(result.phases)) for (const o of [...a.once, ...a.loops, ...a.scrubbed].slice(0, 40)) { const f = a.facts[o.first ?? o.el]; want.set(f.path, f.name) ; if (o.trigger?.on !== undefined) want.set(a.facts[o.trigger.on].path, a.facts[o.trigger.on].name) }
  for (const c of result.around.canvases) want.set(c.path, c.name)
  const held = Object.values(result.phases).flatMap(a => a.held.flatMap(p => [p, ...p.over])); for (const p of held) want.set(p.path, p.name)
  const got = await page.evaluate(([list, A]) => { let n = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${A}^="e"]`)].map(x => +x.getAttribute(A).slice(1) || 0)); const out = {}; for (const [p, name] of list) { let e; try { e = document.querySelector(p) } catch {} ; if (!e || e.localName !== name.split(/[.#]/)[0]) continue; if (!e.hasAttribute(A)) e.setAttribute(A, 'e' + ++n); out[p] = e.getAttribute(A) } window.__mpN = n; return out }, [[...want], ATTR])
  for (const a of Object.values(result.phases)) for (const f of Object.values(a.facts)) f.handle = got[f.path] || null
  for (const c of result.around.canvases) c.handle = got[c.path] || null
  for (const p of held) p.h = got[p.path] || null
}

const HEAD = { load: 'on load', scroll: 'on scroll', idle: 'at rest' }
const who = (a, o) => { const f = a.facts[o.first ?? o.el]; return `${f.handle || '-'}${o.n > 1 ? ` ×${o.n}` : ''}`.padEnd(9) + plain(f.name) + (o.pseudo || '') + (o.n === 1 && f.text && f.text.length < 30 ? ` "${f.text}"` : '') }
const fitNote = o => fitText(o) && ', ' + fitText(o)
function triggerText(a, t, phase) {
  if (!t || (phase === 'load' && t.on !== undefined && /^(html|body)/.test(a.facts[t.on].name))) return ''
  const p = []; if (t.change) p.push(`${t.change} on ${a.facts[t.on].handle || a.facts[t.on].name}`)
  if (t.observer && (t.top !== undefined || t.change)) p.push(`IntersectionObserver threshold ${t.observer.threshold.join('/')}${/[1-9]/.test(t.observer.margin) ? ` margin ${t.observer.margin}` : ''}`)
  if (t.top !== undefined) p.push(p.length ? `its top was at ${t.top}% of the viewport` : `starts when its top is at about ${t.top}% of the viewport`)
  return p.length ? (t.change || t.observer ? 'set off by ' : '') + p.join('; ') : ''
}
function human(r, films, head, vp) {
  const out = [`${head}  motion  (fresh load, ${vp.width}x${vp.height})`], css = [], loopsSeen = new Set(), told = new Set(); let gap = 0, MAX = 8
  for (const [phase, a] of Object.entries(r.phases)) {
    gap = Math.max(gap, a.frameGap); const first = a.once[0]?.start, lines = [], fresh = a.once.filter(o => !told.has(signature(o, a.facts))), old = a.once.length - fresh.length
    for (const o of fresh) told.add(signature(o, a.facts))
    // What also runs while nothing scrolls was not set off by scrolling.
    const idle = phase === 'scroll' && r.phases.idle ? new Set(r.phases.idle.once.map(o => signature(o, r.phases.idle.facts))) : null; if (idle) for (const o of fresh) if (idle.has(signature(o, a.facts))) o.trigger = null
    const top = [...fresh].sort((x, y) => y.weight - x.weight).slice(0, MAX), rest = fresh.filter(o => !top.includes(o)); let said = ''
    for (const o of fresh.filter(o => top.includes(o))) {
      lines.push(`  ${who(a, o)}  ${movesText(o.moves)}`)
      lines.push(`           ${[`${lasts(o)} ${curveText(o)}${o.ease.css && o.ease.kind === 'curve' && !o.ease.css.startsWith(o.ease.name) ? ` ~ ${o.ease.css}` : ''}`, staggerText(o.stagger), phase === 'load' ? `starts +${ms(o.start - first)}` : '', o.delay && !o.stagger ? `delay ${ms(o.delay)}` : '', o.again ? `again ${o.again.every ? `every ${ms(o.again.every)}` : `${o.again.times}× at uneven intervals`}` : '', o.source + fitNote(o)].filter(Boolean).join(' · ')}`)
      const t = triggerText(a, o.trigger, phase); if (t && t !== said) lines.push(`           ${t}`); said = t
      if (css.length < 3 && !o.mirrors && !o.cut && !o.late && (o.exact || !o.slow && !o.few)) css.push(rebuild(o, css.length))
    }
    if (rest.length) lines.push(`  …and ${rest.length} smaller moves on ${[...new Set(rest.map(o => a.facts[o.first].handle).filter(Boolean))].slice(0, 10).join(' ')} (--json has all)`)
    if (old) lines.push(`  ${old === 1 ? 'one move' : `${old} moves`} from above, again`)
    a.scrubbed = a.scrubbed.filter(o => { if (!o.native) return true; const k = a.facts[o.el].path + o.source; return !loopsSeen.has(k) && loopsSeen.add(k) })
    if (a.scrubbed.length) {
      lines.push('  tied to scroll position')
      for (const o of a.scrubbed.slice(0, 6)) lines.push(`  ${who(a, o)}  ${movesText(o.moves)}  ${scrubText(a, o)}`)
      if (a.scrubbed.length > 6) lines.push(`  …and ${a.scrubbed.length - 6} more`)
      for (const o of a.scrubbed.filter(o => !o.loose).slice(0, 2)) if (css.length < 5) css.push(rebuildScrub(o, css.length))
    }
    if (a.held.length) lines.unshift('  held in place', ...pinLines(a.held))
    if (a.missed.length) lines.push(`  changed during one slow frame, so whether and how they moved was not seen: ${a.missed.slice(0, 4).map(m => `${plain(a.facts[m.el].name)} ${m.prop} ${m.from}→${m.to} (${ms(m.within)})`).join(', ')}${a.missed.length > 4 ? `, +${a.missed.length - 4} more` : ''}`)
    const loops = a.loops.filter(l => { const k = a.facts[l.el].path + (l.pseudo || '') + l.source; return !loopsSeen.has(k) && loopsSeen.add(k) })
    if (loops.length) {
      lines.push('  never stops')
      const N = MAX > 6 ? 6 : 3; for (const o of loops.slice(0, N)) lines.push(`  ${who(a, o)}  ${o.loop ? o.loop.text : `${movesText(o.moves)}  every ${ms(o.duration)} ${o.ease.name}${o.direction !== 'normal' ? ' ' + o.direction : ''}${o.phase ? `, ${ms(o.phase)} apart` : ''}`} · ${o.source}`)
      if (loops.length > N) lines.push(`  …and ${loops.length - N} more`)
    }
    for (const t of a.texts.filter(t => { const k = 'text' + a.facts[t.el].path; return t.first !== t.last && t.t1 - t.t0 > 50 && !told.has(k) && told.add(k) }).slice(0, 3)) lines.push(`  ${(a.facts[t.el].handle || '-').padEnd(9)}${a.facts[t.el].name}  text runs "${(t.first || '').slice(0, 16)}" → "${t.last.slice(0, 16)}" over ${ms(t.t1 - t.t0)} (${t.n} changes)`)
    if (a.turnsText) lines.unshift(`  ${a.turnsText}`)
    if (a.dropped) lines.push(`  ${a.dropped} writes to further elements were not followed`)
    out.push('', `${HEAD[phase]}${phase === 'load' && first ? `  first move ${ms(first)} after navigation` : ''}`, ...(lines.length ? lines : [a.hidden ? '  not seen: a loading screen covered it the whole time' : `  nothing ${loopsSeen.size ? 'beyond the loops above' : r.around.canvases.some(c => c.moving) ? 'moved in the layout; the canvas below has a life of its own' : 'moved'}` + (phase === 'load' && a.below ? ' (it is below the first screen)' : '')])); if (lines.length > 12) MAX = 4
  }
  const s = r.around, no = []
  for (const c of s.canvases.slice(0, 4)) no.push(`  ${(c.handle || '-').padEnd(9)}${c.name} ${c.w}x${c.h}${c.behind ? ', behind it' : ''}  ${c.moving ? 'moving' : c.few ? 'too few pictures were taken here to tell whether it moves' : c.moving === false ? 'looked still while watched' : c.unclear ? 'things move in front of it, so the film cannot tell whether it does' : 'not in view while filming'}${canvas(c.handle) ? `; read what it draws with: ${canvas(c.handle)}` : ''}`)
  if (s.canvases.length > 4) no.push(`  …and ${s.canvases.length - 4} more canvases`)
  for (const v of s.videos.slice(0, 3)) no.push(`  ${v.name} video ${v.w}x${v.h}${v.dur ? `, ${v.dur}s` : ''}${v.loop ? ', loops' : ''}`)
  for (const f of s.frames.slice(0, 3)) no.push(`  iframe from ${f}: its motion is out of reach`)
  if (no.length) out.push('', 'drawn, not laid out: motion inside these cannot be read, only seen in the film', ...no)
  if (s.libs.length) out.push('', `libraries: ${s.libs.join(', ')}`)
  if (css.length) out.push('', 'rebuild', ...css.map(l => '  ' + l))
  for (const n of r.notes) out.push(`note: ${n}`)
  if (gap > 40) out.push(`note: this machine ${gap > 1000 ? `stood still for ${ms(gap)} at a time` : `drew a frame every ${gap}ms`}, ${gap > 100 ? 'and many scripts slow their own clock when that happens. Scripted durations, delays and staggers are upper limits, and no CSS is written for them.' : 'so fitted timings are looser than usual.'}`)
  out.push('', ...films.map(f => `film ${f.phase}: ${f.file}`)); if (!films.length) out.push(Object.values(r.phases).some(a => a.once.length || a.loops.length || a.scrubbed.length || a.held.length || a.missed.length) ? 'No film: too few pictures were taken, or none that differ.' : 'No film: nothing visible changed.')
  return out.join('\n')
}
function scrubText(a, o) {
  if (o.native) { const t = o.scroll; return `${o.ease.name === 'linear' ? '' : o.ease.name + ' '}over ${t.kind}(${t.axis === 'block' ? '' : t.axis})${rangeText(o) ? ` range ${rangeText(o, ' to ')}` : ''}${t.subject != null && t.subject !== o.el ? ` of ${a.facts[t.subject]?.name || 'another element'}` : ''} · ${o.source}` }
  if (o.loose) return `moves while the page scrolls and settles after it: a smoothed or speed-driven value, so no fixed position belongs to it · ${o.source}`
  return `${o.linear == null ? '' : o.linear < 0.05 ? 'linear ' : `eased (off a straight line by ${round(o.linear * 100, 0)}%) `}while its top goes from ${o.from.top}% to ${o.to.top}% of the viewport${o.perPx && /px/.test(o.moves[0].from + o.moves[0].to) ? `, ${o.perPx}px per px` : ''}${o.smooth ? ', with lag after the scroll stops' : ''} · ${o.source}`
}
const rangeText = (o, by = ' ') => o.range && o.range.some(x => x !== 'normal') ? o.range.map(x => x.replace(/^none /, '')).join(by) : ''
const cssProp = list => { const T = /^(translate|scale|rotate|skew)/, t = list(m => T.test(m.prop)), f = list(m => /^(blur|brightness|contrast|saturate|grayscale|hue-rotate)$/.test(m.prop)), rest = list(m => !T.test(m.prop) && !/^(blur|brightness|contrast|saturate|grayscale|hue-rotate)$/.test(m.prop)); return { t, f, rest } }
function frameCss(moves, side) {
  const g = cssProp(q => moves.filter(q)), v = m => (typeof side === 'string' ? m[side] : m.steps.find(x => x[0] === side)?.[1] ?? '').replace(/….*/, m.from.match(/[a-z%]+$/)?.[0] || '')
  return [...g.rest.map(m => `${m.prop}: ${v(m)}`), g.t.length && `transform: ${g.t.map(m => `${m.prop.replace(/ \(.*/, '')}(${v(m)})`).join(' ')}`, g.f.length && `filter: ${g.f.map(m => `${m.prop}(${v(m)})`).join(' ')}`].filter(Boolean).join('; ')
}
const letter = i => String.fromCharCode(97 + i)
/** Keyframes as CSS. In-between steps are kept when every property shares them. */
function framesCss(moves, name) {
  const at = moves.find(m => m.steps)?.steps.map(x => x[0]), all = at && at.length < 8 && moves.every(m => m.steps && m.steps.length === at.length && m.steps.every((x, i) => x[0] === at[i]))
  return `@keyframes ${name} { ${all ? at.map(p => `${round(p * 100, 1)}% { ${frameCss(moves, p)} }`).join(' ') : `from { ${frameCss(moves, 'from')} } to { ${frameCss(moves, 'to')} }`} }`
}
const rebuild = (o, i) => `${framesCss(o.moves, letter(i))}  .${letter(i)} { animation: ${letter(i)} ${round(o.duration, 0)}ms ${o.ease.css || 'ease-out'} both${certainty(o) === 'unsure' ? ' /* curve is a guess */' : ''}${o.stagger?.each ? `; animation-delay: calc(var(--i) * ${o.stagger.each}ms)` : ''} }`
function rebuildScrub(o, i) {
  const pc = t => { const v = round((100 - t) / 100 * o.vh / (o.vh + o.height) * 100, 0); return v > -6 && v < 0 ? 0 : v > 100 && v < 106 ? 100 : v }
  const range = o.native ? rangeText(o) : `cover ${pc(o.from.top)}% cover ${pc(o.to.top)}%`
  return `${framesCss(o.moves, letter(i))}  .${letter(i)} { animation: ${letter(i)} linear both; animation-timeline: ${o.native ? o.scroll.kind : 'view'}()${range ? `; animation-range: ${range}` : ''} }`
}
function machine(r, films, session) {
  const clean = (a, o) => { const f = a.facts[o.first ?? o.el]; return { handle: f.handle, element: f.name, pseudo: o.pseudo || undefined, count: o.n, cutOff: o.cut || undefined, moves: o.moves.map(({ prop, from, via, to }) => ({ prop, from, via, to })), durationMs: o.duration && round(!o.exact && (o.slow || o.few) ? Math.max(o.duration, o.most || 0) : o.duration, 0), atLeastMs: !o.exact && (o.slow || o.few && !o.cut) ? round(o.least, 0) : o.late ? round(o.duration, 0) : undefined, startUnseen: o.late ? true : undefined, easing: o.ease && { name: o.ease.name, css: o.ease.css, certainty: certainty(o) }, startMs: o.start != null ? round(o.start, 0) : undefined, delayMs: o.delay || undefined, stagger: o.stagger || undefined, source: o.source, fitted: !o.exact || undefined, fitError: o.error ?? undefined, again: o.again || undefined, trigger: o.trigger && { ...o.trigger, on: o.trigger.on !== undefined ? a.facts[o.trigger.on].handle : undefined, observer: o.trigger.observer && { margin: o.trigger.observer.margin, threshold: o.trigger.observer.threshold } } } }
  return {
    handle: r.handle, url: session.url,
    ...Object.fromEntries(Object.entries(r.phases).map(([k, a]) => [k, {
      moves: a.once.map(o => clean(a, o)), loops: a.loops.map(o => ({ ...clean(a, o), loop: o.loop?.text, iterations: 'infinite', direction: o.direction })),
      scrubbed: a.scrubbed.map(o => ({ ...clean(a, o), from: o.loose ? undefined : o.from, to: o.loose ? undefined : o.to, smoothed: o.loose || undefined, linearMiss: o.loose ? undefined : o.linear, range: o.range || undefined, timeline: o.scroll || undefined })),
      missed: a.missed.length ? a.missed.map(m => ({ element: a.facts[m.el].name, prop: m.prop, from: m.from, to: m.to, withinMs: round(m.within, 0) })) : undefined,
      held: pinData(a.held), texts: a.texts.map(t => ({ handle: a.facts[t.el].handle, from: t.first, to: t.last, ms: round(t.t1 - t.t0, 0) })), turns: a.turns, frameGapMs: a.frameGap, tweens: a.tweens.length ? a.tweens.slice(0, 40).map(({ vars, duration, els }) => ({ element: a.facts[els[0]].name, count: els.length, duration, vars })) : undefined,
    }])),
    undecodable: { canvases: r.around.canvases.map(({ handle, name, w, h, moving, few, behind }) => ({ handle, element: name, w, h, behindElement: behind || undefined, moving: few && !moving ? null : moving ?? null, next: canvas(handle) })), videos: r.around.videos, frames: r.around.frames }, libraries: r.around.libs, notes: r.notes, films: films.map(f => ({ phase: f.phase, file: f.file })),
  }
}
