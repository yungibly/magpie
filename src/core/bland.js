// The generic page. Every rule answers one question: if nobody had made this decision, what would a
// template or a default AI-made page do instead? That is the comparison, not the browser default.
//
// The alternative must be competent. A counterfactual that looks broken rigs the test, so sizes come from
// a stock scale, radii are the usual 8 to 12px, and the engine throws out any version that breaks the layout.
//
// rule      {id, facet, why, find(F) -> decision | [decision]}
// decision  {key?, title, of:[elements], props:[{prop, from, to}], targets:[{el, pseudo?, css}], hold?, whole?}
//           `title` says what the site does. hold: 'parent' marks decisions about where things sit,
//           'gaps' and 'none' those about empty space alone; see diff() in ablate.js. `whole` shows the entire section in the pair.
import { px, light, chroma, delta, hex, over, label } from './decisions.js'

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
  const first = items.filter(i => i === items[0] || F.beside(items[0], i)).sort((a, b) => a.r[0] - b.r[0]), gaps = first.slice(1).map((k, i) => k.r[0] - first[i].r[0] - first[i].r[2])
  return first.length > 1 ? { el, items, first, gaps, gap: Math.min(...gaps) } : null
}).filter(Boolean)
/** Does the site ship a bold for this family? Without one the browser fakes it, which would rig the comparison. */
const hasBold = (F, fam) => !F.fonts[fam] || F.fonts[fam].some(w => { const [a, b = a] = String(w).replace('normal', '400').replace('bold', '700').split(' ').map(Number); return b >= 600 })
const NEUTRAL = /^(inter|inter ?var|inter variable|system-ui|-apple-system|blinkmacsystemfont|arial|helvetica|helvetica neue|roboto|segoe ui|sans-serif|ui-sans-serif|open sans|lato)$/i
const family = f => f.replace(/^_+|_[0-9a-f]{5,}$/g, '')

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
      return { key: role, title: `${NAME[role]} at weight ${from}, not ${to}${faked ? ' (shown in Inter, as this face has no bold)' : ''}`, of: els(b), props: [{ prop: 'font-weight', from, to: String(to) }], targets: inside(F, b, { 'font-weight': to, ...(faked && { 'font-family': B.sans }) }) }
    }) },
  { id: 'weight-text', facet: 'type', why: 'Default text weight is 400.',
    find: F => { const b = F.text('body', 'lede', 'line', 'caption').filter(b => Math.abs(b.weight - 400) >= 50 && b.weight < 550), from = range(b.map(x => x.weight), '', 0)
      return b.length && { title: `Running text at weight ${from}, not 400`, of: els(b), props: [{ prop: 'font-weight', from, to: '400' }], targets: inside(F, b, { 'font-weight': 400 }) } } },
  { id: 'tracking', facet: 'type', why: 'Generic pages leave letter spacing at 0 whatever the size.',
    find: F => ['headline', 'heading', 'title', 'figure', 'body'].map(role => {
      const b = F.text(...(role === 'body' ? ['body', 'lede', 'line', 'caption'] : [role])).filter(b => !b.caps && Math.abs(b.em) >= (role === 'body' ? 0.005 : 0.008)); if (!b.length) return
      const from = range(b.map(x => x.em), 'em', 3)
      return { key: role, title: `${NAME[role]} tracked ${from}`, of: els(b), props: [{ prop: 'letter-spacing', from, to: '0' }], targets: inside(F, b, { 'letter-spacing': 'normal' }) }
    }) },
  { id: 'leading', facet: 'type', why: 'Stock leading is about 1.2 for headings and 1.5 for text.',
    find: F => ['headline', 'heading', 'title', 'body'].map(role => {
      const to = B.leading[role], b = F.text(...(role === 'body' ? ['body', 'lede', 'caption'] : [role])).filter(b => b.lines > 1 && Math.abs(b.leading - to) >= 0.095); if (!b.length) return
      const from = range(b.map(x => x.leading))
      return { key: role, title: `${NAME[role]} set ${b[0].leading < to ? 'tight' : 'open'}, line height ${from}`, of: els(b), props: [{ prop: 'line-height', from, to: String(to) }], targets: inside(F, b, { 'line-height': to }) }
    }) },
  { id: 'size', facet: 'type', why: 'Sizes on generic pages come from a stock scale: 48 or 36px headings, 20px card titles, 16px text.',
    find: F => ['headline', 'heading', 'lede', 'title', 'figure', 'body'].map(role => {
      const all = F.text(...(role === 'body' ? ['body', 'line'] : [role])); if (!all.length) return
      const to = role === 'headline' && F.hero ? B.size.hero : role === 'heading' ? (all[0].size > 26 ? 30 : 24) : B.size[role], b = all.filter(x => Math.abs(x.size / to - 1) > 0.15); if (!b.length) return
      const from = range(b.map(x => x.size), 'px', 0), ratio = role === 'body' ? '' : ` (${range(b.map(x => x.size / F.body), 'x', 1)} body)`
      return { key: role, title: `${NAME[role]} at ${from}${ratio}, not ${to}px`, of: els(b), props: [{ prop: 'font-size', from, to: to + 'px' }], targets: b.flatMap(x => resize(F, x.el, x.size, to, { 'line-height': num(x.leading) })) }
    }) },
  { id: 'family', facet: 'type', why: 'The default face is Inter or the system sans, for everything.',
    find: F => { const by = new Map(); for (const b of seenText(F)) if (!NEUTRAL.test(family(b.family))) by.set(b.family, [...(by.get(b.family) || []), b])
      return [...by].filter(([, b]) => b.reduce((a, x) => a + x.n * x.size, 0) > 200).map(([fam, b]) => { const only = b.every(x => /head|title|figure/.test(x.role)) && F.text('body', 'lede', 'line').length ? ' for headings only' : ''
        return { key: fam, title: `Typeface ${family(fam)}${only}, not ${F.inter === false ? 'the system sans' : 'Inter'}`, of: els(b), props: [{ prop: 'font-family', from: family(fam), to: F.inter === false ? 'system sans' : 'Inter' }], targets: inside(F, b, { 'font-family': B.sans }) } }) } },
  { id: 'caps', facet: 'type', why: 'Generic labels are sentence case at normal spacing.',
    find: F => { const b = seenText(F).filter(b => b.o.get('text-transform') === 'uppercase'), from = range(b.map(x => x.em), 'em', 3)
      return b.length && { title: `Labels in capitals tracked ${from}`, of: els(b), props: [{ prop: 'text-transform', from: 'uppercase', to: 'none' }, { prop: 'letter-spacing', from, to: '0' }], targets: inside(F, b, { 'text-transform': 'none', 'letter-spacing': 'normal' }) } } },
  { id: 'italic', facet: 'type', why: 'Generic pages rarely mix in an italic.',
    find: F => { const o = owners(F).filter(e => e.get('font-style') !== 'normal'); return o.length && { title: 'Italic for contrast', of: o, props: [{ prop: 'font-style', from: 'italic', to: 'normal' }], targets: boxes(o, { 'font-style': 'normal' }) } } },
  { id: 'two-tone', facet: 'type', why: 'Generic headings are one colour from end to end.',
    find: F => bySize(F, seenText(F).filter(b => !b.inButton).map(split).filter(s => s && delta(s.lead.ink, s.rest.ink) > 0.08)).map(([key, list]) => { const tones = `${F.tone(list[0].lead)} then ${F.tone(list[0].rest)}`
      return { key, title: `${key === 'big' ? 'Heading' : 'Text'} in two tones: ${tones}`, of: list.map(s => s.b.el), props: [{ prop: 'color', from: tones, to: 'one colour' }], targets: list.flatMap(s => inside(F, [s.b], { ...paint(hex(s.lead.ink)), opacity: 1, 'mix-blend-mode': 'normal' })) } }) },
]

// ----------------------------------------------------------------- colour
const colour = [
  { id: 'ground', facet: 'colour', why: 'Generic sections sit on white, or on a flat grey-900 when dark.',
    find: F => {
      const main = seenText(F).filter(b => !b.inButton).sort((a, b) => b.n * b.size - a.n * a.size)[0], W = F.root.w * F.root.h
      const painted = e => /gradient|url/.test(e?.get ? e.get('background-image') : e?.['background-image'] || '')
      const wide = F.els.filter(e => !e.art && F.seen(e) && e.r[2] > F.root.w * 0.9 && F.area(e) > W * 0.45), layers = wide.filter(painted)
      const pseudo = wide.flatMap(el => ['before', 'after'].filter(k => painted(el[k]) && px(el[k].width) * px(el[k].height) > W * 0.3).map(pseudo => ({ el, pseudo })))
      const c = F.ground(wide.findLast(e => e.s['background-color']?.[3] > 0.5) || F.top), rich = layers.length || pseudo.length, dark = rich ? F.dark(main || F.top) : light(c) < 0.5, to = dark ? B.dark : light(c) > 0.86 ? B.white : B.offWhite
      if (!rich && B.grounds.some(g => delta(c, rgb(g)) < 0.012)) return
      const same = F.els.filter(e => e !== F.top && !layers.includes(e) && !/button|chip/.test(e.kind || '') && e.s['background-color']?.[3] > 0.9 && delta(e.s['background-color'], c) < 0.012) // inner boxes painted the same as the ground go with it
      return { whole: true, title: rich ? `Ground painted with a ${/gradient/.test(layers[0]?.get('background-image') || 'gradient') ? 'gradient' : 'picture'}, not flat ${to}` : `Ground ${hex(c)}, not ${to}`, of: [F.top], props: [{ prop: 'background', from: rich ? 'gradient or picture' : hex(c), to }],
        targets: [{ el: F.top, css: { 'background-color': to, 'background-image': 'none' } }, ...boxes(same, { 'background-color': to }), ...boxes(layers.filter(e => e !== F.top), { 'background-color': 'transparent', 'background-image': 'none' }), ...pseudo.map(p => ({ ...p, css: { 'background-image': 'none', 'background-color': 'transparent' } }))] }
    } },
  { id: 'ink', facet: 'colour', why: 'Stock greys: grey-900 for headings, grey-500 for the rest.',
    find: F => {
      const hit = seenText(F).filter(b => !b.inButton && b.ink[3] > 0.1 && chroma(b.ink) < 0.1).map(b => { const full = over(b.ink, F.behind(b)), to = F.dark(b) ? (light(full) > 0.86 ? B.inkOnDark : B.mutedOnDark) : light(full) < 0.42 ? B.ink : B.muted; return { b, to, d: delta(full, rgb(to)) } }).filter(h => h.d > 0.03); if (!hit.length) return
      const tones = uniq(hit.map(h => hex(h.b.ink)))
      return { title: `Text in ${tones.length > 3 ? `${tones.length} chosen tones` : tones.join(', ')}, not stock greys`, of: hit.map(h => h.b.el), props: [{ prop: 'color', from: tones.slice(0, 5).join(', '), to: uniq(hit.map(h => h.to)).join(', ') }], targets: hit.flatMap(h => boxes(h.b.runs.map(r => r.o).filter(o => delta(o.s.color || h.b.ink, h.b.ink) < 0.02), paint(h.to))) }
    } },
  { id: 'spotlight', facet: 'colour', why: 'Repeated items all get the same emphasis.',
    find: F => {
      const text = F.text('figure', 'title', 'line', 'body', 'label', 'caption'), out = []
      for (const lit of text) { const like = text.filter(b => b.role === lit.role && b.size === lit.size && Math.abs(b.n - lit.n) < 60), dim = like.filter(b => delta(b.ink, lit.ink) > 0.12)
        if (like.length >= 3 && dim.length === like.length - 1 && dim.every(b => delta(b.ink, dim[0].ink) < 0.03) && dim.every(b => chroma(b.ink) < 0.12)) out.push({ lit, dim }) }
      return out.length && { title: `One of ${out[0].dim.length + 1} lit in ${hex(out[0].lit.ink)}, the rest held back in ${hex(out[0].dim[0].ink)}`, of: out.flatMap(o => els(o.dim)), props: [{ prop: 'color', from: hex(out[0].dim[0].ink), to: hex(out[0].lit.ink) }], targets: out.flatMap(o => inside(F, o.dim, paint(hex(o.lit.ink)))) }
    } },
  { id: 'accent-hue', facet: 'colour', why: 'The default accent is a stock blue.',
    find: F => { const a = accent(F); if (!a || delta(a.c, rgb(B.accent)) < 0.09) return
      const to = light(a.c) > 0.75 && a.uses.some(u => u.props.includes('background-color')) ? B.accentLight : B.accent // a light fill usually has dark text on it, which must stay readable
      return { title: `Accent ${hex(a.c)}, not stock blue`, of: a.uses.map(u => u.el), props: [{ prop: a.uses[0].props[0], from: hex(a.c), to }], targets: a.uses.map(u => ({ el: u.el, css: Object.fromEntries(u.props.map(p => [p, to])) })) } } },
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
    find: F => { const e = F.els.filter(e => F.seen(e) && (!e.art || e.artRoot) && e.get('mix-blend-mode') !== 'normal'), from = uniq(e.map(x => x.get('mix-blend-mode'))).slice(0, 3).join(', ')
      return e.length && { title: `Layers mixed with blend mode ${from}`, of: e, props: [{ prop: 'mix-blend-mode', from, to: 'normal' }], targets: boxes(e, { 'mix-blend-mode': 'normal' }) } } },
]

// ------------------------------------------------------------------ space
const space = [
  { id: 'section', facet: 'space', why: 'Generic sections get 80px above and below, every time.',
    find: F => {
      const spine = [F.top, ...F.under(F.top).filter(e => !e.art && F.flow(e) && e.r[2] > F.root.w * 0.6 && e.r[3] > F.root.h * 0.8)]
      const ends = ['top', 'bottom'].map(k => { const have = spine.map(el => ({ el, v: px(el.get('padding-' + k)) })).filter(x => x.v > 0).sort((a, b) => b.v - a.v), sum = have.reduce((a, x) => a + x.v, 0); return sum > 104 || sum > 0 && sum < 56 && F.top.s['background-color']?.[3] > 0.5 ? { k, sum, el: have[0].el, to: Math.max(0, B.section - sum + have[0].v) } : null }).filter(Boolean)
      return ends.length && { hold: 'none', title: `${ends.map(x => `${num(x.sum, 0)}px ${x.k === 'top' ? 'above' : 'below'}`).join(' and ')} the content, not 80px`, of: uniq(ends.map(x => x.el)), props: ends.map(x => ({ prop: 'padding-' + x.k, from: num(x.sum, 0) + 'px', to: '80px' })), targets: ends.map(x => ({ el: x.el, css: { [`padding-${x.k}`]: x.to + 'px' } })) }
    } },
  { id: 'rhythm', facet: 'space', why: 'Generic stacks put the same 24px between everything, so nothing groups.',
    find: F => {
      const st = stacks(F), gaps = st.flatMap(s => s.gaps).filter(g => g > 1), lo = Math.min(...gaps), hi = Math.max(...gaps); if (gaps.length < 2 || hi / lo < 1.7) return
      return { hold: 'gaps', whole: true, title: `Vertical gaps from ${num(lo, 0)} to ${num(hi, 0)}px, tight inside groups and wide between`, of: st.map(s => s.el), props: [{ prop: 'gap', from: range(gaps, 'px', 0), to: B.gap + 'px' }],
        targets: st.flatMap(s => [{ el: s.el, css: { 'row-gap': '0px', ...(/space/.test(s.el.get('justify-content')) && { 'justify-content': 'flex-start' }) } }, ...s.items.map((el, i) => ({ el, css: { 'margin-top': (i ? B.gap : 0) + 'px', 'margin-bottom': '0px' } }))]) }
    } },
  { id: 'gutter', facet: 'space', why: 'Stock grids leave 24px between columns.',
    find: F => {
      const s = rows(F).filter(s => s.items.length > 2 && s.items.every(i => i.r[2] > 100) && s.items.some(i => i.r[3] > 72 || seenText(F).some(b => F.isIn(b.el, i))) && (s.gap > 2.1 && s.gap < 14 || s.gap > 44 || s.gap <= 2.1 && !F.fill(s.el) && s.items.every(i => px(i.get('padding-left')) + px(i.get('padding-right')) < 12))); if (!s.length) return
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
const EVEN = n => ({ display: 'grid', 'grid-template-columns': `repeat(${n}, minmax(0, 1fr))`, 'grid-template-areas': 'none' })
const LOOSE = { 'grid-column': 'auto', 'grid-row': 'auto', width: 'auto', 'max-width': 'none' }
const composition = [
  { id: 'artwork', facet: 'composition', why: 'A generic section has nothing behind its text.',
    find: F => { const e = F.els.filter(e => F.seen(e) && (e.media || e.artRoot || e.tag === 'svg') && F.area(e) > F.root.w * F.root.h * 0.16 && backdrop(F, e)), outer = e.filter(x => ![...F.up(x)].some(q => e.includes(q)))
      return outer.length && { whole: true, title: 'Artwork runs behind the text', of: outer, props: [{ prop: 'visibility', from: 'visible', to: 'hidden' }], targets: boxes(outer, { visibility: 'hidden' }) } } },
  { id: 'run-in', facet: 'composition', why: 'Generic pages put the explanation in its own smaller paragraph under the heading.',
    find: F => bySize(F, seenText(F).filter(b => !b.inButton).map(split).filter(s => s && (s.lead.own || s.rest.own) && Math.abs(s.lead.size / s.rest.size - 1) < 0.06)).map(([key, list]) => {
      const big = key === 'big', to = big ? 18 : F.body, air = big ? '16px' : '4px', text = { 'line-height': 1.5, 'letter-spacing': 'normal', 'font-weight': 400, '--mp-br': 'none' }
      return { key, hold: 'parent', title: big ? 'Heading and explanation run on as one paragraph at one size' : 'Titles run straight into their text on the same line', of: list.map(s => s.b.el), props: [{ prop: 'display', from: 'inline', to: `block, explanation at ${to}px` }],
        targets: list.flatMap(({ b, lead, rest }) => { const head = { display: 'block', 'margin-bottom': air, ...(!big && { 'font-weight': 600 }) }
          if (rest.own) return [...(lead.own ? [{ el: lead.own, css: head }] : []), ...resize(F, rest.own, rest.size, to, { display: 'block', ...text, ...(!lead.own && { 'margin-top': air }) })]
          return [...resize(F, b.el, rest.size, to, text).filter(t => !F.isIn(t.el, lead.own)), { el: lead.own, css: { 'font-size': lead.size + 'px', 'line-height': num(b.leading), 'letter-spacing': lead.o.get('letter-spacing'), 'font-weight': lead.weight, ...head } }] }) }
    }) },
  { id: 'align', facet: 'composition', why: 'Generic intros are centred.',
    find: F => {
      const start = b => /^(start|left|-webkit-auto|-webkit-left)$/.test(b.el.get('text-align')) && (b.lines > 1 || Math.abs(b.r[0] + b.r[2] / 2 - F.root.w / 2) > 24)
      const t = new Map(), add = (el, css) => t.set(el, { ...t.get(el), ...css }), alone = e => !e.parent?.kids.some(k => k !== e && F.flow(k) && F.beside(e, k))
      const row = b => { let q = b.el; while (q.parent && q !== F.top && alone(q)) q = q.parent; return q !== F.top && q.r[3] < 72 } // a line in a list, with an icon or a button beside it, is not an intro
      const heads = F.text('headline', 'heading').filter(b => start(b) && !row(b))
      const plain = e => (!/card|media|panel/.test(e.kind || '') || e.r[3] < 48) && !F.under(e).some(k => /card|media|panel/.test(k.kind || '')) && F.under(e).length < 40
      const centre = e => { const flex = /flex/.test(e.get('display')), col = /column/.test(e.get('flex-direction')); add(e, { 'text-align': 'center', ...(flex && (col ? { 'align-items': 'center' } : { 'justify-content': 'center' })) })
        for (const k of e.kids) if (!k.art && !k.kind) { if (alone(k) && F.flow(k)) middle(k); centre(k) } }
      const middle = e => { if (e.parent && e.parent.r[2] - e.r[2] > 8 && Math.abs(e.r[0] + e.r[2] / 2 - F.root.w / 2) > 24 && !/^inline/.test(e.get('display'))) add(e, { 'margin-left': 'auto', 'margin-right': 'auto', ...(/grid/.test(e.parent.get('display')) && { 'grid-column': '1 / -1', 'justify-self': 'center' }), ...(/flex/.test(e.parent.get('display')) && { 'align-self': 'center' }) }) }
      for (const b of heads) { let q = b.el // climb to the block that stands on its own, taking the text and buttons beside it along
        for (; q && q !== F.top; q = q.parent) { if (alone(q)) middle(q); for (const k of q.parent.kids) if (k !== q && F.flow(k) && plain(k) && alone(k) && Math.abs(k.r[0] - b.r[0]) < 40) { middle(k); centre(k) } if (!alone(q)) break } centre(b.el) }
      return heads.length && { hold: 'parent', title: `${heads.length > 1 ? 'Headings start' : 'Heading starts'} at the left edge, not centred`, of: els(heads), props: [{ prop: 'text-align', from: 'left', to: 'center' }], targets: [...t].map(([el, css]) => ({ el, css })) }
    } },
  { id: 'columns', facet: 'composition', why: 'Generic splits are even columns.',
    find: F => rows(F).filter(s => s.items.length === s.first.length && s.first.length <= 4 && s.el.r[2] > F.root.w * 0.5 && s.first.every(k => k.r[2] > s.el.r[2] * 0.12 && k.r[3] > 40 && k.kind !== 'button')).map(s => {
      const w = s.first.map(k => k.r[2]), share = w.map(x => num(x / s.el.r[2] * 100, 0)), hole = Math.max(...s.gaps), n = w.length; if (Math.max(...w) / Math.min(...w) < 1.2 && hole < 90) return
      return { key: label(s.el), hold: 'parent', title: `Columns split ${share.join(' / ')}${hole > 90 ? `, with ${num(hole, 0)}px left empty` : ''}, not evenly`, of: [s.el], props: [{ prop: 'grid-template-columns', from: share.map(x => x + '%').join(' '), to: `repeat(${n}, 1fr)` }], targets: [{ el: s.el, css: { ...EVEN(n), 'column-gap': '24px' } }, ...s.first.map((el, i) => ({ el, css: { ...LOOSE, ...NO_MARGIN, order: i } }))] }
    }) },
  { id: 'varied-grid', facet: 'composition', why: 'Generic grids are three equal columns.',
    find: F => F.sets.filter(s => /grid|flex/.test(s.el.get('display')) && s.items.length >= 4 && s.el.r[2] > F.root.w * 0.5 && uniq(s.items.map(i => Math.round(i.r[1] / 8))).length > 1 && s.items.every(i => i.r[2] >= 120 && i.r[3] >= 90)).map(s => {
      const w = s.items.map(i => i.r[2]), h = s.items.map(i => i.r[3]); if (Math.max(...w) / Math.min(...w) < 1.25 && Math.max(...h) / Math.min(...h) < 1.4) return
      return { key: label(s.el), hold: 'parent', title: `Grid of ${s.items.length} in mixed sizes, ${uniq(w).length > 1 ? `${range(w, 'px', 0)} wide` : `${range(h, 'px', 0)} tall`}`, of: s.items, props: [{ prop: 'grid-template', from: 'mixed spans', to: 'repeat(3, 1fr)' }], targets: [{ el: s.el, css: { ...EVEN(3), 'grid-template-rows': 'none', 'grid-auto-rows': 'auto' } }, ...boxes(s.items, LOOSE)] }
    }) },
  { id: 'rules', facet: 'composition', why: 'Generic lists put each item in its own bordered card.',
    find: F => F.sets.map(s => {
      const h = s.items.map(i => i.r[3]), row = F.beside(s.items[0], s.items[1]), lined = s.items.filter(i => i.r[2] > 120 && !F.fill(i) && (F.sides(i).length % 4 > 0 || hair(i.before) || hair(i.after)))
      if (lined.length < 2 || lined.length < s.items.length - 1 || s.items.some(i => i.kind === 'button') || Math.min(...h) < 32 || Math.max(...h) > Math.min(640, 3 * Math.min(...h))) return
      return { key: label(s.el), hold: 'parent', title: `${s.items.length} items divided by hairlines, not boxed`, of: s.items, props: [{ prop: 'border', from: 'one side', to: '1px all round, 12px radius, 24px padding, shadow' }],
        targets: [...(row ? [{ el: s.el, css: { 'column-gap': '24px' } }] : []), ...s.items.flatMap(el => [{ el, css: { ...stockCard(F, el), 'border-radius': '12px', padding: '24px', ...(!row && { 'margin-bottom': '16px' }) } }, ...['before', 'after'].filter(k => hair(el[k])).map(pseudo => ({ el, pseudo, css: { display: 'none' } }))])] }
    }) },
  { id: 'joined', facet: 'composition', why: 'Generic grids float their cards apart.',
    find: F => rows(F).filter(s => s.gap >= -1 && s.gap <= 2.1 && s.items.every(i => i.r[2] > 140 && i.r[3] > 90) && (F.fill(s.el) || F.sides(s.el).length === 4 || s.items.filter(i => F.sides(i).length === 4 || F.fill(i)).length >= s.items.length - 1)).map(s => (
      { key: label(s.el), hold: 'parent', title: `${s.items.length} cells share hairlines in one frame, not separate cards`, of: s.items, props: [{ prop: 'gap', from: num(s.gap, 0) + 'px', to: '24px, each cell boxed with a 12px radius' }], targets: [{ el: s.el, css: { gap: '24px', 'background-color': 'transparent', 'border-color': 'transparent', 'box-shadow': 'none' } }, ...boxes(s.items, i => ({ ...stockCard(F, i, { fill: false }), 'border-radius': '12px', overflow: 'hidden' }))] })) },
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
    find: F => { const out = e => SIDES.filter(k => px(e.get('margin-' + k)) <= -20), e = F.els.filter(e => !e.art && F.flow(e) && e.r[2] > 40 && e.r[3] > 20 && out(e).length && e.parent?.kids.some(k => k !== e && F.flow(k) && hits(k.r, e.r)))
      return e.length && { hold: 'parent', title: `Blocks overlap by ${range(e.flatMap(x => out(x).map(k => -px(x.get('margin-' + k)))), 'px', 0)}`, of: e, props: [{ prop: 'margin', from: 'negative', to: '0' }], targets: boxes(e, x => Object.fromEntries(out(x).map(k => ['margin-' + k, '0px']))) } } },
  { id: 'baseline', facet: 'composition', why: 'Blocks side by side default to the top.',
    find: F => { const s = rows(F).filter(s => /end|baseline/.test(s.el.get('align-items')) && s.el.r[2] > F.root.w * 0.4 && Math.abs(s.first[0].r[3] - s.first[1].r[3]) > 12)
      return s.length && { hold: 'parent', title: `Columns meet at the ${/baseline/.test(s[0].el.get('align-items')) ? 'baseline' : 'bottom'}, not the top`, of: s.map(x => x.el), props: [{ prop: 'align-items', from: s[0].el.get('align-items'), to: 'start' }], targets: boxes(s.map(x => x.el), { 'align-items': 'start' }) } } },
]

// ---------------------------------------------------------------- surface
const surface = [
  { id: 'radius', facet: 'surface', why: 'Stock radii: 12px on cards and pictures, 8px on fields, full pills on chips.',
    find: F => ['card', 'panel', 'media', 'field', 'chip'].map(k => {
      const to = B.radius[k], e = F.kind(k).filter(e => e.r[2] < F.vw * 0.97 && Math.abs(corner(e) - Math.min(to, e.r[3] / 2)) >= 3 && (k !== 'media' || e.tag !== 'svg' && !e.artRoot && !backdrop(F, e) && !clipped(F, e))); if (!e.length) return
      const from = range(e.map(corner), 'px', 0), fills = x => F.under(x).filter(y => y.r[2] > x.r[2] * 0.96 && y.r[3] > x.r[3] * 0.96 && Math.abs(corner(y) - corner(x)) < 3)
      return { key: k, title: `${NAME[k]} with ${e.every(x => corner(x) === 0) ? 'square' : e.every(x => corner(x) > x.r[3] * 0.45) ? 'fully round' : from} corners, not ${to > 99 ? 'pills' : to + 'px'}`, of: e, props: [{ prop: 'border-radius', from, to: to + 'px' }], targets: boxes(uniq([...e, ...e.flatMap(fills)]), { 'border-radius': to + 'px' }) }
    }) },
  { id: 'button', facet: 'surface', why: 'The stock button is 44px tall with an 8px radius and 24px either side.',
    find: F => {
      const pad = x => px(x.get('padding-left')), e = F.kind('button').filter(e => e.r[2] > e.r[3] * 1.4 && F.runs.some(r => F.isIn(F.els[r.el], e)) && (Math.abs(corner(e) - 8) >= 2.5 || pad(e) > 0 && Math.abs(pad(e) - 24) > 7 || Math.abs(e.r[3] - 44) > 5)); if (!e.length) return
      const round = e.every(x => corner(x) >= x.r[3] / 2 - 1), r = round ? 'fully round' : range(e.map(corner), 'px', 0), tall = range(e.map(x => x.r[3]), 'px', 0)
      const css = x => ({ 'border-radius': '8px', height: '44px', 'min-height': '44px', ...(pad(x) > 0 && { 'padding-left': '24px', 'padding-right': '24px', ...(x.r[2] < (x.parent?.r[2] ?? 0) * 0.9 && { width: 'max-content', 'max-width': 'none' }) }), ...(!/flex|grid/.test(x.get('display')) && { 'padding-top': '0', 'padding-bottom': '0', 'line-height': '44px' }) })
      return { title: `Buttons ${tall} tall with ${r} corners`, of: e, props: [{ prop: 'border-radius', from: r, to: '8px' }, ...(e.some(x => pad(x) > 0) ? [{ prop: 'padding-inline', from: range(e.map(pad), 'px', 0), to: '24px' }] : []), { prop: 'height', from: tall, to: '44px' }],
        targets: [...boxes(e, css), ...e.flatMap(el => ['before', 'after'].filter(k => el[k] && px(el[k].width) > el.r[2] * 0.9).map(pseudo => ({ el, pseudo, css: { 'border-radius': '8px' } })))] }
    } },
  { id: 'shadow', facet: 'surface', why: 'The stock shadow is one soft, neutral, slightly lifted blur.',
    find: F => ['card', 'panel', 'media', 'button', 'field'].map(k => {
      const e = F.kind(k).filter(e => shadow(e).length && !stockShadow(shadow(e))); if (!e.length) return
      const s = shadow(e[0]), blur = Math.max(...s.map(x => px(x.replace(/rgba?\([^)]*\)/, '').trim().split(/\s+/)[2]))), to = blur > 16 ? B.shadowFloat : B.shadow, tint = s.some(x => spread(x) > 16) ? 'tinted ' : ''
      return { key: k, title: `${NAME[k]} lifted by ${s.length > 1 ? `${s.length} stacked ${tint}shadows` : `a ${tint}shadow`}`, of: e, props: [{ prop: 'box-shadow', from: s.join(', '), to }], targets: boxes(e, { 'box-shadow': to }) }
    }) },
  { id: 'flat', facet: 'surface', why: 'Generic cards are white boxes with a grey border and a soft shadow.',
    find: F => {
      const e = F.kind('card').filter(e => !shadow(e).length && e.get('background-image') === 'none' && !(e.kids.length > 1 && e.kids.every(k => k.kind === 'card'))); if (!e.length) return
      const line = e.some(x => F.sides(x).length === 4), fill = e.find(x => F.fill(x)), pic = e.some(x => F.under(x).some(k => (k.media || k.artRoot) && F.area(k) > F.area(x) * 0.4))
      return { title: `Cards are flat${fill ? ` fills of ${uniq(e.filter(F.fill).map(x => hex(F.ground(x)))).slice(0, 3).join(', ')}` : ''}${line ? (fill ? ' with an outline' : ' outlines') : ''}, no shadow${line ? '' : ' or border'}`, of: e, props: [{ prop: 'box-shadow', from: 'none', to: B.shadow }, { prop: 'border', from: line ? 'its own' : 'none', to: `1px solid ${B.rule}` }], targets: boxes(e, x => stockCard(F, x, { fill: !pic })) }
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
