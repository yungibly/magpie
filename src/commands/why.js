import { baseFor, visit } from '../core/visit.js'
import { freeze } from '../core/page.js'
import { openCss } from '../core/css.js'
import { resolve } from '../core/handles.js'
import { selectorText, selectors } from '../core/selector.js'
import { FACETS, defaults, reasons } from '../core/reasons.js'
import { longhands } from '../core/css.js'
import { sel } from '../core/handles.js'
import { meet } from '../core/arrive.js'
import { inPage } from '../core/scan.js'
import { UserError, clip, round } from '../core/util.js'

const forUse = s => selectorText(s).replace(/^selector  /, '')
export default {
  name: 'why', group: 'explore', summary: 'Explain how an element got its look: the CSS that won, resolved, and what placed it',
  usage: `magpie why <handle>                  every declaration that decides its look, by facet
magpie why <handle> font-size gap    only these properties, or facets: ${FACETS.slice(0, 8).join(' ')}
magpie why <handle> <handle> …       compare: what differs, what is shared
magpie why <handle> --width 390      as it is at another viewport width
magpie why <handle> --all            include resets and defaults

Reads as  property: as written => value (relationship) @ condition [selector].
"#41658c on screen (#81b81a, hard-light)" is the colour you see, then the one written and what changed it.
"reaches none of its words" marks type set here that something further in sets again.
A line without [selector] comes from the same rule as the line above it. "u" is the page's base
unit. "from e12" marks a value inherited from that ancestor.`,
  flags: { bool: ['all'], alias: { w: 'width' } },
  async run(ctx) {
    const { args, flags } = ctx, width = flags.width && +flags.width
    if (!args.length) throw new UserError('Which element? Pass a handle such as e41 from "magpie look", or a CSS selector.')
    if (flags.width && !(width >= 240 && width <= 3000)) throw new UserError('--width takes a number of pixels from 240 to 3000.')
    const { session, page, width: W, changed, leave } = await visit(ctx, { width })
    try {
      await freeze(page)
      const known = new Set(await page.evaluate(() => [...getComputedStyle(document.documentElement)].concat(['margin', 'padding', 'border', 'background', 'font', 'gap', 'flex', 'inset', 'grid', 'grid-column', 'grid-row', 'grid-area', 'transition', 'animation', 'border-radius', 'overflow', 'outline', 'text-decoration', 'mask'])))
      const isProp = a => FACETS.includes(a) || a === 'color' || known.has(a), asked = args.slice(1).filter(isProp), targets = [args[0], ...args.slice(1).filter(a => !isProp(a))]
      for (const a of targets.slice(1)) if (/^[a-z]+(-[a-z]+)+$/.test(a) && !await page.locator(a).count()) throw new UserError(`"${a}" is neither a handle nor a CSS property. Facets are ${FACETS.slice(0, 8).join(', ')}.`)
      const base = await baseFor(page, session, changed)
      const css = await openCss(page), all = []
      try { for (const t of targets.slice(0, 6)) { const h = await resolve(page, t); await meet(page, sel(h), { session }); const r = await reasons(page, css, h, { base, asked, all: flags.all }); all.push(reach(r, await inPage(page, worn, sel(h)))) } } finally { await css.close() }
      if (all.length > 1) await defaults(page, all)
      const names = await selectors(page, all.map(r => r.handle), { store: ctx.store, session }); for (const r of all) r.name = names[r.handle]
      ctx.print(all.length > 1 ? compare(all, W) : one(all[0], W, asked), all.length > 1 ? all : all[0])
    } finally { await leave() }
  },
}

/**
 * In the page: for each property of type, the value most of the visible words have, when most do not have the element's own.
 * {prop: {value, share, own, by, more}}: `own` is the share that does have it, `by` the element further in that sets the other.
 */
function worn(L, s) {
  const e = document.querySelector(s), texts = [], walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), range = document.createRange(), out = {}
  const fade = k => { let o = 1; for (let p = k; p; p = p.parentElement) o *= +getComputedStyle(p).opacity; return o }
  for (let n; (n = walk.nextNode()) && texts.length < 400;) { const t = n.data.trim(), by = n.parentElement; if (!t || getComputedStyle(by).visibility !== 'visible') continue; range.selectNodeContents(n); const r = range.getBoundingClientRect(); if (r.width > 1 && r.height > 4 && fade(by) > 0.05) texts.push({ by, n: t.length }) }
  const all = texts.reduce((a, t) => a + t.n, 0); if (!all || texts.every(t => t.by === e)) return out
  const read = (k, p) => { const c = getComputedStyle(k); if (p === 'line-height') return c.lineHeight === 'normal' ? 'normal' : String(Math.round(parseFloat(c.lineHeight) / parseFloat(c.fontSize) * 100) / 100); const v = c.getPropertyValue(p); return p === 'color' ? L.hex(v) : p === 'font-family' ? v.split(',')[0].replace(/["']/g, '') : v }
  for (const p of ['font-size', 'line-height', 'letter-spacing', 'font-weight', 'font-family', 'font-style', 'text-transform', 'color']) {
    const own = read(e, p), m = new Map(); for (const t of texts) { const v = read(t.by, p), x = m.get(v) || { n: 0, at: [] }; x.n += t.n; x.at.push(t); m.set(v, x) }
    const has = (m.get(own)?.n || 0) / all; if (has >= 0.5) continue
    const [value, x] = [...m].filter(([v]) => v !== own).sort((a, b) => b[1].n - a[1].n)[0], up = new Set(x.at.sort((a, b) => b.n - a.n).map(t => { let k = t.by; while (k.parentElement !== e && read(k.parentElement, p) === value) k = k.parentElement; return k })), by = [...up][0]
    if (!by.hasAttribute('data-mp')) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll('[data-mp^="e"]')].map(k => +k.getAttribute('data-mp').slice(1) || 0)) + 1; by.setAttribute('data-mp', 'e' + window.__mpN) }
    out[p] = { value, share: x.n / all, own: has, by: by.getAttribute('data-mp'), more: up.size - 1 }
  }
  return out
}
/** Type that is set on an element but not worn by its words explains nothing on the screen, so say so where it is reported. */
function reach(r, w) {
  if (!Object.keys(w).length) return r
  const say = (p, x) => (p === 'font-size' ? `${round(parseFloat(x.value), 1)}px` : p === 'line-height' && x.value !== 'normal' ? `${x.value} x size` : p === 'letter-spacing' && w['font-size'] === undefined && /px$/.test(x.value) ? `${round(parseFloat(x.value), 2)}px` : x.value)
  const over = r.decls.filter(d => !d.pseudo && !d.seen && w[d.prop]); if (!over.length) return r
  for (const d of over) { const x = w[d.prop], at = `set on ${x.by}${x.more ? ` and ${x.more} more` : ''}`; d.relation = `reaches ${x.own < 0.02 ? 'none' : 'only some'} of its words, ${x.share > 0.9 && x.own < 0.02 ? 'which are' : x.share > 0.5 ? 'most are' : 'many are'} ${say(d.prop, x)}, ${at}` }
  return { ...r, worn: w, inner: (w['font-size'] || w[over[0].prop]).by }
}

/** `authored => value (relation) @ condition [selector]`, with nothing repeated that says the same. */
function line(d, { where = true } = {}) {
  if (d.prop === 'font-family' && !d.authored.includes('var(')) d = { ...d, authored: d.value }
  if (d.relation && squash(d.resolved) === squash(d.relation)) d = { ...d, relation: '' }
  const same = squash(d.resolved) === squash(d.value), a = clip(d.authored, 110), plain = squash(d.authored) === squash(d.value) || (/^#|^rgb|^[a-z]+$/i.test(d.authored) && same && !/var\(/.test(d.authored) && /^#/.test(d.value))
  const names = d.tokens.length > 1 ? `${a} -> ${d.tokens.slice(1).join(' -> ')}` : a
  // A value made of variables and arithmetic is shown once more with every variable filled in: that is where the idea is.
  const full = /var\(/.test(d.authored) && !same && /[(*/+]|\d(rem|em|%|ch|[sld]?v\w+|cq\w+|fr)\b/.test(d.resolved || '') && squash(d.resolved) !== squash(d.authored) ? clip(d.resolved, 130) : '', chain = full ? `${clip(names, 64)} = ${full}` : names
  const value = !d.value || plain ? '' : ` => ${clip(d.value, 110)}`
  // What is seen comes first, so that nobody copies the colour a blend mode starts from.
  const says = `${plain && d.value ? clip(d.value, 110) : chain}${value}`
  return `${d.seen ? `${d.seen.ink} on screen (${says}, ${d.seen.why}${d.relation ? `; ${d.relation}` : ''})` : `${says}${d.relation ? ` (${d.relation})` : ''}`}${d.important ? ' !important' : ''}${d.conditions.length ? ` @ ${d.conditions.join(', ')}` : ''}${where ? `  [${source(d)}]` : ''}`
}
const squash = v => String(v ?? '').toLowerCase().replace(/#([\da-f]{6})([\da-f]{2})(?![\da-f])/g, (m, c, a) => `#${c}/${Math.round(parseInt(a, 16) / 2.55)}%`).replace(/#([\da-f])([\da-f])([\da-f])(?![\da-f])/g, '#$1$1$2$2$3$3').replace(/\s+/g, '').replace(/["']/g, '').replace(/\b0(px|%|s)\b/g, '0').replace(/\b0\./g, '.')
const source = d => `${d.origin === 'inline' ? 'inline' : clip(d.selector, 56)}${d.from ? `, from ${d.from.name}, ${d.from.n} up` : ''}`
const label = d => (d.sets && !d.from && d.sets.length < 4 && d.sets.length ? `${d.prop} (${d.sets.map(s => s.replace(/^(margin|padding|border|background|font|grid|flex)-/, '').replace(/-(radius)$/, '')).join(', ')})` : d.prop)

function one(r, W, asked) {
  const out = [`${r.handle} <${r.tag}>${r.text ? ` "${clip(r.text, 56)}"` : ''}  ${r.w}x${r.h}, at ${W} wide`]
  if (r.seen && !r.decls.some(d => d.seen)) out.push(`its text is ${r.seen.ink} on screen (${r.seen.authored}, ${r.seen.why})`)
  if (!asked.length) { out.push(selectorText(r.name), ...placed(r)); if (r.ground.by) out.push(`stands on ${r.ground.hex}, painted by ${r.ground.by}`); out.push(...stacked(r)); for (const e of r.effects) out.push(e); if (r.core && !r.decls.some(d => /space|surface|layout/.test(d.facet))) out.push(`a bare wrapper; the box that fills it is ${r.core}: magpie why ${r.core}`); else if (r.skin) out.push(`paints nothing itself; its surface is ${r.skin}, a layer inside of the same size: magpie why ${r.skin}`) }
  for (const p of ['', '::before', '::after', '::marker', '::placeholder', '::first-letter', '::first-line']) {
    const list = r.decls.filter(d => d.pseudo === p); if (!list.length) continue
    if (p) out.push('', p)
    for (const f of FACETS) {
      const l = list.filter(d => d.facet === f); if (!l.length) continue
      if (!p) out.push('', f)
      // Neighbours from one rule share its name, so say it once, on the first.
      const rows = l.sort((a, b) => a.level - b.level || source(a).localeCompare(source(b))), w = Math.min(26, Math.max(...rows.map(d => label(d).length)) + 1)
      rows.forEach((d, i) => out.push(`  ${(label(d) + ':').padEnd(w)} ${line(d, { where: !i || source(rows[i - 1]) !== source(d) })}`))
    }
  }
  if (r.decls.some(d => d.origin === 'inline')) out.push('', '[inline] is its style attribute, usually written by script')
  if (!r.decls.length && !(r.core && !asked.length)) out.push('', asked.length ? `  Nothing sets ${asked.join(', ')} here: it has its default value.` : '  No stylesheet decides anything here: it has the defaults of its tag.')
  const names = [...new Set(r.decls.filter(d => /^animation/.test(d.prop)).flatMap(d => d.value.match(/[\w-]+/g) || []))], k = r.keyframes.filter(k => names.includes(k.name)).slice(0, 2)
  for (const f of k) out.push('', `@keyframes ${f.name}`, ...f.steps.slice(0, 6).map(s => `  ${s.at}  ${clip(s.css, 120)}`))
  const tail = []; if (r.inner) tail.push(`Its words are styled again further in: magpie why ${r.inner}`)
  if (r.hidden && !asked.length) tail.push(`${r.hidden} resets and defaults hidden, --all shows them`); if (tail.length) out.push('', ...tail)
  return out.join('\n')
}

/** What is painted where the words are, and how well they can be read there. */
function stacked(r) {
  const out = [], copies = [...(r.under || []), ...(r.over || [])].filter(l => l.what === 'copy'), c = r.contrast
  const name = l => `${l.what === 'copy' ? 'its copy ' : `${l.what} `}${l.handle}${[l.colour, l.blend && `blended ${l.blend}`].filter(Boolean).map((x, i) => `${i ? ', ' : ' ('}${x}`).join('')}${l.colour || l.blend ? ')' : ''}${l.part < 0.9 ? ', behind part of it'.replace('behind', r.over.includes(l) ? 'over' : 'under') : ''}`
  if (r.under?.length || r.over?.length) out.push(`painted from the bottom up: ${[...r.under.map(name), `${r.handle} itself`, ...r.over.map(name)].join('  |  ')}`)
  if (copies.length) out.push(`the same words are set ${copies.length > 1 ? `${copies.length + 1} times` : 'twice'}, and the look comes from all of it together: magpie why ${r.handle} ${copies.map(l => l.handle).join(' ')}`)
  if (c && !c.typical) out.push(`its words left no trace in the picture, so there is no contrast to give${r.over.length ? `: ${r.over.at(-1).handle} covers them` : ''}`)
  else if (c) out.push((c.worst >= c.typical * 0.85 || c.typical - c.worst < 0.4 ? `contrast on screen ${c.typical}:1` : `contrast on screen ${c.typical}:1 for most of it, ${c.worst}:1 at its worst, in "${clip(c.word, 24)}"${c.ink ? ` (${c.ink} on ${c.ground})` : ''}`) + (c.unread ? `; not known for ${c.unread.slice(0, 3).map(w => `"${clip(w, 24)}"`).join(', ')}${c.unread.length > 3 ? ` and ${c.unread.length - 3} more` : ''}, of which nothing shows in the picture` : ''))
  return out
}

function placed(r) {
  const p = r.place, u = r.base.unit, out = []; if (!p.kind) return out
  const inU = v => (v && Math.abs(v / u * 2 - Math.round(v / u * 2)) < 0.02 ? `${v} (${Math.round(v / u * 10) / 10}u)` : `${v}`), al = v => (/normal|stretch/.test(v) ? '' : v.replace('flex-', ''))
  if (p.kind === 'grid') {
    const n = p.tracks, cols = n > 1 ? (p.even ? `${n} equal columns of ${p.sizes[0]}` : `columns ${p.sizes.join(' ')}${n > 8 ? ' …' : ''}`) : 'one column', where = n > 1 ? `, on column${p.from === p.to ? ` ${p.from}` : `s ${p.from}-${p.to}`} of ${n}${p.snug ? '' : ', not filling them'}` : ''
    const rows = p.rows && p.rowFrom ? `, ${p.rowTo > p.rowFrom ? `spanning rows ${p.rowFrom}-${p.rowTo}` : `on row ${p.rowFrom}`} of ${p.rows}` : ''
    out.push(`placed by ${p.by}, a ${p.subgridOf ? `subgrid of ${p.subgridOf}` : 'grid'}: ${cols}, gap ${inU(p.gap)}${where}${rows}${al(p.align) ? `, aligned ${al(p.align)}` : ''}`)
    if (p.area) out.push(`area "${p.area}" of the template ${clip(p.areas.replace(/\s+/g, ' '), 160)}`)
  } else if (p.kind === 'flex') out.push(`placed by ${p.by}, a flex ${/column/.test(p.dir) ? 'column' : 'row'} of ${p.count}: gap ${inU(p.gap)}${al(p.justify) ? `, packed ${al(p.justify)}` : ''}${al(p.align) ? `, aligned ${al(p.align)}` : ''}${p.grow ? ', grows to fill' : ''}`)
  else if (/absolute|fixed/.test(p.kind)) { const o = p.offsets; out.push(o.top === 0 && o.left === 0 && o.right === 0 && o.bottom === 0 ? `${p.kind}, covering ${p.by}` : `${p.kind} in ${p.by} (${p.of.join('x')}): ${['top', 'right', 'bottom', 'left'].map(k => `${k} ${o[k]}`).join(', ')}`) } else out.push(`in normal ${p.kind === 'inline' ? 'text' : 'block'} flow of ${p.by}${p.centred ? ', centred' : ''}`)
  if (p.sticky) out[0] += `, sticky at ${p.sticky}`
  if (r.above) out.push(`${inU(r.above.gap)} above it${r.above.why.length ? `: ${r.above.why.join(' + ')}` : ''}`)
  return out
}

/** What really differs, with those that agree on one line. An element that does not set a property still has a value, and only that value counts. */
function compare(all, W) {
  const out = [...all.map(r => `${r.handle} <${r.tag}>${r.text ? ` "${clip(r.text, 40)}"` : ''}  ${r.w}x${r.h}`), `at ${W} wide`], key = d => d.pseudo + ' ' + d.prop, get = (r, k) => r.decls.filter(d => key(d) === k).at(-1)
  const same = [], rows = new Map(), keys = [...new Set(all.flatMap(r => r.decls.map(key)))], parts = k => longhands(k.split(' ')[1])
  for (const k of keys) {
    if (keys.some(o => o !== k && o.split(' ')[0] === k.split(' ')[0] && parts(o).length > parts(k).length && parts(k).every(l => parts(o).includes(l)))) continue // padding-top when padding is compared anyway
    const [pseudo, prop] = k.split(' '), cells = all.map(r => { const d = get(r, k); return d ? { r, d, v: plain(d.value || d.authored) } : { r, v: pseudo || r.rest?.[prop] === undefined ? null : plain(r.rest[prop]) } }).filter(c => c.v !== null), one = cells.find(c => c.d)
    if (cells.length < 2) continue
    const groups = new Map(); for (const c of cells) { const v = squash(c.v); groups.set(v, [...(groups.get(v) || []), c]) }
    // "fit-content" on both is one decision, however wide the words make them.
    if (groups.size === 1 || (one.d.facet === 'size' && cells.every(c => c.d && c.d.authored === one.d.authored && /^(fit-content|max-content|min-content|auto|100%)$/.test(c.d.authored)))) { if (cells.length === all.length) same.push(one.d); continue }
    rows.set(one.d.facet, [...(rows.get(one.d.facet) || []), [k.trim(), [...groups.values()]]])
  }
  const hs = l => l.map(c => c.r.handle).join(' '), w = Math.min(24, Math.max(...[...rows.values()].flat().flatMap(([, g]) => g.map(l => hs(l).length)), ...all.map(r => r.handle.length)))
  for (const f of FACETS) for (const [i, [k, groups]] of (rows.get(f) || []).entries()) {
    if (!i) out.push('', f); out.push(`  ${k}`)
    for (const l of groups) { const c = l.find(c => c.d); out.push(`    ${hs(l).padEnd(w)}  ${c ? line(c.d) : clip(l[0].v, 80)}`) }
  }
  const group = (title, f) => { const m = new Map(); for (const r of all) if (f(r)) m.set(f(r), [...(m.get(f(r)) || []), r]); if (m.size > 1 || (m.size && [...m.values()][0].length < all.length)) out.push('', title, ...[...m].map(([t, l]) => `    ${l.map(r => r.handle).join(' ').padEnd(w)}  ${t}`)) }
  group('selector for use elsewhere', r => forUse(r.name)); group('placed', r => placed(r)[0] || ''); if (all.some(r => r.pseudos.length)) group('drawn with', r => r.pseudos.join(' ') || 'no pseudo-elements')
  group('painted from the bottom up', r => (r.over?.length || r.under?.length ? stacked(r)[0].replace(/^painted from the bottom up: /, '') : '')); group('contrast', r => (r.contrast ? stacked(r).at(-1).replace(/^contrast |^its /, '') : ''))
  if (same.length) out.push('', `the same in all: ${same.filter(d => !d.pseudo).slice(0, 16).map(d => `${d.prop} ${clip(d.value || d.authored, 32)}`).join(', ')}${same.length > 16 ? `, and ${same.length - 16} more` : ''}`)
  if (!rows.size) out.push('', 'No differences in what decides their look.')
  return out.join('\n')
}
/** A value that means nothing is there, in one word, however the browser puts it. */
const plain = v => (/^(none|0s|#\w{6}\/0%|all( 0s.*)?|0px none .*|0px solid .*)$/.test(v) ? 'none' : /^0px( 0px)*$/.test(v) ? '0' : v)
