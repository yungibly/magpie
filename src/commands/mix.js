import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { UserError, clip, slug, table } from '../core/util.js'
import { sheet } from '../core/image.js'
import { splitDemo } from '../core/demo.js'
import { FACETS, STARTER_HINT, facetName, getMove, listMoves, moveFile, search, sourceOf } from '../core/library.js'

const MAX_FACETS = 2 // from any one source: past two, a mix starts to look like its source
const basis = m => sourceOf(m) || m.source?.basis || 'no source given'

export default {
  name: 'mix', group: 'library', summary: 'Combine moves into one brief: merged code, knobs in one place, conflicts named.',
  usage: `magpie mix --type <id> --space <id> … ["what you are building"]
magpie mix --auto "a booking page for a small workshop" [--type <id>]
    One flag per facet (${FACETS.join(', ')}); two ids as --type a,b. With --auto, the flags you give win and the rest is matched by words.
    Writes brief.md for whoever builds it, and a sheet of the chosen moves.
    No single source may supply more than ${MAX_FACETS} facets; mix warns when one does, and --auto never does it.`,
  flags: { alias: { color: 'colour', layout: 'composition', spacing: 'space' } },
  async run({ args, flags, store, print }) {
    const all = listMoves(store); if (!all.length) throw new UserError(`No moves yet. ${STARTER_HINT}`)
    const picked = FACETS.flatMap(f => flags[f] ? String(flags[f]).split(',').map(id => ({ facet: f, move: getMove(store, id.trim()) })) : [])
    const wrong = picked.filter(p => p.move.facet !== p.facet); if (wrong.length) throw new UserError(wrong.map(w => `${w.move.id} is a ${w.move.facet} move. Use --${w.move.facet} ${w.move.id}`).join('\n'))
    const goal = [flags.auto, ...args].filter(x => typeof x === 'string').join(' ').trim(), chosen = picked.map(p => p.move), open = []
    if (flags.auto) open.push(...autoPick(all, goal, chosen))
    if (!chosen.length) throw new UserError(flags.auto ? `Nothing in the library matches "${goal}". Moves: ${all.map(m => m.id).join(', ')}` : `Choose moves by facet, for example: magpie mix --type ${all[0].id}. Or --auto "what you are building".`)
    chosen.sort((a, b) => FACETS.indexOf(a.facet) - FACETS.indexOf(b.facet))

    const merged = mergeCss(chosen.map(m => ({ move: m, css: splitDemo(readFileSync(moveFile(store, m.id, 'demo.html'), 'utf8')).css })))
    const clashes = conflicts(chosen), steps = spacingClash(chosen), greedy = overdrawn(chosen)
    const name = slug(goal || chosen.map(m => m.id.split('-')[0]).join('-')) || 'mix', dir = store.dir('mixes', name)
    const image = path.join(dir, 'moves.png'); writeFileSync(image, await sheet(chosen.map(m => ({ buf: readFileSync(moveFile(store, m.id, 'with.png')), label: `${m.facet}: ${m.id}` })), { cols: Math.min(3, chosen.length), maxCell: 700 }))
    const warnings = greedy.map(([src, fs]) => `${src} supplies ${fs.length} facets (${fs.join(', ')}). Swap ${fs.length - MAX_FACETS > 1 ? `${fs.length - MAX_FACETS} of them` : 'one'} for a move from somewhere else, or the result will read as ${src}.`)
    const trouble = [...clashes.map(c => c.text), ...steps], file = path.join(dir, 'brief.md')
    writeFileSync(file, brief({ goal, chosen, merged, trouble, warnings, open, image }))
    print([`${goal ? `Mix for "${clip(goal, 80)}"` : 'Mix'}: ${chosen.length} move${chosen.length > 1 ? 's' : ''}`,
      table([['facet', 'move', 'source'], ...chosen.map(m => [m.facet, m.id, basis(m)])]),
      ...(warnings.length ? warnings.map(w => `TOO MUCH FROM ONE SOURCE: ${w}`) : []),
      ...(trouble.length ? [`Conflicts to settle (${trouble.length})`, ...trouble.slice(0, 8).map(t => `  ${t}`), ...(trouble.length > 8 ? [`  and ${trouble.length - 8} more in the brief`] : [])] : ['No conflicts found between these moves.']),
      ...(merged.renamed.length ? [`Renamed knobs that shared a name: ${merged.renamed.join(', ')}`] : []),
      ...open.map(o => `${o.facet}: ${o.why}`), `Brief  ${file}`, `Sheet  ${image}`].join('\n'),
    { goal, moves: chosen.map(m => ({ id: m.id, facet: m.facet, source: sourceOf(m) })), knobs: merged.knobs, conflicts: clashes, spacing: steps, warnings, open, brief: file, image })
  },
}

/** Fills the facets nobody chose, best word match first, never taking more than MAX_FACETS from one source. */
function autoPick(all, goal, chosen) {
  const has = f => chosen.some(m => m.facet === f), hits = search(all, goal, { n: Infinity }), skipped = new Map()
  const load = src => new Set(chosen.filter(m => sourceOf(m) === src).map(m => m.facet)).size
  for (const h of hits) {
    const m = h.move, src = sourceOf(m)
    if (has(m.facet) || h.score < 0.2 * hits[0].score) continue
    if (h.caution) { skipped.set(m.facet, `${m.id} matched, but it fails with ${h.caution.join(', ')}`); continue }
    if (src && load(src) >= MAX_FACETS) { skipped.set(m.facet, `${m.id} matched, but ${src} already supplies ${MAX_FACETS} facets`); continue }
    chosen.push(m)
  }
  return FACETS.filter(f => !has(f)).map(facet => {
    const some = all.filter(m => m.facet === facet).map(m => m.id)
    return { facet, why: `left open. ${skipped.get(facet) || (some.length ? `The brief matched none of: ${some.slice(0, 5).join(', ')}${some.length > 5 ? `, and ${some.length - 5} more` : ''}` : 'The library has none')}.` }
  })
}
export function overdrawn(moves) {
  const by = new Map(); for (const m of moves) { const s = sourceOf(m); if (s) by.set(s, (by.get(s) || new Set()).add(m.facet)) }
  return [...by].map(([s, f]) => [s, [...f]]).filter(([, f]) => f.length > MAX_FACETS)
}

/** One :root with every knob, then each move's rules. Two moves using one name for different things get distinct names. */
export function mergeCss(parts) {
  const seen = new Map(), renamed = []
  const split = parts.map(({ move, css }) => {
    const knobs = []; let body = css
    // Only the leading, top-level :root block holds defaults; overrides inside @media stay with their rules.
    const i = css.search(/(^|\n)\s*:root\s*\{/); if (i >= 0) { const a = css.indexOf('{', i), b = css.indexOf('}', a); body = css.slice(0, i) + css.slice(b + 1); const own = css.slice(a + 1, b).replace(/\/\*[\s\S]*?\*\//g, ''); for (const m of own.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) knobs.push({ name: m[1], value: m[2].trim(), note: move.knobs.find(k => `--${k.name}` === m[1])?.note || '' }) }
    return { move, knobs, body: body.trim() }
  })
  for (const p of split) for (const k of p.knobs) { const o = seen.get(k.name); seen.set(k.name, o === undefined ? k.value : o === k.value ? o : null) }
  const taken = new Set()
  for (const p of split) {
    const map = new Map()
    for (const k of p.knobs) if (seen.get(k.name) === null) { let n = `${k.name}-${p.move.facet}`; if (taken.has(n)) n = `--${p.move.id}-${k.name.slice(2)}`; taken.add(n); map.set(k.name, n); renamed.push(`${k.name} (${p.move.id}) is now ${n}`) }
    const fix = s => s.replace(/--[\w-]+/g, n => map.get(n) || n)
    p.body = fix(p.body); for (const k of p.knobs) { k.name = fix(k.name); k.value = fix(k.value) }
  }
  const knobs = split.flatMap(p => p.knobs.map(k => ({ ...k, move: p.move.id }))).filter((k, i, a) => a.findIndex(x => x.name === k.name) === i)
  return { knobs, parts: split, renamed }
}

const OWNER = [['type', /^(font|letter-spacing|line-height|text-(wrap|transform|indent)|word-|hyphens)/], ['colour', /^(color$|fill|stroke|accent-color|.*-color$)/], ['space', /^(margin|padding|gap|row-gap|column-gap)/], ['composition', /^(display|grid|flex|order|position|top|left|right|bottom|inset|width|height|max-|min-|text-align|align|justify|place|column)/], ['surface', /^(box-shadow|border|background|filter|backdrop|opacity|outline|mix-blend)/], ['motion', /^(animation|transition|transform|translate|scale|rotate|will-change)/]]
const ownerOf = p => OWNER.find(([, r]) => r.test(p))?.[0] || 'detail'
const family = p => p.replace(/^(margin|padding)-.*$/, '$1').replace(/^border-(top|right|bottom|left)-(width|style|color)$/, 'border-$2').replace(/^border-.*-radius$/, 'border-radius').replace(/^(row|column)-gap$/, 'gap').replace(/^animation-.*$/, 'animation')
/** Moves that set one property on one role to different values. The facet that owns the property decides by default. */
export function conflicts(moves) {
  const out = new Map()
  for (const role of new Set(moves.flatMap(m => Object.keys(m.sets || {})))) for (const p of new Set(moves.flatMap(m => Object.keys(m.sets?.[role] || {})))) {
    const who = moves.filter(m => m.sets?.[role]?.[p] !== undefined), key = `${family(p)} on ${role}`
    if (new Set(who.map(m => m.sets[role][p])).size < 2 || out.has(key)) continue
    const facet = ownerOf(p), keep = who.find(m => m.facet === facet)
    out.set(key, { role, prop: family(p), moves: who.map(m => m.id), values: who.map(m => m.sets[role][p]), keep: keep?.id || null,
      text: `${key}: ${who.map(m => `${m.id} ${clip(m.sets[role][p], 36)}`).join(', ')}. ${keep ? `${keep.id} decides, as the ${facet} move.` : 'Nobody owns it: try each and look.'}` })
  }
  return [...out.values()]
}
const stepOf = px => { const v = [...new Set(px.map(Math.round))].filter(x => x > 2); if (v.length < 2) return null; return [10, 8, 7, 6, 5, 4].find(b => v.filter(x => x % b === 0).length / v.length >= 0.8) || null }
export function spacingClash(moves) {
  const s = moves.map(m => ({ id: m.id, step: stepOf(m.spacing || []), px: m.spacing })).filter(x => x.step), out = []
  s.forEach((a, i) => s.slice(i + 1).forEach(b => { if (a.step % b.step && b.step % a.step) out.push(`spacing steps: ${a.id} counts in ${a.step}s (${a.px.slice(0, 4).join(', ')}), ${b.id} in ${b.step}s (${b.px.slice(0, 4).join(', ')}). Put both on one step, and keep their ratios.`) }))
  return out
}

function brief({ goal, chosen, merged, trouble, warnings, open, image }) {
  const w = Math.max(...merged.knobs.map(k => k.name.length + k.value.length)) + 4
  return `# Build brief${goal ? `: ${goal}` : ''}

These are decisions to combine into something new, not pages to imitate. The code below runs on neutral demo markup:
carry the relationships over to your own structure, names, words and values.

| facet | decision | from |
|---|---|---|
${chosen.map(m => `| ${m.facet} | ${m.name} | ${basis(m)} |`).join('\n')}
${warnings.length ? `\n**Too much from one source.** ${warnings.join(' ')}\n` : ''}
Pictures of each: ${image}

## Settle these first
${trouble.length ? `${trouble.map(t => `- ${t}`).join('\n')}\n\nThen check that each move that gave way still does what it claims. If it does not, drop it.` : 'No two moves set the same property on the same role.'}

## Knobs
Set these before anything else, for your subject. They are the only place the numbers live.
\`\`\`css
:root {
${chosen.map(m => { const ks = merged.knobs.filter(k => k.move === m.id); return ks.length ? `  /* ${m.facet}: ${m.id} */\n${ks.map(k => `  ${`${k.name}: ${k.value};`.padEnd(w)}${k.note ? `/* ${k.note} */` : ''}`.trimEnd()).join('\n')}` : '' }).filter(Boolean).join('\n')}
}
\`\`\`

## Decisions
${merged.parts.map(({ move: m, body }) => `### ${m.facet}: ${m.name}
${m.note ? `Kept because: "${m.note}"\n` : ''}Why it works: ${m.claim}
What you should see: ${m.effect}
Wrong when: ${m.fails}
Touches: ${Object.keys(m.sets || {}).join(', ') || 'see code'}
\`\`\`css
${body}
\`\`\``).join('\n\n')}

${open.length ? `## Left open\n${open.map(o => `- ${o.facet}: ${o.why}`).join('\n')}\nDecide these yourself and keep them quiet, or find a move for them.\n\n` : ''}## Rules
- No single source supplies more than ${MAX_FACETS} facets. If you add another move, count again.
- Check every "Wrong when" against what you are building. Drop the move if it applies.
- One move leads. Choose which, and turn the knobs of the others down until it does.
- Write your own words, draw your own pictures, choose your own fonts and colours.
- When it renders, look at it at 1440 and 390, then run: magpie similar <your file>
`
}
