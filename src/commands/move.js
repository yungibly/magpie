import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { UserError, clip, table, round } from '../core/util.js'
import { privateBrowser } from '../core/browser.js'
import { proveDemo, splitDemo } from '../core/demo.js'
import { NOOP } from '../core/ablate.js'
import { scaffold } from '../core/scaffolds.js'
import { named, runAt, widthOf, widthsOf } from '../core/widths.js'
import { FACETS, STARTER_HINT, facetName, facts, getMove, leaks, listMoves, moveFile, moveId, normValue, removeMove, saveMove, sourceOf, whole, words } from '../core/library.js'

const usage = `magpie move new <file> [--from <ref>[:decision]] [--facet type]
    Writes <file>.html (a demo to edit, laid out for that facet or decision) and <file>.json (the claim to fill in).
magpie move add <file.json>…
magpie move add --demo demo.html --name … --facet … --claim … --effect … --fails …
    [--from <ref>[:decision] | --basis "where it comes from"] [--knob name=default:note]… [--note "the human's words"]
    Renders the demo with and without its <style data-move> block, measures the contrast of its text as painted,
    and refuses unfair pairs and anything copied from the source.
    --force "why"   keep a demo that fails a check on the pair itself: halves that look alike, text cut off, covered or faint
                    (recorded in the move). It never covers copying or missing parts. Every refusal says whether it applies.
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
    await Promise.all([0, 1, 2].map(async () => { for (let q; (q = queue.shift());) results[q[1]] = await addOne(q[0], store, browser).catch(e => { if (!(e instanceof UserError)) throw e; return { error: /--force/.test(e.message) ? e.message : `${e.message}\n  --force does not cover this.` } }) }))
    for (const r of results) if (r.error) failed.push(r.error); else { done.push(r.move); lines.push(r.text) }
  } finally { await browser.close() }
  if (done.length) print(lines.concat(items.length > 1 ? [] : ['Open the pair. Is "without" what a competent generic page would do? Can you name the difference in one breath? If not, fix the demo.']).join('\n'), { moves: done, refused: failed })
  if (failed.length) throw new UserError(failed.join('\n\n'))
}

async function addOne(item, store, browser) {
  const { name, claim, effect, fails } = item, missing = ['name', 'facet', 'claim', 'effect', 'fails'].filter(k => !String(item[k] ?? '').trim())
  if (missing.length) throw new UserError(`Refused${name ? ` "${name}"` : ''}: ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} missing.${missing.includes('fails') ? ' Every move fails somewhere; say where.' : ''}`)
  if (!item.demo || !existsSync(item.demo)) throw new UserError(`Refused "${name}": no demo at ${item.demo}. Start one with: magpie move new <file>`)
  const facet = facetName(item.facet), id = moveId(name), html = readFileSync(item.demo, 'utf8'), problems = [], warnings = lint({ claim, effect, fails })
  if (/^\W*(none|never|n\/?a|nothing|no)\W*$/i.test(fails) || words(fails).length < 4) problems.push('"fails" has to name a real situation where this move is the wrong choice.')

  const proof = [], source = await readSource(item, store, html, problems, warnings, proof)
  const f = facts(html), { css } = splitDemo(html)
  if (f.embedded.length) problems.push(`the demo embeds ${[...new Set(f.embedded)].join(', ')}. Use system fonts, CSS and simple inline SVG only.`)
  if (/@font-face/i.test(f.css)) problems.push('the demo loads a font file. Use a system font stack.')

  const p = await proveDemo(browser, html, { motion: facet === 'motion', only: item.knobs?.length ? item.knobs.map(k => k.name.replace(/^--/, '')) : null })
  if (p.requests.length) problems.push(`the demo asks the network for ${p.requests.slice(0, 3).join(', ')}. It must stand alone.`)
  problems.push(...p.problems)
  const { knobs, issues } = settleKnobs(item.knobs, p.knobs, css); problems.push(...issues)
  const excusable = item.force ? [] : p.unfair, bullets = l => l.map(x => `  - ${x}\n`).join('')
  if (item.force && p.unfair.length) warnings.push(`kept despite: ${p.unfair.join('; ')}`)
  if (problems.length || excusable.length) throw new UserError((`Refused "${name}":\n` + (problems.length ? `${bullets(problems)}  ${problems.length > 1 ? 'These have' : 'This has'} to be fixed; --force does not cover ${problems.length > 1 ? 'them' : 'it'}.\n` : '')
    + (excusable.length ? `${bullets(excusable)}  Fix ${excusable.length > 1 ? 'these' : 'this'}, or if the move needs it so, keep it with --force "why".\n` : '') + warnings.concat(p.warnings).map(x => `  (also: ${x})\n`).join('')).trimEnd())

  const old = store.read('moves', `${id}.json`)
  const move = saveMove(store, {
    id, name, facet, claim, effect, fails, knobs, source, note: item.note || old?.note || '', createdAt: old?.createdAt || new Date().toISOString(),
    reach: p.reach, sets: p.sets, spacing: p.spacing, ...(item.force && p.unfair.length && { forced: { why: item.force, over: p.unfair } }),
  }, { 'demo.html': html, 'with.png': p.shots.with[1440], 'without.png': p.shots.without[1440], 'with-390.png': p.shots.with[390], 'without-390.png': p.shots.without[390], 'pair.png': p.pair })
  const pct = w => `${round(p.reach[w].changed * 100, 1)}% at ${w}`
  return { move, text: [
    `${old ? 'Replaced' : 'Added'} ${id} (${facet}), from ${sourceOf(move) || source.basis}`,
    `  reach  ${pct(1440)}, ${pct(390)} of the picture changes${p.reach[1440].distance / p.reach[1440].changed < 0.03 ? ', by a slight shift in tone' : ''}${p.scrolls ? ' where it differs most while scrolling' : ''} (how much, not how well)`,
    `  knobs  ${knobs.map(k => `--${k.name}`).join(', ')}`,
    ...proof.map(x => `  proof  ${x}`),
    ...warnings.concat(p.warnings).map(w => `  weak   ${w}`),
    `  pair   ${moveFile(store, id, 'pair.png')}`].join('\n') }
}

async function readSource(item, store, html, problems, warnings, proof) {
  if (!item.from) {
    if (!item.basis) problems.push('say where this comes from: --from <ref>[:decision], or --basis "general knowledge" if no site taught it to you.')
    return { url: null, ref: null, decision: null, basis: item.basis || null }
  }
  const [refName, decision = null] = item.from.split(':'), ref = store.ref(refName)
  const d = decision && named(ref, decision)
  if (decision && !d) problems.push(`${refName} has no decision ${decision}. It has: ${(ref.decisions || []).map(x => x.id).join(', ') || 'none; run magpie ablate ' + refName}`)
  if (d && widthsOf(ref).length > 1) proof.push(`${d.id} is the decision as it is at ${widthOf(ref, d)} wide${d.verdict ? ', and so is its verdict' : ''}`)
  if (d?.verdict ? d.verdict.pick !== 'with' : d?.earlier?.length && d.earlier.at(-1).pick !== 'with') warnings.push(lost(d, ref, refName))
  if (d?.moment) proof.push(`${d.id} ${scrolled(d, refName)}`)
  const read = f => { const x = f && path.join(store.home, 'refs', refName, f); return x && existsSync(x) ? readFileSync(x, 'utf8') : null }
  const draft = read(ref.draft || 'draft.html'), clean = read(ref.clean)
  if (!draft && !clean) warnings.push(`${refName} has no draft or clean file, so copying could not be checked.`)
  const dir = path.join(store.home, 'refs', refName, 'assets'), files = existsSync(dir) ? readdirSync(dir, { recursive: true }).filter(f => /\.svg$/i.test(f)).map(f => readFileSync(path.join(dir, String(f)), 'utf8')) : []
  for (const l of leaks(html, [draft, clean].filter(Boolean), { url: ref.url, files })) problems.push(`${l}. Rewrite it: a move carries the decision, never the material.`)
  if (draft) {
    const colours = h => new Set((facts(h).css.match(/#[0-9a-f]{3,8}\b|(?:rgb|hsl|oklch|oklab|lab)a?\([^()]*\)/gi) || []).map(normValue).filter(c => !/^#(.)\1+$|^#(..)\2\2$|,?0?\)$/.test(c))), theirs = colours(draft), same = [...colours(html)].filter(c => theirs.has(c))
    if (same.length) warnings.push(`uses the source's exact colour${same.length > 1 ? 's' : ''} ${same.slice(0, 4).join(', ')}. Keep the relationship, pick your own.`)
  }
  return { url: ref.url, ref: refName, decision: d?.id || decision }
}

/** Does a decision change nothing until the section is scrolled? Its reach at rest is then 0, which says nothing about how much it matters. */
const onlyScrolled = d => !!d.moment && !((d.reach?.score || 0) >= NOOP)
/** What a decision that shows while scrolling was judged on. */
function scrolled(d, name) {
  const { at } = d.moment, where = at < 0 ? `${-at}px before the section reaches the top` : `${at}px into the section`
  return `shows ${onlyScrolled(d) ? 'only' : 'most'} while scrolling. ${d.verdict ? 'Its verdict rests on' : `It has not been judged yet (magpie judge ${name} --only ${d.id}). There is`} one pair of pictures, taken ${where}, not on the movement itself.`
}

/** A decision that did not win, and what that is worth: it may have been an idea of the agent's own, or judged on pictures that have been taken again since. */
function lost(d, ref, name) {
  const { pick, why, at } = d.verdict || d.earlier.at(-1), own = d.origin === 'agent' && clip(d.title, 50), old = at && (!d.verdict || !d.width && Date.parse(runAt(ref, widthOf(ref, d))?.at) > Date.parse(at)) // ablate sets a verdict aside when its pictures change, but did not always
  const how = pick === 'same' ? `nobody saw a difference${own ? ` between the original and your own version, "${own}"` : ''}` : pick === 'rival' ? `another good choice was better${d.rival?.title ? `, "${clip(d.rival.title, 60)}"` : ''}` : own ? `your own version, "${own}", was better than the original` : 'the version without it was better'
  return `${d.id} did not win when it was judged: ${how}${why ? ` (${clip(why, 80)})` : ''}. ${pick === 'rival' ? 'Claim what the two have in common, or make the move about the winner.' : 'A move should be something that won.'}${old ? ` But that was ${at.slice(0, 16).replace('T', ' ')}, and ${name} has been ablated again since, so it may be outdated. Ask again: magpie judge ${name} --only ${d.id}` : ''}`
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
  print(`${moves.length} move${moves.length > 1 ? 's' : ''}\n${table([['id', 'facet', 'source', 'claim'], ...moves.map(m => [m.id, m.facet, sourceOf(m) || '-', whole(m.claim, 110)])])}${empty.length ? `\nNothing yet for: ${empty.join(', ')}` : ''}`, moves)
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
  let hint = '', about = '', scrolls = false, facet = flags.facet ? facetName(flags.facet) : ''
  if (flags.from) {
    const [name, id] = flags.from.split(':'), ref = store.ref(name), d = id && named(ref, id)
    if (id && !d) throw new UserError(`${name} has no decision ${id}. It has: ${(ref.decisions || []).map(x => x.id).join(', ') || 'none yet'}`)
    // What shows only while scrolling can only be stored as motion: at rest its pair would look the same.
    if (d) { scrolls = onlyScrolled(d) && (!facet || facet === 'motion'); facet ||= scrolls ? 'motion' : facetName(d.facet); about = d.origin === 'agent' ? `what the source does, against your own version "${d.title}"` : d.title; hint = `\nThe decision${widthsOf(ref).length > 1 ? `, at ${widthOf(ref, d)} wide` : ''}: ${about}${d.moment ? `\n  It ${scrolled(d, name)}` : ''}${d.why ? `\n  ${d.why}` : ''}\n${d.props.slice(0, 8).map(p => `  ${p.prop}: ${clip(p.from, 60)}, where ${d.origin === 'agent' ? 'your version without it had' : 'a generic page has'} ${clip(p.to, 60)}`).join('\n')}\nKeep the relationship. Choose your own values, names and words.` }
  }
  mkdirSync(path.dirname(base), { recursive: true })
  const start = scaffold(facet || 'type', about, { scrolls }); writeFileSync(files[0], start.html)
  writeFileSync(files[1], JSON.stringify({ name: '', facet, claim: '', effect: '', fails: '', knobs: start.knobs, ...(flags.from ? { from: flags.from } : { basis: '' }), note: '', demo: path.basename(files[0]) }, null, 2) + '\n')
  print(`${files[0]}   demo, started for ${start.kind === 'artwork' ? 'a picture beside words' : start.kind === 'scroll' ? 'something that shows only while scrolling' : `a ${start.kind} decision`}: edit the content, the base style and the one <style data-move> block\n${files[1]}   the claim: what it causes, what is seen, where it fails${hint}\nThen: magpie move add ${files[1]}`, { files })
}
