import { randomInt } from 'node:crypto'
import { writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pairSheet } from '../core/pairs.js'
import { UserError, clip, table } from '../core/util.js'

export default {
  name: 'judge', group: 'study', summary: 'Look at the ablation pairs blind and say which side is better',
  usage: `magpie judge <ref> [--max 10]                       lay out the pairs, unlabelled and shuffled
magpie judge <ref> --answers 'q1=A:2:reason; q2=same; q3=B:1'
magpie judge <ref> --answers answers.json           {"q1": {"pick": "A", "strength": 2, "why": "…"}, "q2": "same"}

Answer A, B or same for each pair, with a strength of 1 (slight) to 3 (clear) and a short reason.
Some pairs are identical on purpose, to show whether the judging can be trusted.
Answers are stored with each decision, and only then is it revealed which side was the original.`,
  flags: {},
  async run(ctx) {
    const { args: [name], flags, store } = ctx
    if (!name) throw new UserError(`Which reference? Known: ${store.list('refs').join(', ') || 'none yet; start with magpie ablate <handle>'}`)
    const ref = store.ref(name)
    return flags.answers === undefined ? ask(ctx, ref) : answer(ctx, ref, String(flags.answers))
  },
}

const KEY = 'round.json'
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a }

async function ask(ctx, ref) {
  const { store, flags } = ctx, dir = path.join(store.home, 'refs', ref.name), max = +(flags.max || 10)
  if (!(max >= 1 && max <= 40)) throw new UserError('--max takes 1 to 40.')
  const all = (ref.decisions || []).filter(d => d.pair && ['with', 'without'].every(k => existsSync(path.join(dir, d.pair[k])))), ready = all.slice(0, max)
  if (!ready.length) throw new UserError(`${ref.name} has no pairs to judge yet. Make them with: magpie ablate ${ref.clean || ref.draft ? ref.name : `${ref.handle || '<handle>'} --as ${ref.name}`}`)
  const pic = (d, k) => readFileSync(path.join(dir, d.pair[k])), controls = shuffle([...ready]).slice(0, ready.length > 12 ? 3 : ready.length > 3 ? 2 : 1)
  const items = shuffle([...ready.map(d => ({ d, a: randomInt(2) ? 'with' : 'without' })), ...controls.map(d => ({ d, a: 'with', control: true }))])
  const pairs = items.map((x, i) => ({ pics: [pic(x.d, x.a), pic(x.d, x.control ? x.a : x.a === 'with' ? 'without' : 'with')], label: `q${i + 1}`, tags: ['A', 'B'], need: x.d.pair.scale || 0.6 }))
  rmSync(store.dir('refs', ref.name, 'judge'), { recursive: true, force: true }); const out = store.dir('refs', ref.name, 'judge'), files = []
  for (let from = 0; from < pairs.length;) { const s = await pairSheet(pairs.slice(from), { maxHeight: 2000 }), f = path.join(out, `sheet-${files.length + 1}.png`); writeFileSync(f, s.buf); files.push({ file: f, from: from + 1, to: from + s.count }); from += s.count }
  store.write({ at: new Date().toISOString(), ablatedAt: ref.ablation?.at || null, items: items.map((x, i) => ({ q: `q${i + 1}`, decision: x.d.id, control: !!x.control, a: x.a })) }, 'refs', ref.name, 'judge', KEY)
  ctx.print([`${items.length} pairs from ${ref.name}. In each, A and B differ in one design decision, or not at all: a few are identical.${all.length > max ? ` ${all.length - max} more pairs were left out; raise --max to include them.` : ''}`,
    ...files.map(f => `  q${f.from} to q${f.to}  ${f.file}`), '',
    'For each pair: which would you rather ship, A or B? Strength 1 slight, 2 plain, 3 clear, and the reason in a few words. Say "same" if you see no difference.',
    'Someone who has not read the ablation table judges better: give them only the pictures.',
    `then: magpie judge ${ref.name} --answers 'q1=A:2:calmer heading; q2=same; q3=B:1:groups read faster'`].join('\n'), { ref: ref.name, questions: items.map((_, i) => `q${i + 1}`), sheets: files })
}

/** Reads 'q1=A:2:reason; q2=same', or the same thing as JSON. Returns {answers: Map(q -> {pick, strength, why}), bad: [text]}. */
export function parseAnswers(text) {
  const norm = (pick, strength, why) => {
    const got = { a: 'A', b: 'B', same: 'same', none: 'same', equal: 'same', '=': 'same' }[String(pick ?? '').trim().toLowerCase()]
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
  const extra = [...answers.keys()].filter(q => !round.items.some(i => i.q === q)); if (bad.length || extra.length || !answers.size) throw new UserError(`Could not read ${[...bad, ...extra].join(', ') || 'any answer'}. Nothing was recorded. Write them as: q1=A:2:reason; q2=same`)
  for (const i of round.items) if (answers.has(i.q)) i.answer = answers.get(i.q)
  const missing = round.items.filter(i => !i.answer); round.answeredAt = new Date().toISOString(); store.write(round, 'refs', ref.name, 'judge', KEY)
  if (missing.length) return ctx.print(`Noted ${answers.size}. Still to answer: ${missing.map(i => i.q).join(' ')}. Nothing is revealed until all of them are in.`, { missing: missing.map(i => i.q) })

  const at = round.answeredAt, real = round.items.filter(i => !i.control), controls = round.items.filter(i => i.control), fooled = controls.filter(i => i.answer.pick !== 'same')
  const verdicts = new Map(real.map(({ decision, a, answer: v }) => [decision, { pick: v.pick === 'same' ? 'same' : (v.pick === 'A') === (a === 'with') ? 'with' : 'without', strength: v.strength, why: v.why, at }]))
  const sided = real.filter(i => i.answer.pick !== 'same'), onA = sided.filter(i => i.answer.pick === 'A').length
  const fresh = store.ref(ref.name); for (const d of fresh.decisions) if (verdicts.has(d.id)) d.verdict = verdicts.get(d.id)
  fresh.judged = { at, pairs: real.length, controls: controls.length, fooled: fooled.length, onA, sided: sided.length }; store.saveRef(fresh)
  const list = pick => fresh.decisions.filter(d => verdicts.get(d.id)?.pick === pick).sort((a, b) => (b.verdict.strength || 0) - (a.verdict.strength || 0) || (b.reach?.score || 0) - (a.reach?.score || 0))
  const [good, dull, even] = ['with', 'without', 'same'].map(list), brief = d => ({ id: d.id, facet: d.facet, title: d.title, verdict: d.verdict })
  ctx.print(reveal(ref.name, { good, dull, even, real, controls, fooled, sided, onA }), { ref: ref.name, ...fresh.judged, better: good.map(brief), generic: dull.map(brief), same: even.map(brief) })
}

function reveal(name, { good, dull, even, real, controls, fooled, sided, onA }) {
  const rows = l => table(l.map(d => ['  ' + d.id, '+'.repeat(d.verdict.strength || 0), clip(d.title, 64), d.verdict.why ? `"${clip(d.verdict.why, 90)}"` : '']))
  const out = [`${name}: ${real.length} decisions judged blind.`], share = sided.length ? onA / sided.length : 0.5
  out.push(!fooled.length ? `Controls: ${controls.length > 1 ? `all ${controls.length} identical pairs were` : 'the identical pair was'} called the same.`
    : `Controls: a side was picked on ${fooled.length} of ${controls.length} identical pairs (${fooled.map(i => `${i.q} ${'+'.repeat(i.answer.strength)}`).join(', ')}). ${fooled.length > controls.length / 2 ? 'This judge was guessing: set the round aside and ask another.' : 'Read verdicts of that strength or less as noise.'}`)
  if (sided.length >= 7 && (share > 0.85 || share < 0.15)) out.push(`${Math.max(onA, sided.length - onA)} of ${sided.length} picks were on side ${share > 0.5 ? 'A' : 'B'}. The sides were random, so that looks like a habit.`)
  if (good.length) out.push('', `The designed version was better (${good.length}). These earn their place:`, rows(good))
  if (dull.length) out.push('', `The generic version was better (${dull.length}). Do not copy these:`, rows(dull))
  if (even.length) out.push('', `No difference seen (${even.length}). Safe to leave out:`, rows(even))
  const best = good.find(d => d.verdict.strength >= 2); if (best) out.push('', `next: magpie move new <file> --from ${name}:${best.id}   to keep that decision as a move`)
  return out.join('\n')
}
