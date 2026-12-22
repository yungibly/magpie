// The generic page. Every rule answers one question: if nobody had made this decision, what would a
// template or a default AI-made page do instead? That is the comparison, not the browser default.
//
// The alternative must be competent. A counterfactual that looks broken rigs the test, so sizes come from
// a stock scale, radii are the usual 8 to 12px, and the engine throws out any version that breaks the layout.
//
// rule      {id, facet, why, find(F) -> decision | [decision]}
// decision  {key?, title, of:[elements], props:[{prop, from, to}], targets:[{el, pseudo?, css, soft?, like?}], hold?, whole?, strong?, …}
//           `title` says what the site does. hold: 'parent' marks decisions about where things sit,
//           'gaps' and 'none' those about empty space alone; see diff() in ablate.js. `whole` shows the entire section in the pair.
//           soft, like, strong, withs, places: see compose() and stage() in ablate.js.
//           about    elements the pair must show; a contrast between items needs all of them in the picture
//           keep     headings that should not gain a line, or the pair would show a line break instead of the decision
//           instead  a simpler version to fall back on when the first one does not hold together
//           rival    another good choice, not a generic one: the same idea pushed further, or another school. The generic
//                    side is easily beaten; whether the site's own value matters only shows against a real contender.
import { px, light, chroma, delta, hex, over, label, lab, unlab } from './decisions.js'

export const BLAND = {
  sans: 'Inter, system-ui, sans-serif',
  size: { hero: 48, headline: 36, lede: 18, title: 20, figure: 36, body: 16 },
  weight: { headline: 700, heading: 700, title: 600, figure: 700, text: 400 },
  leading: { headline: 1.2, heading: 1.2, title: 1.4, body: 1.5 },
  ink: '#111827', muted: '#6b7280', inkOnDark: '#ffffff', mutedOnDark: '#9ca3af',
  white: '#ffffff', offWhite: '#f3f4f6', dark: '#111827', rule: '#e5e7eb', accent: '#2563eb', accentLight: '#93c5fd',
  grounds: ['#ffffff', '#fafafa', '#f9fafb', '#f3f4f6', '#111827', '#0f172a', '#0a0a0a', '#000000'], // what templates ship; a site using one of these has not decided anything
  radius: { card: 12, panel: 12, media: 12, field: 8, chip: 9999, button: 8 },
  shadow: '0 1px 3px 0 rgb(0 0 0 / .1), 0 1px 2px -1px rgb(0 0 0 / .1)', shadowFloat: '0 10px 15px -3px rgb(0 0 0 / .1), 0 4px 6px -4px rgb(0 0 0 / .1)',
  gap: 24, pad: 24, section: 80, measure: 672, container: 1200,
}
const B = BLAND

// ---------------------------------------------------------------- helpers
const NAME = { headline: 'Headline', lede: 'Intro text', heading: 'Headings', title: 'Small titles', figure: 'Big numbers', body: 'Body text', card: 'Cards', panel: 'Panels', media: 'Pictures', button: 'Buttons', field: 'Fields', chip: 'Chips' }
const uniq = a => [...new Set(a)]
const num = (n, d = 2) => String(+(+n).toFixed(d))
/** "4px", or "4 to 16px" when instances differ. */
const range = (vals, unit = '', d = 2) => { const v = uniq(vals.map(x => +num(x, d))).sort((a, b) => a - b); return (v.length > 1 ? `${v[0]} to ${v.at(-1)}` : String(v[0] ?? 0)) + unit }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).concat(1)
const els = blocks => blocks.map(b => b.el)
const boxes = (list, css) => list.map(el => ({ el, css: typeof css === 'function' ? css(el) : css }))
/** Text decisions apply to a block and everything set inside it, because sites cut headings into spans. */
const inside = (F, blocks, css) => blocks.flatMap(b => boxes([b.el, ...F.under(b.el).filter(e => e.tag !== 'svg' && !e.media)], css))
/** A new size for a block, keeping superscripts and the like in proportion. */
const resize = (F, top, from, to, more = {}) => [
  { el: top, css: { 'font-size': to + 'px', ...more } },
  ...F.under(top).filter(e => e.tag !== 'svg' && !e.media).map(el => ({ el, css: { 'font-size': num(to * px(el.get('font-size')) / from) + 'px', ...(more['line-height'] && { 'line-height': 'inherit' }) } })),
]
/** A line height set only to keep up with a new size gives way to a decision about line height. */
const giving = targets => targets.flatMap(({ css: { 'line-height': lead, ...css }, ...t }) => [{ ...t, css }, ...(lead ? [{ ...t, soft: true, css: { 'line-height': lead } }] : [])])
const paint = c => ({ color: c, '-webkit-text-fill-color': c })
const corner = e => Math.min(px(e.get('border-top-left-radius')), e.r[3] / 2)
const hits = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3]
const SIDES = ['top', 'right', 'bottom', 'left']
const NO_MARGIN = { 'margin-left': '0px', 'margin-right': '0px' }
/** Stock card and border colours for where an element sits: on dark, a step or two up from the ground, as dark templates do. */
const stock = (F, e) => { const g = F.behind(e.parent || e); return light(g) < 0.5 ? { card: hex(over([255, 255, 255, 0.07], g)), rule: hex(over([255, 255, 255, 0.16], g)) } : { card: B.white, rule: B.rule } }
const stockCard = (F, e, { fill = true } = {}) => { const c = stock(F, e); return { ...(fill && { 'background-color': c.card, 'background-image': 'none' }), border: `1px solid ${c.rule}`, 'box-shadow': B.shadow } }
/** Shadows that would actually be seen. */
const shadow = e => e.get('box-shadow').split(/,(?![^(]*\))/).filter(s => /px/.test(s) && !/rgba\([^)]*, 0\)/.test(s) && !/ 0px 0px 0px 0px/.test(s)).map(s => s.trim())
const spread = s => { const v = (s.match(/rgba?\([^)]*\)/)?.[0].match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number); return Math.max(...v) - Math.min(...v) }
/** One or two faint neutral layers with a short blur: what every template uses already. */
const stockShadow = s => s.length <= 2 && s.every(x => { const [, , , a = 1] = x.match(/rgba?\([^)]*\)/)?.[0].match(/[\d.]+/g).map(Number) || []; return spread(x) <= 16 && a <= 0.15 && px(x.replace(/rgba?\([^)]*\)/, '').trim().split(/\s+/)[2]) <= 16 })
const thin = (w, h) => (h > 0 && h <= 2.1 && w > 60) || (w > 0 && w <= 2.1 && h > 24)
/** A pseudo-element used to draw a line. */
const hair = p => p && thin(px(p.width), px(p.height)) && (p['background-color']?.[3] > 0.02 || /gradient/.test(p['background-image'] || '') || SIDES.some(k => px(p[`border-${k}-width`]) > 0))
const seenText = F => F.blocks.filter(b => !b.art)
const owners = F => uniq(seenText(F).flatMap(b => b.runs.map(r => r.o)))
/** Pictures and canvases that sit behind the text rather than beside it. */
const backdrop = (F, e) => [e, ...F.up(e)].some(q => /absolute|fixed/.test(q.get('position'))) && !F.runs.some(r => !F.els[r.el].art && F.isIn(F.els[r.el], e)) && (e.aria || seenText(F).some(b => b.n > 8 && hits(b.r, e.r)))
const clipped = (F, e) => { for (const q of F.up(e)) { if (q.r[2] > e.r[2] + 4 && q.r[3] > e.r[3] + 4) return false; if (corner(q) > 0 && q.get('overflow-x') !== 'visible') return true } return false }
/** Containers whose children sit under one another, with the gaps seen between them. */
const stacks = F => F.sets.map(({ el }) => {
  const items = el.kids.filter(F.flow).filter(k => k.r[3] > 4 && !/^inline/.test(k.get('display'))), gaps = items.slice(1).map((k, i) => k.r[1] - items[i].r[1] - items[i].r[3])
  return items.length > 1 && !el.kind?.match(/button|chip/) && gaps.every(g => g > -1) ? { el, items, gaps } : null
}).filter(Boolean)
/** Containers whose children sit side by side; `first` is the first row. */
const rows = F => F.sets.filter(s => /flex|grid/.test(s.el.get('display'))).map(({ el, items }) => {
  const first = []; for (const i of items) if (first.every(f => F.beside(f, i))) first.push(i) // a tall item stands beside two that are under one another
  first.sort((a, b) => a.r[0] - b.r[0]); const gaps = first.slice(1).map((k, i) => k.r[0] - first[i].r[0] - first[i].r[2])
  return first.length > 1 ? { el, items, first, gaps, gap: Math.min(...gaps) } : null
}).filter(Boolean)
/** The columns of a one-row grid as its tracks have them, {w, gaps}: a name that hugs its text, or spills out, says nothing about its column. Null if the items do not sit where the tracks say. */
const columnsOf = (el, items) => {
  const t = (/grid/.test(el.get('display')) && el.get('grid-template-columns').match(/[\d.]+(?=px)/g) || []).map(Number), gap = px(el.get('column-gap')), out = []; let at = 0
  for (const i of items) {
    const from = +i.get('grid-column-start') || 0, to = +i.get('grid-column-end') || 0, n = +`${i.get('grid-column-start')} ${i.get('grid-column-end')}`.match(/span (\d+)/)?.[1] || (from > 0 && to > from ? to - from : 1), a = from > 0 ? from - 1 : at; at = a + n; if (at > t.length) return null
    const x = el.r[0] + px(el.get('padding-left')) + t.slice(0, a).reduce((p, q) => p + q + gap, 0), w = t.slice(a, at).reduce((p, q) => p + q, 0) + gap * (n - 1), mid = i.r[0] + i.r[2] / 2; if (mid < x - 2 || mid > x + w + 2) return null
    out.push({ x, w })
  }
  out.sort((p, q) => p.x - q.x); return out.length ? { w: out.map(c => c.w), gaps: out.slice(1).map((c, i) => c.x - out[i].x - out[i].w) } : null
}
/** Does the site ship a bold for this family? Without one the browser fakes it, which would rig the comparison. */
const hasWeight = (F, fam, to) => !F.fonts[fam] || F.fonts[fam].some(w => { const [a, b = a] = String(w).replace('normal', '400').replace('bold', '700').split(' ').map(Number); return to >= a - 40 && to <= b + 40 })
const hasBold = (F, fam) => !F.fonts[fam] || F.fonts[fam].some(w => { const [a, b = a] = String(w).replace('normal', '400').replace('bold', '700').split(' ').map(Number); return b >= 600 })
/** The weight at which the generic face draws the same stem as this element's own. */
const sameStem = (F, e) => { const w = +e.get('font-weight'), s = F.stems?.[`${e.get('font-family')}|${w}`] ?? F.stems?.[Object.keys(F.stems || {}).find(k => k.startsWith(e.get('font-family') + '|') && Math.abs(+k.split('|')[1] - w) < 1)]; return s ? F.plain.reduce((a, b) => (Math.abs(b[1] - s) < Math.abs(a[1] - s) - 1e-4 ? b : a))[0] : w }
/** The same colour turned round the wheel, or with its lightness and strength set. */
const tone = (c, { turn = 0, L, C } = {}) => { const [l, a, b] = lab(c), h = Math.atan2(b, a) + turn * Math.PI / 180, k = C ?? Math.hypot(a, b); return hex(unlab([L ?? l, k * Math.cos(h), k * Math.sin(h)]).concat(1)) }
const union = rs => { const x = Math.min(...rs.map(r => r[0])), y = Math.min(...rs.map(r => r[1])); return [x, y, Math.max(...rs.map(r => r[0] + r[2])) - x, Math.max(...rs.map(r => r[1] + r[3])) - y] }
/** An element's box with everything that hangs out of it. */
const sprawl = e => union([e.r, ...(e.get('overflow-x') === 'visible' ? e.kids.filter(k => !k.hidden && k.r[2] * k.r[3] > 0).map(sprawl) : [])])
const REGULAR = { overflow: 'visible', 'clip-path': 'none', 'mask-image': 'none', '-webkit-mask-image': 'none', contain: 'none' }
/** Brings the largest part around `e` that does not hold `m` in front of it. */
const raise = (F, e, m) => { let q = e; while (q.parent && q.parent !== F.top && !F.isIn(m, q.parent)) q = q.parent; return { el: q, css: { ...(q.get('position') === 'static' && { position: 'relative' }), 'z-index': 99 } } }
const NEUTRAL = /^(inter|inter ?var|inter variable|system-ui|-apple-system|blinkmacsystemfont|arial|helvetica|helvetica neue|roboto|segoe ui|sans-serif|ui-sans-serif|open sans|lato)$/i
const family = f => f.replace(/^_+|_[0-9a-f]{5,}$/g, '')

/** The colours of a gradient without see-through parts; one that fades to nothing is an edge or a glow rather than a shape. */
const solid = v => { const c = (/^(linear|radial|conic|repeating-\w+)-gradient/.test(v) && v.match(/rgba?\([^)]*\)/g) || []).map(x => x.match(/[\d.]+/g).map(Number)); return c.length > 1 && c.every(x => (x[3] ?? 1) > 0.9) ? c : null }
/**
 * Shapes: painted, empty, and lying where words are, be it an element or a ::before. What merely backs some text, as a card or
 * the pill under a chosen tab does, is a box; a shape is one that words cross the edge of, or a disc.
 * Answers with {e, el, pseudo, r, form, fill, lines: [runs it touches], front, where}.
 */
function shapes(F) {
  if (F._shapes) return F._shapes
  const { w: W, h: H } = F.root, empty = e => !e.kids.some(k => !k.hidden) && !F.runs.some(r => F.els[r.el] === e), all = []
  for (const el of F.els) { if (el.art || !F.seen(el)) continue
    if (el !== F.top && !el.media && !el.icon && !/^(svg|img|video|canvas|iframe|picture|input|textarea|select)$/.test(el.tag) && el.kind !== 'button' && empty(el)) all.push({ e: el, el })
    for (const k of ['before', 'after']) if (el[k]?.r && +el[k].get('opacity') > 0.04) all.push({ e: el[k], el, pseudo: k }) }
  const words = seenText(F).filter(b => !b.inButton && !b.twin).flatMap(b => b.runs.map(q => ({ ...q, b }))), share = v => (/%/.test(v) ? parseFloat(v) / 100 : null)
  return (F._shapes = all.map(({ e, el, pseudo }) => {
    const [x, y, w, h] = e.r, vw = Math.min(W, x + w) - Math.max(0, x), vh = Math.min(H, y + h) - Math.max(0, y); if (vw < 40 || vh < 40 || vw * vh < W * H * 0.008) return null
    const c = e.s['background-color'], grad = solid(e.get('background-image')), under = F.ground(e.parent || F.top); if (!grad && !(c?.[3] > 0.3 && delta(over(c, under), under) > 0.03)) return null
    const low = Math.min(w, h), round = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].every(k => { const v = e.get(`border-${k}-radius`); return (share(v) ?? px(v) / low) >= 0.45 }), disc = round && w / h > 0.8 && w / h < 1.25, form = disc ? 'disc' : round ? (share(e.get('border-top-left-radius')) ? 'oval' : 'pill') : e.get('clip-path') !== 'none' ? 'cut shape' : 'block'
    if (!round && vw > W * 0.97) return null // a band or a ground
    /** From where to where the shape reaches at a height: a disc is narrow at its ends. */
    const span = v => { const k = (v - y - h / 2) / (h / 2), half = w / 2 * (disc || form === 'oval' ? Math.sqrt(Math.max(0, 1 - k * k)) : 1); return [x + w / 2 - half, x + w / 2 + half] }
    const lines = words.map(q => { const [a, b] = span(q.r[1] + q.r[3] / 2), from = Math.max(q.r[0], a), to = Math.min(q.r[0] + q.r[2], b), tall = Math.min(q.r[1] + q.r[3], y + h) - Math.max(q.r[1], y); return { q, across: Math.max(0, to - from) / q.r[2], down: Math.max(0, tall) / q.r[3], end: q.r[0] + q.r[2] <= b + 2, start: q.r[0] >= a - 2 } }).filter(l => l.across > 0.05 && l.down > 0.3)
    const cut = lines.filter(l => l.across < 0.95), big = Math.max(0, ...lines.map(l => l.q.b.size)); if (!cut.length && !(disc && low >= 90 && lines.some(l => l.q.n > 3)) || h < big * 0.8) return null
    const front = F.above(e, lines[0].q.o); if (front && !grad && c[3] > 0.9 && +e.get('opacity') > 0.9 && e.get('mix-blend-mode') === 'normal') return null // it would hide them: a curtain, waiting
    const ends = cut.filter(l => l.end && !l.start).length, starts = cut.filter(l => l.start && !l.end).length
    return { e, el, pseudo, r: e.r, form, fill: grad ? null : c, lines, front, where: !cut.length ? 'the words' : ends > cut.length / 2 ? 'the ends of the lines' : starts > cut.length / 2 ? 'the starts of the lines' : 'part of the words' }
  }).filter(Boolean).sort((p, q) => q.r[2] * q.r[3] - p.r[2] * p.r[3]))
}
/**
 * Neighbours that step out of line: every second one pushed in or down, or each further than the one before.
 * What is centred, or lined up by its far edge, has no steps, however ragged the near edge looks.
 */
function steps(F) {
  const same = v => Math.max(...v) - Math.min(...v) <= 3, inked = i => { const q = F.boxed(i) ? [] : F.runs.filter(q => F.isIn(F.els[q.el], i)); return q.length ? union(q.map(x => x.r)) : i.r }, out = [] // letters where there are only letters: their boxes are stretched
  for (const { el, items } of F.sets) {
    if (items.length < 3 || el.kind === 'button') continue
    const down = items.every((k, i) => !i || k.r[1] >= items[i - 1].r[1] + items[i - 1].r[3] * 0.5), list = down ? items : items.filter(k => k === items[0] || F.beside(items[0], k)); if (list.length < 3 || uniq(list.map(k => k.tag)).length > 1) continue
    const type = list.map(k => Math.max(0, ...seenText(F).filter(b => F.isIn(b.el, k) || F.isIn(k, b.el)).map(b => b.size))); if (Math.min(...type) < Math.max(...type) * 0.95 || !type[0] && !(same(list.map(k => k.r[2])) && same(list.map(k => k.r[3])))) continue // things of one kind, not whatever happens to follow
    const box = list.map(down ? inked : k => k.r), at = box.map(b => b[down ? 0 : 1]), size = box.map(b => b[down ? 2 : 3]), text = down && box.some((b, i) => b !== list[i].r); if (same(at) || !same(size) && (text && same(at.map((v, i) => v + size[i])) || same(at.map((v, i) => v + size[i] / 2)))) continue
    const by = at.map(v => v - Math.min(...at)), far = Math.max(...by), turn = same(by.filter((_, i) => i % 2)) && same(by.filter((_, i) => !(i % 2))), inc = by.slice(1).map((v, i) => v - by[i]), stair = !turn && inc.every(v => v > 8) && same(inc)
    if (!turn && !stair || (turn ? far : inc[0]) < 12 || far > (down ? F.root.w : F.root.h) * 0.5) continue
    // Which property does it? Found by comparing with one that has not moved, here or in the only thing inside it. It has to account for the step, or it is a coincidence.
    const ref = list[by.indexOf(Math.min(...by))], only = e => { const k = e.kids.filter(F.flow); return k.length === 1 ? k[0] : null }, moved = [], k = down ? 0 : 1, free = e => /relative|sticky/.test(e.get('position'))
    const shift = { transform: e => px(e.get('transform').match(/^matrix\((.*)\)$/)?.[1].split(',')[4 + k]), translate: e => px(e.get('translate').split(' ')[k]) }, PUSH = down ? ['margin-left', 'padding-left', 'text-indent', 'left', 'translate', 'transform'] : ['margin-top', 'top', 'translate', 'transform'], PLACE = down ? ['align-self', 'justify-self', 'grid-column-start', 'grid-column-end'] : ['align-self', 'grid-row-start', 'grid-row-end']
    const pushed = (e, p) => (shift[p]?.(e) ?? (/^(left|top)$/.test(p) && !free(e) ? 0 : px(e.get(p)))), take = (e, q, list) => Object.fromEntries(list.filter(p => e.get(p) !== q.get(p)).map(p => [p, q.get(p)]))
    for (const [n, i] of list.entries()) if (by[n] > 4) for (let e = i, q = ref; e && q; e = only(e), q = only(q)) {
      const add = PUSH.map(p => [p, pushed(e, p) - pushed(q, p)]).filter(([, v]) => Math.abs(v) > 1), sum = add.reduce((a, [, v]) => a + v, 0), css = sum > by[n] * 0.6 && sum < by[n] * 1.6 ? take(e, q, add.map(([p]) => p)) : add.length || !same(list.map(k => k.r[down ? 2 : 3])) ? {} : take(e, q, PLACE), p = Object.keys(css)[0] // a page can be scaled, so roughly
      if (p) { moved.push({ el: e, css, p, was: e.get(p), base: q.get(p), step: sum }); break }
    }
    if (moved.length === by.filter(v => v > 4).length) out.push({ el, list, down, turn, by: turn ? far : inc[0], moved, first: by[0] > 4 })
  }
  return out
}

/** Splits a block into a lead and the rest, where the tone changes once and stays changed. */
function split(b) {
  const r = b.runs.filter(r => r.n > 2).map(r => ({ ...r, ink: r.o.s['-webkit-text-fill-color'] || r.o.s.color || [0, 0, 0, 1], weight: +r.o.get('font-weight'), size: px(r.o.get('font-size')) }))
  const same = (p, q) => delta(over(p.ink, [128, 128, 128]), over(q.ink, [128, 128, 128])) < 0.03 && Math.abs(p.weight - q.weight) < 50
  const k = r.findIndex(x => !same(x, r[0])); if (k < 1 || r.slice(k).some(x => same(x, r[0]) || x.o.href)) return null
  const lead = r.slice(0, k), rest = r.slice(k), len = a => a.reduce((n, x) => n + x.n, 0); if (len(lead) < 6 || len(rest) < 14) return null
  const has = (e, x) => { for (let q = x.o; q; q = q.parent) if (q === e) return true; return false }
  /** The element that holds all of one side and none of the other. */
  const own = (side, other) => { let e = side[0].o; while (e !== b.el && !side.every(x => has(e, x)) && e.parent) e = e.parent; return e !== b.el && !other.some(x => has(e, x)) ? e : null }
  return { b, lead: { ...lead[0], own: own(lead, rest) }, rest: { ...rest[0], own: own(rest, lead) } }
}
const bySize = (F, list) => [['big', list.filter(x => x.b.size >= F.body * 1.2)], ['small', list.filter(x => x.b.size < F.body * 1.2)]].filter(([, h]) => h.length)

/** The colour with chroma that interactive things share, and everywhere it is used. */
function accent(F) {
  if (F._accent !== undefined) return F._accent
  const votes = [], vote = (c, w) => { if (!c || c[3] < 0.5 || chroma(c) < 0.09) return; const v = votes.find(v => delta(v.c, c) < 0.03); if (v) v.w += w; else votes.push({ c: [...c.slice(0, 3), 1], w }) }
  for (const e of F.kind('button', 'chip', 'panel')) vote(e.s['background-color'], 3)
  for (const b of seenText(F)) vote(b.ink, b.inButton || b.o.href || b.el.href ? 2 : 1)
  const c = votes.sort((a, b) => b.w - a.w)[0]?.c; if (!c) return (F._accent = null)
  const inked = new Set(owners(F)), is = v => v && v[3] > 0.5 && delta(v, c) < 0.03
  const uses = F.els.filter(e => !e.art && F.seen(e)).map(el => ({ el, props: [
    ...(is(el.s['background-color']) ? ['background-color'] : []), ...SIDES.filter(k => px(el.get(`border-${k}-width`)) && is(el.s[`border-${k}-color`])).map(k => `border-${k}-color`), ...((inked.has(el) || el.icon) && is(el.s.color) ? ['color'] : []),
  ] })).filter(u => u.props.length)
  return (F._accent = uses.length ? { c, uses } : null)
}

// ------------------------------------------------------------------- type
const type = [
  { id: 'weight', facet: 'type', why: 'Generic pages reach for bold to say "this is a heading".',
    find: F => ['headline', 'heading', 'title', 'figure'].map(role => {
      const to = B.weight[role], b = F.text(role).filter(b => Math.abs(b.weight - to) >= 120); if (!b.length) return
      const from = range(b.map(x => x.weight), '', 0), faked = b.some(x => !hasBold(F, x.family))
      return { key: role, title: `${NAME[role]} at weight ${from}, not ${to}${faked ? ' (shown in Inter, as this face has no bold)' : ''}`, of: els(b), keep: els(b), props: [{ prop: 'font-weight', from, to: String(to) }], targets: inside(F, b, { 'font-weight': to, ...(faked && { 'font-family': B.sans }) }),
        rival: (w => [w < 450 ? 500 : 400, w < 450 ? 200 : 300].filter(x => Math.abs(x - w) >= 100 && Math.abs(x - to) >= 100 && b.every(y => hasWeight(F, y.family, x))).slice(0, 1).map(x => ({ title: `weight ${x} instead of ${from}`, targets: inside(F, b, { 'font-weight': x }) }))[0])(b[0].weight) }
    }) },
  { id: 'weight-text', facet: 'type', why: 'Default text weight is 400.',
    find: F => { const b = F.text('body', 'lede', 'line', 'caption').filter(b => Math.abs(b.weight - 400) >= 50 && b.weight < 550), from = range(b.map(x => x.weight), '', 0)
      return b.length && { title: `Running text at weight ${from}, not 400`, of: els(b), props: [{ prop: 'font-weight', from, to: '400' }], targets: inside(F, b, { 'font-weight': 400 }) } } },
  { id: 'tracking', facet: 'type', why: 'Generic pages leave letter spacing at 0 whatever the size.',
    find: F => ['headline', 'heading', 'title', 'figure', 'body'].map(role => {
      const b = F.text(...(role === 'body' ? ['body', 'lede', 'line', 'caption'] : [role])).filter(b => !b.caps && Math.abs(b.em) >= (role === 'body' ? 0.005 : 0.008)); if (!b.length) return
      const from = range(b.map(x => x.em), 'em', 3)
      return { key: role, title: `${NAME[role]} tracked ${from}`, of: els(b), keep: els(b), props: [{ prop: 'letter-spacing', from, to: '0' }], targets: inside(F, b, { 'letter-spacing': 'normal' }),
        rival: role !== 'body' && b[0].em < 0 && b[0].em > -0.05 && { title: `tracked tighter still, ${num(Math.max(-0.055, b[0].em * 2.2), 3)}em`, targets: inside(F, b, { 'letter-spacing': num(Math.max(-0.055, b[0].em * 2.2), 3) + 'em' }) } }
    }) },
  { id: 'leading', facet: 'type', why: 'Stock leading is about 1.2 for headings and 1.5 for text.',
    find: F => ['headline', 'heading', 'title', 'body'].map(role => {
      const to = B.leading[role], b = F.text(...(role === 'body' ? ['body', 'lede', 'caption'] : [role])).filter(b => b.lines > 1 && Math.abs(b.leading - to) >= 0.095); if (!b.length) return
      const from = range(b.map(x => x.leading))
      return { key: role, title: `${NAME[role]} set ${b[0].leading < to ? 'tight' : 'open'}, line height ${from}`, of: els(b), props: [{ prop: 'line-height', from, to: String(to) }], targets: inside(F, b, { 'line-height': to }),
        rival: role !== 'body' && b[0].leading < to && b[0].leading > 0.98 && { title: `set tighter still, line height ${num(b[0].leading - 0.1)}`, targets: inside(F, b, { 'line-height': num(b[0].leading - 0.1) }) } }
    }) },
  { id: 'size', facet: 'type', why: 'Sizes on generic pages come from a stock scale: 48 or 36px headings, 20px card titles, 16px text.',
    find: F => ['headline', 'heading', 'lede', 'title', 'figure', 'body'].map(role => {
      const all = F.text(...(role === 'body' ? ['body', 'line'] : [role])); if (!all.length) return
      const to = role === 'headline' && (F.hero || all[0].size >= 56) ? B.size.hero : role === 'heading' ? (all[0].size > 26 ? 30 : 24) : B.size[role], near = x => [to, ...(role === 'headline' ? [36, 48] : [])].some(s => Math.abs(x.size / s - 1) <= 0.15), b = all.filter(x => !near(x)); if (!b.length) return
      const from = range(b.map(x => x.size), 'px', 0), on = b[0].size > to ? 1.25 : 0.8, ratio = role === 'body' ? '' : ` (${range(b.map(x => x.size / F.body), 'x', 1)} body)`
      return { key: role, title: `${NAME[role]} at ${from}${ratio}, not ${to}px`, of: els(b), props: [{ prop: 'font-size', from, to: to + 'px' }], targets: giving(b.flatMap(x => resize(F, x.el, x.size, to, { 'line-height': num(x.leading) }))),
        rival: /head|figure/.test(role) && { title: `${on > 1 ? 'larger' : 'smaller'} still, ${num(b[0].size * on, 0)}px`, targets: b.flatMap(x => resize(F, x.el, x.size, Math.round(x.size * on), { 'line-height': num(x.leading) })) } }
    }) },
  { id: 'family', facet: 'type', why: 'The default face is Inter or the system sans, for everything.',
    find: F => { const by = new Map(); for (const b of seenText(F)) if (!NEUTRAL.test(family(b.family))) by.set(b.family, [...(by.get(b.family) || []), b])
      return [...by].filter(([, b]) => b.reduce((a, x) => a + x.n * x.size, 0) > 200).map(([fam, b]) => { const only = b.every(x => /head|title|figure/.test(x.role)) && F.text('body', 'lede', 'line').length ? ' for headings only' : '', to = F.inter === false ? 'the system sans' : 'Inter'
        // The same number is a different thickness in another font. Matched by stem, the pair shows the typeface and not a weight.
        const main = b.reduce((p, x) => (x.n * x.size > p.n * p.size ? x : p)), w = sameStem(F, main.o), moved = Math.abs(w - main.weight) >= 50
        return { key: fam, keep: els(b), title: `Typeface ${family(fam)}${only}${moved ? ` at ${num(main.weight, 0)}, not ${to} at ${w} (equally thick: weight numbers do not travel between fonts)` : `, not ${to}`}`, of: els(b), props: [{ prop: 'font-family', from: family(fam) + (moved ? ` ${num(main.weight, 0)}` : ''), to: (F.inter === false ? 'system sans' : 'Inter') + (moved ? ` ${w}` : '') }],
          targets: [...inside(F, b, { 'font-family': B.sans }), ...inside(F, b, e => ({ 'font-weight': sameStem(F, e) })).map(t => ({ ...t, soft: true }))] } }) } },
  { id: 'caps', facet: 'type', why: 'Generic labels are sentence case at normal spacing.',
    find: F => { const b = seenText(F).filter(b => b.o.get('text-transform') === 'uppercase'), from = range(b.map(x => x.em), 'em', 3)
      return b.length && { title: `Labels in capitals tracked ${from}`, of: els(b), props: [{ prop: 'text-transform', from: 'uppercase', to: 'none' }, { prop: 'letter-spacing', from, to: '0' }], targets: inside(F, b, { 'text-transform': 'none', 'letter-spacing': 'normal' }) } } },
  { id: 'italic', facet: 'type', why: 'Generic pages rarely mix in an italic.',
    find: F => { const o = owners(F).filter(e => e.get('font-style') !== 'normal'); return o.length && { title: 'Italic for contrast', of: o, props: [{ prop: 'font-style', from: 'italic', to: 'normal' }], targets: boxes(o, { 'font-style': 'normal' }) } } },
  { id: 'two-tone', facet: 'type', why: 'Generic headings are one colour from end to end.',
    find: F => bySize(F, seenText(F).filter(b => !b.inButton).map(split).filter(s => s && delta(s.lead.ink, s.rest.ink) > 0.08)).map(([key, list]) => {
      const front = list.find(s => !s.b.twin) || list[0], tones = `${F.tone(front.lead)} then ${F.tone(front.rest)}`, bold = Math.min(700, front.lead.weight + 200)
      const all = css => list.flatMap(s => inside(F, [s.b], typeof css === 'function' ? css(s) : css).filter(t => t.el !== s.lead.o && !(s.lead.own && F.isIn(t.el, s.lead.own))).map(t => ({ ...t, like: s.lead.o })))
      return { key, strong: true, title: `${key === 'big' ? 'Heading' : 'Text'} in two tones: ${tones}`, of: list.filter(s => !s.b.twin).map(s => s.b.el), about: [front.b.el], props: [{ prop: 'color', from: tones, to: 'one colour' }], targets: all(s => ({ ...paint(hex(s.lead.ink)), opacity: 1, 'mix-blend-mode': 'normal' })),
        rival: front.lead.own && hasWeight(F, front.b.family, bold) && !front.b.pair && { title: `told apart by weight, ${bold} then ${front.rest.weight}, in one colour`, targets: [...all(s => ({ ...paint(hex(s.lead.ink)), opacity: 1 })), ...list.flatMap(s => boxes([s.lead.own, ...F.under(s.lead.own)].filter(Boolean), { 'font-weight': bold }))] } }
    }) },
]

// ----------------------------------------------------------------- colour
const colour = [
  { id: 'ground', facet: 'colour', why: 'Generic sections sit on white, or on a flat grey-900 when dark.',
    find: F => {
      const main = seenText(F).filter(b => !b.inButton).sort((a, b) => b.n * b.size - a.n * a.size)[0], W = F.root.w * F.root.h
      const painted = e => /gradient|url/.test(e?.get ? e.get('background-image') : e?.['background-image'] || '')
      const wide = F.els.filter(e => !e.art && F.seen(e) && e.r[2] > F.root.w * 0.9 && F.area(e) > W * 0.45), layers = wide.filter(painted)
      const pseudo = wide.flatMap(el => ['before', 'after'].filter(k => painted(el[k]) && px(el[k].width) * px(el[k].height) > W * 0.3).map(pseudo => ({ el, pseudo })))
      const c = F.ground(wide.findLast(e => e.s['background-color']?.[3] > 0.5) || F.top), rich = layers.length || pseudo.length, dark = rich ? F.dark(main || F.top) : light(c) < 0.5, plain = dark ? B.dark : light(c) > 0.86 || rich ? B.white : B.offWhite
      const mean = rich && F.mean?.(), to = mean && chroma(mean) > 0.012 ? tone(mean, dark ? { L: Math.max(0.2, Math.min(0.32, light(mean))), C: Math.min(0.06, chroma(mean)) } : { L: 0.965, C: Math.min(0.022, chroma(mean)) }) : plain // where a designer paints a gradient, a template puts a flat pale tint
      if (!rich && B.grounds.some(g => delta(c, rgb(g)) < 0.012)) return
      const same = F.els.filter(e => e !== F.top && !layers.includes(e) && !/button|chip/.test(e.kind || '') && e.s['background-color']?.[3] > 0.9 && delta(e.s['background-color'], c) < 0.012) // inner boxes painted the same as the ground go with it
      const fill = to => [{ el: F.top, css: { 'background-color': to, 'background-image': 'none' } }, ...boxes(same, { 'background-color': to }), ...boxes(layers.filter(e => e !== F.top), { 'background-color': 'transparent', 'background-image': 'none' }), ...pseudo.map(p => ({ ...p, css: { 'background-image': 'none', 'background-color': 'transparent' } }))]
      const other = rich ? (to === plain ? null : { title: `nothing painted, plain ${plain}`, targets: fill(plain) }) : chroma(c) > 0.008 && { title: `the same depth ${lab(c)[2] > 0 ? 'cooler' : 'warmer'}, ${tone(c, { turn: 180 })}`, targets: fill(tone(c, { turn: 180 })) }
      return { whole: true, title: rich ? `Ground painted with a ${/gradient/.test(layers[0]?.get('background-image') || 'gradient') ? 'gradient' : 'picture'}, not flat ${to}` : `Ground ${hex(c)}, not ${to}`, of: [F.top], props: [{ prop: 'background', from: rich ? 'gradient or picture' : hex(c), to }], targets: fill(to), rival: other }
    } },
  { id: 'ink', facet: 'colour', why: 'Stock greys: grey-900 for headings, grey-500 for the rest.',
    find: F => {
      const hit = seenText(F).filter(b => !b.inButton && !b.pair && !b.twin && b.ink[3] > 0.1 && chroma(b.ink) < 0.1).map(b => { const full = over(b.ink, F.behind(b)), to = F.dark(b) ? (light(full) > 0.86 ? B.inkOnDark : B.mutedOnDark) : light(full) < 0.42 ? B.ink : B.muted; return { b, to, d: delta(full, rgb(to)) } }).filter(h => h.d > 0.03); if (!hit.length) return
      const tones = uniq(hit.map(h => hex(h.b.ink)))
      const turned = h => { const c = lab(h.b.ink); return hex(unlab(Math.hypot(c[1], c[2]) < 0.008 ? [c[0], 0.012, 0.016] : [c[0], -c[1], -c[2]]).concat(h.b.ink[3])) }, own = h => h.b.runs.map(r => r.o).filter(o => delta(o.s.color || h.b.ink, h.b.ink) < 0.02), cool = lab(hit[0].b.ink)[2] < 0 || chroma(hit[0].b.ink) < 0.008
      return { rival: { title: `the same tones, ${cool ? 'warmer' : 'cooler'}: ${uniq(hit.map(turned)).slice(0, 3).join(', ')}`, targets: hit.flatMap(h => boxes(own(h), paint(turned(h)))) }, title: `Text in ${tones.length > 3 ? `${tones.length} chosen tones` : tones.join(', ')}, not stock greys`, of: hit.map(h => h.b.el), props: [{ prop: 'color', from: tones.slice(0, 5).join(', '), to: uniq(hit.map(h => h.to)).join(', ') }], targets: hit.flatMap(h => boxes(own(h), paint(h.to))) }
    } },
  { id: 'spotlight', facet: 'colour', why: 'Repeated items all get the same emphasis.',
    find: F => {
      const text = F.text('figure', 'title', 'line', 'body', 'label', 'caption'), out = []
      for (const lit of text) { const like = text.filter(b => b.role === lit.role && b.size === lit.size && Math.abs(b.n - lit.n) < 60), dim = like.filter(b => delta(b.ink, lit.ink) > 0.12)
        if (like.length >= 3 && dim.length === like.length - 1 && dim.every(b => delta(b.ink, dim[0].ink) < 0.03) && dim.every(b => chroma(b.ink) < 0.12)) out.push({ lit, dim }) }
      return out.length && { strong: true, about: out.flatMap(o => els([o.lit, ...o.dim])), title: `One of ${out[0].dim.length + 1} lit in ${hex(out[0].lit.ink)}, the rest held back in ${hex(out[0].dim[0].ink)}`, of: out.flatMap(o => els(o.dim)), props: [{ prop: 'color', from: hex(out[0].dim[0].ink), to: hex(out[0].lit.ink) }], targets: out.flatMap(o => inside(F, o.dim, paint(hex(o.lit.ink))).map(t => ({ ...t, like: o.lit.o }))) }
    } },
  { id: 'accent-hue', facet: 'colour', why: 'The default accent is a stock blue.',
    find: F => { const a = accent(F); if (!a || delta(a.c, rgb(B.accent)) < 0.09) return
      const to = light(a.c) > 0.75 && a.uses.some(u => u.props.includes('background-color')) ? B.accentLight : B.accent // a light fill usually has dark text on it, which must stay readable
      return { title: `Accent ${hex(a.c)}, not stock blue`, of: a.uses.map(u => u.el), props: [{ prop: a.uses[0].props[0], from: hex(a.c), to }], targets: a.uses.map(u => ({ el: u.el, css: Object.fromEntries(u.props.map(p => [p, to])) })),
        rival: { title: `as strong an accent in another hue, ${tone(a.c, { turn: 110 })}`, targets: a.uses.map(u => ({ el: u.el, css: Object.fromEntries(u.props.map(p => [p, tone(a.c, { turn: 110 })])) })) } } } },
  { id: 'accent-sparing', facet: 'colour', why: 'Generic pages spread the accent over titles, numbers, labels and icons.',
    find: F => {
      const a = accent(F); if (!a || a.uses.reduce((s, u) => s + (u.props.includes('background-color') ? F.area(u.el) : 0), 0) > 0.06 * F.root.w * F.root.h) return
      const used = new Set(a.uses.map(u => u.el)), b = F.text('title', 'heading', 'figure', 'label').filter(x => !used.has(x.el) && !used.has(x.o) && chroma(x.ink) < 0.08), icons = F.kind('icon').filter(e => e.icon && !used.has(e) && ![...F.up(e)].some(q => q.kind === 'button')); if (!b.length) return
      const c = hex(a.c); return { title: `Accent ${c} kept to ${a.uses.length} place${a.uses.length > 1 ? 's' : ''}`, of: [...els(b), ...icons], props: [{ prop: 'color', from: 'neutral', to: `${c} on titles, numbers and icons` }], targets: [...inside(F, b, paint(c)), ...boxes(icons, { color: c })] }
    } },
  { id: 'accent-none', facet: 'colour', why: 'Generic primary buttons are stock blue.',
    find: F => { if (accent(F)) return
      const p = F.kind('button').filter(e => { const c = e.s['background-color']; return c?.[3] > 0.9 && chroma(c) < 0.03 && Math.abs(light(c) - light(F.behind(e.parent))) > 0.45 }); if (!p.length) return
      const c = hex(p[0].s['background-color']); return { title: `Main button in ${c}, no accent colour at all`, of: p, props: [{ prop: 'background-color', from: c, to: B.accent }], targets: [...boxes(p, { 'background-color': B.accent, 'background-image': 'none', ...paint('#ffffff') }), ...boxes(p.flatMap(F.under), paint('#ffffff'))] } } },
  { id: 'gradient-text', facet: 'colour', why: 'Plain headings are a solid ink.',
    find: F => { const b = seenText(F).filter(b => [b.el, ...F.under(b.el)].some(e => e.get('background-clip') === 'text' && e.get('background-image') !== 'none'))
      return b.length && { title: 'Gradient inside the lettering', of: els(b), props: [{ prop: 'background-image', from: 'gradient', to: 'solid ink' }], targets: b.flatMap(x => inside(F, [x], { 'background-image': 'none', ...paint(F.dark(x) ? B.inkOnDark : B.ink) })) } } },
  { id: 'blend', facet: 'colour', why: 'Blend modes are left at normal.',
    find: F => { const layered = F.twins.flatMap(t => [t.over.el, t.under.el]) // part of a stack, which is undone as one
      const e = F.els.filter(e => F.seen(e) && (!e.art || e.artRoot) && e.get('mix-blend-mode') !== 'normal' && !layered.some(l => F.isIn(l, e) || F.isIn(e, l))), from = uniq(e.map(x => x.get('mix-blend-mode'))).slice(0, 3).join(', ')
      // A texture laid over the content would be a grey sheet without its blend mode. A plain page has no texture at all.
      const veil = e.filter(x => !F.blocks.some(b => F.isIn(b.el, x)) && F.blocks.some(b => hits(b.r, x.r) && F.above(x, b.o))), rest = e.filter(x => !veil.includes(x)); if (!e.length) return
      return { title: `${rest.length ? 'Layers' : 'Texture'} mixed in with blend mode ${from}`, of: e, props: [...(rest.length ? [{ prop: 'mix-blend-mode', from, to: 'normal' }] : []), ...(veil.length ? [{ prop: 'visibility', from: 'texture over the content', to: 'none' }] : [])], targets: [...boxes(rest, { 'mix-blend-mode': 'normal' }), ...boxes(veil, { visibility: 'hidden' })] } } },
]

// ------------------------------------------------------------------ space
const space = [
  { id: 'section', facet: 'space', why: 'Generic sections get 80px above and below, every time.',
    find: F => {
      const spine = [F.top, ...F.under(F.top).filter(e => !e.art && F.flow(e) && e.r[2] > F.root.w * 0.6 && e.r[3] > F.root.h * 0.8)]
      const ends = ['top', 'bottom'].map(k => { const have = spine.map(el => ({ el, v: px(el.get('padding-' + k)) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v), sum = have.reduce((a, x) => a + x.v, 0); return sum > 104 || sum > 0 && sum < 56 && F.top.s['background-color']?.[3] > 0.5 ? { k, sum, el: have[0].el, to: Math.max(0, B.section - sum + have[0].v) } : null }).filter(Boolean)
      return ends.length && { hold: 'none', title: `${ends.map(x => `${num(x.sum, 0)}px ${x.k === 'top' ? 'above' : 'below'}`).join(' and ')} the content, not 80px`, of: uniq(ends.map(x => x.el)), props: ends.map(x => ({ prop: 'padding-' + x.k, from: num(x.sum, 0) + 'px', to: '80px' })), targets: ends.map(x => ({ el: x.el, css: { [`padding-${x.k}`]: x.to + 'px' } })),
        rival: ends[0].sum > 104 && { title: `half as much again, ${num(ends[0].sum * 1.5, 0)}px`, targets: ends.map(x => ({ el: x.el, css: { [`padding-${x.k}`]: num(px(x.el.get('padding-' + x.k)) + x.sum * 0.5, 0) + 'px' } })) } }
    } },
  { id: 'rhythm', facet: 'space', why: 'Generic stacks put the same 24px between everything, so nothing groups.',
    find: F => {
      const cards = F.kind('card'), owner = s => cards.find(c => F.isIn(s.el, c)), all = stacks(F), shape = c => all.filter(s => owner(s) === c).map(s => s.items.length).join(), even = new Set(cards.map(shape)).size < 2 // spread out in some cards of a row and not in others, it would look like a mistake
      const st = all.filter(s => even || !owner(s)), gaps = st.flatMap(s => s.gaps).filter(g => g > 1), lo = Math.min(...gaps), hi = Math.max(...gaps); if (gaps.length < 2 || hi / lo < 1.7) return
      return { hold: 'gaps', title: `Vertical gaps from ${num(lo, 0)} to ${num(hi, 0)}px, tight inside groups and wide between`, of: st.map(s => s.el), props: [{ prop: 'gap', from: range(gaps, 'px', 0), to: B.gap + 'px' }],
        targets: st.flatMap(s => [{ el: s.el, css: { 'row-gap': '0px', ...(/space/.test(s.el.get('justify-content')) && { 'justify-content': 'flex-start' }) } }, ...s.items.map((el, i) => ({ el, css: { 'margin-top': (i ? B.gap : 0) + 'px', 'margin-bottom': '0px' } }))]) }
    } },
  { id: 'gutter', facet: 'space', why: 'Stock grids leave 24px between columns.',
    find: F => {
      const s = rows(F).filter(s => s.items.length > 2 && s.gaps.every(g => g > -1) && s.items.every(i => i.r[2] > 100) && s.items.some(i => i.r[3] > 72 || seenText(F).some(b => F.isIn(b.el, i))) && (s.gap > 2.1 && s.gap < 14 || s.gap > 44 || s.gap <= 2.1 && !F.fill(s.el) && s.items.every(i => px(i.get('padding-left')) + px(i.get('padding-right')) < 12))); if (!s.length) return
      const from = range(s.map(x => x.gap), 'px', 0), far = v => v < 14 || v > 44
      return { hold: 'parent', title: `Columns ${from} apart, not 24px`, of: s.map(x => x.el), props: [{ prop: 'column-gap', from, to: '24px' }], targets: s.flatMap(x => [{ el: x.el, css: { 'column-gap': '24px', ...(far(px(x.el.get('row-gap'))) && { 'row-gap': '24px' }) } }, ...(px(x.el.get('column-gap')) < 1 ? boxes(x.items, NO_MARGIN) : [])]) }
    } },
  { id: 'card-pad', facet: 'space', why: 'Stock cards have 24px of padding.',
    find: F => { const e = F.kind('card').filter(e => px(e.get('padding-left')) > 0 && Math.abs(px(e.get('padding-left')) - B.pad) > 7), from = range(e.map(x => px(x.get('padding-left'))), 'px', 0)
      return e.length && { hold: 'parent', title: `Cards padded ${from}, not 24px`, of: e, props: [{ prop: 'padding', from, to: '24px' }], targets: boxes(e, { padding: B.pad + 'px' }) } } },
  { id: 'measure', facet: 'space', why: 'Stock text columns are 672px wide (max-w-2xl).',
    find: F => {
      const wide = b => px(b.el.get('max-width')), b = F.text('body', 'lede').filter(b => b.lines > 1 && wide(b) && !/%/.test(b.el.get('max-width')) && (wide(b) < 540 || wide(b) > 820) && b.el.parent?.r[2] > wide(b) * 1.1 && b.el.r[2] > wide(b) * 0.8); if (!b.length) return
      const from = range(b.map(wide), 'px', 0); return { hold: 'parent', title: `Text held to ${from}, about ${num(b[0].el.r[2] / b[0].size / 0.48, 0)} characters a line`, of: els(b), props: [{ prop: 'max-width', from, to: B.measure + 'px' }], targets: boxes(els(b), { 'max-width': B.measure + 'px' }) }
    } },
]

// ------------------------------------------------------------ composition
const median = a => [...a].sort((p, q) => p - q)[a.length >> 1]
/** The same items as equal cards in equal columns. A last row that is not full is centred, and a tall card gets its picture cropped to match. */
export function evenGrid(F, { el, items }) {
  const n = items.length, columns = n % 3 === 0 ? 3 : n % 4 === 0 ? (el.r[2] / 4 < 280 ? 2 : 4) : n < 3 ? n : 3, rest = n % columns, mid = median(items.map(i => i.r[3])), crops = []
  const crop = i => { const over = i.r[3] - mid; if (over < mid * 0.3) return []; let c = i
    for (;;) { const k = c.kids.filter(F.flow).sort((a, b) => b.r[3] - a.r[3])[0]; if (!k) return []; c = k; if (!F.blocks.some(b => b.repeated && F.isIn(b.el, k))) break }
    if (c.r[3] - over < 90) return []; crops.push(...F.under(c).map(k => k.h))
    const drawn = F.under(c).filter(k => k.media || F.fill(k)).map(k => k.r[1] + k.r[3]), low = c.r[1] + c.r[3], air = c.media || F.fill(c) || !drawn.length ? 0 : Math.max(0, Math.min(32, low - Math.max(...drawn))) // the room it kept to the text below
    return [{ el: c, css: { 'max-height': num(c.r[3] - over - air, 0) + 'px', ...(air && { 'margin-bottom': num(air, 0) + 'px' }), overflow: 'hidden', ...(c.media && { 'object-fit': 'cover' }) } }] }
  return { columns, crops, targets: [{ el, css: { ...EVEN(columns * 2), 'grid-template-rows': 'none', 'grid-auto-rows': 'auto' } }, ...items.flatMap((i, k) => [{ el: i, css: { ...LOOSE, 'grid-column': rest && k === n - rest ? `${columns - rest + 1} / span 2` : 'span 2' } }, ...crop(i)])] }
}
/** One decision covers everything it was made for. Finds that say the same of several containers are joined, so that a pair changes all of them. */
const together = list => list.filter(Boolean).reduce((out, d) => {
  const o = out.find(o => o.title === d.title); if (!o) return [...out, d]
  for (const k of ['of', 'targets', 'about', 'crops']) if (o[k]) o[k] = [...o[k], ...(d[k] || [])]
  if (o.rival && d.rival) o.rival = { ...o.rival, targets: [...o.rival.targets, ...d.rival.targets] }
  return out
}, [])
const EVEN = n => ({ display: 'grid', 'grid-template-columns': `repeat(${n}, minmax(0, 1fr))`, 'grid-template-areas': 'none' })
const LOOSE = { 'grid-column': 'auto', 'grid-row': 'auto', width: 'auto', 'max-width': 'none' }
const composition = [
  { id: 'artwork', facet: 'composition', why: 'An ordinary page gives the picture a box of its own, whole, beside or under the text.',
    find: F => {
      const { w: W, h: H } = F.root, e = F.els.filter(e => F.seen(e) && (e.media || e.artRoot || e.tag === 'svg') && F.area(e) > W * H * 0.16 && backdrop(F, e)), outer = e.filter(x => ![...F.up(x)].some(q => e.includes(q))); if (!outer.length) return
      const hide = { targets: boxes(outer, { visibility: 'hidden' }), places: null }, off = outer.some(x => x.r[0] < -8 || x.r[1] < -8 || x.r[0] + x.r[2] > W + 8 || x.r[1] + x.r[3] > H + 8), title = `Artwork runs behind the text${off ? ' and off the edges' : ''}`
      const words = seenText(F).filter(b => !b.twin), main = words.filter(b => !b.inButton).sort((a, b) => b.n * b.size - a.n * a.size)[0], gone = { ...hide, whole: true, title: title + ', not an empty ground', of: outer, props: [{ prop: 'visibility', from: 'visible', to: 'hidden' }] }; if (!main) return gone
      let x = main.el; while (x.parent && x.parent !== F.top && !outer.some(o => F.isIn(o, x.parent))) x = x.parent // the text and what belongs to it
      const t = union(words.filter(b => F.isIn(b.el, x)).map(b => b.r)), u = union(outer.map(o => o.r)), right = W - Math.max(24, t[0]), side = t[2] < W * 0.5 && t[0] < W * 0.2 && right - t[0] - t[2] > 380
      const wide = side ? Math.min(620, right - t[0] - t[2] - 64) : Math.min(1120, W - 48), k = Math.min(1, wide / u[2], (side ? Math.max(320, t[3] * 1.2) : 440) / u[3]), w = u[2] * k, h = u[3] * k
      const clear = (R, b) => words.every(q => { const r = R(q.el.h); return !r || !hits([r.x, r.y, r.w, r.h], [b.x, b.y, b.w, b.h]) || !hits(q.r, [b.x, b.y, b.w, b.h]) && side }) ? b : null
      const mates = F.els.filter(e => F.seen(e) && !e.art && !e.media && hits(e.r, x.r) && !F.isIn(e, x) && !F.isIn(x, e) && !outer.some(o => F.isIn(e, o))), stay = R => { const r = R(x.h); return mates.every(e => { const q = R(e.h); return !q || hits([q.x, q.y, q.w, q.h], [r.x, r.y, r.w, r.h]) }) } // rules and marks drawn round the text must not be left behind
      const into = R => { const r = R(x.h); return r && stay(R) && clear(R, side ? { x: right - w, y: Math.max(0, t[1] + t[3] / 2 - h / 2), w, h } : { x: (W - w) / 2, y: r.y + r.h + 48, w, h }) }
      return { hold: 'parent', whole: true, title: `${title}, not in a box ${side ? 'beside' : 'below'} it`, of: outer, props: [{ prop: 'position', from: 'behind the text', to: `whole, in a box ${side ? 'beside' : 'below'} the text` }],
        places: [{ els: outer.map(o => ({ h: o.h, scale: px(o.get('scale')) || 1 })), into, css: k => (outer.every(o => o.media) ? { 'border-radius': num(B.radius.media / k) + 'px', 'mask-image': 'none' } : {}) }],
        targets: [...(side ? [] : [{ el: x, css: { 'margin-bottom': num(h + 48 + Math.max(0, 40 - px(F.top.get('padding-bottom'))), 0) + 'px' } }, ...boxes([...F.up(x)], { height: 'auto', 'max-height': 'none' })]), ...boxes(uniq(outer.flatMap(o => [...F.up(o)])).filter(q => q !== F.top && !F.isIn(x, q)), REGULAR)], instead: gone, rival: { ...hide, title: 'no artwork at all' } }
    } },
  { id: 'shape', facet: 'composition', why: 'Generic pages draw no shapes; text stands on a plain ground.',
    find: F => {
      const groups = [], within = (a, b) => a[0] >= b[0] - 1 && a[1] >= b[1] - 1 && a[0] + a[2] <= b[0] + b[2] + 1 && a[1] + a[3] <= b[1] + b[3] + 1; for (const s of shapes(F)) { const g = groups.find(([t]) => t.form === s.form && !t.fill === !s.fill && (!s.fill || delta(t.fill, s.fill) < 0.02)); if (g) g.push(s); else groups.push([s]) }
      return groups.slice(0, 3).map(g => {
        const [{ r: [, y, w, h], form, fill, front, where }] = g, tall = Math.min(F.root.h, y + h) - Math.max(0, y) > F.root.h * 0.9, name = g.length > 1 ? `${g.length} ${form}s` : form[0].toUpperCase() + form.slice(1), put = css => g.map(s => ({ el: s.el, ...(s.pseudo && { pseudo: s.pseudo }), css }))
        return { hold: 'parent', scope: uniq(g.map(s => (within(s.r, s.el.r) ? s.el : F.top))), // a ::before can reach out of its element
          title: `${name} ${fill ? `in ${hex(fill)}` : 'filled with a gradient'}, ${tall ? 'as tall as the section' : `${num(w, 0)}${form === 'disc' ? 'px across' : `x${num(h, 0)}px`}`}, ${front ? 'over' : 'under'} ${where}`, of: uniq(g.map(s => s.el)), about: uniq(g.flatMap(s => s.lines.map(l => l.q.o))),
          props: [{ prop: 'background', from: fill ? hex(fill) : 'gradient', to: 'none' }], targets: put({ visibility: 'hidden' }), rival: /disc|oval/.test(form) && { title: 'the same colour as a straight-edged block', targets: put({ 'border-radius': '0px' }) } }
      })
    } },
  { id: 'steps', facet: 'composition', why: 'Generic lists start every line at the same edge, and every card of a row at the same height.',
    find: F => steps(F).map(({ el, list, down, turn, by, moved, first }) => {
      const words = down && list.every(k => !F.boxed(k) && k.r[3] < 200 && F.runs.some(q => F.isIn(F.els[q.el], k))), one = words ? 'line' : 'item', d = num(by, 0) + 'px', { p, was, base } = moved[0], push = turn && /^(margin|padding|text-indent|left|top)/.test(p) && moved.every(m => m.p === p && m.step && /px$/.test(m.was) && Object.keys(m.css).length === 1)
      return { key: label(el), hold: 'parent', title: turn ? `Every second ${one}${first ? ', from the first on,' : ''} ${down ? `steps in by ${d}` : `sits ${d} lower`}` : `Each ${one} ${down ? `starts ${d} further in` : `sits ${d} lower`} than the one before`, of: moved.map(m => m.el), about: list, props: [{ prop: p, from: push ? range(moved.map(m => px(m.was)), 'px', 0) : was, to: base }], targets: moved.map(({ el, css }) => ({ el, css })),
        rival: push && { title: `twice the step, ${num(by * 2, 0)}px`, targets: moved.map(m => ({ el: m.el, css: { [p]: num(px(m.was) + m.step, 1) + 'px' } })) } }
    }) },
  { id: 'stack', facet: 'composition', why: 'Generic text is one layer in front of everything.',
    find: F => {
      const art = F.els.filter(e => F.seen(e) && (e.media || e.artRoot || e.tag === 'svg') && F.area(e) > 20000), between = t => art.some(m => F.above(m, t.under.o) && F.above(t.over.o, m) && hits(m.r, t.over.r)), t = F.twins.filter(t => t.over.size > 20 || between(t))
      if (t.length) {
        const flat = b => [...boxes([b.el, ...F.under(b.el), ...[...F.up(b.el)].filter(q => q !== F.top && !F.under(q).some(k => art.includes(k)) && (q.get('mix-blend-mode') !== 'normal' || +q.get('opacity') < 1))], { 'mix-blend-mode': 'normal', opacity: 1 }), ...b.runs.map(r => ({ el: r.o, css: paint(F.tone(t.find(x => x.over === b || x.under === b).over.runs.find(q => q.text === r.text) || r)) }))]
        const one = (show, drop) => t.flatMap(x => [...flat(x[show]), ...boxes([x[drop].el, ...F.under(x[drop].el)], { visibility: 'hidden' })])
        return { title: t.some(between) ? 'Text split into a layer under the artwork and one over it' : 'Text set twice, one layer over the other', of: els(t.map(x => x.over)), about: els(t.map(x => x.over)), props: [{ prop: 'layers', from: 'two', to: 'one, in front' }], targets: one('over', 'under'), rival: { title: 'one layer, all of it under the artwork', targets: one('under', 'over') } }
      }
      const low = seenText(F).filter(b => !b.inButton && b.size > 20).flatMap(b => { const m = art.find(m => F.above(m, b.o) && !F.isIn(b.el, m) && hits(m.r, b.r)); return m ? [{ b, m }] : [] })
      return low.length && { title: 'Artwork passes in front of the text', of: els(low.map(l => l.b)), about: els(low.map(l => l.b)), props: [{ prop: 'z-index', from: 'under the artwork', to: 'over it' }], targets: low.map(l => raise(F, l.b.el, l.m)) }
    } },
  { id: 'crop', facet: 'composition', why: 'Ordinary cards show the whole picture, with room around it.',
    find: F => {
      const cut = F.kind('card', 'panel').flatMap(c => {
        const clip = F.under(c).concat(c).find(q => q.r[2] >= c.r[2] - 4 && q.get('overflow-x') !== 'visible'); if (!clip) return []
        const past = e => [c.r[0] - e.r[0], c.r[1] - e.r[1], e.r[0] + e.r[2] - c.r[0] - c.r[2], e.r[1] + e.r[3] - c.r[1] - c.r[3]], words = seenText(F).filter(b => b.repeated || /title|head|body/.test(b.role) && F.isIn(b.el, c) && b.r[0] >= c.r[0] && b.r[0] + b.r[2] <= c.r[0] + c.r[2])
        const outs = F.under(c).filter(e => !e.hidden && F.area(e) > 5000 && Math.max(...past(e)) > 10 && hits(e.r, c.r) && !words.some(b => F.isIn(b.el, e))), cutOff = outs.filter(e => ![...F.up(e)].some(q => outs.includes(q))); if (!cutOff.length) return []
        const p = cutOff[0].parent, row = p !== c && p.kids.length > 1 && cutOff.every(e => e.parent === p) && !words.some(b => F.isIn(b.el, p)), top = row ? p.kids.filter(k => !k.hidden) : cutOff // things in a row shrink together
        const u = union(top.map(sprawl)), x = Math.max(u[0], c.r[0]), y = Math.max(u[1], c.r[1]), v = [x, y, Math.min(u[0] + u[2], c.r[0] + c.r[2]) - x, Math.min(u[1] + u[3], c.r[1] + c.r[3]) - y], seen = v[2] * v[3] / (u[2] * u[3])
        return seen > 0.25 && seen < 0.95 && v[2] * v[3] > F.area(c) * 0.12 ? [{ c, top, v }] : []
      }); if (!cut.length) return
      const room = 20; return { hold: 'parent', title: cut.length > 1 ? `Pictures run out of ${cut.length} cards, cut by the edge` : 'Picture runs out of its card, cut by the edge', of: cut.flatMap(x => x.top), about: cut.map(x => x.c), props: [{ prop: 'overflow', from: 'cut by the card', to: `whole, ${room}px clear of the edge` }], targets: cut.flatMap(x => boxes(x.top, { 'max-width': 'none' })),
        places: cut.map(({ c, top, v }) => ({ els: top.map(e => { const s = sprawl(e); return { h: e.h, scale: px(e.get('scale')) || 1, past: [e.r[0] - s[0], e.r[1] - s[1], s[0] + s[2] - e.r[0] - e.r[2], s[1] + s[3] - e.r[1] - e.r[3]] } }), into: R => { const r = R(c.h); return r && { x: r.x + room, y: r.y + Math.max(room, v[1] - c.r[1]), w: r.w - room * 2, h: Math.max(40, Math.min(v[3], v[1] + v[3] >= c.r[1] + c.r[3] - 2 ? v[3] - room : v[3])) } } })) }
    } },
  { id: 'run-in', facet: 'composition', why: 'Generic pages put the explanation in its own smaller paragraph under the heading.',
    find: F => bySize(F, seenText(F).filter(b => !b.inButton).map(split).filter(s => s && (s.lead.own || s.rest.own) && Math.abs(s.lead.size / s.rest.size - 1) < 0.06)).map(([key, list]) => {
      const big = key === 'big', air = big ? '16px' : '4px', undo = (to, held = B.measure) => { const text = { 'max-width': held + 'px', 'line-height': to > 22 ? 1.25 : 1.5, 'letter-spacing': 'normal', 'font-weight': to > 22 ? list[0].rest.weight : 400, '--mp-br': 'none' }
        return list.flatMap(({ b, lead, rest }) => { const head = { display: 'block', 'margin-bottom': air, ...(!big && { 'font-weight': 600 }) }
          if (rest.own) return [...(lead.own ? [{ el: lead.own, css: head }] : []), ...resize(F, rest.own, rest.size, to, { display: 'block', ...text, ...(!lead.own && { 'margin-top': air }) })]
          return [...resize(F, b.el, rest.size, to, { ...text, 'max-width': 'none' }).filter(t => !F.isIn(t.el, lead.own)), { el: lead.own, css: { 'font-size': lead.size + 'px', 'line-height': num(b.leading), 'letter-spacing': lead.o.get('letter-spacing'), 'font-weight': lead.weight, ...head } }] }) }
      const to = big ? 18 : F.body, half = Math.round(list[0].rest.size * 0.6)
      return { key, hold: 'parent', title: big ? 'Heading and explanation run on as one paragraph at one size' : 'Titles run straight into their text on the same line', of: list.filter(s => !s.b.twin).map(s => s.b.el), props: [{ prop: 'display', from: 'inline', to: `block, explanation at ${to}px` }], targets: undo(to),
        withs: { align: list.map(s => s.rest.own).filter(Boolean).map(el => ({ el, css: { 'margin-left': 'auto', 'margin-right': 'auto' } })) }, rival: big && half >= 24 && { title: `explanation on its own lines at ${half}px`, targets: undo(half, 820) } }
    }) },
  { id: 'align', facet: 'composition', why: 'Generic intros are centred.',
    find: F => {
      const start = b => /^(start|left|-webkit-auto|-webkit-left)$/.test(b.el.get('text-align')) && (b.lines > 1 || Math.abs(b.r[0] + b.r[2] / 2 - F.root.w / 2) > 24)
      const t = new Map(), add = (el, css) => t.set(el, { ...t.get(el), ...css }), alone = e => !e.parent?.kids.some(k => k !== e && F.flow(k) && F.beside(e, k))
      const row = b => { let q = b.el; while (q.parent && q !== F.top && alone(q)) q = q.parent; return q !== F.top && q.r[3] < 72 } // a line in a list, with an icon or a button beside it, is not an intro
      const heads = F.text('headline', 'heading').filter(b => start(b) && !row(b) && !b.repeated && ![...F.up(b.el)].some(q => /card|inset/.test(q.kind || ''))) // a card's own text is not an intro
      const plain = e => (!/card|media|panel|inset/.test(e.kind || '') || e.r[3] < 48) && !F.under(e).some(k => /card|media|panel|inset/.test(k.kind || '')) && F.under(e).length < 40
      const centre = e => { const flex = /flex/.test(e.get('display')), col = /column/.test(e.get('flex-direction')); add(e, { 'text-align': 'center', ...(flex && (col ? { 'align-items': 'center' } : { 'justify-content': 'center' })) })
        for (const k of e.kids) if (!k.art && !k.kind) { if (alone(k) && F.flow(k)) middle(k); centre(k) } }
      const middle = e => { if (e.parent && e.parent.r[2] - e.r[2] > 8 && Math.abs(e.r[0] + e.r[2] / 2 - F.root.w / 2) > 24 && !/^inline/.test(e.get('display'))) add(e, { 'margin-left': 'auto', 'margin-right': 'auto', ...(/grid/.test(e.parent.get('display')) && { 'grid-column': '1 / -1', 'justify-self': 'center' }), ...(/flex/.test(e.parent.get('display')) && { 'align-self': 'center' }) }) }
      for (const b of heads) { let q = b.el // climb to the block that stands on its own, taking the text and buttons beside it along
        for (; q && q !== F.top; q = q.parent) { if (alone(q)) middle(q); for (const k of q.parent.kids) if (k !== q && F.flow(k) && plain(k) && alone(k) && Math.abs(k.r[0] - b.r[0]) < 40) { middle(k); centre(k) } if (!alone(q)) break } centre(b.el) }
      const lids = F.els.filter(e => (e.media || e.artRoot || e.tag === 'svg') && F.seen(e) && F.area(e) > 20000), front = heads.filter(b => !b.twin) // centred, text can slide under artwork that it used to stand clear of
      for (const b of heads.length ? seenText(F) : []) if (!b.twin && !b.pair && [b.el, ...F.up(b.el)].some(q => t.has(q))) { const m = lids.find(m => !F.isIn(b.el, m) && F.above(m, b.o)); if (m) { const r = raise(F, b.el, m); add(r.el, r.css) } }
      return heads.length && { hold: 'parent', title: `${front.length > 1 ? 'Headings start' : 'Heading starts'} at the left edge, not centred`, of: els(front), props: [{ prop: 'text-align', from: 'left', to: 'center' }], targets: [...t].map(([el, css]) => ({ el, css })) }
    } },
  { id: 'columns', facet: 'composition', why: 'Generic splits are even columns.',
    find: F => {
      const all = F.sets.filter(s => /grid|flex/.test(s.el.get('display')) && s.items.length <= 4 && s.el.r[2] > F.root.w * 0.5).map(({ el, items }) => { const first = [...items].sort((a, b) => a.r[0] - b.r[0]); return { el, first, ...(columnsOf(el, items) || { w: first.map(k => k.r[2]), gaps: first.slice(1).map((k, i) => k.r[0] - first[i].r[0] - first[i].r[2]) }) } })
      const line = new Set(rows(F).filter(s => s.items.length === s.first.length).map(s => s.el)), share = s => s.w.map(w => w / s.el.r[2] * 100), high = s => s.first.map(k => k.r[3]), alike = (a, b) => a.w.length === b.w.length && share(a).every((x, i) => Math.abs(x - share(b)[i]) < 2.5)
      const seeds = all.filter(s => line.has(s.el) && share(s).every(x => x > 12) && (Math.min(...high(s)) > 40 || Math.max(...high(s)) > 120) && !s.first.some(k => k.kind === 'button') && (Math.max(...s.w) / Math.min(...s.w) >= 1.2 || Math.max(...s.gaps) >= 90))
      const groups = []; for (const s of [...seeds, ...all]) { const g = groups.find(g => alike(g[0], s)); if (g) { if (!g.some(q => q.el === s.el)) g.push(s) } else if (seeds.includes(s)) groups.push([s]) } // rows cut alike are one decision
      return groups.map(g => {
        const cut = share(g[0]).map(x => num(x, 0)), hole = Math.max(...g[0].gaps), n = cut.length
        return { key: label(g[0].el), hold: 'parent', title: `Columns split ${cut.join(' / ')}${hole > 90 ? `, with ${num(hole, 0)}px left empty` : ''}, not evenly`, of: g.map(s => s.el), props: [{ prop: 'grid-template-columns', from: cut.map(x => x + '%').join(' '), to: `repeat(${n}, 1fr)` }],
          targets: g.flatMap(s => [{ el: s.el, css: { ...EVEN(n), 'column-gap': '24px' } }, ...s.first.map((el, i) => ({ el, css: { ...LOOSE, ...NO_MARGIN, order: i } }))]) }
      })
    } },
  { id: 'varied-grid', facet: 'composition', why: 'Generic grids are equal columns of equal cards, each picture cropped to the same height.',
    find: F => together(F.sets.filter(s => /grid|flex/.test(s.el.get('display')) && s.items.length >= 4 && s.el.r[2] > F.root.w * 0.5 && uniq(s.items.map(i => Math.round(i.r[1] / 8))).length > 1 && s.items.every(i => i.r[2] >= 120 && i.r[3] >= 90)).map(s => {
      const w = s.items.map(i => i.r[2]), h = s.items.map(i => i.r[3]); if (Math.max(...w) / Math.min(...w) < 1.25 && Math.max(...h) / Math.min(...h) < 1.4) return
      const { targets, columns, crops } = evenGrid(F, s), odd = s.items.filter(i => i.r[3] > median(h) * 1.4), wide = s.items.filter(i => i.r[2] > median(w) * 1.25), big = odd.length === 1 && !wide.length ? ', one of them tall' : wide.length === 1 && !odd.length ? ', one of them wide' : ''
      return { key: label(s.el), hold: 'parent', crops, title: `Grid of ${s.items.length} in mixed sizes${big}, ${uniq(w).length > 1 ? `${range(w, 'px', 0)} wide` : `${range(h, 'px', 0)} tall`}`, of: s.items, about: s.items, props: [{ prop: 'grid-template', from: 'mixed spans', to: `${columns} equal columns` }], targets }
    })) },
  { id: 'rules', facet: 'composition', why: 'Generic lists put each item in its own bordered card.',
    find: F => together(F.sets.map(s => {
      const h = s.items.map(i => i.r[3]), row = F.beside(s.items[0], s.items[1]), lined = s.items.filter(i => i.r[2] > 120 && !F.fill(i) && (F.sides(i).length % 4 > 0 || hair(i.before) || hair(i.after)))
      if (lined.length < 2 || lined.length < s.items.length - 1 || s.items.some(i => i.kind === 'button') || Math.min(...h) < 32 || Math.max(...h) > Math.min(640, 3 * Math.min(...h))) return
      return { key: label(s.el), hold: 'parent', title: `${s.items.length} items divided by hairlines, not boxed`, of: s.items, props: [{ prop: 'border', from: 'one side', to: '1px all round, 12px radius, 24px padding, shadow' }],
        rival: { title: 'space alone, no lines', targets: s.items.flatMap(el => [{ el, css: { 'border-color': 'transparent' } }, ...['before', 'after'].filter(k => hair(el[k])).map(pseudo => ({ el, pseudo, css: { display: 'none' } }))]) },
        targets: [...(row ? [{ el: s.el, css: { 'column-gap': '24px' } }] : []), ...s.items.flatMap(el => [{ el, css: { ...stockCard(F, el), 'border-radius': '12px', padding: '24px', ...(!row && { 'margin-bottom': '16px' }) } }, ...['before', 'after'].filter(k => hair(el[k])).map(pseudo => ({ el, pseudo, css: { display: 'none' } }))])] }
    })) },
  { id: 'joined', facet: 'composition', why: 'Generic grids float their cards apart.',
    find: F => together(rows(F).filter(s => s.gap >= -1 && s.gap <= 2.1 && s.items.every(i => i.r[2] > 140 && i.r[3] > 90) && (F.fill(s.el) || F.sides(s.el).length === 4 || s.items.filter(i => F.sides(i).length === 4 || F.fill(i)).length >= s.items.length - 1)).map(s => (
      { key: label(s.el), hold: 'parent', title: `${s.items.length} cells share hairlines in one frame, not separate cards`, of: s.items, props: [{ prop: 'gap', from: num(s.gap, 0) + 'px', to: '24px, each cell boxed with a 12px radius' }], targets: [{ el: s.el, css: { gap: '24px', 'background-color': 'transparent', 'border-color': 'transparent', 'box-shadow': 'none' } }, ...boxes(s.items, i => ({ ...stockCard(F, i, { fill: false }), 'border-radius': '12px', overflow: 'hidden' }))] }))) },
  { id: 'guides', facet: 'composition', why: 'Generic pages do not draw their grid.',
    find: F => {
      const { w: W, h: H } = F.root, t = [], line = (w, h) => thin(w, h) && (w > W * 0.3 || h > 120)
      for (const e of F.els) { if (e.art && !e.artRoot || !F.seen(e)) continue; const s = F.sides(e)
        if (line(e.r[2], e.r[3])) t.push({ el: e, css: { visibility: 'hidden' } })
        else if (s.length % 4 && !e.kind && (e.r[3] > H * 0.4 && s.some(k => /left|right/.test(k)) || e.r[2] > W * 0.6 && s.some(k => /top|bottom/.test(k)))) t.push({ el: e, css: { 'border-color': 'transparent' } })
        for (const k of ['before', 'after']) if (e[k] && line(px(e[k].width), px(e[k].height))) t.push({ el: e, pseudo: k, css: { display: 'none' } }) }
      return t.length && { title: 'Hairlines drawn to show the structure', of: uniq(t.map(x => x.el)), props: [{ prop: 'border', from: 'hairline', to: 'none' }], targets: t }
    } },
  { id: 'bleed', facet: 'composition', why: 'Generic pictures stay inside the text column with rounded corners.',
    find: F => { const e = F.kind('media', 'card').filter(e => F.flow(e) && F.area(e) > F.root.w * F.root.h * 0.1 && e.r[2] >= F.vw * 0.97 && seenText(F).some(b => b.r[0] > 40))
      return e.length && { hold: 'parent', title: 'Picture runs to the edges of the window', of: e, props: [{ prop: 'width', from: 'full bleed', to: `${B.container}px, 12px radius` }], targets: boxes(e, { 'max-width': B.container + 'px', 'margin-left': 'auto', 'margin-right': 'auto', 'border-radius': '12px' }) } } },
  { id: 'overlap', facet: 'composition', why: 'Generic blocks do not overlap or step out of line.',
    find: F => { const out = e => SIDES.filter(k => px(e.get('margin-' + k)) <= -20), e = F.els.filter(e => !e.art && F.flow(e) && e.r[2] > 40 && e.r[3] > 20 && !/^inline/.test(e.get('display')) && !F.blocks.some(b => b.el !== e && F.isIn(e, b.el)) && out(e).length && e.parent?.kids.some(k => k !== e && F.flow(k) && hits(k.r, e.r)))
      return e.length && { hold: 'parent', title: `Blocks overlap by ${range(e.flatMap(x => out(x).map(k => -px(x.get('margin-' + k)))), 'px', 0)}`, of: e, props: [{ prop: 'margin', from: 'negative', to: '0' }], targets: boxes(e, x => Object.fromEntries(out(x).map(k => ['margin-' + k, '0px']))) } } },
  { id: 'baseline', facet: 'composition', why: 'Blocks side by side default to the top.',
    find: F => { const s = rows(F).filter(s => /end|baseline/.test(s.el.get('align-items')) && s.el.r[2] > F.root.w * 0.4 && Math.abs(s.first[0].r[3] - s.first[1].r[3]) > 12)
      return s.length && { hold: 'parent', title: `Columns meet at the ${/baseline/.test(s[0].el.get('align-items')) ? 'baseline' : 'bottom'}, not the top`, of: s.map(x => x.el), props: [{ prop: 'align-items', from: s[0].el.get('align-items'), to: 'start' }], targets: boxes(s.map(x => x.el), { 'align-items': 'start' }) } } },
]

// ---------------------------------------------------------------- surface
const surface = [
  { id: 'radius', facet: 'surface', why: 'Stock radii: 12px on cards and pictures, 8px on fields, full pills on chips.',
    find: F => ['card', 'panel', 'media', 'field', 'chip'].map(k => {
      const to = B.radius[k], e = F.kind(k).filter(e => e.r[2] < F.vw * 0.97 && !shapes(F).some(s => s.e === e) && Math.abs(corner(e) - Math.min(to, e.r[3] / 2)) >= 3 && (k !== 'media' || e.tag !== 'svg' && !e.artRoot && !backdrop(F, e) && !clipped(F, e))); if (!e.length) return
      const from = range(e.map(corner), 'px', 0), fills = x => F.under(x).filter(y => y.r[2] > x.r[2] * 0.96 && y.r[3] > x.r[3] * 0.96 && Math.abs(corner(y) - corner(x)) < 3)
      return { key: k, title: `${NAME[k]} with ${e.every(x => corner(x) === 0) ? 'square' : e.every(x => corner(x) > x.r[3] * 0.45) ? 'fully round' : from} corners, not ${to > 99 ? 'pills' : to + 'px'}`, of: e, props: [{ prop: 'border-radius', from, to: to + 'px' }], targets: boxes(uniq([...e, ...e.flatMap(fills)]), { 'border-radius': to + 'px' }),
        rival: k !== 'chip' && (r => ({ title: `${r < 10 ? 'soft' : 'crisp'} corners, ${r < 10 ? 24 : 2}px`, targets: boxes(uniq([...e, ...e.flatMap(fills)]), { 'border-radius': (r < 10 ? 24 : 2) + 'px' }) }))(corner(e[0])) }
    }) },
  { id: 'button', facet: 'surface', why: 'The stock button is 44px tall with an 8px radius and 24px either side.',
    find: F => {
      const pad = x => px(x.get('padding-left')), e = F.kind('button').filter(e => e.r[2] > e.r[3] * 1.4 && F.runs.some(r => F.isIn(F.els[r.el], e)) && (Math.abs(corner(e) - 8) >= 2.5 || pad(e) > 0 && Math.abs(pad(e) - 24) > 7 || Math.abs(e.r[3] - 44) > 5)); if (!e.length) return
      const round = e.every(x => corner(x) >= x.r[3] / 2 - 1), r = round ? 'fully round' : range(e.map(corner), 'px', 0), tall = range(e.map(x => x.r[3]), 'px', 0)
      const css = x => ({ 'border-radius': '8px', height: '44px', 'min-height': '44px', ...(pad(x) > 0 && { 'padding-left': '24px', 'padding-right': '24px', ...(x.r[2] < (x.parent?.r[2] ?? 0) * 0.9 && { width: 'max-content', 'max-width': 'none' }) }), ...(!/flex|grid/.test(x.get('display')) && { 'padding-top': '0', 'padding-bottom': '0', 'line-height': '44px' }) })
      return { rival: { title: round ? 'crisp corners, 2px' : 'fully round', targets: boxes(e, { 'border-radius': round ? '2px' : '999px' }) }, title: `Buttons ${tall} tall with ${r} corners`, of: e, props: [{ prop: 'border-radius', from: r, to: '8px' }, ...(e.some(x => pad(x) > 0) ? [{ prop: 'padding-inline', from: range(e.map(pad), 'px', 0), to: '24px' }] : []), { prop: 'height', from: tall, to: '44px' }],
        targets: [...boxes(e, css), ...e.flatMap(el => ['before', 'after'].filter(k => el[k] && px(el[k].width) > el.r[2] * 0.9).map(pseudo => ({ el, pseudo, css: { 'border-radius': '8px' } })))] }
    } },
  { id: 'shadow', facet: 'surface', why: 'The stock shadow is one soft, neutral, slightly lifted blur.',
    find: F => ['card', 'panel', 'media', 'button', 'field'].map(k => {
      const e = F.kind(k).filter(e => shadow(e).length && !stockShadow(shadow(e))); if (!e.length) return
      const s = shadow(e[0]), blur = Math.max(...s.map(x => px(x.replace(/rgba?\([^)]*\)/, '').trim().split(/\s+/)[2]))), to = blur > 16 ? B.shadowFloat : B.shadow, tint = s.some(x => spread(x) > 16) ? 'tinted ' : ''
      return { key: k, title: `${NAME[k]} lifted by ${s.length > 1 ? `${s.length} stacked ${tint}shadows` : `a ${tint}shadow`}`, of: e, props: [{ prop: 'box-shadow', from: s.join(', '), to }], targets: boxes(e, { 'box-shadow': to }), rival: { title: 'no shadow, a hairline instead', targets: boxes(e, x => ({ 'box-shadow': `0 0 0 1px ${stock(F, x).rule}` })) } }
    }) },
  { id: 'flat', facet: 'surface', why: 'Generic cards are white boxes with a grey border and a soft shadow.',
    find: F => {
      const e = F.kind('card').filter(e => !shadow(e).length && e.get('background-image') === 'none' && !(e.kids.length > 1 && e.kids.every(k => k.kind === 'card'))); if (!e.length) return
      const line = e.some(x => F.sides(x).length === 4), fill = e.find(x => F.fill(x)), pic = e.some(x => F.under(x).some(k => (k.media || k.artRoot) && F.area(k) > F.area(x) * 0.4))
      return { title: `Cards are flat${fill ? ` fills of ${uniq(e.filter(F.fill).map(x => hex(F.ground(x)))).slice(0, 3).join(', ')}` : ''}${line ? (fill ? ' with an outline' : ' outlines') : ''}, no shadow${line ? '' : ' or border'}`, of: e, props: [{ prop: 'box-shadow', from: 'none', to: B.shadow }, { prop: 'border', from: line ? 'its own' : 'none', to: `1px solid ${B.rule}` }], targets: boxes(e, x => stockCard(F, x, { fill: !pic })), rival: fill && !line && { title: 'no box at all, straight on the page', targets: boxes(e, { 'background-color': 'transparent' }) } }
    } },
  { id: 'line', facet: 'surface', why: 'Stock borders are 1px of grey-200.',
    find: F => {
      const c = x => x.s['border-top-color'], e = F.kind('card', 'panel', 'button', 'field', 'media').filter(x => F.sides(x).length === 4 && (delta(over(c(x), F.behind(x.parent || x)), rgb(stock(F, x).rule)) > 0.03 || px(x.get('border-top-width')) !== 1)); if (!e.length) return
      return { title: `Outlines in ${uniq(e.map(x => hex(c(x)))).slice(0, 2).join(', ')}, ${range(e.map(x => px(x.get('border-top-width'))), 'px')} wide`, of: e, props: [{ prop: 'border', from: uniq(e.map(x => `${x.get('border-top-width')} ${hex(c(x))}`)).slice(0, 3).join(', '), to: `1px ${stock(F, e[0]).rule}` }], targets: boxes(e, x => ({ 'border-width': '1px', 'border-color': stock(F, x).rule })) }
    } },
  { id: 'mask', facet: 'surface', why: 'Edges are simply cut.',
    find: F => { const e = F.els.filter(e => F.seen(e) && F.area(e) > 4000 && /gradient/.test(e.get('mask-image'))); return e.length && { title: 'Edges faded out with a mask', of: e, props: [{ prop: 'mask-image', from: 'gradient', to: 'none' }], targets: boxes(e, { 'mask-image': 'none', '-webkit-mask-image': 'none' }) } } },
  { id: 'glass', facet: 'surface', why: 'Panels are opaque.',
    find: F => { const e = F.els.filter(e => F.seen(e) && !e.art && e.get('backdrop-filter') !== 'none' && F.area(e) > 600 && (e.s['background-color']?.[3] ?? 0) < 0.95)
      return e.length && { title: 'Panels blur what is behind them', of: e, props: [{ prop: 'backdrop-filter', from: e[0].get('backdrop-filter'), to: 'none, solid fill' }], targets: boxes(e, x => ({ 'backdrop-filter': 'none', 'background-color': stock(F, x).card })) } } },
]

// ----------------------------------------------------------------- detail
const detail = [
  { id: 'wrap', facet: 'detail', why: 'Lines break wherever they run out of room.',
    find: F => { const b = F.blocks.filter(b => !b.art && b.lines > 1 && /balance|pretty/.test(b.o.get('text-wrap-style'))), from = b[0]?.o.get('text-wrap-style')
      return b.length && { title: `Line breaks ${from === 'balance' ? 'balanced' : 'tidied'} (text-wrap: ${from})`, of: els(b), props: [{ prop: 'text-wrap', from, to: 'wrap' }], targets: inside(F, b, { 'text-wrap-style': 'auto' }) } } },
  { id: 'numerals', facet: 'detail', why: 'Figures are left proportional.',
    find: F => { const o = owners(F).filter(e => /tabular|slashed|oldstyle/.test(e.get('font-variant-numeric')) || /tnum|zero|onum/.test(e.get('font-feature-settings'))).filter(e => F.runs.some(r => F.els[r.el] === e && /\d/.test(r.text))), from = o[0]?.get('font-variant-numeric')
      return o.length && { title: `Numbers set ${from === 'normal' ? 'tabular' : from}`, of: o, props: [{ prop: 'font-variant-numeric', from, to: 'normal' }], targets: boxes(o, { 'font-variant-numeric': 'normal', 'font-feature-settings': 'normal' }) } } },
  { id: 'alternates', facet: 'detail', why: 'Stylistic sets are left off.',
    find: F => { const o = owners(F).filter(e => /ss\d\d|cv\d\d|salt/.test(e.get('font-feature-settings'))), from = uniq(o.map(e => e.get('font-feature-settings'))).slice(0, 2).join(' / ').replace(/"/g, '')
      return o.length && { title: `Alternate letterforms: ${from}`, of: o, props: [{ prop: 'font-feature-settings', from, to: 'normal' }], targets: boxes(o, { 'font-feature-settings': 'normal' }) } } },
  { id: 'hang', facet: 'detail', why: 'Quote marks push the first line in.',
    find: F => { const n = e => px(e.get('text-indent')), e = F.els.filter(e => !e.art && F.seen(e) && (n(e) < -1 && n(e) > -80 || e.get('hanging-punctuation') !== 'none') && F.runs.some(r => F.isIn(F.els[r.el], e)))
      return e.length && { title: 'Opening quote mark hangs outside the text edge', of: e, props: [{ prop: 'text-indent', from: e[0].get('text-indent'), to: '0' }], targets: boxes(e, x => ({ 'text-indent': '0px', 'hanging-punctuation': 'none', ...(Math.abs(px(x.get('padding-left')) + n(x)) < 2 && { 'padding-left': '0px' }) })) } } },
  { id: 'underline', facet: 'detail', why: 'Underlines sit where the font puts them, in the text colour.',
    find: F => { const tint = e => { const c = e.s['text-decoration-color']; return c && e.s.color && delta(over(c, F.ground(e)), over(e.s.color, F.ground(e))) > 0.1 }, o = uniq(owners(F).flatMap(e => [e, e.parent].filter(Boolean))).filter(e => /underline/.test(e.get('text-decoration-line')) && (e.get('text-underline-offset') !== 'auto' || e.get('text-decoration-thickness') !== 'auto' || e.get('text-decoration-style') !== 'solid' || tint(e)))
      return o.length && { title: `Underlines ${o[0].get('text-underline-offset') !== 'auto' ? `dropped ${o[0].get('text-underline-offset')}` : 'restyled'}`, of: o, props: [{ prop: 'text-underline-offset', from: o[0].get('text-underline-offset'), to: 'auto' }], targets: boxes(o, { 'text-underline-offset': 'auto', 'text-decoration-thickness': 'auto', 'text-decoration-style': 'solid', 'text-decoration-color': 'currentcolor' }) } } },
  { id: 'icon-stroke', facet: 'detail', why: 'Stock icon sets draw 2px strokes on a 24px box.',
    find: F => { const e = F.kind('icon').filter(e => e.icon?.stroke && e.icon.vb > 0 && e.icon.vb <= 48 && Math.abs(e.icon.width * 24 / e.icon.vb - 2) > 0.35)
      return e.length && { title: `Icons drawn with ${range(e.map(x => x.icon.width * x.r[2] / x.icon.vb), 'px', 1)} strokes`, of: e, props: [{ prop: 'stroke-width', from: range(e.map(x => x.icon.width)), to: '2 on a 24px box' }], targets: boxes(e, x => ({ '--mp-stroke': num(2 * x.icon.vb / 24) })) } } },
  { id: 'text-shadow', facet: 'detail', why: 'Text has no shadow.',
    find: F => { const o = owners(F).filter(e => e.get('text-shadow') !== 'none'); return o.length && { title: 'Text carries a shadow', of: o, props: [{ prop: 'text-shadow', from: o[0].get('text-shadow'), to: 'none' }], targets: boxes(o, { 'text-shadow': 'none' }) } } },
]

export const RULES = [...type, ...colour, ...space, ...composition, ...surface, ...detail]
