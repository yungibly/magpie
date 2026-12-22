import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { UserError, slug, clip, table, round } from '../core/util.js'
import { privateBrowser } from '../core/browser.js'
import { proveDemo, splitDemo } from '../core/demo.js'
import { FACETS, STARTER_HINT, facetName, facts, getMove, leaks, listMoves, moveFile, normValue, removeMove, rules, saveMove, sourceOf, words } from '../core/library.js'

const usage = `magpie move new <file> [--from <ref>[:decision]] [--facet type]
    Writes <file>.html (a demo to edit) and <file>.json (the claim to fill in).
magpie move add <file.json>…
magpie move add --demo demo.html --name … --facet … --claim … --effect … --fails …
    [--from <ref>[:decision] | --basis "where it comes from"] [--knob name=default:note]… [--note "the human's words"]
    Renders the demo with and without its <style data-move> block, refuses unfair pairs and anything copied from the source.
    --force "why"   keep a demo whose two halves fail a fairness check (recorded in the move; never covers copying)
magpie move list [--facet type]
magpie move show <id>
magpie move rm <id>…
Facets: ${FACETS.join(', ')}`

export default {
  name: 'move', group: 'library', summary: 'Keep a design decision: new, add, list, show, rm.', usage, flags: { multi: ['knob'] },
  async run(ctx) {
    const [sub = 'list', ...rest] = ctx.args, act = { new: create, add, list, show, rm }[sub]
    if (!act) throw new UserError(`"move ${sub}" is not a thing. Use new, add, list, show or rm.`)
    return act({ ...ctx, args: rest })
  },
}

// ---------- add

function readJson(file) {
  const f = path.resolve(file)
  if (!existsSync(f)) throw new UserError(`No file at ${f}.`)
  let j; try { j = JSON.parse(readFileSync(f, 'utf8')) } catch (e) { throw new UserError(`${f} is not valid JSON: ${e.message}`) }
  return { ...j, demo: j.demo ? path.resolve(path.dirname(f), j.demo) : f.replace(/\.json$/, '.html') }
}
function parseKnob(s) {
  const m = /^(?:--)?([\w-]+)(?:=([\s\S]*))?$/.exec(s.trim()); if (!m) throw new UserError(`Cannot read knob "${s}". Write it as name=default:note`)
  let v = m[2] ?? '', note = ''; const i = v.search(/:(?!\/\/)/); if (i >= 0) { note = v.slice(i + 1).trim(); v = v.slice(0, i) }
  return { name: m[1], default: v.trim(), note }
}

async function add({ args, flags, store, print, note }) {
  const items = args.length ? args.map(readJson) : [{ ...flags, demo: flags.demo && path.resolve(flags.demo), knobs: (flags.knob || []).map(parseKnob) }]
  if (!args.length && !flags.demo) throw new UserError(`Pass a JSON file or --demo.\n\n${usage}`)
  if (items.length === 1 && args.length) for (const k of ['note', 'from', 'facet', 'basis', 'force']) if (flags[k]) items[0][k] = flags[k]
  const browser = await privateBrowser(), lines = [], done = [], failed = []
  try {
    const results = [], queue = items.map((item, i) => [item, i])
    await Promise.all([0, 1, 2].map(async () => { for (let q; (q = queue.shift());) results[q[1]] = await addOne(q[0], store, browser).catch(e => { if (!(e instanceof UserError)) throw e; return { error: e.message } }) }))
    for (const r of results) if (r.error) failed.push(r.error); else { done.push(r.move); lines.push(r.text) }
  } finally { await browser.close() }
  if (done.length) print(lines.concat(items.length > 1 ? [] : ['Open the pair. Is "without" what a competent generic page would do? Can you name the difference in one breath? If not, fix the demo.']).join('\n'), { moves: done, refused: failed })
  if (failed.length) throw new UserError(failed.join('\n\n'))
}

async function addOne(item, store, browser) {
  const { name, claim, effect, fails } = item, missing = ['name', 'facet', 'claim', 'effect', 'fails'].filter(k => !String(item[k] ?? '').trim())
  if (missing.length) throw new UserError(`Refused${name ? ` "${name}"` : ''}: ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing.${missing.includes('fails') ? ' Every move fails somewhere; say where.' : ''}`)
  if (!item.demo || !existsSync(item.demo)) throw new UserError(`Refused "${name}": no demo at ${item.demo}. Start one with: magpie move new <file>`)
  const facet = facetName(item.facet), id = slug(name), html = readFileSync(item.demo, 'utf8'), problems = [], warnings = lint({ claim, effect, fails })
  if (/^\W*(none|never|n\/?a|nothing|no)\W*$/i.test(fails) || words(fails).length < 4) problems.push('"fails" has to name a real situation where this move is the wrong choice.')

  const source = await readSource(item, store, html, problems, warnings)
  const f = facts(html), { css } = splitDemo(html)
  if (f.embedded.length) problems.push(`the demo embeds ${[...new Set(f.embedded)].join(', ')}. Use system fonts, CSS and simple inline SVG only.`)
  if (/@font-face/i.test(f.css)) problems.push('the demo loads a font file. Use a system font stack.')

  const p = await proveDemo(browser, html, { motion: facet === 'motion', only: item.knobs?.length ? item.knobs.map(k => k.name.replace(/^--/, '')) : null })
  if (p.requests.length) problems.push(`the demo asks the network for ${p.requests.slice(0, 3).join(', ')}. It must stand alone.`)
  problems.push(...p.problems)
  const { knobs, issues } = settleKnobs(item.knobs, p.knobs, css); problems.push(...issues)
  if (item.force) { if (p.unfair.length) warnings.push(`kept despite: ${p.unfair.join('; ')}`) } else problems.push(...p.unfair)
  if (problems.length) throw new UserError(`Refused "${name}":\n${problems.map(x => `  - ${x}`).join('\n')}${warnings.concat(p.warnings).map(x => `\n  (also: ${x})`).join('')}`)

  const old = store.read('moves', `${id}.json`)
  const move = saveMove(store, {
    id, name, facet, claim, effect, fails, knobs, source, note: item.note || old?.note || '', createdAt: old?.createdAt || new Date().toISOString(),
    reach: p.reach, sets: p.sets, spacing: p.spacing, ...(item.force && p.unfair.length && { forced: { why: item.force, over: p.unfair } }),
  }, { 'demo.html': html, 'with.png': p.shots.with[1440], 'without.png': p.shots.without[1440], 'with-390.png': p.shots.with[390], 'without-390.png': p.shots.without[390], 'pair.png': p.pair })
  const pct = w => `${round(p.reach[w].changed * 100, 1)}% at ${w}`
  return { move, text: [
    `${old ? 'Replaced' : 'Added'} ${id} (${facet}), from ${sourceOf(move) || source.basis}`,
    `  reach  ${pct(1440)}, ${pct(390)} of pixels change (how much, not how well)`,
    `  knobs  ${knobs.map(k => `--${k.name}`).join(', ')}`,
    ...warnings.concat(p.warnings).map(w => `  weak   ${w}`),
    `  pair   ${moveFile(store, id, 'pair.png')}`].join('\n') }
}

async function readSource(item, store, html, problems, warnings) {
  if (!item.from) {
    if (!item.basis) problems.push('say where this comes from: --from <ref>[:decision], or --basis "general knowledge" if no site taught it to you.')
    return { url: null, ref: null, decision: null, basis: item.basis || null }
  }
  const [refName, decision = null] = item.from.split(':'), ref = store.ref(refName)
  const d = decision && ref.decisions?.find(x => x.id === decision)
  if (decision && !d) problems.push(`${refName} has no decision ${decision}. It has: ${(ref.decisions || []).map(x => x.id).join(', ') || 'none; run magpie ablate ' + refName}`)
  if (d?.verdict && d.verdict.pick !== 'with') warnings.push(`the judgement on ${decision} was "${d.verdict.pick}"${d.verdict.why ? ` (${clip(d.verdict.why, 80)})` : ''}. A move should be something that won.`)
  const read = f => { const x = f && path.join(store.home, 'refs', refName, f); return x && existsSync(x) ? readFileSync(x, 'utf8') : null }
  const draft = read(ref.draft || 'draft.html'), clean = read(ref.clean)
  if (!draft && !clean) warnings.push(`${refName} has no draft or clean file, so copying could not be checked.`)
  for (const l of leaks(html, [draft, clean].filter(Boolean), { url: ref.url })) problems.push(`${l}. Rewrite it: a move carries the decision, never the material.`)
  if (draft) {
    const colours = h => new Set((facts(h).css.match(/#[0-9a-f]{3,8}\b|(?:rgb|hsl|oklch|oklab|lab)a?\([^()]*\)/gi) || []).map(normValue).filter(c => !/^#(.)\1+$|^#(..)\2\2$|,?0?\)$/.test(c))), theirs = colours(draft), same = [...colours(html)].filter(c => theirs.has(c))
    if (same.length) warnings.push(`uses the source's exact colour${same.length > 1 ? 's' : ''} ${same.slice(0, 4).join(', ')}. Keep the relationship, pick your own.`)
  }
  return { url: ref.url, ref: refName, decision }
}

/** Knob defaults come from the CSS, so the note and the code cannot drift apart. */
function settleKnobs(given = [], found, css) {
  const issues = [], byName = new Map(found.map(k => [k.name, k])), g = (given || []).map(k => ({ ...k, name: k.name.replace(/^--/, '') }))
  for (const k of g) {
    const c = byName.get(k.name)
    if (!c) issues.push(`knob --${k.name} is not declared in the <style data-move> block.`)
    else if (k.default && normValue(k.default) !== normValue(c.value)) issues.push(`knob --${k.name} says ${k.default} but the demo sets ${c.value}.`)
  }
  const own = found.filter(k => (k.root && !k.derived) || g.some(x => x.name === k.name))
  for (const k of own) if (!css.includes(`var(--${k.name}`)) issues.push(`knob --${k.name} is declared but never used.`)
  if (!own.length) issues.push('no knobs. Put the values that carry the decision in custom properties on :root inside the block.')
  return { knobs: own.map(k => ({ name: k.name, default: k.value, note: g.find(x => x.name === k.name)?.note || '' })), issues }
}

function lint({ claim, effect, fails }) {
  const out = []
  if (!/\b(because|since|so|makes?|lets?|keeps?|stops?|turns?|gives?|gets?|pulls?|leads?|tells?|means|reads? as|becomes?|instead of|rather than|causes?|directs?|frees?)\b/i.test(claim)) out.push('the claim reads as a description. Say what the decision causes, and why.')
  const praise = `${claim} ${effect}`.match(/\b(beautiful|modern|sleek|stunning|elegant|clean|nice|gorgeous|professional|visually appealing|engaging|polished|aesthetic\w*)\b/gi); if (praise) out.push(`"${praise[0].toLowerCase()}" praises without explaining. Name what the reader sees or does.`)
  if (words(claim).length > 60) out.push('the claim is over 60 words. One decision, one reason.')
  return out
}

// ---------- the rest

function list({ flags, store, print }) {
  const facet = flags.facet && facetName(flags.facet), moves = listMoves(store).filter(m => !facet || m.facet === facet)
  if (!moves.length) return print(facet ? `No ${facet} moves yet.` : `No moves yet. ${STARTER_HINT}`, [])
  const empty = facet ? [] : FACETS.filter(f => !moves.some(m => m.facet === f))
  print(`${moves.length} move${moves.length > 1 ? 's' : ''}\n${table([['id', 'facet', 'source', 'claim'], ...moves.map(m => [m.id, m.facet, sourceOf(m) || '-', clip(m.claim, 90)])])}${empty.length ? `\nNothing yet for: ${empty.join(', ')}` : ''}`, moves)
}

function show({ args, store, print }) {
  const m = getMove(store, args[0]), demo = moveFile(store, m.id, 'demo.html'), { css } = splitDemo(readFileSync(demo, 'utf8')), pair = moveFile(store, m.id, 'pair.png')
  const w = Math.max(...m.knobs.map(k => k.name.length)) + 4
  print([`${m.id}  (${m.facet}, from ${sourceOf(m) || m.source?.basis || 'unknown'}${m.source?.decision ? ` ${m.source.ref}:${m.source.decision}` : ''})`, ...(m.note ? [`Kept because: "${m.note}"`] : []),
    `Claim   ${m.claim}`, `Effect  ${m.effect}`, `Fails   ${m.fails}`, ...(m.forced ? [`Forced  ${m.forced.why} (over: ${m.forced.over.join('; ')})`] : []),
    'Knobs', ...m.knobs.map(k => `  ${('--' + k.name).padEnd(w)}${k.default}${k.note ? `   ${k.note}` : ''}`),
    'Code', css.replace(/^/gm, '  '), `Pair    ${pair}`, `Demo    ${demo}`].join('\n'), { ...m, css, pair, demo })
}

function rm({ args, store, print }) {
  if (!args.length) throw new UserError('Which move? magpie move rm <id>')
  for (const id of args) removeMove(store, id)
  print(`Removed ${args.join(', ')}.`, { removed: args })
}

function create({ args, flags, store, print }) {
  if (!args[0]) throw new UserError('Where to? magpie move new <file>')
  const base = path.resolve(args[0]).replace(/\.(html|json)$/, ''), files = [`${base}.html`, `${base}.json`]
  for (const f of files) if (existsSync(f)) throw new UserError(`${f} already exists. Pick another name, or edit it.`)
  let hint = '', facet = flags.facet ? facetName(flags.facet) : ''
  if (flags.from) {
    const [name, id] = flags.from.split(':'), ref = store.ref(name), d = id && ref.decisions?.find(x => x.id === id)
    if (id && !d) throw new UserError(`${name} has no decision ${id}. It has: ${(ref.decisions || []).map(x => x.id).join(', ') || 'none yet'}`)
    if (d) { facet ||= facetName(d.facet); hint = `\nThe decision: ${d.title}${d.why ? `\n  ${d.why}` : ''}\n${d.props.slice(0, 8).map(p => `  ${p.prop}: ${clip(p.from, 60)}, where a generic page has ${clip(p.to, 60)}`).join('\n')}\nKeep the relationship. Choose your own values, names and words.` }
  }
  mkdirSync(path.dirname(base), { recursive: true })
  writeFileSync(files[0], TEMPLATE)
  writeFileSync(files[1], JSON.stringify({ name: '', facet, claim: '', effect: '', fails: '', knobs: [{ name: 'lead', default: '', note: 'what turning it up or down does' }], ...(flags.from ? { from: flags.from } : { basis: '' }), note: '', demo: path.basename(files[0]) }, null, 2) + '\n')
  print(`${files[0]}   demo: edit the content, the base style and the one <style data-move> block\n${files[1]}   the claim: what it causes, what is seen, where it fails${hint}\nThen: magpie move add ${files[1]}`, { files })
}

const TEMPLATE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Name of the move</title>
<!-- Invent the content: a neutral subject, no brand, nothing from the source. Keep the page under about 900px tall. -->
<style>
  /* The generic version: what a competent page does by default. It has to stand on its own. */
  * { box-sizing: border-box; margin: 0 }
  body { font: 17px/1.5 Inter, "Helvetica Neue", Arial, sans-serif; color: #1d1f1e; background: #fff }
  main { max-width: 1120px; margin: 0 auto; padding: 72px 32px }
  h1 { font-size: 40px; line-height: 1.2; font-weight: 700 }
  .intro p { margin-top: 16px; max-width: 34em; color: #555 }
  .items { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin: 48px 0 0; padding: 0; list-style: none }
  .items h2 { font-size: 19px; line-height: 1.35; font-weight: 600 }
  .items p { color: #555 }
  @media (max-width: 640px) { main { padding: 40px 20px } h1 { font-size: 30px } .items { grid-template-columns: 1fr } }
</style>
<style data-move>
  /* The whole move, and nothing else. Values that carry the decision are knobs on :root. */
  :root { --lead: 1.02 }
  h1 { line-height: var(--lead) }
</style>
<body>
<main>
  <section class="intro">
    <h1>A heading long enough to wrap on to a second line at this size</h1>
    <p>One or two sentences of ordinary explanation, about as long as real ones are.</p>
  </section>
  <ul class="items">
    <li><h2>First thing</h2><p>A short line about it.</p></li>
    <li><h2>Second thing</h2><p>A short line about it.</p></li>
    <li><h2>Third thing</h2><p>A short line about it.</p></li>
  </ul>
</main>
</body>
</html>
`
