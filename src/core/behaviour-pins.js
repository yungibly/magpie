// What holds its place while the page goes by. Nothing moves and no style changes when a sticky part sticks, so no recording
// shows it. It is measured instead: scroll through, see whose position on the screen stops following, and what comes over it meanwhile.
import { ATTR, sel } from './handles.js'
import { plain } from './behaviour.js'
import { clip, round } from './util.js'

/**
 * Sticky parts in and around an element that really stick at this size:
 * [{ path, h, name, text, kin, box, edge, at, from, to, open, over: [{path, h, name, text, from, whole}], under }]
 * `at` is the distance from that edge of the screen, `from`/`to` are scroll positions. Layout only, so it works on a page held still.
 */
export const pins = (page, handle) => page.evaluate(([s, A]) => {
  const root = document.querySelector(s), mark = document.querySelector('[data-mp-scroll]'), kind = mark?.getAttribute('data-mp-scroll').split(':')[0]
  if (!root || kind === 'virtual') return []
  const inner = kind === 'element' ? mark : null, doc = document.scrollingElement, go = y => (inner || window).scrollTo({ top: y, behavior: 'instant' }), now = () => inner ? inner.scrollTop : scrollY
  const lid = inner ? inner.getBoundingClientRect().top + inner.clientTop : 0, H = inner ? inner.clientHeight : innerHeight, last = (inner || doc).scrollHeight - H, back = now()
  const sticky = e => getComputedStyle(e).position === 'sticky' && e.getClientRects().length > 0, around = []; for (let e = root.parentElement; e && e !== document.body; e = e.parentElement) if (sticky(e)) around.push(e)
  const list = [...around, root, ...root.querySelectorAll('*')].filter(sticky).slice(0, 40); if (!list.length || last < 10) return []
  const rect = e => { const r = e.getBoundingClientRect(); return { top: r.top - lid, bottom: r.bottom - lid, left: r.left, right: r.right, h: r.height } }
  go(0); const y0 = now(), hold = list.map(e => rect(e.parentElement)), first = Math.max(0, Math.min(...list.map(e => rect(e).top)) + y0 - H * 1.1), stop = Math.min(last, Math.max(...hold.map(r => r.bottom)) + y0 + 40)
  const step = Math.max(40, (stop - first) / 220), ys = [], seen = []; for (let y = first; ; y = Math.min(stop, y + step)) { go(y); ys.push(now()); seen.push(list.map(rect)); if (y >= stop) break }
  const out = []
  list.forEach((e, i) => {
    // The longest stretch of scrolling during which it stands still on the screen.
    let best = null, a = null; for (let k = 1; k < ys.length; k++) { const still = ys[k] - ys[k - 1] > 2 && Math.abs(seen[k][i].top - seen[k - 1][i].top) < 0.75; if (still) { a ??= k - 1; if (!best || ys[k] - ys[a] > ys[best[1]] - ys[best[0]]) best = [a, k] } else if (ys[k] - ys[k - 1] > 2) a = null }
    if (!best) return
    const [p, q] = best, at = seen[p][i].top, c = getComputedStyle(e), low = c.top === 'auto' && c.bottom !== 'auto'
    // Before and after it travels with the page, so the exact ends follow from the samples next to them.
    const from = p ? Math.min(ys[p], ys[p - 1] + Math.max(0, seen[p - 1][i].top - at)) : ys[0], open = q === ys.length - 1 && ys[q] >= last - 1, to = q < ys.length - 1 ? Math.max(ys[q], ys[q + 1] - Math.max(0, at - seen[q + 1][i].top)) : ys[q]
    if (to - from < 12) return
    out.push({ e, i, p, q, from, to, open, edge: low ? 'bottom' : 'top', at: low ? H - at - seen[p][i].h : at, left: low ? c.bottom : c.top })
  })
  // Inside something that is held itself, standing still is nothing of its own.
  const mine = out.filter(o => !out.some(x => x !== o && x.e.contains(o.e) && x.from <= o.from + 2 && x.to >= o.to - 2)), over = new Map(mine.map(o => [o, new Map()])), usual = new Map(), under = new Map(mine.map(o => [o, new Set()]))
  const rivals = new Map(mine.map(o => { const l = []; for (let x = o.e, n = 0; x && x !== document.body && n < 4; x = x.parentElement, n++) for (const b of x.parentElement.children) if (b !== x && b.getClientRects().length && getComputedStyle(b).position !== 'fixed' && l.length < 40) l.push(b); return [o, l] }))
  for (let k = 0; k < ys.length; k++) {
    const held = mine.filter(o => k >= o.p && k <= o.q); if (!held.length) continue; go(ys[k])
    for (const o of held) { const r = rect(o.e); for (const b of rivals.get(o)) {
      const s = rect(b), t = Math.max(r.top, s.top, 0), d = Math.min(r.bottom, s.bottom, H), l = Math.max(r.left, s.left), g = Math.min(r.right, s.right); const key = `${o.i}|${rivals.get(o).indexOf(b)}`, lap = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top); if (!usual.has(key)) usual.set(key, k === o.p ? Math.max(0, lap - (ys[k] - o.from)) : 0)
      // Neighbours may overlap a little where they are laid out. Sliding over begins when it becomes more.
      const more = lap - usual.get(key); if (more < 6 || d - t < 6 || g - l < 6) continue
      const hit = document.elementFromPoint((l + g) / 2, (t + d) / 2 + lid); if (!hit) continue
      if (b.contains(hit)) { const m = over.get(o), x = m.get(b) || { from: Math.max(o.from, ys[k] - more), whole: false }; if (s.top <= r.top + 2 && s.bottom >= r.bottom - 2) x.whole = true; m.set(b, x) } else if (o.e.contains(hit)) under.get(o).add(b)
    } }
  }
  go(back)
  const R = window.__mpRec, about = e => ({ path: R.pathOf(e), h: window.__mpDiff ? window.__mpDiff.handle(e) : e.getAttribute(A), name: R.short(e), text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40), kin: R.pathOf(e).replace(/:nth-of-type\(\d+\)/g, '') + R.short(e) })
  return mine.sort((a, b) => a.from - b.from).map(o => ({ ...about(o.e), around: around.includes(o.e), height: Math.round(rect(o.e).h), edge: o.edge, at: Math.round(o.at), written: o.left, from: Math.round(o.from), to: Math.round(o.to), open: o.open, screen: H, over: [...over.get(o)].map(([b, x]) => ({ ...about(b), from: Math.round(x.from), whole: x.whole })).sort((a, b) => a.from - b.from).slice(0, 4), under: [...under.get(o)].filter(b => !over.get(o).has(b)).length }))
}, [sel(handle), ATTR])

/** Neighbours of one kind that are held at the same place, told together. */
export function piles(list) {
  const out = []; for (const p of list) { const g = out.find(g => g[0].kin === p.kin && g[0].at === p.at && g[0].edge === p.edge); if (g) g.push(p); else out.push([p]) }
  return out
}
/** The same for --json. */
export const pinData = list => list?.length ? list.map(p => ({ handle: p.h, element: p.name, around: p.around || undefined, edge: p.edge, offset: p.at, written: p.written, from: p.from, to: p.to, toEndOfPage: p.open || undefined, covered: p.over.map(o => ({ by: o.h, element: o.name, from: o.from, whole: o.whole })) })) : undefined
const call = (p, quote = true) => `${(p.h || '-').padEnd(8)} ${plain(p.name)}${quote && p.text ? ` "${clip(p.text, 24)}"` : ''}`, where = p => p.at === 0 ? `at the ${p.edge} of the screen` : `${p.at}px from the ${p.edge} of the screen`
const until = p => p.open ? 'to the end of the page' : `to ${p.to}px`, long = p => `${p.to - p.from}px, ${round((p.to - p.from) / p.screen, 1)} screens`
/** As lines: what is held, where, over which stretch of scrolling, and what slides over what. */
export function pinLines(list, max = 6) {
  const out = [], all = piles(list), pile = p => all.find(g => g.some(x => x.path === p.path)), like = (o, x) => o.kin === x.kin && (!pile(o) || pile(o) === pile(x) || pile(x).length === 1)
  for (const g of all.slice(0, max)) {
    const p = g[0], next = g.filter(x => x.over.some(o => like(o, x))), others = [...new Map(g.flatMap(x => x.over.filter(o => !like(o, x))).map(o => [o.path, o])).values()].sort((a, b) => a.from - b.from)
    if (g.length === 1) out.push(`  ${call(p)}  held ${where(p)} while the page scrolls from ${p.from} ${until(p)} (${long(p)})${p.around ? ', with this inside it' : ''} · sticky, ${p.edge} ${p.written}`)
    else out.push(`  ${`${p.h || '-'} ×${g.length}`.padEnd(8)} ${plain(p.name)}  each held ${where(p)}, starting at ${g.slice(0, 5).map(x => x.from).join(', ')}${g.length > 5 ? ' …' : ''}; ${new Set(g.map(x => x.to)).size === 1 ? `all let go at ${p.to}px` : `let go at ${g.slice(0, 5).map(x => x.to).join(', ')}${g.length > 5 ? ' …' : ''}`}`)
    const run = l => `${l.slice(0, 4).join(', ')}${l.length > 4 ? ' …' : ''}`, kin = p.over.filter(o => like(o, p)), id = o => o.h || plain(o.name)
    if (g.length === 1 && kin.length === 1) out.push(`           the next one, ${call(kin[0]).replace(/ +/, ' ')}, slides over it from ${kin[0].from}px`)
    else if (g.length === 1 && kin.length) out.push(`           the next ones slide over it in turn: ${run(kin.map(o => `${id(o)} from ${o.from}`))}`)
    else if (next.length) out.push(`           each next one slides over the one before it: ${run(next.map(x => { const o = x.over.find(o => like(o, x)); return `${id(o)} over ${x.h || 'it'} from ${o.from}` }))}`)
    for (const o of others.slice(0, 2)) out.push(`           ${call(o).replace(/ +/, ' ')} slides ${o.whole ? '' : 'partly '}over ${g.length === 1 ? 'it' : 'them'} from ${o.from}px`)
    if (!next.length && !others.length) out.push(`           ${g.some(x => x.under) ? 'what follows passes under it' : 'nothing slides over it'}`)
  }
  if (all.length > max) out.push(`  …and ${all.length - max} more`)
  return out
}
