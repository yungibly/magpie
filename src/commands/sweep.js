import sharp from 'sharp'
import { round, clip, UserError } from '../core/util.js'
import { ATTR, sel } from '../core/handles.js'
import { openCss, resolveVars, substitute } from '../core/css.js'
import { frames, freeze, thaw, shootElement } from '../core/page.js'
import { atRest } from '../core/scroll.js'
import { meet } from '../core/arrive.js'
import { labelSvg, size } from '../core/image.js'
import { beat, enter, putBack, locate, title, plain, outFile, put, keep } from '../core/behaviour.js'
import { readConditions, widthEdges, measure, names, jumps, steps, pieces, formula, room, PROP } from '../core/behaviour-responsive.js'

const usage = `magpie sweep <handle> [--from 360 --to 1600] [--widths 390,768,1440] [--ref name]

Finds the widths where a section really changes and what changes there, then states the rule in
between: fluid (with its formula as written), fixed, or proportional. Checks whether height matters
too, and ends with a filmstrip of the section at the widths that matter.

  --from, --to   range to search (default 360 to 1600)
  --widths       only measure these widths and film them, without searching
  --ref          also save the result into a reference`

const NICE = [390, 768, 1024, 1280, 1440, 1600, 1920]
export default {
  name: 'sweep', group: 'explore', summary: 'Find the real breakpoints of a section and the rule between them.', usage, flags: { bool: [] },
  async run(ctx) {
    const { flags, print } = ctx, list = flags.widths ? String(flags.widths).split(',').map(Number) : null
    const from = list ? Math.min(...list) : +(flags.from || 360), to = list ? Math.max(...list) : +(flags.to || 1600)
    if (!(from >= 240 && to <= 3840 && from <= to) || list?.some(w => !Number.isInteger(w))) throw new UserError('Widths are whole pixels between 240 and 3840, for example --from 360 --to 1600 or --widths 390,768,1440.')
    const { page, session, vp, handle, about } = await enter(ctx, 'magpie sweep <handle>', { live: false, settled: true }), css = await openCss(page), s = sel(handle)
    // Layout answers to width while the page is held still, which is quick even beside heavy WebGL. Scripts that wait
    // for resizing to stop only get their turn when the page runs, so a few widths are measured again that way.
    const quick = new Map(), slow = new Map(), known = new Map(); await freeze(page)
    const at = async (w, { live = false, h = vp.height, tries = 1, again = false } = {}) => {
      const key = h === vp.height ? w : `${w}x${h}`, map = live ? slow : quick; if (map.has(key) && !again) return map.get(key)
      await page.setViewportSize({ width: w, height: h }); if (live) { await breathe(page); await freeze(page) } else await frames(page)
      const m = await measure(page, s)
      // Everything after this trusts the width, and halving towards a breakpoint would never end if the page answered with another one.
      if (m && m.w !== w) { if (tries) return at(w, { live, h, again, tries: tries - 1 }); throw new UserError(`The window is ${m.w}px wide although ${w}px was asked for. Another command may be using this page; run them one after the other.`) }
      if (!m) { const low = Math.min(...[...quick.keys()].filter(k => k > w)); throw new UserError(`The page replaces ${handle} with something else at ${w}px wide, so it can't be followed below that.${isFinite(low) ? ` Above it works: magpie sweep ${handle} --from ${known.has(w + 1) ? w + 1 : low}` : ''}\nFor the narrow version: magpie open ${session.url} --width ${Math.min(w, 390)} --as narrow, then sweep a handle from there with --to ${w}.`) }
      if (!again) map.set(key, m); return m
    }
    try {
      // At the top of the page nothing is stuck, so every width is compared with parts where they are laid out.
      const result = await atRest(page, () => study({ page, css, handle, s, vp, from, to, list, at, quick, slow, known }))
      const strip = await film({ page, s, vp, result, session })
      result.file = put(outFile(ctx, session, `sweep-${handle}.png`), strip)
      const data = machine(result, handle, from, to)
      keep(ctx, 'sweep', handle, data, [result.file]); print(human(result, title(handle, about), from, to), data)
    } finally {
      // The page goes back to the size it had, and is given time to answer to that.
      await putBack(page, vp).catch(() => {}); await css.close()
      // A part that was replaced on the way comes back as a new element; it keeps the name the agent knows.
      if (!await page.$(s).catch(() => true)) await locate(page, handle, about)
      await meet(page, s, { session }).catch(() => {}) // and is held where it was found
    }
  },
}

/** Lets the page run until its resize scripts have had their say. */
async function breathe(page) { await thaw(page); await beat(page, 330, 6) }

async function study({ page, css, handle, s, vp, from, to, list, at, quick, slow, known }) {
  await at(Math.min(to, Math.max(from, vp.width))) // hands out handles before the rules are read
  const cond = await readConditions(page, s)
  for (const m of cond.media) for (const e of widthEdges(m.text)) if (e > from && e <= to) { const k = known.get(e) || { at: e, media: [], rules: 0 }; k.media.push(m.text); k.rules += m.rules; known.set(e, k) }
  const out = { cond, notes: [], breaks: [], quiet: [] }
  let widths
  if (list) widths = [...new Set(list)].sort((a, b) => b - a)
  else {
    const step = Math.max(40, Math.round((to - from) / 16)), grid = []; for (let w = from; w < to; w += step) grid.push(w); grid.push(to)
    let edges = [...known.values()].sort((a, b) => b.rules - a.rules); if (edges.length > 14) { out.notes.push(`${edges.length} different width conditions touch this section; the ${edges.length - 14} with the fewest rules were not checked one by one.`); edges = edges.slice(0, 14) }
    const near = edges.flatMap(e => [e.at - 1, e.at]).filter(w => w >= from && w <= to)
    widths = [...new Set([...grid.filter(w => !near.some(n => Math.abs(n - w) < 6)), ...near, from, to])].sort((a, b) => b - a)
  }
  // Edges and ends first, then the grid from coarse to fine, so a slow page loses detail and not breakpoints.
  const must = new Set([from, to, ...[...known.keys()].flatMap(e => [e - 1, e])]), grid = widths.filter(w => !must.has(w)), turn = list ? widths : [...widths.filter(w => must.has(w)), ...grid.filter((_, i) => i % 2), ...grid.filter((_, i) => !(i % 2))]
  const began = Date.now(); let left = 0; for (const w of turn) { if (!list && !must.has(w) && Date.now() - began > 30000) { left++; continue } await at(w) }
  if (left) out.notes.push(`This page is slow to resize, so ${left} of ${turn.length} planned widths were left out; formulas rest on fewer points. A narrower --from/--to measures them.`)
  const sorted = map => [...map.values()].filter(m => m.h === vp.height).sort((a, b) => a.w - b.w), scripted = new Set(), restless = new Set()
  for (const w of list ? widths : [...new Set([from, 768, 1024, 1280, to])].filter(w => w >= from && w <= to).reverse()) { const m = await at(w, { live: true }), q = await at(w); for (const x of jumps({ ...q, w: 0 }, { ...m, w: 0 })) scripted.add(x.h) }
  // What a script decides is only believed where the page was running; everything else is believed everywhere.
  const strip = m => ({ ...m, els: Object.fromEntries(Object.entries(m.els).filter(([h]) => !scripted.has(h))) }), still = () => sorted(quick).map(m => scripted.size ? strip(m) : m)
  const change = (at, jumps, why) => { const b = out.breaks.find(b => b.at === at); if (!b) out.breaks.push({ at, jumps, ...why }); else for (const x of jumps) if (!b.jumps.some(y => y.h === x.h && y.k === x.k)) b.jumps.push(x) }
  if (list) { const m = sorted(slow); for (let i = 1; i < m.length; i++) { const j = jumps(m[i - 1], m[i]); if (j.length) out.breaks.push({ at: m[i].w, between: [m[i - 1].w, m[i].w], cause: 'somewhere between', jumps: j }) } } else {
    for (const e of known.values()) { const lo = quick.get(e.at - 1), hi = quick.get(e.at); if (!lo || !hi) continue; const j = jumps(lo, hi).filter(x => !scripted.has(x.h)); if (j.length) change(e.at, j, { cause: e.media.sort((a, b) => a.length - b.length)[0], media: e.media }); else out.quiet.push(e.at) }
    // A container query flips when its container, not the window, reaches a size: find the window width that does it.
    for (const c of cond.container) for (const e of widthEdges(c.text)) for (const h of c.holders) {
      const inner = m => room(m, h), m = sorted(quick)
      for (let i = 1; i < m.length; i++) {
        let lo = m[i - 1], hi = m[i]; if (inner(lo) === null || inner(hi) === null || (inner(lo) >= e) === (inner(hi) >= e)) continue
        const side = inner(lo) >= e; while (hi.w - lo.w > 1) { const q = await at((lo.w + hi.w) >> 1); if ((inner(q) >= e) === side) lo = q; else hi = q }
        const j = jumps(lo, hi).filter(x => !scripted.has(x.h)); if (j.length) change(hi.w, j, { cause: `@container ${c.text} on ${h}`, kind: 'container' })
      }
    }
    // Whatever changes between two neighbours without a media query is hunted down by halving.
    const hunt = async (base, live, mine) => {
      let hunts = 0; const until = Date.now() + 15000
      for (let i = 1; i < base.length; i++) {
        if (base[i].w - base[i - 1].w < 2) continue
        let j = (live ? jumps(base[i - 1], base[i]) : [...jumps(base[i - 1], base[i], { discreteOnly: true }), ...steps(base, i)]).filter(x => mine(x) && !restless.has(x.h))
        while (j.length && hunts < 9 && Date.now() < until) {
          const { h, k } = j[0], val = m => k === 'v' ? m.els[h]?.v ?? 0 : m.els[h]?.[k] ?? null; let lo = base[i - 1], hi = base[i]; hunts++
          while (hi.w - lo.w > 1) { const m = await at((lo.w + hi.w) >> 1, { live }); const v = val(m); if (typeof v === 'number' && k !== 'v' && PROP[k] ? Math.abs(v - val(lo)) < Math.abs(v - val(hi)) : v === val(lo)) lo = m; else hi = m }
          // Carousels and tickers change by themselves. Only what happens again at the same two widths is an answer to width.
          const lo2 = await at(lo.w, { live, again: true }), hi2 = await at(hi.w, { live, again: true }), twice = new Set(jumps(lo2, hi2).map(x => x.h + x.k))
          const seenOnce = jumps(lo, hi).filter(mine); for (const x of seenOnce) if (!twice.has(x.h + x.k)) restless.add(x.h)
          const here = seenOnce.filter(x => twice.has(x.h + x.k) && !restless.has(x.h)), gone = new Set(here.map(x => x.h + x.k)); if (here.length) change(hi.w, here, live ? { cause: 'set by a script, no rule', kind: 'script' } : whyNot(here, cond, lo, hi))
          const left = j.filter(x => !gone.has(x.h + x.k) && !restless.has(x.h)); j = left.length === j.length ? j.slice(1) : left
        }
        if (j.length) { out.notes.push(`More changes happen without a rule${live ? ' (set by a script)' : ' (content wrapping)'} between ${base[i - 1].w} and ${base.at(-1).w}px; only the first ${hunts} were pinned down.`); break }
      }
    }
    await hunt(still(), false, x => !scripted.has(x.h)); if (scripted.size) await hunt(sorted(slow), true, x => scripted.has(x.h))
  }
  for (const b of out.breaks) b.jumps = b.jumps.filter(x => !restless.has(x.h)); out.breaks = out.breaks.filter(b => b.jumps.length)
  if (restless.size) out.notes.push(`${restless.size} elements here change by themselves while the width stays the same (a carousel or ticker?), so they were left out.`)
  out.breaks.sort((a, b) => b.at - a.at)
  const samples = [...sorted(slow), ...still().filter(m => !slow.has(m.w))].sort((a, b) => a.w - b.w), N = out.names = await names(page, [...new Set([...samples, ...sorted(quick)].flatMap(m => Object.keys(m.els)))])
  out.samples = samples; out.widths = samples.length; out.skipped = samples.at(-1).skipped
  for (const b of out.breaks) b.changes = tell(b.jumps, N, quick.get(b.at) || slow.get(b.at) || samples.find(m => m.w >= b.at), samples)
  out.breaks = out.breaks.filter(b => b.changes.length || (b.media && !out.quiet.push(b.at)))
  const cuts = out.breaks.map(b => b.at).sort((a, b) => a - b), segs = [from, ...cuts].map((a, i) => ({ from: a, to: out.breaks.find(b => b.at === cuts[i])?.between?.[0] ?? (cuts[i] ?? to + 1) - 1 })).filter(g => g.to >= g.from); out.segs = segs
  out.rules = rules(samples, segs, N, handle)
  await authored({ page, css, at, vp, out, samples })
  if (!list) await tallness({ at, vp, out, N, css, page, to })
  return out
}

/** A change that no media query explains: a container query, wrapping content, or a script. */
function whyNot(j, cond, lo, hi) {
  for (const c of cond.container) for (const e of widthEdges(c.text)) for (const h of c.holders) { const p = room(lo, h), q = room(hi, h); if (p === null || q === null) continue; if ((Math.min(p, q) < e && Math.max(p, q) >= e - 0.6)) return { cause: `@container ${c.text} on ${h}`, kind: 'container' } }
  const wrap = j.find(x => x.k === 'c' && (hi.els[x.h]?.fw === 'wrap' || /grid|block|flow/.test(hi.els[x.h]?.d || ''))); if (wrap && j.every(x => ['c', 'o', 'sx'].includes(x.k))) return { cause: /grid/.test(hi.els[wrap.h].d) ? 'auto-fitting columns, no breakpoint' : 'content wraps, no breakpoint', kind: 'wrap' }
  if (j.every(x => ['c', 'o', 'sx'].includes(x.k))) return { cause: 'content no longer fits, no breakpoint', kind: 'wrap' }
  return { cause: 'no rule found: set by a script', kind: 'script' }
}

/** Raw jumps as sentences about elements, narrowing down: siblings together, consequences left out. */
function tell(list, N, wide, samples) {
  const gone = new Set(list.filter(j => j.k === 'v').map(j => j.h)), by = new Map(), rootW = samples.at(-1).w, D = list.filter(j => { for (let p = wide?.els[j.h]?.up, i = 0; p && i < 40; p = wide.els[p]?.up, i++) if (gone.has(p)) return false; return true })
  const add = (h, text, weight, kind) => { const k = `${N[h].kin}|${text}`, o = by.get(k) || { h, name: N[h].name, text: N[h].text, els: [], says: [], weight: 0 }; if (!o.els.includes(h)) o.els.push(h); if (!o.says.some(x => x.text === text)) o.says.push({ text, kind }); o.weight = Math.max(o.weight, weight); by.set(k, o) }
  const area = b => b ? Math.min(1, (b.w * b.h) / (rootW * 500)) : 0
  for (const j of D) {
    const w = area(j.box), [A, B] = [j.to, j.from].map(v => typeof v === 'number' ? round(v, 1) : v) // told from wide to narrow
    if (j.k === 'v') { if (j.box && j.box.w * j.box.h > 100) add(j.h, A ? 'hidden' : 'appears', 2 + w * 5, 'show') }
    else if (j.k === 'c') { if ((j.box?.minh ?? 99) > 10 && A && B) add(j.h, `columns ${A} → ${B}`, 6 + w * 4 + Math.min(4, Math.abs(A - B)), 'columns') }
    else if (j.k === 'fd') { if (!D.some(x => x.h === j.h && x.k === 'c')) add(j.h, `direction ${A} → ${B}`, 4 + w * 3, 'direction') }
    else if (j.k === 'o') add(j.h, `order changes (${order(j)})`, 7 + w * 3, 'order')
    else if (j.k === 'p') add(j.h, `position ${A} → ${B}`, 2 + w * 3, 'position')
    else if (j.k === 'ta') add(j.h, `text-align ${A} → ${B}`, 2 + w * 3, 'align')
    else if (j.k === 'sx') add(j.h, A ? 'no longer scrolls sideways' : 'becomes a sideways scroller', 6 + w * 3, 'scroller')
    else if (j.k === 'd') add(j.h, `display ${A} → ${B}`, 1 + w * 2, 'display')
    else if (j.k === 'hid') add(j.h, A ? 'becomes visible' : 'made invisible', 2 + w * 3, 'show')
    else if (PROP[j.k]) add(j.h, `${PROP[j.k]} ${A} → ${B}`, (j.k === 'fs' ? (A < 13 ? 0.5 : 3 + Math.min(4, A / 16)) : 1) + w * 3, j.k)
  }
  // One line per element, pairs of equal sides folded, then lookalikes merged.
  const per = new Map(); for (const o of by.values()) { const k = o.els.join(); const q = per.get(k); if (q) { q.says.push(...o.says); q.weight += o.weight * 0.3 } else per.set(k, { ...o, says: [...o.says] }) }
  for (const o of per.values()) o.says = foldSides(o.says.map(x => x.text))
  const same = new Map(); for (const o of per.values()) { const k = o.says.join(); const q = same.get(k); if (q && o.says.length === 1 && /^(font-size|padding|gap|margin|border-radius)/.test(o.says[0])) { q.also.push(o.h); q.weight += 0.4 } else same.set(q ? k + o.h : k, { ...o, also: [] }) }
  return [...same.values()].sort((a, b) => b.weight - a.weight)
}
const order = j => { const p = (j.to || '').split(','), q = (j.from || '').split(','); const first = q.find(v => p.includes(v)); return first !== p.find(v => q.includes(v)) ? `item ${+first + 1} comes first` : `${p.map(x => +x + 1).join(' ')} → ${q.map(x => +x + 1).join(' ')}` }
function foldSides(says) {
  const out = [...says], take = (keys, name) => { const hit = keys.map(k => out.find(s => s.startsWith(k + ' '))); if (hit.every(Boolean) && new Set(hit.map(h => h.slice(h.indexOf(' ')))).size === 1) { out.splice(out.indexOf(hit[0]), 1, name + hit[0].slice(hit[0].indexOf(' '))); for (const h of hit.slice(1)) out.splice(out.indexOf(h), 1) } }
  take(['padding-top', 'padding-right', 'padding-bottom', 'padding-left'], 'padding'); take(['padding-left', 'padding-right'], 'padding-inline'); take(['padding-top', 'padding-bottom'], 'padding-block'); take(['row-gap', 'column-gap'], 'gap'); return out
}

/** Every measurement that varies, grouped where elements share the same numbers, with the straight pieces behind them. */
function rules(samples, segs, N, root) {
  const groups = new Map(), last = samples.at(-1), KEYS = ['fs', 'pt', 'pb', 'pl', 'pr', 'rg', 'cg', 'mt', 'mb', 'br'], still = new Map()
  const put = (h, k, vals, weight) => { const id = `${k}|${vals.map(v => v ? v.v : '-').join()}`, g = groups.get(id) || { k, h, els: [], vals: vals.filter(Boolean), weight: 0 }; g.els.push(h); if (weight > g.weight) { g.weight = weight; g.h = h } groups.set(id, g) }
  const area = o => o ? Math.min(1, o.w * o.h / (last.w * 400)) : 0
  for (const h in N) {
    const row = samples.map(m => m.els[h]?.v ? { w: m.w, o: m.els[h] } : null), some = row.filter(Boolean); if (some.length < Math.min(3, samples.length)) continue
    const big = some.at(-1).o
    for (const k of KEYS) {
      if (some[0].o[k] === undefined || (k === 'fs' && !big.t) || ((k === 'rg' || k === 'cg') && !(big.n > 1))) continue
      const vals = row.map(r => r && r.o[k] !== undefined ? { w: r.w, v: r.o[k] } : null), v = vals.filter(Boolean).map(x => x.v), lo = Math.min(...v), hi = Math.max(...v)
      if ((k === 'mt' || k === 'mb') && lo < 0) continue
      if (hi - lo < (k === 'fs' ? 0.3 : 1)) { if (hi > 0) { const q = `${k}|${round(hi, 1)}`; still.set(q, [...(still.get(q) || []), h]) } continue }
      put(h, k, vals, (k === 'fs' ? (hi < 13 ? 0.5 : 4 + hi / 14) : h === root ? 5 : 1.5) + area(big) * 2)
    }
    // Widths matter for the frame that holds the content, heights for media and for screens sized to the viewport.
    if (h !== root && big.n !== undefined || h === root || N[h].img) {
      const v = row.map(r => r ? { w: r.w, v: r.o.w } : null), max = Math.max(...v.filter(Boolean).map(x => x.v)); if (!N[h].img && max > last.w * 0.45 && max < last.w - 2) put(h, 'w', v, 5 + area(big) * 2)
      if (N[h].img && max > 160) put(h, 'ratio', row.map(r => r ? { w: r.w, v: round((r.o.iw ?? r.o.w) / Math.max(1, r.o.ih ?? r.o.h), 2), fit: r.o.fit } : null), 1 + area(big) * 3)
    }
  }
  const list = []
  for (const g of groups.values()) {
    g.parts = segs.map(s => { const q = g.vals.filter(x => x.w >= s.from && x.w <= s.to); if (!q.length) return null; const lo = Math.min(...q.map(x => x.v)), hi = Math.max(...q.map(x => x.v)); return { ...s, lo, hi, first: q[0].v, last: q.at(-1).v, fit: q.at(-1).fit, fits: g.k === 'ratio' ? [] : pieces(q, g.k === 'fs' ? 0.12 : 0.35), n: q.length, rep: q[Math.floor(q.length / 2)].w } }).filter(Boolean)
    g.fluid = g.parts.some(p => p.hi - p.lo > (g.k === 'fs' ? 0.25 : g.k === 'ratio' ? odd(p.hi) : 0.8)); list.push(g)
  }
  const rem = samples.map(m => ({ w: m.w, v: m.rem })), moving = Math.max(...rem.map(r => r.v)) - Math.min(...rem.map(r => r.v)) > 0.05
  const frames = list.filter(g => g.k === 'w').sort((a, b) => b.weight - a.weight).slice(2); for (const g of frames) list.splice(list.indexOf(g), 1)
  return { list: list.sort((a, b) => b.weight + Math.log2(b.els.length) * 0.3 - a.weight - Math.log2(a.els.length) * 0.3), still, rem: moving ? pieces(rem, 0.03) : null, remAt: rem }
}

const LONG = { fs: 'font-size', pt: 'padding-top', pb: 'padding-bottom', pl: 'padding-left', pr: 'padding-right', rg: 'row-gap', cg: 'column-gap', mt: 'margin-top', mb: 'margin-bottom', br: 'border-top-left-radius', w: 'width', minh: 'min-height', hgt: 'height' }
/** The declaration that decides a property on an element right now, with its variables filled in. */
async function written(page, css, h, prop, known = new Map()) {
  if (!known.has(h)) { const id = await css.nodeId(sel(h)); known.set(h, id && await css.authored(id)) } // asked once per element: this takes a second on sites with a lot of CSS
  const a = known.get(h); if (!a) return null
  const find = (list, names) => list.filter(d => names.includes(d.prop) || d.wins.includes(prop)).filter(d => d.wins.length && (d.wins.includes(prop) || names.includes(d.prop))).at(-1)
  let hit = null
  for (const list of prop === 'font-size' ? [a.own, ...a.inherited] : [a.own]) { hit = prop === 'width' ? ['max-width', 'width', 'flex-basis'].map(p => list.filter(d => d.prop === p && d.wins.length && !/^(none|auto|100%)$/.test(d.value)).at(-1)).find(Boolean) : find(list, [prop]); if (hit) break }
  if (!hit) return null
  let value = hit.value; const raw = value
  for (let i = 0; i < 4 && value.includes('var('); i++) value = substitute(value, await resolveVars(page, h, [value]))
  const base = hit.prop === 'font' ? value.match(/(?:^|\s)((?:clamp|calc|min|max)\(.*?\)|[\d.]+(?:px|rem|em|vw|vh|%))(?=[\s/]|$)/)?.[1] || value : value
  return { prop: hit.prop, value: clip(base.replace(/\s+/g, ' ').trim(), 110), raw: raw !== value ? clip(raw, 70) : null, media: hit.media.length ? hit.media.at(-1) : null }
}
const VIEW = /[\d.](vw|vh|vmin|vmax|[sld]v[wh]|cqw|cqi|vi|vb)\b/
async function authored({ page, css, at, vp, out }) {
  const want = out.rules.list.filter(g => g.k !== 'ratio').slice(0, 12), reps = new Map(), began = Date.now(); let missed = 0
  for (const g of want) for (const p of g.parts) { const w = [...reps.keys()].find(w => w >= p.from && w <= p.to) ?? NICE.find(w => w >= p.from && w <= p.to) ?? p.rep; reps.set(w, [...(reps.get(w) || []), [g, p]]) }
  // Widest and narrowest first: where they come from the same declaration, so does everything between them.
  const turn = [...reps].sort((a, b) => b[0] - a[0]); if (turn.length > 2) turn.splice(1, 0, turn.pop())
  for (const [w, all] of turn) {
    const jobs = all.filter(([g, p]) => { const a = g.parts[0].css, b = g.parts.at(-1).css, same = p !== g.parts[0] && p !== g.parts.at(-1) && a && b && a.value === b.value && a.media === b.media; if (same) p.css = a; return !same })
    if (!jobs.length) continue; await page.setViewportSize({ width: w, height: vp.height }); await frames(page); const known = new Map(); for (const [g, p] of jobs) { if (Date.now() - began > 18000 && !known.has(g.h)) { missed++; continue } p.css = await written(page, css, g.h, LONG[g.k], known).catch(() => null) } }
  if (missed) out.notes.push(`This site has so much CSS that some rules are given as measured, without the declaration behind them.`)
  out.rules.want = want
}

/** Same width, two heights: whatever moves is tied to the height of the screen. */
async function tallness({ at, vp, out, N, css, page, to }) {
  const w = Math.min(to, vp.width), a = await at(w), short = Math.round(vp.height * 0.72), b = await at(w, { h: short }), found = []
  for (const h in a.els) { const x = a.els[h], y = b.els[h]; if (!x?.v || !y?.v) continue
    for (const k of ['fs', 'pt', 'pb', 'rg', 'mt', 'mb']) {
      if (x[k] === undefined || (k === 'fs' ? !x.t : Math.abs(x[k] / x.fs - y[k] / y.fs) < 0.01)) continue // em-based spacing only follows its own text
      if (Math.abs(x[k] - (y[k] ?? x[k])) > (k === 'fs' ? 0.3 : 1)) found.push({ h, k, from: x[k], to: y[k] })
    }
    const d = x.h - y.h, dv = vp.height - short; if (Math.abs(d / dv - 1) < 0.04 || (Math.abs(d / dv - x.h / vp.height) < 0.02 && d > 30)) found.push({ h, k: 'hgt', from: x.h, to: y.h, share: round(x.h / vp.height * 100, 0) }) }
  const by = new Map(); for (const f of found) { if (f.k === 'hgt' && found.some(q => q.k === 'hgt' && q.h === a.els[f.h].up)) continue; const k = `${f.k}|${f.from}|${f.to}`, o = by.get(k); if (o) o.n++; else by.set(k, { ...f, n: 1 }) }
  out.tall = [...by.values()].slice(0, 6); await page.setViewportSize({ width: w, height: vp.height }); await frames(page)
  for (const t of out.tall) { t.name = N[t.h]?.name || ''; t.css = await written(page, css, t.h, t.k === 'hgt' ? 'height' : LONG[t.k]).catch(() => null); if (t.k === 'hgt' && !t.css?.value.match(VIEW)) t.css = await written(page, css, t.h, 'min-height').catch(() => null) || t.css }
  out.shortHeight = short
}

/** The section at one width per range, at one shared scale, with the changed elements marked. */
async function film({ page, s, vp, result, session }) {
  const picks = result.segs.map(g => ({ ...g, w: [vp.width, ...NICE].find(w => w >= g.from && w <= g.to) ?? Math.round((g.from + g.to) / 2) })).sort((a, b) => b.w - a.w)
  const wide = picks.filter(p => p.to - p.from > 30 || picks.length <= 5), use = wide.length > 5 ? [wide[0], ...wide.slice(1, -1).sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, 3), wide.at(-1)].sort((a, b) => b.w - a.w) : wide
  if (result.breaks.some(b => b.between)) { use.length = 0; for (const m of [...result.samples].reverse().slice(0, 6)) use.push({ w: m.w, from: m.w, to: m.w }) }
  if (use.length === 1) for (const w of [768, 390]) if (w >= use[0].from && w < use[0].w) use.push({ from: w, to: w, w })
  const total = use.reduce((n, p) => n + p.w, 0), row = (1600 - 12 * (use.length + 1)) / total, S = row >= 0.42 ? Math.min(0.62, row) : Math.min(0.62, 1576 / use[0].w), shots = [], MAXH = 1900
  const mark = [...new Set(result.breaks.flatMap(b => b.changes.slice(0, 3).flatMap(c => c.els.slice(0, 1))))].slice(0, 8)
  for (const p of use) {
    // Every width has its own place where a visitor meets the section; what fades with the scroll is there to be seen from there.
    await page.setViewportSize({ width: p.w, height: vp.height }); await breathe(page); await meet(page, s, { session })
    const m = await atRest(page, () => measure(page, s)), buf = await shootElement(page, s, { maxHeight: MAXH }); if (!m || !buf) continue
    const z = await size(buf), W = Math.round(z.width * S), H = Math.max(1, Math.round(z.height * S)), tags = mark.map(h => ({ h, o: m.els[h] })).filter(t => t.o?.v && t.o.y * S < H - 4)
    const taken = [], svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${tags.map(({ h, o }) => { const x = Math.max(0, o.x * S), y = Math.max(0, o.y * S), w = 7 * h.length + 6, up = y >= 13 ? 13 : 0; let tx = Math.min(x, W - w); while (taken.some(t => Math.abs(t.y - y + up) < 13 && tx < t.x + t.w && t.x < tx + w)) tx += 6; taken.push({ x: tx, y: y - up, w }); return `<rect x="${x + 0.5}" y="${y + 0.5}" width="${Math.max(2, o.w * S - 1)}" height="${Math.max(2, o.h * S - 1)}" fill="none" stroke="#e6007a" stroke-opacity=".55"/><rect x="${tx}" y="${y - up}" width="${w}" height="13" fill="#e6007a"/><text x="${tx + 3}" y="${y - up + 10}" font-family="Arial" font-size="10" font-weight="700" fill="#fff">${h}</text>` }).join('')}</svg>`
    shots.push({ W, H, buf: await sharp(buf).resize(W, H).composite([{ input: Buffer.from(svg) }]).png().toBuffer(), label: `${p.w}${p.from !== p.to ? `  (${p.from}-${p.to})` : ''}${m.els[Object.keys(m.els)[0]].h > MAXH ? '  cropped' : ''}` })
  }
  // Rows filled left to right, tallest first in each, at one scale so sizes can be compared by eye.
  const G = 12, L = 26, rows = []; for (const c of shots) { const r = rows.at(-1); if (r && r.w + c.W + G <= 1600 - G) { r.k.push(c); r.w += c.W + G } else rows.push({ k: [c], w: c.W + G }) }
  const comp = []; let y = G; for (const r of rows) { let x = G; for (const c of r.k) { comp.push({ input: labelSvg(c.label, Math.max(c.W, 40)), left: x, top: y }, { input: c.buf, left: x, top: y + L }); x += c.W + G } y += L + Math.max(...r.k.map(c => c.H)) + G }
  result.film = use.map(p => p.w); result.scale = round(S, 2)
  return sharp({ create: { width: Math.min(1600, Math.max(...rows.map(r => r.w)) + G), height: y, channels: 3, background: '#d4d4d8' } }).composite(comp).png().toBuffer()
}

const SHOWS = /^(hidden|appears|made invisible|becomes visible)$/
const nm = (r, h) => plain(r.names[h]?.name || '')
const others = g => g.els.length > 1 ? ` ×${g.els.length}` : ''
const NAME = { ...LONG, br: 'border-radius', w: 'width', ratio: 'shape (w:h)' }
/** Sizes are read to a tenth of a pixel, so a flat picture's shape is only known to about a hundredth. */
const odd = r => Math.max(0.03, r * 0.012)
const SHAPE = { cover: 'so what is cropped away changes with the width', fill: 'so it is stretched', contain: 'only the space around it: the picture itself keeps its shape', 'scale-down': 'only the space around it: the picture itself keeps its shape' }
/** One range of one rule in words. */
function part(p, k) {
  const f = p.fits, moving = f.filter(x => x.b)
  // A value that moves with the width although nothing in it does: then the variable is what moves, so name it.
  const c = p.css && moving.length && p.css.raw && !VIEW.test(p.css.value) && !/%|fr\b/.test(p.css.value) ? { ...p.css, value: p.css.raw } : p.css
  if (k === 'ratio') return p.hi - p.lo > odd(p.hi) ? `${p.first} → ${p.last}${SHAPE[p.fit] ? `, ${SHAPE[p.fit]}` : ''}` : `keeps ${p.hi}`
  const wr = c && /[a-z%(]/.test(c.value) ? `${c.prop !== NAME[k] && c.prop !== 'font' ? c.prop + ' ' : ''}${c.value}` : null
  if (!moving.length) return `${round(p.hi, 1)} fixed${wr && !/^[\d.]+px$/.test(wr) ? ` (${wr})` : ''}`
  const main = moving.sort((a, b) => (b.to - b.from) - (a.to - a.from))[0], holds = f.filter(x => !x.b).map(x => `${round(x.a, 1)} ${x.from <= p.from ? `below ${x.to}` : `from ${x.from}`}`), jumpy = f.length > 4
  // Any two points lie on a line, so without a rule that says so two widths prove nothing.
  if (p.n < 3 && p.to - p.from > 60 && Math.abs(main.b - 1) > 0.02 && !(c && /%|fr\b/.test(c.value)) && !(c && VIEW.test(c.value))) return `${round(p.first, 1)} → ${round(p.last, 1)}, seen at ${p.n} widths only: whether it glides or steps in between is not known`
  const kind = c && VIEW.test(c.value) ? 'fluid' : c && /%|fr\b|auto|flex/.test(c.value) ? 'proportional' : Math.abs(main.b - 1) < 0.02 ? 'fills' : 'fluid'
  return `${round(p.first, 1)} → ${round(p.last, 1)} ${kind}${wr ? `: ${wr}` : ''}${jumpy ? '' : ` = ${formula(main)}${holds.length ? `, held at ${holds.join(' and ')}` : ''}`}`
}
function ruleLines(r) {
  const out = [], shown = r.rules.want.concat(r.rules.list.filter(g => g.k === 'ratio').slice(0, 2)), pairs = new Set()
  for (const g of shown) {
    // Left and right, top and bottom usually say the same thing twice.
    const twin = { pr: 'pl', pb: 'pt', cg: 'rg' }[g.k], sig = JSON.stringify(g.vals); if (twin && pairs.has(`${twin}|${g.h}|${sig}`)) continue; pairs.add(`${g.k}|${g.h}|${sig}`)
    const mate = { pl: 'pr', pt: 'pb', rg: 'cg' }[g.k], both = mate && shown.some(q => q.k === mate && q.h === g.h && JSON.stringify(q.vals) === sig), label = both ? { pl: 'padding-inline', pt: 'padding-block', rg: 'gap' }[g.k] : NAME[g.k]
    // Ranges are cut at every breakpoint; join them again where this value runs straight through.
    const runs = []; for (const p of g.parts) {
      const q = runs.at(-1), slope = Math.max(Math.abs(q?.fits.at(-1)?.b || 0), Math.abs(p.fits[0]?.b || 0)), through = q && Math.abs(p.first - q.last) <= slope * 1.5 + 0.3 && (q.css?.value === p.css?.value || !q.css || !p.css || (!q.fits.some(f => f.b) && !p.fits.some(f => f.b)))
      if (!through) { runs.push({ ...p }); continue }
      q.css ||= p.css; q.to = p.to; q.last = p.last; q.lo = Math.min(q.lo, p.lo); q.hi = Math.max(q.hi, p.hi); q.fits = g.k === 'ratio' ? [] : pieces(g.vals.filter(x => x.w >= q.from && x.w <= q.to), g.k === 'fs' ? 0.12 : 0.35)
    }
    const parts = runs.map(p => ({ from: p.from, to: p.to, t: part(p, g.k), p }))
    const stepped = !g.fluid && parts.length > 1; if (stepped && g.k !== 'fs') continue // plain steps are already listed at their breakpoints
    const units = parts.map(p => p.p.css?.value).filter(v => v && !/^[\d.]+px$/.test(v))
    out.push({ h: g.h, n: g.els.length, name: nm(r, g.h), label, parts, step: stepped ? `${parts.map(p => round(p.p.hi, 1)).join(' / ')} fixed, stepping at ${parts.slice(1).map(p => r.breaks.find(b => b.at === p.from)?.between?.join('-') ?? p.from).join(' and ')}${units.length === parts.length && new Set(units).size > 1 ? ` (${units.join(' / ')})` : ''}` : null })
  }
  return out
}
const MAXR = 10
function human(r, head, from, to) {
  const out = [`${head}  sweep  ${to} → ${from}px  (${r.widths} widths measured)`], cuts = r.breaks.map(b => b.between ? `${b.between[0]}-${b.between[1]}` : b.at)
  out.push(cuts.length ? `changes at ${cuts.join(', ')}` : 'one layout throughout: nothing changes in steps')
  if (r.quiet.length) out.push(`written but no visible effect here: ${[...new Set(r.quiet)].sort((a, b) => b - a).join(', ')}`)
  out.push('')
  for (const b of r.breaks) {
    out.push(`${b.between ? `between ${b.between[1]} and ${b.between[0]}` : `below ${b.at}`}   ${b.media ? `@media ${clip(b.cause, 60)}` : b.cause}`)
    for (const c of b.changes.slice(0, 7)) out.push(`  ${`${c.h}${c.els.length > 1 ? ` ×${c.els.length}` : ''}`.padEnd(8)} ${plain(c.name)}  ${c.says.slice(0, 5).join(', ')}${c.says.length > 5 ? ` +${c.says.length - 5}` : ''}${c.also.length ? `  (also ${c.also.slice(0, 4).join(' ')}${c.also.length > 4 ? ` +${c.also.length - 4}` : ''})` : ''}`)
    // What comes or goes is told whatever its size.
    const rest = b.changes.slice(7), shows = c => c.says.find(x => SHOWS.test(x)), small = rest.filter(c => !shows(c)).length
    for (const what of new Set(rest.map(shows).filter(Boolean))) out.push(`  also ${what}: ${rest.filter(c => shows(c) === what).map(c => `${c.h}${c.els.length > 1 ? ` ×${c.els.length}` : ''} ${plain(c.name)}`).join(', ')}`)
    if (small) out.push(`  …and ${small} smaller change${small > 1 ? 's' : ''}`)
  }
  if (r.breaks.length) out.push('')
  if (r.rules.rem) out.push(`rem itself is fluid, so everything written in rem scales with the screen: 1rem = ${r.rules.rem.map(p => `${formula(p)}px (${p.from}-${p.to})`).join(', ')}`)
  const L = r.lines = ruleLines(r); if (L.length) out.push('rule in between')
  for (const l of L.slice(0, MAXR)) { const one = l.parts.length === 1 || l.step; out.push(`  ${`${l.h}${l.n > 1 ? ` ×${l.n}` : ''}`.padEnd(8)} ${l.name}  ${l.label}  ${l.step || (one ? l.parts[0].t : '')}`.trimEnd()); if (!one) for (const p of l.parts) out.push(`           ${p.from}-${p.to}: ${p.t}`) }
  if (L.length > MAXR) out.push(`  …and ${L.length - MAXR} more (--json has all)`)
  const type = [...r.rules.still].filter(([k]) => k.startsWith('fs|')).map(([k, v]) => [+k.slice(3), v]).sort((a, b) => b[0] - a[0]); if (type.length) out.push(`fixed at every width: type ${type.slice(0, 6).map(([v, h]) => `${v} (${h.length > 1 ? `×${h.length}` : h[0]})`).join(', ')}`)
  if (r.tall) out.push(r.tall.length ? 'also follows the height of the screen' : 'height of the screen makes no difference'); for (const t of r.tall || []) out.push(`  ${`${t.h}${t.n > 1 ? ` ×${t.n}` : ''}`.padEnd(8)} ${plain(t.name)}  ${t.k === 'hgt' ? `height ${t.share}% of the screen` : `${NAME[t.k]} ${t.from} → ${t.to} at ${r.shortHeight} tall`}${t.css ? `: ${t.css.prop !== NAME[t.k] ? t.css.prop + ' ' : ''}${t.css.value}` : ''}`)
  if (r.skipped) r.notes.push(`${r.skipped} elements beyond the first 900 were not measured.`); if (r.cond.unread) r.notes.push(`${r.cond.unread} stylesheets could not be read, so some conditions may be missing.`)
  for (const n of r.notes) out.push(`note: ${n}`)
  out.push('', `film ${r.file}  (${r.film.join(', ')} at ${r.scale} scale; pink marks what changed)`)
  return out.join('\n')
}
const machine = (r, handle, from, to) => ({
  handle, from, to, breakpoints: r.breaks.map(b => ({ at: b.at, between: b.between, cause: b.cause, kind: b.media ? 'media' : b.kind, conditions: b.media, changes: b.changes.map(c => ({ handle: c.h, element: c.name, count: c.els.length, also: c.also.length ? c.also : undefined, changes: c.says })) })), withoutEffect: [...new Set(r.quiet)],
  rules: ruleLines(r).map(l => ({ handle: l.h, element: l.name, count: l.n, prop: l.label, ranges: l.parts.map(p => ({ from: p.from, to: p.to, rule: p.t, min: p.p.lo, max: p.p.hi, written: p.p.css?.value, fit: p.p.fits.map(f => ({ from: f.from, to: f.to, intercept: round(f.a, 2), slope: round(f.b, 5) })) })) })),
  rem: r.rules.rem ? r.rules.rem.map(p => ({ from: p.from, to: p.to, px: formula(p) })) : undefined, height: (r.tall || []).map(t => ({ handle: t.h, element: t.name, prop: t.k === 'hgt' ? 'height' : NAME[t.k], from: t.from, to: t.to, atHeight: r.shortHeight, written: t.css?.value })), notes: r.notes, widths: r.samples.map(m => m.w), film: r.film, image: r.file,
})
