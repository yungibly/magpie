import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { UserError, clip, slug, table } from '../core/util.js'
import { privateBrowser } from '../core/browser.js'
import { sheet } from '../core/image.js'
import { splitDemo } from '../core/demo.js'
import { tryTogether } from '../core/trial.js'
import { FACETS, STARTER_HINT, getMove, listMoves, moveFile, sourceOf, whole } from '../core/library.js'

const MAX_FACETS = 2 // from any one source: past two, a mix starts to look like its source
const basis = m => sourceOf(m) || m.source?.basis || 'no source given'
const and = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l.at(-1)}` : l[0]

export default {
  name: 'mix', group: 'library', summary: 'Combine moves into one brief: merged code, knobs in one place, conflicts named, tried on one page.',
  usage: `magpie mix --type <id> --space <id> … ["what you are building"]
    One flag per facet (--type, --colour, --space, --composition, --surface, --motion, --detail); two ids as --type a,b.
    Writes a brief for whoever builds it, a sheet of the chosen moves, and a picture of them together on one page, which is
    checked for covered, cut and unreadable text. Earlier mixes are never overwritten: the folder gets a number.
magpie mix "what you are building"
    Without moves it writes nothing and lists what there is to choose from. Which moves suit a page is a judgement, so it is yours.
No single source may supply more than ${MAX_FACETS} facets or ${MAX_FACETS} moves; mix warns when one does.`,
  flags: { alias: { color: 'colour', layout: 'composition', spacing: 'space' } },
  async run({ args, flags, store, print }) {
    const all = listMoves(store); if (!all.length) throw new UserError(`No moves yet. ${STARTER_HINT}`)
    const picked = FACETS.flatMap(f => flags[f] ? String(flags[f]).split(',').map(id => ({ facet: f, move: getMove(store, id.trim()) })) : [])
    const wrong = picked.filter(p => p.move.facet !== p.facet); if (wrong.length) throw new UserError(wrong.map(w => `${w.move.id} is a ${w.move.facet} move. Use --${w.move.facet} ${w.move.id}`).join('\n'))
    const goal = args.join(' ').trim(), chosen = [...new Set(picked.map(p => p.move))]
    if (!chosen.length) return print(menu(all, goal), { goal, moves: [], choose: all.map(m => ({ id: m.id, facet: m.facet, claim: m.claim, fails: m.fails, source: sourceOf(m) })) })

    const file = m => moveFile(store, m.id, 'demo.html'), demos = chosen.map(m => readFileSync(file(m), 'utf8')), merged = mergeCss(chosen.map((move, i) => ({ move, css: splitDemo(demos[i]).css })))
    const tones = await Promise.all(chosen.map(m => tone(moveFile(store, m.id, 'with.png'))))
    const clashes = [...conflicts(chosen), ...stacking(chosen), ...intents(chosen, tones)], steps = spacingClash(chosen), greedy = overdrawn(chosen)
    const base = slug(goal || chosen.map(m => m.id.split('-')[0]).join('-')) || 'mix'; let name = base; for (let n = 2; existsSync(path.join(store.home, 'mixes', name)); n++) name = `${base}-${n}`
    const dir = store.dir('mixes', name), image = path.join(dir, 'moves.png'); writeFileSync(image, await sheet(chosen.map(m => ({ buf: readFileSync(moveFile(store, m.id, 'with.png')), label: `${m.facet}: ${m.id}` })), { cols: Math.min(3, chosen.length), maxCell: 700 }))

    let trial = null
    if (chosen.length > 1) {
      const lost = (id, role, prop) => clashes.some(c => c.keep && c.keep !== id && c.role === role && c.moves.includes(id) && (family(prop) === c.prop || c.prop.startsWith(`${prop}-`))), browser = await privateBrowser()
      try { trial = await tryTogether(browser, chosen.map((move, i) => ({ move, html: demos[i], css: merged.parts[i].body })), `:root{${merged.knobs.map(k => `${k.name}:${k.value}`).join(';')}}`, lost) } finally { await browser.close() }
      if (trial) { const f = path.join(dir, 'together.png'); writeFileSync(f, trial.image); trial.image = f }
    }
    const warnings = greedy.map(([src, fs, ids]) => `${src} supplies ${ids.length} moves (${and(ids)}), ${fs.length > 1 ? `in ${fs.length} facets` : `all ${fs[0]}`}. Swap ${ids.length - MAX_FACETS > 1 ? `${ids.length - MAX_FACETS} of them` : 'one'} for a move from somewhere else, or the result will read as ${src}.`)
    const broken = trial?.problems.map(p => `at ${and(p.widths.map(String))}: ${p.text}${p.cause ? `. Without ${p.cause} it does not happen` : ''}`) || []
    const trouble = [...clashes.map(c => c.text), ...steps], out = path.join(dir, 'brief.md'), open = FACETS.filter(f => !chosen.some(m => m.facet === f))
    writeFileSync(out, brief({ goal, chosen, merged, trouble, warnings, open, image, trial, broken }))
    print([`${goal ? `Mix for "${clip(goal, 80)}"` : 'Mix'}: ${chosen.length} move${chosen.length > 1 ? 's' : ''}`,
      table([['facet', 'move', 'source'], ...chosen.map(m => [m.facet, m.id, basis(m)])]),
      ...warnings.map(w => `TOO MUCH FROM ONE SOURCE: ${w}`),
      ...(broken.length ? [`BREAKS WHEN COMBINED, tried on the demo of ${trial.host}:`, ...broken.map(b => `  ${b}`)] : []),
      ...(trouble.length ? [`Conflicts to settle (${trouble.length})`, ...trouble.slice(0, 8).map(t => `  ${t}`), ...(trouble.length > 8 ? [`  and ${trouble.length - 8} more in the brief`] : [])] : ['No conflicts found on paper between these moves.']),
      ...(trial && !broken.length ? [`Tried together on the demo of ${trial.host}: nothing covered, cut off or hard to read${looked(trial)}.`] : []),
      ...(trial?.unscrolled.length ? [`NOT CHECKED WHILE SCROLLING: ${unscrolled(trial)}`] : []),
      ...(trial?.missed.length ? [`Not tried: ${trial.missed.join(', ')} (nothing on these demos to act on)`] : chosen.length > 1 && !trial ? ['Not tried together: their demos share no parts.'] : []),
      ...(merged.renamed.length ? [`Renamed knobs that shared a name: ${merged.renamed.join(', ')}`] : []),
      `Left open: ${open.join(', ') || 'nothing'}`, `Brief     ${out}`, `Sheet     ${image}`, ...(trial ? [`Together  ${trial.image}   open it: it shows the moves side by side at work, not a design`] : [])].join('\n'),
    { goal, moves: chosen.map(m => ({ id: m.id, facet: m.facet, source: sourceOf(m) })), knobs: merged.knobs, conflicts: clashes, spacing: steps, warnings, trial, open, brief: out, image })
  },
}

const looked = t => t.unscrolled.length ? ' at rest' : t.acts.some(id => id === t.host || t.landed.includes(id)) ? ', at rest or on the way down' : ''
const unscrolled = t => `${and(t.unscrolled)} ${t.unscrolled.length > 1 ? 'act' : 'acts'} only while the page scrolls, and nothing on this demo let ${t.unscrolled.length > 1 ? 'them' : 'it'}. Build it, scroll it, and look.`
/** Everything there is, short enough to read, for whoever does the choosing. */
function menu(all, goal) {
  const w = Math.max(...all.map(m => m.id.length)) + 2, by = FACETS.map(f => [f, all.filter(m => m.facet === f)]), a = by.filter(([, l]) => l.length).slice(0, 2)
  return [`Nothing chosen yet${goal ? ` for "${clip(goal, 80)}"` : ''}, so nothing was mixed. Take one move per facet at most, only where the page has that problem, and at most ${MAX_FACETS} from one site.`,
    ...by.flatMap(([f, l]) => l.length ? [f, ...l.slice(0, 12).map(m => `  ${m.id.padEnd(w)}${whole(m.claim, 120)}${sourceOf(m) ? `  [${sourceOf(m)}]` : ''}`), ...(l.length > 12 ? [`  and ${l.length - 12} more: magpie move list --facet ${f}`] : [])] : []),
    ...(by.some(([, l]) => !l.length) ? [`Nothing yet for: ${by.filter(([, l]) => !l.length).map(([f]) => f).join(', ')}`] : []),
    `Look at one: magpie move show <id>. Then: magpie mix ${a.map(([f, l]) => `--${f} ${l[0].id}`).join(' ')} "${goal || 'what you are building'}"`].join('\n')
}
/** Sources that give more than two facets, or more than two moves: [source, facets, ids]. */
export function overdrawn(moves) {
  const by = new Map(); for (const m of moves) { const s = sourceOf(m); if (s) by.set(s, [...(by.get(s) || []), m]) }
  return [...by].map(([s, l]) => [s, [...new Set(l.map(m => m.facet))], l.map(m => m.id)]).filter(([, , ids]) => ids.length > MAX_FACETS)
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
  const separate = new Set(), dependents = new Map()
  for (const p of split) for (const { name, value } of p.knobs) {
    if (!seen.has(name)) { seen.set(name, value); continue }
    if (seen.get(name) !== value) { separate.add(name); continue }
    // Identical formulas can resolve differently once their inputs are renamed.
    for (const [, input] of value.matchAll(/\bvar\(\s*(--[\w-]+)/gi)) {
      if (!dependents.has(input)) dependents.set(input, new Set())
      dependents.get(input).add(name)
    }
  }
  // Set iteration visits newly added names once, including chains and cycles.
  for (const name of separate) for (const child of dependents.get(name) || []) separate.add(child)
  const taken = new Set(parts.flatMap(({ css }) => css.match(/--[\w-]+/g) || []))
  for (const p of split) {
    const map = new Map()
    for (const { name } of p.knobs) if (separate.has(name) && !map.has(name)) {
      const fallback = `--${p.move.id}-${name.slice(2)}`
      let n = `${name}-${p.move.facet}`
      if (taken.has(n)) n = fallback
      for (let i = 2; taken.has(n); i++) n = `${fallback}-${i}`
      taken.add(n); map.set(name, n); renamed.push(`${name} (${p.move.id}) is now ${n}`)
    }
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
const PAINT = /^(color|background-color|background-image|fill|-webkit-text-fill-color)$/, PLACE = /^(position|top|left|right|bottom|translate|order|float|text-align|grid-(row|column)-.*|(justify|align)-self)$/, IDLE = /^(auto|normal|none|static|0px|100%|transparent|matrix\(1, 0, 0, 1, 0, 0\))$/
/**
 * Two kinds of trouble that no single property shows: layers ordered by more than one move, and moves that colour or place
 * the same thing by different means.
 */
export function stacking(moves) {
  const out = [], live = (m, test) => Object.entries(m.sets || {}).flatMap(([role, ps]) => Object.entries(ps).filter(([p, v]) => test(p, v)).map(([p, v]) => ({ role, p, v })))
  const order = moves.map(m => ({ m, hard: live(m, (p, v) => (p === 'z-index' && v !== 'auto') || (p === 'isolation' && v === 'isolate') || (p === 'mix-blend-mode' && v !== 'normal')), soft: live(m, (p, v) => p === 'position' && /absolute|fixed|sticky/.test(v)) })).filter(x => x.hard.length || x.soft.length)
  if (order.length > 1 && order.some(x => x.hard.length)) out.push({ kind: 'stacking', moves: order.map(x => x.m.id), text: `stacking: ${order.map(x => `${x.m.id} sets ${[...new Set([...x.hard, ...x.soft].map(s => `${s.p} ${s.v} on ${s.role}`))].slice(0, 3).join(', ')}`).join('; ')}. Write down one order for ground, picture, words and whatever lies over them, and see that no words end up underneath.` })
  const base = r => r.replace(/::.*$/, ''), taken = new Set(conflicts(moves).map(c => base(c.role) + (PAINT.test(c.prop) || c.prop === 'color' ? 'paint' : '') + (PLACE.test(c.prop) ? 'place' : '')))
  for (const [kind, test, verb] of [['paint', PAINT, 'colour'], ['place', PLACE, 'place']]) for (const role of new Set(moves.flatMap(m => Object.keys(m.sets || {}).map(base)))) {
    if (/^(page|section|label)$/.test(role) || taken.has(role + kind)) continue // too general to mean the same thing twice
    const who = moves.map(m => ({ m, how: [...new Set(live(m, (p, v) => test.test(p) && !IDLE.test(v)).filter(x => base(x.role) === role).map(x => x.p + (x.role === role ? '' : ` of ${x.role}`)))] })).filter(x => x.how.length)
    if (who.length > 1) out.push({ kind, role, moves: who.map(x => x.m.id), text: `${and(who.map(x => x.m.id))} ${who.length > 2 ? 'all' : 'both'} ${verb} the ${role} (${who.map(x => x.how.slice(0, 3).join(', ')).join('; ')}). Decide which one does, and fit the other to it.` })
  }
  return out
}

/** How much strong colour a picture holds: {share of the area, hues: how many families of them}. */
export async function tone(file) {
  if (!existsSync(file)) return { share: 0, hues: 0 }
  const { data, info } = await sharp(file).resize({ width: 200 }).removeAlpha().raw().toBuffer({ resolveWithObject: true }), n = info.width * info.height, bins = new Float64Array(12); let strong = 0
  for (let i = 0; i < n; i++) { const [r, g, b] = [0, 1, 2].map(k => data[i * info.channels + k]), hi = Math.max(r, g, b), lo = Math.min(r, g, b); if (hi - lo < 50) continue; strong++; const h = (hi === r ? (g - b) / (hi - lo) + 6 : hi === g ? (b - r) / (hi - lo) + 2 : (r - g) / (hi - lo) + 4) % 6; bins[Math.floor(h * 2) % 12]++ }
  let hues = 0; for (let i = 0; i < 12; i++) if (bins[i] > n * 0.006 && bins[i] >= bins[(i + 1) % 12] && bins[i] > bins[(i + 11) % 12]) hues++
  return { share: strong / n, hues }
}
const says = (m, r) => r.test(`${m.name}. ${m.claim}`), shows = (m, r) => r.test(`${m.claim} ${m.effect}`)
const centredText = m => ['heading', 'text', 'section', 'page'].some(r => m.sets?.[r]?.['text-align'] === 'center')
const LEADS = /\bthe eye (goes|settles|lands|starts|falls|stops)\b|\b(gives?|has)\b[^.]{0,70}\b(a place to start|a beginning)\b|\bpoints? at\b|\bfound before\b|\b(are|is) read first\b/i
/** Pairs of aims that cancel out, as far as names, claims and pictures give them away. */
const AIMS = [
  { a: m => says(m, /\b(once|single|one|only)\b[^.]{0,40}\b(accent|saturated|strong colou?r)|\b(accent|saturated colou?r|strong colou?r)\b[^.]{0,40}\b(once|single|one|only)\b/i), b: (m, t) => (t.hues >= 3 && t.share > 0.03) || t.share > 0.25,
    text: (a, b, t) => `${a} works because one thing on the page has colour; ${b} covers ${Math.round(t.share * 100)}% of its demo with strong colour${t.hues > 1 ? ` in ${t.hues} hues` : ''}. Next to that no accent points at anything. Keep one, or drain the picture until the accent wins.` },
  { a: m => !says(m, /off.cent(re|er)/i) && (centredText(m) || says(m, /\b(clear|open|empty)\w* (up )?the middle\b|\bsymmetr|\bcentred? (the |a )?(text|headline|heading|words)\b/i)), b: m => says(m, /off.cent(re|er)|asymmetr|\b(shared|same|one) (left |vertical )?(edge|line)\b/i),
    text: (a, b) => `${a} puts the words in the middle, ${b} hangs them from an off-centre line. One axis per page: use the second one in another section, or leave it out.` },
  { a: m => says(m, /\bcrowd|\bdense\b|\bpack(ed|ing)?\b/i), b: m => shows(m, /\bempty (space|part|half|side)|white ?space|\bleft empty\b|\bopen ground\b/i),
    text: (a, b) => `${a} fills the space that ${b} needs empty.` },
  { a: m => says(m, /\b(one|same|heading's) size\b/i), b: m => says(m, /\b(huge|giant|enormous|oversi[sz]ed?)\b|\btimes (the )?(body|text)/i), text: (a, b) => `${a} holds everything at one size, ${b} depends on a jump in size.` },
]
/** Moves that work against each other even when they share no property. tones: what tone() found for each. */
export function intents(moves, tones = []) {
  const out = []
  for (const { a, b, text } of AIMS) moves.forEach((x, i) => a(x, tones[i] || { share: 0, hues: 0 }) && moves.forEach((y, j) => { if (i !== j && b(y, tones[j] || { share: 0, hues: 0 }) && !out.some(o => o.text.startsWith('aims') && o.moves.includes(x.id) && o.moves.includes(y.id))) out.push({ kind: 'intent', moves: [x.id, y.id], text: `aims: ${text(x.id, y.id, tones[j])}` }) }))
  const lead = moves.filter(m => LEADS.test(`${m.claim} ${m.effect}`)); if (lead.length > 1) out.push({ kind: 'intent', moves: lead.map(m => m.id), text: `aims: ${and(lead.map(m => m.id))} each want to be what the eye goes to first. Choose the one that leads and turn the others down.` })
  return out
}

const stepOf = px => { const v = [...new Set(px.map(Math.round))].filter(x => x > 2); if (v.length < 2) return null; return [10, 8, 7, 6, 5, 4].find(b => v.filter(x => x % b === 0).length / v.length >= 0.8) || null }
export function spacingClash(moves) {
  const s = moves.map(m => ({ id: m.id, step: stepOf(m.spacing || []), px: m.spacing })).filter(x => x.step), out = []
  s.forEach((a, i) => s.slice(i + 1).forEach(b => { if (a.step % b.step && b.step % a.step) out.push(`spacing steps: ${a.id} counts in ${a.step}s (${a.px.slice(0, 4).join(', ')}), ${b.id} in ${b.step}s (${b.px.slice(0, 4).join(', ')}). Put both on one step, and keep their ratios.`) }))
  return out
}

function brief({ goal, chosen, merged, trouble, warnings, open, image, trial, broken }) {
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
${trouble.length ? `${trouble.map(t => `- ${t}`).join('\n')}\n\nThen check that each move that gave way still does what it claims. If it does not, drop it.` : 'Nothing found on paper: no two moves set the same property on the same role, order the same layers or aim at opposite things.'}
${trial ? `
## Tried together
Picture: ${trial.image}
The rules of ${and(trial.landed)} on the demo of ${trial.host}. It shows what they do to each other; it is not a design to build.
${broken.length ? broken.map(b => `- **Breaks** ${b}`).join('\n') : `Nothing was covered, cut off or hard to read${looked(trial)}.`}
${trial.unscrolled.length ? `**Not checked while scrolling.** ${unscrolled(trial)}\n` : ''}${trial.missed.length ? `Not tried, for want of anything to act on: ${trial.missed.join(', ')}.\n` : ''}` : ''}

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

${open.length ? `## Left open\n${open.join(', ')}. Decide these yourself and keep them quiet, or find a move for them.\n\n` : ''}## Rules
- No single source supplies more than ${MAX_FACETS} facets, or more than ${MAX_FACETS} moves. If you add another move, count again.
- Check every "Wrong when" against what you are building. Drop the move if it applies.
- One move leads. Choose which, and turn the knobs of the others down until it does.
- Write your own words, draw your own pictures, choose your own fonts and colours.
- When it renders, look at it at 1440 and 390, then run: magpie similar <your file>
`
}
