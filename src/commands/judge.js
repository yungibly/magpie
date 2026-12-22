import { randomInt } from 'node:crypto'
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pairSheet } from '../core/pairs.js'
import { UserError, clip, table } from '../core/util.js'

export default {
  name: 'judge', group: 'study', summary: 'Look at the ablation pairs blind and say which version is better',
  usage: `magpie judge <ref> [--max 10]                       lay the versions out, unlabelled and shuffled
magpie judge <ref> --only d6,d3                     ask about these again; the new verdict replaces the old one
magpie judge <ref> --answers 'q1=A:2:reason; q2=same; q3=C:1'
magpie judge <ref> --answers answers.json           {"q1": {"pick": "A", "strength": 2, "why": "…"}, "q2": "same"}

Answer with the letter of the best version, or same, with a strength of 1 (slight) to 3 (clear) and a short reason.
Two versions are the original and a generic one, or your own idea. A third is another good choice for the same decision:
it shows whether the site's own value matters or only the idea behind it.
Some questions show identical pictures on purpose, to show whether the judging can be trusted.
Answers are stored with each decision, and only then is it revealed which version was which.`,
  flags: {},
  async run(ctx) {
    const { args: [name], flags, store } = ctx
    if (!name) throw new UserError(`Which reference? Known: ${store.list('refs').join(', ') || 'none yet; start with magpie ablate <handle>'}`)
    const ref = store.ref(name)
    return flags.answers === undefined ? ask(ctx, ref) : answer(ctx, ref, String(flags.answers))
  },
}

const worth = d => (d.moment || d).reach?.score || 0
const KEY = 'round.json', LETTERS = ['A', 'B', 'C']
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a }

async function ask(ctx, ref) {
  const { store, flags } = ctx, dir = path.join(store.home, 'refs', ref.name), max = +(flags.max || 10)
  if (!(max >= 1 && max <= 40)) throw new UserError('--max takes 1 to 40.')
  const all = (ref.decisions || []).filter(d => d.pair && ['with', 'without'].every(k => existsSync(path.join(dir, d.pair[k]))))
  if (!all.length) throw new UserError(`${ref.name} has no pairs to judge yet. Make them with: magpie ablate ${ref.clean || ref.draft ? ref.name : `${ref.handle || '<handle>'} --as ${ref.name}`}`)
  const last = store.read('refs', ref.name, 'judge', KEY)?.items || [], only = flags.only && String(flags.only).split(/[\s,]+/).filter(Boolean).map(x => last.find(i => i.q === x && i.answer)?.decision || x), lost = only?.filter(id => !all.some(d => d.id === id))
  if (lost?.length) throw new UserError(`${lost.join(', ')} ${lost.length > 1 ? 'have' : 'has'} no pictures in ${ref.name}. Those that do: ${all.map(d => d.id).join(' ')}.`)
  const ready = only ? all.filter(d => only.includes(d.id)) : all.slice(0, max), pic = (d, k) => readFileSync(path.join(dir, k === 'rival' ? d.rival.picture : d.pair[k])), kinds = d => ['with', 'without', ...(d.rival && existsSync(path.join(dir, d.rival.picture)) ? ['rival'] : [])]
  // Asked about only a few, the identical pictures come from other decisions where possible, or they would give themselves away.
  const spare = all.filter(d => !ready.includes(d)), pool = shuffle([...(only && spare.length ? spare : ready)]).sort((a, b) => (a.pair.scale <= 0.5) - (b.pair.scale <= 0.5)), controls = pool.slice(0, only ? 1 : ready.length > 12 ? 3 : ready.length > 3 ? 2 : 1) // small pictures: a whole section twice over costs too much to look at
  let left = shuffle([...ready.map(d => ({ d, order: shuffle(kinds(d)) })), ...controls.map(d => ({ d, order: kinds(d).map(() => 'with'), control: true }))])
  rmSync(store.dir('refs', ref.name, 'judge'), { recursive: true, force: true }); const out = store.dir('refs', ref.name, 'judge'), files = [], items = []
  while (left.length) {
    const n = items.length, s = await pairSheet(left.map(({ d, order }) => ({ pics: order.map(k => pic(d, k)), label: k => `q${n + k + 1}${d.moment ? '  (a moment while scrolling)' : ''}`, tags: LETTERS.slice(0, order.length), need: order.length > 2 && d.pair.scale <= 0.5 ? 0.3 : d.pair.scale || 0.6 })), { maxHeight: 2000, order: true }), f = path.join(out, `sheet-${files.length + 1}.png`)
    writeFileSync(f, s.buf); items.push(...s.order.map(i => left[i])); left = left.filter((_, i) => !s.order.includes(i)); files.push({ file: f, from: n + 1, to: items.length })
  }
  store.write({ at: new Date().toISOString(), ablatedAt: ref.ablation?.at || null, only: !!only, items: items.map((x, i) => ({ q: `q${i + 1}`, decision: x.d.id, control: !!x.control, order: x.order })) }, 'refs', ref.name, 'judge', KEY)
  const three = items.filter(x => x.order.length > 2).length
  ctx.print(['Whoever has not seen the ablation table or its sheets judges better: hand over only these pictures if you can.',
    `${items.length} questions from ${ref.name}. The versions in each differ in one design decision, or not at all: ${controls.length > 1 ? 'a few questions show' : 'one question shows'} identical pictures.${three ? ` ${three} have three versions.` : ''}${!only && all.length > max ? ` ${all.length - max} more decisions were left out; raise --max to include them.` : ''}`,
    ...files.map(f => `  ${f.from === f.to ? `q${f.from}` : `q${f.from} to q${f.to}`}  ${f.file}`), '',
    'For each: which would you rather ship? Strength 1 slight, 2 plain, 3 clear, and the reason in a few words. Say "same" if you see no difference.',
    `then: magpie judge ${ref.name} --answers 'q1=A:2:calmer heading; q2=same; …'`].join('\n'), { ref: ref.name, questions: items.map((x, i) => ({ q: `q${i + 1}`, versions: LETTERS.slice(0, x.order.length) })), sheets: files })
}

/** Reads 'q1=A:2:reason; q2=same', or the same thing as JSON. Returns {answers: Map(q -> {pick, strength, why}), bad: [text]}. */
export function parseAnswers(text) {
  const norm = (pick, strength, why) => {
    const got = { a: 'A', b: 'B', c: 'C', same: 'same', none: 'same', equal: 'same', '=': 'same' }[String(pick ?? '').trim().toLowerCase()]
    return got ? { pick: got, strength: got === 'same' ? null : Math.min(3, Math.max(1, Math.round(+strength) || 1)), why: String(why ?? '').trim() } : null
  }
  const one = v => {
    if (v && typeof v === 'object') return norm(v.pick, v.strength, v.why ?? v.reason)
    const [pick, ...rest] = String(v).split(':'), scored = /^\s*[1-3]\s*$/.test(rest[0] ?? '')
    return norm(pick, scored ? rest[0] : 1, rest.slice(scored ? 1 : 0).join(':'))
  }
  const answers = new Map(), bad = []
  const put = (q, v) => { const k = String(q).trim().toLowerCase().replace(/^(\d+)$/, 'q$1'), a = one(v); if (/^q\d+$/.test(k) && a) answers.set(k, a); else bad.push(clip(`${q}=${typeof v === 'object' ? JSON.stringify(v) : v}`, 50)) }
  if (/^\s*[[{]/.test(text)) {
    let j; try { j = JSON.parse(text) } catch (e) { throw new UserError(`The answers are not valid JSON: ${e.message}`) }
    if (Array.isArray(j)) for (const x of j) put(x.q ?? x.id ?? x.question, x); else for (const [q, v] of Object.entries(j)) put(q, v)
  } else for (const part of text.split(/[;,\n]\s*(?=q?\d+\s*=)/i).map(s => s.trim().replace(/;$/, '')).filter(Boolean)) { const i = part.indexOf('='); if (i < 0) bad.push(clip(part, 50)); else put(part.slice(0, i), part.slice(i + 1)) }
  return { answers, bad }
}

async function answer(ctx, ref, given) {
  const { store } = ctx, round = store.read('refs', ref.name, 'judge', KEY); if (!round) throw new UserError(`There is no open round for ${ref.name}. Lay the pairs out first: magpie judge ${ref.name}`)
  if (round.ablatedAt && ref.ablation?.at !== round.ablatedAt) throw new UserError(`${ref.name} was ablated again after these pairs were laid out, so the answers no longer fit. Start a new round: magpie judge ${ref.name}`)
  if (round.items.every(i => i.answer)) throw new UserError(`This round has been answered and revealed already, so new answers would not be blind. Start another: magpie judge ${ref.name}`)
  const { answers, bad } = parseAnswers(!/=|^\s*[[{]/.test(given) && existsSync(given) ? readFileSync(given, 'utf8') : given)
  const letters = i => LETTERS.slice(0, i.order.length), extra = [...answers].filter(([q, v]) => !round.items.some(i => i.q === q && (v.pick === 'same' || letters(i).includes(v.pick)))).map(([q, v]) => `${q}=${v.pick}`)
  if (bad.length || extra.length || !answers.size) throw new UserError(`Could not read ${[...bad, ...extra].join(', ') || 'any answer'}. Nothing was recorded. Write them as: q1=A:2:reason; q2=same`)
  for (const i of round.items) if (answers.has(i.q)) i.answer = answers.get(i.q)
  const missing = round.items.filter(i => !i.answer); round.answeredAt = new Date().toISOString(); store.write(round, 'refs', ref.name, 'judge', KEY)
  if (missing.length) return ctx.print(`Noted ${answers.size}. Still to answer: ${missing.map(i => i.q).join(' ')}. Nothing is revealed until all of them are in.`, { missing: missing.map(i => i.q) })

  const at = round.answeredAt, real = round.items.filter(i => !i.control), controls = round.items.filter(i => i.control), fooled = controls.filter(i => i.answer.pick !== 'same'), fresh = store.ref(ref.name), guess = fooled.length > controls.length / 2
  const verdicts = new Map(real.map(({ decision, order, answer: v }) => [decision, { pick: v.pick === 'same' ? 'same' : order[LETTERS.indexOf(v.pick)], strength: v.strength, why: v.why, at, against: order.filter(k => k !== 'with') }]))
  const sided = real.filter(i => i.answer.pick !== 'same'), tally = LETTERS.map(l => sided.filter(i => i.answer.pick === l).length), habit = LETTERS[tally.indexOf(Math.max(...tally))]
  for (const d of fresh.decisions) if (verdicts.has(d.id)) { const was = d.verdict, earlier = guess ? null : was && [...(was.earlier || []), { pick: was.pick, strength: was.strength, at: was.at }].slice(-5); d.verdict = { ...verdicts.get(d.id), ...(earlier && { earlier }) } }
  if (!round.only) fresh.judged = { at, pairs: real.length, controls: controls.length, fooled: fooled.length, sided: sided.length, sides: Object.fromEntries(LETTERS.map((l, i) => [l, tally[i]])) }
  if (!guess) store.saveRef(fresh) // a guess must not replace what someone saw
  const list = fresh.decisions.filter(d => verdicts.has(d.id)).sort((a, b) => (b.verdict.strength || 0) - (a.verdict.strength || 0) || worth(b) - worth(a)), brief = pick => list.filter(d => d.verdict.pick === pick).map(d => ({ id: d.id, facet: d.facet, title: d.title, verdict: d.verdict }))
  ctx.print(reveal(ref.name, { list, controls, fooled, sided, tally, habit }), { ref: ref.name, judged: real.length, controls: controls.length, fooled: fooled.length, recorded: !guess, better: brief('with'), generic: brief('without'), rival: brief('rival'), same: brief('same') })
}

/** A slight preference is a lead, not a verdict, and never turns into advice. */
function reveal(name, { list, controls, fooled, sided, tally, habit }) {
  const most = Math.max(...tally), other = d => (d.origin === 'agent' ? 'your version' : 'generic'), won = d => ({ with: 'original', without: other(d), rival: d.rival?.title || 'the other choice', same: 'same' })[d.verdict.pick]
  const word = { with: 'original', without: 'generic', rival: 'other choice', same: 'same' }, before = d => (d.verdict.earlier?.length ? `earlier: ${d.verdict.earlier.map(e => `${e.pick === 'without' ? other(d) : word[e.pick]} ${'+'.repeat(e.strength || 0)}`.trim()).join(', ')}` : '')
  const rows = (l, extra) => table(l.map(d => ['  ' + d.id, '+'.repeat(d.verdict.strength || 0), clip(d.title, 60) + (d.origin === 'agent' ? ' (yours)' : ''), ...(extra ? [clip(extra(d), 48)] : []), d.verdict.why ? `"${clip(d.verdict.why, 80)}"` : '', before(d)]))
  const plain = p => list.filter(d => d.verdict.pick === p && d.verdict.strength >= 2), good = plain('with'), tough = good.filter(d => d.verdict.against.includes('rival')), easy = good.filter(d => !tough.includes(d)), slight = list.filter(d => d.verdict.strength === 1), even = list.filter(d => d.verdict.pick === 'same')
  const out = [`${name}: ${list.length} decision${list.length > 1 ? 's' : ''} judged blind. + slight, ++ plain, +++ clear.`]
  out.push(!fooled.length ? `Controls: ${controls.length > 1 ? `all ${controls.length} sets of identical pictures were` : 'the identical pictures were'} called the same.`
    : `Controls: a side was picked on ${fooled.length} of ${controls.length} sets of identical pictures (${fooled.map(i => `${i.q} ${'+'.repeat(i.answer.strength)}`).join(', ')}). ${fooled.length > controls.length / 2 ? 'This judge was guessing, so nothing was recorded. Ask another.' : 'Read verdicts of that strength or less as noise.'}`)
  if (sided.length >= 7 && most / sided.length > 0.85) out.push(`${most} of ${sided.length} picks were ${habit}. The places were random, so that looks like a habit.`)
  if (tough.length) out.push('', 'The original beat both the generic version and another good choice, so the value itself matters:', rows(tough, d => `over: ${d.rival?.title || 'another choice'}`))
  if (easy.length) out.push('', `The original beat ${easy.every(d => d.origin === 'agent') ? 'your version, so your idea holds: this is part of why it works' : 'the only other version shown'}:`, rows(easy))
  const rival = plain('rival'), dull = plain('without'), mine = dull.filter(d => d.origin === 'agent'), stock = dull.filter(d => d.origin !== 'agent')
  if (rival.length) out.push('', 'Another good choice won, so the idea may hold but this value is not special:', rows(rival, d => `won: ${d.rival?.title || ''}`))
  if (stock.length) out.push('', 'The generic version won, so the original gains nothing here in this judge\'s eyes:', rows(stock))
  if (mine.length) out.push('', 'Your version won over the original:', rows(mine))
  if (slight.length) out.push('', 'Only a slight preference. A lead, not a verdict; do not act on it alone:', rows(slight, d => `for: ${won(d)}`))
  if (even.length) out.push('', 'No difference seen:', rows(even))
  const doubt = [...new Set([...slight, ...stock.filter(d => d.verdict.strength < 3)])], best = [...tough, ...easy][0]
  if (doubt.length || best) out.push('')
  if (doubt.length) out.push(`To settle ${doubt.length > 1 ? 'these' : 'it'}, let someone else look: magpie judge ${name} --only ${doubt.map(d => d.id).join(',')}`)
  if (best) out.push(`To keep one as a move: magpie move new <file> --from ${name}:${best.id}`)
  return out.join('\n')
}
