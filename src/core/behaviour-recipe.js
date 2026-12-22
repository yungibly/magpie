// From a recording to a recipe: which things move together, by how much, for how long,
// on what curve, how far apart, and what set them off.
import { round } from './util.js'
import { dehash } from './behaviour.js'
import { fitCurve, namedCurve, readEasing, spring } from './behaviour-easing.js'
import { channels, moves, movesText, ms, show, skeleton, tidy } from './behaviour-values.js'

const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0 }
const SKIP = new Set(['at', 'easing', 'composite'])
const kebab = k => k === 'cssFloat' ? 'float' : k.startsWith('--') ? k : k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())
const same = (a, b, t) => Math.abs(a - b) <= t

/** One Animation object as a track. */
function declared(a) {
  const props = [...new Set(a.frames.flatMap(f => Object.keys(f)))].filter(k => !SKIP.has(k)), list = []
  for (const k of props) {
    const steps = a.frames.filter(f => f[k] !== undefined).map(f => [f.at, f[k]]); if (steps.length < 2) continue
    const vals = steps.map(s => s[1])
    if (steps.length === 2) list.push(...moves(kebab(k), ...vals).map(m => ({ ...m, css: kebab(k) })))
    else {
      const ch = vals.map(v => channels(kebab(k), v))
      if (ch.every(Boolean)) for (const c of new Set(ch.flatMap(o => Object.keys(o)))) { const u = ch.find(o => o[c])[c].u, v = ch.map(o => o[c]?.n ?? (/scale|bright|contrast|satur/.test(c) ? 1 : 0)), t = v.map(n => `${tidy(n, 3)}${n ? u : ''}`); if (new Set(t).size > 1) list.push({ prop: c, css: kebab(k), from: t[0], via: thin(t.slice(1, -1), steps.slice(1, -1)), to: t.at(-1), n: [v[0], v.at(-1)], steps: t.map((x, i) => [steps[i][0], x]) }) }
      else { const t = vals.map(show); if (new Set(t).size > 1) list.push({ prop: kebab(k), css: kebab(k), from: t[0], via: thin(t.slice(1, -1), steps.slice(1, -1)), to: t.at(-1), steps: t.map((x, i) => [steps[i][0], x]) }) }
    }
  }
  if (!list.length) return null
  const per = new Set(a.frames.slice(0, -1).map(f => f.easing)), kf = per.size === 1 ? [...per][0] : null
  const css = a.easing !== 'linear' ? a.easing : kf || 'linear', scroll = !!a.timeline, dur = +a.duration
  const e = readEasing(css, dur), type = a.type === 'CSSTransition' ? 'css transition' : a.type === 'CSSAnimation' ? `@keyframes ${dehash('.' + a.name).slice(1)}` : 'Web Animations API'
  return {
    el: a.el, pseudo: a.pseudo, moves: list, delay: +a.delay || 0, duration: scroll ? null : dur / (a.rate || 1), iterations: a.iterations, direction: a.direction, scroll: a.timeline, range: a.range,
    ease: { name: per.size > 1 ? 'differs per keyframe' : e.name, css: e.css, spring: e.fit?.kind === 'spring' ? e.fit : null }, start: (a.start ?? a.seen) + (+a.delay || 0), source: type, box: a.box, steps: a.frames.map(f => ({ at: f.at, easing: f.easing })), exact: true, state: a.state,
  }
}
const thin = (v, steps) => v.length > 4 ? [`(${v.length} keyframes)`] : v.map((x, i) => `${x} at ${round(steps[i][0] * 100, 0)}%`)

const framesIn = (f, a, b) => { let n = 0; for (const t of f) if (t > a + 1 && t < b - 1) n++; return n }
/**
 * The value before a script's first write. Often that write is already one step into the move, so taking it for the start would be wrong.
 * It only counts when the first write lies on the way from there to the end; otherwise the script set its own starting point.
 * Returns {start} or, when the first step is too long to tell the two apart, {late}: the start was not seen.
 */
function before(base, hist, prop) {
  if (base === undefined || base === '' || hist[0][1] !== '') return {}
  const vals = hist.slice(1).map(x => x[1]).filter(v => v !== '' && v !== null); if (vals.length < 2) return {}
  const read = v => { const c = channels(prop, v); return c ? { s: Object.keys(c).filter(k => c[k].n !== (/scale|bright|contrast|satur/.test(k) ? 1 : 0)).map(k => k + c[k].u).join(), c } : { ...skeleton(v) } }, B = read(base), one = read(vals[0]), end = read(vals.at(-1)), id = k => /scale|bright|contrast|satur/.test(k) ? 1 : 0
  if (B.c && one.c && end.c) {
    if (!B.s) return {}
    const all = [B, one, end].map(x => x.c), keys = new Set(all.flatMap(c => Object.keys(c))); for (const k of keys) { const u = new Set(all.map(c => c[k]?.n ? c[k].u : null).filter(x => x !== null)); if (u.size > 1) return {} }
    B.nums = []; one.nums = []; end.nums = []; for (const k of keys) [B, one, end].forEach((x, i) => x.nums.push(all[i][k]?.n ?? id(k))); B.s = one.s = end.s = ''
  }
  if (!B.nums || B.s !== end.s || one.s !== end.s || B.nums.length !== end.nums.length) return {}
  const i = end.nums.reduce((m, v, k) => Math.abs(v - B.nums[k]) > Math.abs(end.nums[m] - B.nums[m]) ? k : m, 0), all = end.nums[i] - B.nums[i], step = one.nums[i] - B.nums[i]
  if (!all || step / all < 0.002 || step / all > 1.0001) return {}
  return step / all > 0.5 ? { late: show(base) } : { start: base }
}
/** Inline-style history of one element as tracks: still-to-still stretches of numeric change. */
function scripted(s, fact, frames, g, early) {
  const out = [], prevFrame = t => { let lo = 0, hi = frames.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (frames[m] < t - 0.5) lo = m; else hi = m - 1 } return frames[lo] < t - 0.5 ? frames[lo] : t - 1000 / 60 }
  for (const [key, hist] of Object.entries(s.p)) {
    // Without an inline transform there is none.
    const prop = key.replace('@', ''), T = /^(transform|translate|scale|rotate|filter)$/.test(prop), { start, late } = before(s.base?.[key], hist, prop), h = hist.map((x, i) => i === 0 && start ? [x[0], start, x[2]] : T && x[1] === '' ? [x[0], 'none', x[2]] : x).filter(([, v]) => v !== '' && v !== null)
    if (h.length < 2) continue
    const lines = new Map(), put = (name, unit, t, n) => { let l = lines.get(name); if (!l) lines.set(name, l = { name, unit, pts: [] }); l.pts.push({ t: t[0], v: n, y: t[2] }) }
    const ch = h.map(([, v]) => channels(prop, v))
    if (['transform', 'translate', 'scale', 'rotate', 'filter', 'backdrop-filter'].includes(prop) && ch.every(Boolean)) {
      const names = new Set(ch.flatMap(o => Object.keys(o)))
      for (const c of names) { const u = ch.find(o => o[c])[c].u; h.forEach((t, i) => put(c, u, t, ch[i][c]?.n ?? (/scale|bright|contrast|satur/.test(c) ? 1 : 0))) }
    } else {
      // Any other value: follow the number inside it that travels furthest.
      const sk = h.map(([, v]) => skeleton(v)), last = sk.at(-1), ok = sk.map(x => x.s === last.s && x.nums.length === last.nums.length)
      if (!last.nums.length || ok.filter(Boolean).length < 2) continue
      const first = sk[ok.indexOf(true)]; let w = 0, best = -1
      last.nums.forEach((_, i) => { const v = sk.filter((_, j) => ok[j]).map(x => x.nums[i]), d = Math.max(...v) - Math.min(...v); if (d > best) { best = d; w = i } })
      if (best <= 0) continue
      const plain = /^#[a-z%]*$/.test(last.s)
      h.forEach((t, i) => { if (ok[i]) { put(prop, plain ? last.s.slice(1) : '', t, sk[i].nums[w]); lines.get(prop).pts.at(-1).raw = plain ? undefined : t[1] } })
      if (!plain) lines.get(prop).whole = true
    }
    for (const l of lines.values()) {
      const pts = l.pts.filter((p, i, a) => i === 0 || p.v !== a[i - 1].v); if (pts.length < 2) continue
      // Still means frames were drawn without a change. A long gap with no frames is only a stall.
      const segs = [[pts[0]]]
      for (let i = 1; i < pts.length; i++) { if (pts[i].t - pts[i - 1].t > 110 && i > 1 && framesIn(frames, pts[i - 1].t, pts[i].t) >= 4) segs.push([{ ...pts[i - 1], t: prevFrame(pts[i].t), held: true }]); segs.at(-1).push(pts[i]) }
      for (let [k, q] of segs.entries()) {
        if (q.length < 2) continue
        const untouched = hist[0][1] === '' && q[0].t === hist[0][0]; q[0] = { ...q[0], t: Math.max(q[0].t, prevFrame(q[1].t)) }
        // A value set to its starting point and then animated back: the first jump is staging, not motion.
        const d0 = q[1].v - q[0].v, rest = q.at(-1).v - q[1].v, later = q.slice(1).map(p => p.v); if (q.length > (untouched ? 2 : 3) && d0 * rest < 0 && Math.abs(d0) > 0.5 * (Math.max(...later) - Math.min(...later))) q = q.length > 3 ? q.slice(1) : [{ ...q[1], t: q[0].t }, ...q.slice(1)]
        const v = q.map(p => p.v), travel = Math.max(...v) - Math.min(...v); if (travel < (/scale|opacity/.test(l.name) ? 0.004 : 0.3)) continue
        const u = l.unit, txt = p => p.raw ? show(p.raw) : `${tidy(p.v, 3)}${p.v ? u : ''}`
        const tail = frames.filter(f => f > q.at(-1).t + 1).slice(0, 3).map(t => ({ t, v: q.at(-1).v }))
        out.push({ el: s.el, css: prop, prop: l.name, unit: u, pts: q, samples: [...q.map(({ t, v }) => ({ t, v })), ...tail], from: txt(q[0]), to: txt(q.at(-1)), n: [q[0].v, q.at(-1).v], range: [Math.min(...v), Math.max(...v)], t0: q[0].t, t1: q.at(-1).t, open: frames.filter(f => f > q.at(-1).t + 0.5).length < 4, bare: untouched && q[1].t === hist[1][0], late: k ? undefined : late ?? (early === false && q[0].t <= frames[0] ? true : undefined), box: s.box, gsap: fact?.gsap })
      }
    }
  }
  return out
}

/** Motion that never settles: a drift, a cycle, or neither. */
function describeLoop(p, onTicks) {
  // The first sample is how the element stood before the script touched it. The jump from there is not part of the motion.
  const pts = onTicks(p.pts.length > 6 ? p.pts.slice(1) : p.pts).filter((q, i, l) => q.t !== l[i + 1]?.t), dur = pts.at(-1).t - pts[0].t, steps = pts.slice(1).map((q, i) => ({ dt: q.t - pts[i].t, dv: q.v - pts[i].v })).filter(s => s.dt > 0), sp = steps.map(s => s.dv / s.dt * 1000), mid0 = median(sp)
  const spin = p.prop.startsWith('rotate') && turning(p.prop, pts, steps); if (spin) return spin
  const wrap = s => Math.sign(s.dv) !== Math.sign(mid0) && Math.abs(s.dv) > Math.abs(p.range[1] - p.range[0]) * 0.6, wraps = steps.filter(wrap).length
  // Loops are often stopped while out of sight; such a pause says nothing about their speed.
  const beat = median(steps.map(s => s.dt)), pause = s => s.dt > beat * 4 && Math.abs(s.dv / s.dt * 1000) < Math.abs(mid0) * 0.3
  // Judged along the whole line, not step by step: a value written for one frame and seen in the next makes single steps look uneven.
  const runs = [[pts[0]]]; steps.forEach((s, i) => { if (wrap(s) || pause(s)) runs.push([]); runs.at(-1).push(pts[i + 1]) })
  const flat = runs.filter(r => r.length > 1).flatMap(r => { const mt = r.reduce((n, q) => n + q.t, 0) / r.length, mv = r.reduce((n, q) => n + q.v, 0) / r.length; return r.map(q => [q.t - mt, q.v - mv]) })
  const m = flat.reduce((n, [t, v]) => n + t * v, 0) / flat.reduce((n, [t]) => n + t * t, 0) * 1000 || 0, off = Math.sqrt(flat.reduce((n, [t, v]) => n + (v - m * t / 1000) ** 2, 0) / flat.length)
  const far = Math.max(...flat.map(x => x[1])) - Math.min(...flat.map(x => x[1])), steady = flat.length > 5 && off < Math.max(far * 0.012, Math.min(far * 0.05, Math.abs(m) / 1000 * beat))
  const span = p.range[1] - p.range[0]
  if (m && steady) return { text: `${p.prop} runs at ${beat > 100 ? 'about' : 'a constant'} ${tidy(Math.abs(m), 1)}${p.unit}/s${wraps ? `, wrapping every ${tidy(span, 1)}${p.unit} (${ms(span / Math.abs(m) * 1000)} a lap)` : ''}`, speed: m, period: wraps ? span / Math.abs(m) * 1000 : null }
  const mid = (p.range[0] + p.range[1]) / 2, ups = []; for (let i = 1; i < pts.length; i++) if (pts[i - 1].v < mid && pts[i].v >= mid) ups.push(pts[i].t)
  const gaps = ups.slice(1).map((t, i) => t - ups[i]), per = median(gaps)
  if (gaps.length >= 1 && gaps.every(x => same(x, per, per * 0.15))) return { text: `${p.prop} cycles ${tidy(p.range[0])}${p.unit}↔${tidy(p.range[1])}${p.unit} every ${ms(per)}`, period: per }
  return { text: `${p.prop} keeps moving between ${tidy(p.range[0])}${p.unit} and ${tidy(p.range[1])}${p.unit} (no period found in ${ms(dur)})`, period: null }
}

/**
 * A steady spin. A full turn is known to be 360 degrees, so turns can be laid end to end and measured as one long line, also across
 * gaps in which several went by unseen: the short steps tell the speed, and with it how many there must have been.
 */
function turning(prop, pts, steps) {
  const near = median(steps.map(s => s.dt)), v0 = median(steps.filter(s => s.dt <= near * 1.5).map(s => s.dv / s.dt)); if (pts.length < 7 || !v0) return null
  let u = 0; const line = pts.map((q, i) => { if (i) { const dv = q.v - pts[i - 1].v; u += dv + 360 * Math.round((v0 * (q.t - pts[i - 1].t) - dv) / 360) } return [q.t, u] })
  const mt = line.reduce((s, x) => s + x[0], 0) / line.length, mu = line.reduce((s, x) => s + x[1], 0) / line.length, v = line.reduce((s, x) => s + (x[0] - mt) * (x[1] - mu), 0) / line.reduce((s, x) => s + (x[0] - mt) ** 2, 0)
  const off = Math.sqrt(line.reduce((s, x) => s + (x[1] - mu - v * (x[0] - mt)) ** 2, 0) / line.length), all = Math.abs(line.at(-1)[1] - line[0][1]); if (all < 60 || off > Math.min(12, all * 0.04)) return null
  const turn = 360 / Math.abs(v), way = v < 0 ? ', anticlockwise' : ''
  return near > turn * 0.4 ? { text: `${prop} spins too fast for the frames drawn here${way}`, speed: v * 1000, period: null } : { text: `${prop} spins steadily, one turn every ${ms(turn)}${way}`, speed: v * 1000, period: turn }
}

const kin = f => f.path.replace(/:nth-of-type\(\d+\)/g, '') + '|' + f.name.replace(/\d+/g, '#')
/** Even gaps between starts? Returns {each, order, groups, per, spread, apart}. */
export function stagger(items, frames = []) {
  if (items.length < 2) return null
  // Delays written as a ladder are the stagger, whenever each element got going: on a slow machine even one paragraph can arrive in pieces.
  // Starts further apart than a frame or two are a second fact, not a different stagger.
  const written = items.every(x => x.exact) && pace(items, x => x.delay)
  if (written && written.each !== null) {
    const base = items.map(x => x.start - x.delay), lo = Math.min(...base), hi = Math.max(...base), gap = Math.max(17, ...frames.slice(1).map((t, i) => t > lo - 1 && frames[i] < hi + 1 ? t - frames[i] : 0))
    return hi - lo > gap * 2 ? { ...written, apart: round(hi - lo, 0) } : written
  }
  return pace(items, x => x.start)
}
function pace(items, at) {
  const s = [...items].sort((a, b) => at(a) - at(b)), groups = []
  for (const x of s) { const g = groups.at(-1); if (g && at(x) - g.t < 9) g.items.push(x); else groups.push({ t: at(x), items: [x] }) }
  const spread = at(s.at(-1)) - at(s[0]); if (spread < 9) return null
  const gaps = groups.slice(1).map((g, i) => g.t - groups[i].t), m = spread / gaps.length, even = gaps.every(x => same(x, m, Math.max(14, m * 0.3)))
  const ord = s.map(x => x.order), up = ord.every((v, i) => !i || v >= ord[i - 1]), down = ord.every((v, i) => !i || v <= ord[i - 1])
  const first = groups[0].items[0].order, lo = Math.min(...ord), hi = Math.max(...ord), order = up ? 'in order' : down ? 'last to first' : first !== lo && first !== hi && groups.length > 2 && s.slice(-2).every(x => [lo, hi].includes(x.order)) ? 'from the centre' : 'shuffled'
  return { each: even ? round(m, 0) : null, spread: round(spread, 0), order, groups: groups.length, per: round(items.length / groups.length, 1) }
}
export const staggerText = s => !s ? '' : s.each !== null ? `stagger ${s.each}ms ${s.order}${s.per > 1.4 ? `, ${s.groups} groups of ~${s.per}` : ''}${s.apart ? `, on top of being set off up to ${ms(s.apart)} apart` : ''}` : `starts spread over ${ms(s.spread)} (uneven, ${s.order})`

/**
 * dump -> {once:[], loops:[], scrubbed:[], missed:[], texts, frameGap}
 * missed: went from one value to another within a single slow frame (bare: with its very first write); once: time-based motion that ends; loops: motion that doesn't; scrubbed: motion tied to scroll position.
 */
export function recipe(dump) {
  const g = median(dump.frames.slice(1).map((t, i) => t - dump.frames[i])) || 16, F = dump.facts, once = [], loops = [], scrubbed = [], missed = []
  // The gap between frames in which half of a stretch of time went by. Counting frames instead would let a second of quick ones hide a minute of slow ones.
  const gapIn = (a, b) => { const l = dump.frames.slice(1).map((t, i) => t - Math.max(a, dump.frames[i]) > 0 && dump.frames[i] < b ? t - dump.frames[i] : 0).sort((x, y) => x - y), half = l.reduce((n, x) => n + x, 0) / 2; let n = 0; return l.find(x => (n += x) >= half) || 0 }
  const tracks = dump.anims.map(declared).filter(Boolean)
  for (const t of tracks.filter(t => t.scroll)) scrubbed.push({ ...t, els: [t.el], n: 1, native: true })
  const live = tracks.filter(t => !t.scroll && t.duration > 20)
  for (const t of live.filter(t => t.iterations === 'infinite')) loops.push({ ...t, els: [t.el] })
  const items = live.filter(t => t.iterations !== 'infinite').map(t => ({ ...t, order: F[t.el].order, kin: kin(F[t.el]) + (t.pseudo || '') }))

  // A browser animation often commits its last value as inline style; those writes are echoes of a track we already have.
  const known = new Set(tracks.flatMap(t => t.moves.map(m => `${t.el}|${m.prop}`)))
  const scr = dump.series.flatMap(s => scripted(s, F[s.el], dump.frames, g, dump.early)).filter(p => !(known.has(`${p.el}|${p.prop}`) && p.pts.length < 6))
  const span = (dump.frames.at(-1) ?? 0) - dump.frames[0], moved = dump.scrolls.length > 4
  const parts = [], tick = new Map(dump.frames.map((t, i) => [t, dump.ticks[i]]))
  // A page's own frame callback may run before the recorder's. What it wrote has a time of its own, but belongs to the frame that is about to be noted.
  const onTicks = q => { let i = 0; return q.map(x => { while (i < dump.frames.length && dump.frames[i] < x.t) i++; return { ...x, t: tick.get(x.t) ?? dump.ticks[i] ?? x.t } }) }
  // Hand-written loops often step once per frame whatever the time, so on an uneven clock only the frame count is regular.
  const count = new Map(dump.frames.map((t, i) => [t, i * 1000 / 60])), onCount = q => q.slice(1).every(x => count.has(x.t)) ? q.map((x, i) => ({ ...x, t: count.get(x.t) ?? count.get(q[i + 1].t) - 1000 / 60 })) : null, clock = { now: q => q, tick: onTicks, count: onCount }
  // When the page began to go back up. A move that was over by then says nothing about turning round.
  const top = dump.scrolls.reduce((m, x, i) => x[1] > dump.scrolls[m][1] ? i : m, 0), turned = dump.scrolls.slice(top + 1).find(x => x[1] < dump.scrolls[top][1])?.[0] ?? Infinity
  const bySeries = new Map(); for (const p of scr) { const k = `${p.el}|${p.prop}`; bySeries.set(k, [...(bySeries.get(k) || []), p]) }
  for (const list of bySeries.values()) {
    const p0 = list[0], pts = placed(list.flatMap(p => p.pts).filter(q => !q.held))
    if (moved) {
      // Tied to scroll: it only changes when the page does, and it passes the same values on the way back.
      const near = pts.filter((q, i) => i && q.y !== pts[i - 1].y).length / (pts.length - 1), all = pts.map(q => q.v), travel = Math.max(...all) - Math.min(...all)
      // The two passes rarely stop at the same positions, so each value on the way back has to lie between its neighbours on the way there.
      const far = pts.reduce((m, q, i) => q.y > pts[m].y ? i : m, 0), there = pts.slice(0, far + 1), back = pts.slice(far + 1).filter(q => q.y >= there[0].y), slack = travel * 0.1; let miss = 0
      for (const q of back) { const k = Math.max(1, there.findIndex(x => x.y >= q.y)), a = there[k - 1], b = there[k]; if (b && (q.v < Math.min(a.v, b.v) - slack || q.v > Math.max(a.v, b.v) + slack)) miss++ }
      // What goes on in the same direction while the scrolling turns round has a clock of its own, even if it pauses out of sight.
      const way = l => Math.sign(l.slice(1).reduce((n, q, i) => n + Math.sign(q.v - l[i].v), 0)), after = pts.slice(far), lasted = pts[0].t < turned - 100 && pts.at(-1).t > turned + 100 && (list.length > 1 || p0.open || pts.at(-1).t - pts[0].t > 2500), keeps = lasted && there.length > 3 && after.length > 3 && way(there) && way(there) === way(after)
      if (keeps) { loops.push({ el: p0.el, els: [p0.el], key: `${p0.el}|${p0.prop}`, moves: [], source: p0.gsap ? 'script (GSAP)' : 'script', loop: describeLoop({ ...p0, pts, range: [Math.min(...all), Math.max(...all)] }, onTicks), box: p0.box }); continue }
      if (new Set(pts.map(q => Math.round(q.y / 40))).size >= 4 && near > 0.8 && miss <= back.length * 0.25) { scrubbed.push(scrub(p0, pts, dump, F[p0.el], near)); continue }
      // A reveal rests at two values. One that comes to rest at several while we scroll in bursts is following the scrolling, smoothed or by speed;
      // a curve fitted to it would describe our hand, not the site.
      const rests = []; for (const p of list) for (const v of p.n) if (!rests.some(r => Math.abs(r - v) < travel * 0.05)) rests.push(v)
      if (rests.length > 2 && !p0.whole) { const u = p0.unit, q = v => `${tidy(v)}${v ? u : ''}`, lo = Math.min(...all), hi = Math.max(...all); scrubbed.push({ ...scrub(p0, pts, dump, F[p0.el], near), loose: true, moves: [{ prop: p0.prop, css: p0.css, from: q(lo), to: q(hi), n: [lo, hi] }] }); continue }
    }
    for (const p of list) {
      if (p.t1 - p.t0 > Math.max(1800, span * 0.55) && p.open && !settling(onTicks(p.pts)) || list.length > 5) { if (!loops.some(l => l.key === `${p.el}|${p.prop}`)) loops.push({ el: p.el, els: [p.el], key: `${p.el}|${p.prop}`, moves: [], source: p.gsap ? 'script (GSAP)' : 'script', loop: describeLoop(p, onTicks), box: p.box }); continue }
      if (p.pts.length >= 3) parts.push(p)
      // Two values are a plain jump, unless the one frame between them took so long that a whole move fits into it.
      else if (p.t1 - p.t0 > 100) missed.push({ el: p.el, prop: p.prop, css: p.css, from: p.from, to: p.to, within: p.t1 - p.t0, bare: p.bare })
    }
  }
  // Fitting is the slow part, so elements that make the same move share one fit from the best-sampled of them.
  const packs = new Map()
  for (const p of parts) { const k = [kin(F[p.el]), p.prop, ...p.n.map(v => tidy(v, Math.abs(v) < 5 ? 2 : 0))].join('|'); packs.set(k, [...(packs.get(k) || []), p]) }
  for (const pack of packs.values()) {
    // Out and back again: two moves with a turning point, not one curve.
    const p0 = [...pack].sort((a, b) => b.pts.length - a.pts.length)[0], [n0, n1] = p0.n, peak = p0.pts.reduce((m, q) => Math.abs(q.v - n0) + Math.abs(q.v - n1) > Math.abs(m.v - n0) + Math.abs(m.v - n1) ? q : m), beyond = Math.max(peak.v - Math.max(n0, n1), Math.min(n0, n1) - peak.v)
    if (beyond > Math.max(0, Math.abs(n1 - n0) * 0.9)) {
      const leg = (list, a, b) => fitCurve(clock.now(list), { from: a, to: b }), one = leg(p0.samples.filter(q => q.t <= peak.t + 40), n0, peak.v), two = leg(p0.samples.filter(q => q.t >= peak.t), peak.v, n1), sure = !!(one?.sure && two?.sure)
      for (const p of pack) items.push({ el: p.el, moves: [{ prop: p.prop, css: p.css, from: p.from, via: [`${tidy(peak.v, 3)}${peak.v ? p.unit : ''} at ${round((peak.t - p0.t0) / (p0.t1 - p0.t0) * 100, 0)}%`], to: p.to, n: p.n, steps: [[0, p.from], [round((peak.t - p0.t0) / (p0.t1 - p0.t0), 2), `${tidy(peak.v, 3)}${peak.v ? p.unit : ''}`], [1, p.to]] }], duration: p.t1 - p.t0, start: p.t0, delay: 0, ease: { name: sure ? `${one.name} out, ${two.name} back` : 'out and back', css: null, kind: 'unknown' }, error: sure ? Math.max(one.error, two.error) : null, sure, seen: p.pts.length, source: p.gsap ? 'script (GSAP)' : 'script', box: p.box, order: F[p.el].order, kin: kin(F[p.el]), iterations: 1 })
      continue
    }
    // Some libraries read the frame's timestamp, others the clock when they run, others just count frames. The right one fits best.
    const sampled = [...pack].sort((a, b) => b.pts.length - a.pts.length).slice(0, 2), tryOn = names => sampled.flatMap(p => names.map(c => { const q = clock[c](p.samples), f = q && fitCurve(q, { from: p.n[0], to: p.n[1], perFrame: c === 'count' }); return f && { ...f, clock: c } })).filter(Boolean)
    const good = (a, b) => b.sure - a.sure || (a.error ?? 9) - (b.error ?? 9); let best = tryOn(['now', 'tick']).sort(good)[0]
    if (best && best.error > 0.004) { const f = tryOn(['count']).sort(good)[0]; if (f?.sure && f.error < 0.004) best = { ...f, name: f.kind === 'lerp' ? f.name : `${f.name}, counted in frames` } }
    // Whatever was seen to move is told, also when nothing can be said about how.
    if (!best) best = { name: 'too few frames to tell', css: null, kind: 'unknown', error: null, sure: false, few: true, seen: p0.pts.length - 2, clock: 'now' }
    for (const p of pack) {
      const d = p.t1 - p.t0, busy = dump.scrolls.filter(x => x[0] >= p.t0 && x[0] <= p.t1), mirrors = dump.scrolls.length > 4 && busy.length > 3 && busy.at(-1)[0] - busy[0][0] > d * 0.45 && best.error > 0.004, start = pack.length === 1 && best.clock !== 'count' ? best.start : (best.clock === 'count' ? null : alignStart(p, best, clock[best.clock](p.samples))) ?? p.t0
      // Scripts that cap their time step, as most frame loops do, run behind the clock when frames come this rarely. How far is not visible from
      // outside, so there are two limits: the clock here, and `least`, one step per frame at full speed.
      const slow = gapIn(p.t0, p.t1) > 100, late = p.late, few = best.few && !slow
      // Seen in few frames, a move is only known to begin before the first change and to end after the last but one.
      const before = dump.frames.findLast(t => t < p.t0 - 0.5) ?? p.t0, least = few ? p.pts.at(-2).t - p.pts[1].t : dump.frames.filter(t => t > p.t0 && t <= p.t1).length * 1000 / 60
      const ease = best.few && best.kind === 'bezier' ? { name: 'curve unclear', css: null, spring: null, kind: 'unknown' } : { name: best.name, css: best.css, spring: best.kind === 'spring' ? best : null, kind: best.kind }
      items.push({ el: p.el, moves: [{ prop: p.prop, css: p.css, from: p.from, to: p.to, n: p.n }], duration: late || best.kind === 'unknown' || (slow && best.clock === 'count') ? d : best.duration, most: few ? p.t1 - Math.max(before, p.t0 - 100) : d, late, few, least, start, delay: 0, ease, error: best.error, sure: best.sure && !mirrors && !late, mirrors, slow, cut: p.pts.length > 2 && dump.frames.filter(t => t > p.t1 + 0.5).length < 4, seen: best.seen, gap: best.gap, source: p.gsap ? 'script (GSAP)' : 'script', box: p.box, order: F[p.el].order, kin: kin(F[p.el]), iterations: 1 })
    }
  }
  // Properties of one element that move as one.
  const perEl = []
  for (const it of items.sort((a, b) => a.start - b.start)) {
    const m = perEl.find(x => x.el === it.el && x.pseudo === it.pseudo && (x.source === it.source || (x.exact && it.exact)) && same(x.start, it.start, it.exact ? 4 : Math.max(24, g)) && same(x.duration, it.duration, it.exact ? 1 : Math.max(40, it.duration * 0.08)) && (x.ease.css === it.ease.css || (!it.exact && !x.exact)))
    if (m) { m.cut ||= it.cut; m.late ||= it.late; m.slow ||= it.slow; if (!m.moves.some(q => q.prop === it.moves[0].prop)) m.moves.push(...it.moves); if (!m.source.includes(it.source)) m.source += ` + ${it.source.replace('@keyframes ', '')}`; if (!m.exact && ((it.sure && !m.sure) || (it.sure === m.sure && (it.error ?? 9) < (m.error ?? 9)))) { m.error = it.error; m.sure = it.sure; m.few = it.few; m.least = it.least; m.most = it.most; m.seen = it.seen; m.mirrors = it.mirrors; m.ease = it.ease; m.duration = it.duration } } else perEl.push({ ...it, moves: [...it.moves] })
  }
  // Elements that make the same move.
  const groups = new Map()
  for (const it of perEl) {
    const sig = it.moves.map(m => m.prop).sort().join(), k = [it.kin, it.source.replace(/@keyframes.*/, m => m), sig, it.exact ? round(it.duration, 0) + it.ease.css : 'fitted'].join('|')
    groups.set(k, [...(groups.get(k) || []), it])
  }
  // Fitted durations are never quite equal, so those belong together that have no clear gap between them.
  const alike = [...groups.values()].flatMap(list => list[0].exact ? [list] : [...list].sort((a, b) => a.duration - b.duration).reduce((out, it) => { const last = out.at(-1); if (last && Math.max(60, it.duration) < Math.max(60, last.at(-1).duration) * 1.3) last.push(it); else out.push([it]); return out }, []))
  for (const list of alike) for (const run of splitRuns(list, dump.frames)) {
    const a = [...run].sort((x, y) => (y.exact || y.sure ? 1 : 0) - (x.exact || x.sure ? 1 : 0) || (x.error ?? 0) - (y.error ?? 0))[0], first = [...run].sort((x, y) => x.start - y.start)[0]
    const varied = a.moves.map(m => { const all = run.map(r => r.moves.find(q => q.prop === m.prop)).filter(Boolean); return new Set(all.map(q => `${q.from}→${q.to}`)).size <= 1 ? m : { ...m, varies: true, ...spanOf(all) } })
    once.push({ ...a, moves: varied, cut: run.some(r => r.cut), late: run.find(r => r.late)?.late, els: run.map(r => r.el), n: new Set(run.map(r => r.el)).size, start: first.start, first: first.el, box: first.box, stagger: stagger(run, dump.frames), trigger: trigger(first, dump) })
  }
  // The same move by the same element again and again is a cycle with pauses, not a series of events.
  for (let i = 0; i < once.length; i++) {
    const o = once[i], twins = once.filter((q, j) => j > i && signature(q, F) === signature(o, F)); if (!twins.length) continue
    const at = [o, ...twins].map(q => q.start).sort((a, b) => a - b), gaps = at.slice(1).map((t, k) => t - at[k]), m = median(gaps)
    o.again = { times: at.length, every: gaps.every(x => same(x, m, m * 0.2)) ? round(m, 0) : null }; o.trigger = null; o.start = at[0]; for (const t of twins) once.splice(once.indexOf(t), 1)
  }
  // How much of the screen each move touches decides what is worth reading first.
  for (const o of once) { const b = F[o.el].box, big = Math.min(b[2] * b[3], 5e5) / 5e5; o.weight = round(Math.sqrt(big * Math.min(o.n, 9)) * (o.moves.some(m => /translate|scale|rotate|clip|opacity|blur|height|width/.test(m.prop)) ? 1 : 0.4) + Math.min(o.n, 12) * 0.03, 3) }
  once.sort((a, b) => a.start - b.start)
  return { once, loops: foldLoops(loops, F), scrubbed: foldScrub(scrubbed, F), missed, texts: dump.texts, frameGap: round(gapIn(-Infinity, Infinity), 0), facts: F, dropped: dump.dropped, tweens: dump.tweens }
}
const spanOf = all => { const n = all.map(m => m.n).filter(Boolean); if (!n.length) return {}; const f = n.map(x => x[0]), t = n.map(x => x[1]), u = (all[0].from.match(/[a-z%]+$/) || all[0].to.match(/[a-z%]+$/) || [''])[0], r = v => { const a = Math.min(...v), b = Math.max(...v); return tidy(a) === tidy(b) ? `${tidy(a)}${a ? u : ''}` : `${tidy(a)}…${tidy(b)}${u}` }; return { from: r(f), to: r(t) } }
/** What makes a move the same move, whenever it happens. */
export const signature = (o, F) => [F[o.first].path, o.pseudo || '', o.source, ...o.moves.map(m => `${m.prop} ${/…/.test(m.to + m.from) ? '' : tidy(m.n?.[1] ?? 0, 0)}`)].join('|')
/** The same elements animated twice in a recording are two events, not a stagger. */
function splitRuns(list, frames = []) {
  // Only time in which the page was drawing sets things apart. One frame that took a second says nothing about the design.
  const apart = (a, b) => Math.max(0, b - Math.max(a, frames.at(-1) ?? a)) + frames.reduce((n, t, i) => n + Math.min(100, Math.max(0, Math.min(b, t) - Math.max(a, frames[i - 1] ?? -Infinity))), 0)
  const s = [...list].sort((a, b) => a.start - b.start), runs = []
  for (const x of s) { const r = runs.find(r => !r.some(y => y.el === x.el) && apart(r.at(-1).start, x.start) < Math.max(700, x.duration)); if (r) r.push(x); else runs.push([x]) }
  return runs
}
/** Same curve and duration as its siblings: only the start is left to find. */
function alignStart(p, fit, q) {
  if (!fit.css || !fit.duration) return null
  const fn = fit.kind === 'spring' ? (f => x => f(x * fit.duration / 1000))(spring(fit.stiffness, fit.damping)) : fit.kind === 'lerp' ? x => 1 - Math.exp(-x * fit.duration / fit.tau) : namedCurve(fit.name) || readEasing(fit.css, fit.duration).fn, [a, b] = p.n
  const miss = t0 => q.reduce((s, x) => s + (fn(Math.min(1, Math.max(0, (x.t - t0) / fit.duration))) - (x.v - a) / (b - a)) ** 2, 0)
  let best = q[0].t, y = Infinity; const lo = q[0].t - 40, hi = q[1].t + 40
  for (let k = 0; k <= 24; k++) { const t = lo + (hi - lo) * k / 24, m = miss(t); if (m < y) { y = m; best = t } }
  for (let step = (hi - lo) / 48; step > 0.2; step /= 2) for (const t of [best - step, best + step]) { const m = miss(t); if (m < y) { y = m; best = t } }
  return best
}
/** Before the first scroll event a script has not placed anything yet, so the value found at the start may not belong to that position. */
function placed(pts) {
  const reach = Math.max(...pts.map(x => x.v)) - Math.min(...pts.map(x => x.v))
  return pts.length > 3 && pts.slice(1).some(x => Math.abs(x.y - pts[0].y) < 60 && Math.abs(x.v - pts[0].v) > reach * 0.3) ? pts.slice(1) : pts
}
/**
 * Going one way and by now much slower than it was: about to come to rest, however long it has taken. Speeds are compared over equal
 * stretches of time. From one frame to the next they say little: two frames noted close together look like a burst of speed.
 */
function settling(pts) {
  const q = pts.slice(1), way = Math.sign(pts.at(-1).v - pts[0].v), t0 = q[0].t, step = (q.at(-1).t - t0) / 8; if (q.length < 7 || !step || q.some((x, i) => i && (x.v - q[i - 1].v) * way < 0)) return false
  const at = t => { const i = Math.max(1, q.findIndex(x => x.t >= t - 1e-6)), a = q[i - 1], b = q[i]; return b.t > a.t ? a.v + (b.v - a.v) * Math.min(1, (t - a.t) / (b.t - a.t)) : b.v }
  const run = Array.from({ length: 8 }, (_, i) => (at(t0 + step * (i + 1)) - at(t0 + step * i)) * way); return run[7] < Math.max(...run) * 0.3
}
/** Ties a value to scroll position, stated relative to the element and the viewport. */
function scrub(p, pts, dump, f, near) {
  const q = pts.map(x => ({ y: x.y, v: x.v })).sort((a, b) => a.y - b.y), lo = Math.min(...q.map(x => x.v)), hi = Math.max(...q.map(x => x.v)), tol = (hi - lo) * 0.01
  const first = q[0].v, last = q.at(-1).v, a = q.findLast(x => Math.abs(x.v - first) <= tol)?.y ?? q[0].y, b = q.find(x => Math.abs(x.v - last) <= tol)?.y ?? q.at(-1).y
  const top = f.box[1], pc = y => round((top - y) / dump.vh * 100, 0), body = q.filter(x => x.y >= a && x.y <= b), n = body.length
  // The ends fall between two scroll steps. If everything between them lies on a straight line, they are where that line reaches them.
  const share = v => (v - first) / (last - first || 1), inner = q.filter(x => share(x.v) > 0.03 && share(x.v) < 0.97); let ya = a, yb = b, lin = null
  const mx = inner.reduce((s, x) => s + x.y, 0) / inner.length, mv = inner.reduce((s, x) => s + x.v, 0) / inner.length, k = inner.reduce((s, x) => s + (x.y - mx) * (x.v - mv), 0) / inner.reduce((s, x) => s + (x.y - mx) ** 2, 0)
  const off = inner.length >= 3 && k ? Math.sqrt(inner.reduce((s, x) => s + ((x.v - mv - k * (x.y - mx)) / (last - first)) ** 2, 0) / inner.length) : null
  if (off !== null && off < 0.03) { ya = mx + (first - mv) / k; yb = mx + (last - mv) / k; lin = round(off, 3) }
  else if (n >= 4 && b > a) lin = round(Math.sqrt(body.reduce((s, x) => s + (share(x.v) - (x.y - a) / (b - a)) ** 2, 0) / n), 3)
  const text = v => `${tidy(v)}${v ? p.unit : ''}`
  return { el: p.el, els: [p.el], moves: [{ prop: p.prop, css: p.css, from: p.pts[0].raw ? p.from : text(first), to: p.pts[0].raw ? p.to : text(last), n: [first, last] }], source: p.gsap ? 'script (GSAP)' : 'script', from: { y: round(ya, 0), top: pc(ya) }, to: { y: round(yb, 0), top: pc(yb) }, linear: lin, smooth: near < 0.93, box: p.box, perPx: yb > ya ? round((last - first) / (yb - ya), 3) : null, height: f.box[3], vh: dump.vh }
}
function foldScrub(list, F) {
  const out = []
  for (const s of list) {
    const k = kin(F[s.el]) + (s.pseudo || '') + s.source + (s.loose ? 'loose' : '') + JSON.stringify(s.range || ''), same1 = out.find(o => o.k === k && o.el === s.el), sameN = out.find(o => o.k === k && o.moves.map(m => m.prop).join() === s.moves.map(m => m.prop).join())
    if (same1 && !s.native) { same1.moves.push(...s.moves.filter(m => !same1.moves.some(q => q.prop === m.prop))) } else if (sameN && sameN.el !== s.el) { if (!sameN.els.includes(s.el)) sameN.els.push(s.el) } else out.push({ ...s, k })
  }
  return out.map(({ k, ...o }) => ({ ...o, n: o.els.length }))
}
function foldLoops(list, F) {
  const out = new Map()
  for (const l of list) {
    const k = [kin(F[l.el]), l.pseudo || '', l.source, l.duration ? round(l.duration, 0) : '', l.loop ? l.loop.text.replace(/[\d.]+/g, '#') : '', l.moves.map(m => m.prop).join()].join('|'), o = out.get(k)
    if (o) { if (!o.els.includes(l.el)) { o.els.push(l.el); o.starts.push(l.start) } } else out.set(k, { ...l, els: [l.el], starts: [l.start] })
  }
  return [...out.values()].map(o => { const d = [...new Set(o.starts.filter(Number.isFinite).map(x => round(x, 0)))].sort((a, b) => a - b); return { ...o, n: o.els.length, phase: o.n > 1 && d.length > 1 && !o.loop ? round((d.at(-1) - d[0]) / (d.length - 1), 0) : null } })
}
/** The nearest thing that happened just before: a class, an attribute, an observer, or the scroll position. */
function trigger(it, dump) {
  const F = dump.facts, me = F[it.el], began = it.start - (it.delay || 0), chain = c => c.el === it.el || F[c.el]?.up || me.path.startsWith(F[c.el]?.path + ' > ')
  // Smooth-scroll libraries flag the root while it moves; that says nothing about this element.
  const c = dump.classes.filter(c => c.attr || c.to.split(/\s+/).some(x => x && !c.from.split(/\s+/).includes(x) && !/^(lenis|has-scroll|(is-)?scroll(ing|ed)?)/.test(x)) || c.from.split(/\s+/).some(x => x && !c.to.split(/\s+/).includes(x) && !/^(lenis|has-scroll|(is-)?scroll(ing|ed)?)/.test(x))).filter(c => c.t <= began + 45 && (c.t > began - 140 || framesIn(dump.frames, c.t, began) <= 3) && chain(c)).at(-1), out = {}
  if (c) { const a = new Set(c.from.split(/\s+/)), b = c.to.split(/\s+/); out.change = c.attr ? `${c.attr}="${c.to}"` : b.filter(x => !a.has(x)).map(x => '+.' + x).concat([...a].filter(x => x && !b.includes(x)).map(x => '-.' + x)).slice(0, 3).join(' '); out.on = c.el }
  const io = dump.io.filter(w => w.els.some(i => i === it.el || F[i]?.up || me.path.startsWith(F[i]?.path + ' > '))).sort((a, b) => a.els.length - b.els.length)[0]
  if (io) { out.observer = { margin: io.margin, threshold: io.threshold, on: io.els.find(i => i === it.el || F[i]?.up || me.path.startsWith(F[i]?.path + ' > ')) } }
  if (dump.scrolls.length > 1) { let y = dump.scrolls[0][1]; for (const [t, v] of dump.scrolls) { if (t > began) break; y = v } out.top = round((me.box[1] - y) / dump.vh * 100, 0) }
  return out
}
export { movesText, ms }
/** How well a curve is known: written by the author, recovered from frames, or only guessed at. */
export const certainty = o => o.exact || !o.source?.startsWith('script') ? 'as written' : o.sure && !o.slow && !o.cut && !o.late ? 'fitted' : 'unsure'
/** With frames far apart a curve through them may end early; what was seen on the way is the limit then. */
const longest = o => o.few && !o.cut ? o.most : Math.max(o.duration, o.most || 0)
/** How long a move takes, as exactly as it is known. */
export const lasts = o => certainty(o) !== 'unsure' ? ms(o.duration) : o.late ? `at least ${ms(o.slow ? Math.min(o.least, o.duration) : o.duration)}` : o.few && !o.cut && o.least < 20 ? `at most ${ms(o.most)}` : (o.slow || o.few && !o.cut) && o.least < longest(o) * 0.7 ? `between ${ms(o.least)} and ${ms(longest(o))}` : `about ${ms(o.duration)}`
export const curveText = o => certainty(o) === 'unsure' && o.ease?.kind !== 'unknown' ? `curve unclear, closest ${o.ease?.name}` : o.ease?.name
export const fitText = o => ({ 'as written': '', fitted: `fitted (miss ${round((o.error || 0) * 100, 1)}%)`, unsure: o.mirrors ? 'it moved while the page was scrolling and may only mirror that' : o.late ? `unsure: already on its way when first seen${o.late === true ? '' : ` (it is ${o.late} before the script touches it)`}, so where it starts and how long it takes are unknown` : o.cut ? 'unsure: it was still moving when the recording stopped, so this is not where it ends' : o.slow ? 'unsure: too few frames a second to time a script' : o.few && o.seen >= 3 ? `unsure: only ${o.seen} frames caught it on the way, and more than one curve goes through those` : o.error == null ? 'curve not clear' : o.ease?.kind === 'unknown' || o.seen >= 3 ? `fitted (miss ${round((o.error || 0) * 100, 1)}%), unsure` : `unsure: ${o.seen ? `only ${o.seen}` : 'no'} frame${o.seen === 1 ? '' : 's'} caught it on the way` })[certainty(o)]
