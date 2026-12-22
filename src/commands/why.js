import { baseFor, visit } from '../core/visit.js'
import { freeze } from '../core/page.js'
import { openCss } from '../core/css.js'
import { resolve } from '../core/handles.js'
import { FACETS, reasons } from '../core/reasons.js'
import { UserError, clip } from '../core/util.js'

export default {
  name: 'why', group: 'explore', summary: 'Explain how an element got its look: the CSS that won, resolved, and what placed it',
  usage: `magpie why <handle>                  every declaration that decides its look, by facet
magpie why <handle> font-size gap    only these properties, or facets: ${FACETS.slice(0, 8).join(' ')}
magpie why <handle> <handle> …       compare: what differs, what is shared
magpie why <handle> --width 390      as it is at another viewport width
magpie why <handle> --all            include resets and defaults

Reads as  property: as written => value (relationship) @ condition [selector].
"#41658c on screen (#81b81a, hard-light)" is the colour you see, then the one written and what changed it.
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
      try { for (const t of targets.slice(0, 6)) all.push(await reasons(page, css, await resolve(page, t), { base, asked, all: flags.all })) } finally { await css.close() }
      ctx.print(all.length > 1 ? compare(all, W) : one(all[0], W, asked), all.length > 1 ? all : all[0])
    } finally { await leave() }
  },
}

/** `authored => value (relation) @ condition [selector]`, with nothing repeated that says the same. */
function line(d, { where = true } = {}) {
  if (d.prop === 'font-family' && !d.authored.includes('var(')) d = { ...d, authored: d.value }
  const same = squash(d.resolved) === squash(d.value), a = clip(d.authored, 110), plain = squash(d.authored) === squash(d.value) || (/^#|^rgb|^[a-z]+$/i.test(d.authored) && same && !/var\(/.test(d.authored) && /^#/.test(d.value))
  const chain = d.tokens.length > 1 ? `${a} -> ${d.tokens.slice(1).join(' -> ')}` : a
  const value = !d.value || plain ? '' : ` => ${clip(d.value, 110)}`
  // What is seen comes first, so that nobody copies the colour a blend mode starts from.
  const says = `${plain && d.value ? clip(d.value, 110) : chain}${value}`
  return `${d.seen ? `${d.seen.ink} on screen (${says}, ${d.seen.why}${d.relation ? `; ${d.relation}` : ''})` : `${says}${d.relation ? ` (${d.relation})` : ''}`}${d.important ? ' !important' : ''}${d.conditions.length ? ` @ ${d.conditions.join(', ')}` : ''}${where ? `  [${source(d)}]` : ''}`
}
const squash = v => String(v ?? '').toLowerCase().replace(/#([\da-f])([\da-f])([\da-f])(?![\da-f])/g, '#$1$1$2$2$3$3').replace(/\s+/g, '').replace(/["']/g, '').replace(/\b0(px|%|s)\b/g, '0').replace(/\b0\./g, '.')
const source = d => `${d.origin === 'inline' ? 'inline style, usually set by script' : clip(d.selector, 56)}${d.from ? `, from ${d.from.name}, ${d.from.n} up` : ''}`
const label = d => (d.sets && !d.from && d.sets.length < 4 && d.sets.length ? `${d.prop} (${d.sets.map(s => s.replace(/^(margin|padding|border|background|font|grid|flex)-/, '').replace(/-(radius)$/, '')).join(', ')})` : d.prop)

function one(r, W, asked) {
  const out = [`${r.handle} <${r.tag}>${r.text ? ` "${clip(r.text, 56)}"` : ''}  ${r.w}x${r.h}, at ${W} wide`]
  if (r.seen && !r.decls.some(d => d.seen)) out.push(`its text is ${r.seen.ink} on screen (${r.seen.authored}, ${r.seen.why})`)
  if (!asked.length) { out.push(...placed(r)); if (r.ground.by) out.push(`stands on ${r.ground.hex}, painted by ${r.ground.by}`); for (const e of r.effects) out.push(e); if (r.core && !r.decls.some(d => /space|surface|layout/.test(d.facet))) out.push(`a bare wrapper; the box that fills it is ${r.core}: magpie why ${r.core}`); else if (r.skin) out.push(`paints nothing itself; its surface is ${r.skin}, a layer inside of the same size: magpie why ${r.skin}`) }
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
  if (!r.decls.length && !(r.core && !asked.length)) out.push('', asked.length ? `  Nothing sets ${asked.join(', ')} here: it has its default value.` : '  No stylesheet decides anything here: it has the defaults of its tag.')
  const names = [...new Set(r.decls.filter(d => /^animation/.test(d.prop)).flatMap(d => d.value.match(/[\w-]+/g) || []))], k = r.keyframes.filter(k => names.includes(k.name)).slice(0, 2)
  for (const f of k) out.push('', `@keyframes ${f.name}`, ...f.steps.slice(0, 6).map(s => `  ${s.at}  ${clip(s.css, 120)}`))
  const tail = []; if (r.inner) tail.push(`Its words are styled again further in: magpie why ${r.inner}`)
  if (r.hidden && !asked.length) tail.push(`${r.hidden} resets and defaults hidden, --all shows them`); if (tail.length) out.push('', ...tail)
  return out.join('\n')
}

function placed(r) {
  const p = r.place, u = r.base.unit, out = []; if (!p.kind) return out
  const inU = v => (v && Math.abs(v / u * 2 - Math.round(v / u * 2)) < 0.02 ? `${v} (${Math.round(v / u * 10) / 10}u)` : `${v}`), al = v => (/normal|stretch/.test(v) ? '' : v.replace('flex-', ''))
  if (p.kind === 'grid') {
    const n = p.tracks, cols = n > 1 ? (p.even ? `${n} equal columns of ${p.sizes[0]}` : `columns ${p.sizes.join(' ')}${n > 8 ? ' …' : ''}`) : 'one column', where = n > 1 ? `, on column${p.from === p.to ? ` ${p.from}` : `s ${p.from}-${p.to}`} of ${n}${p.snug ? '' : ', not filling them'}` : ''
    out.push(`placed by ${p.by}, a ${p.subgridOf ? `subgrid of ${p.subgridOf}` : 'grid'}: ${cols}, gap ${inU(p.gap)}${where}${al(p.align) ? `, aligned ${al(p.align)}` : ''}`)
  } else if (p.kind === 'flex') out.push(`placed by ${p.by}, a flex ${/column/.test(p.dir) ? 'column' : 'row'} of ${p.count}: gap ${inU(p.gap)}${al(p.justify) ? `, packed ${al(p.justify)}` : ''}${al(p.align) ? `, aligned ${al(p.align)}` : ''}${p.grow ? ', grows to fill' : ''}`)
  else if (/absolute|fixed/.test(p.kind)) { const o = p.offsets; out.push(o.top === 0 && o.left === 0 && o.right === 0 && o.bottom === 0 ? `${p.kind}, covering ${p.by}` : `${p.kind} in ${p.by} (${p.of.join('x')}): ${['top', 'right', 'bottom', 'left'].map(k => `${k} ${o[k]}`).join(', ')}`) } else out.push(`in normal ${p.kind === 'inline' ? 'text' : 'block'} flow of ${p.by}${p.centred ? ', centred' : ''}`)
  if (p.sticky) out[0] += `, sticky at ${p.sticky}`
  if (r.above) out.push(`${inU(r.above.gap)} above it${r.above.why.length ? `: ${r.above.why.join(' + ')}` : ''}`)
  return out
}

function compare(all, W) {
  const out = [`${all.map(r => `${r.handle} <${r.tag}>${r.text ? ` "${clip(r.text, 24)}"` : ''} ${r.w}x${r.h}`).join('   ')}\nat ${W} wide`], key = d => d.pseudo + ' ' + d.prop
  const keys = [...new Set(all.flatMap(r => r.decls.map(key)))], get = (r, k) => r.decls.filter(d => key(d) === k).at(-1), same = [], rows = new Map()
  for (const k of keys) { const ds = all.map(r => get(r, k)), vals = ds.map(d => d?.value ?? null); if (vals.every(v => v !== null && v === vals[0])) same.push(ds[0]); else { const f = ds.find(Boolean).facet; rows.set(f, [...(rows.get(f) || []), [k.trim(), ds]]) } }
  const w = Math.max(...all.map(r => r.handle.length))
  for (const f of FACETS) for (const [i, [k, ds]] of (rows.get(f) || []).entries()) { if (!i) out.push('', f); out.push(`  ${k}`); ds.forEach((d, j) => out.push(`    ${all[j].handle.padEnd(w)}  ${d ? line(d) : 'not set'}`)) }
  const pl = all.map(r => placed(r)[0] || ''); if (new Set(pl).size > 1) { out.push('', 'placed'); all.forEach((r, i) => out.push(`    ${r.handle.padEnd(w)}  ${pl[i]}`)) }
  if (same.length) out.push('', `the same in all (${same.length})`, ...same.slice(0, 24).map(d => `  ${d.pseudo}${d.prop}: ${clip(d.value, 80)}${d.relation ? ` (${d.relation})` : ''}`), ...(same.length > 24 ? [`  … ${same.length - 24} more`] : []))
  if (!rows.size) out.push('', 'No differences in what decides their look.')
  return out.join('\n')
}
