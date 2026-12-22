import { writeFileSync, readFileSync } from 'node:fs'
import { UserError } from '../core/util.js'
import { sheet } from '../core/image.js'
import { STARTER_HINT, facetName, listMoves, moveFile, search, sourceOf, whole } from '../core/library.js'

const FEW = 14 // up to here, naming every other move costs less than missing one

export default {
  name: 'find', group: 'library', summary: 'Search the moves for a need, in plain words.',
  usage: `magpie find "<need>" [--facet type] [--n 5] [--sheet]
    --sheet  one image with every result's with/without pair
Matches words, not meaning: describe the problem as well as the look ("menu gets lost on the panel").
In a small library the moves that did not match are named too, so you can judge for yourself.`,
  flags: { bool: ['sheet'] },
  async run({ args, flags, store, print }) {
    const need = args.join(' ').trim(), facet = flags.facet && facetName(flags.facet), n = Math.max(1, parseInt(flags.n) || 5)
    if (!need && !facet) throw new UserError('What do you need? magpie find "make the main action obvious"')
    const all = listMoves(store); if (!all.length) throw new UserError(`No moves yet. ${STARTER_HINT}`)
    const pool = all.filter(m => !facet || m.facet === facet), where = facet ? ` in ${facet}` : ''
    if (!pool.length) return print(`Nothing is stored for ${facet} yet.`, { hits: [], also: [] })
    const hits = need ? search(all, need, { facet, n: Infinity }) : pool.map(move => ({ move, score: 0, matched: [] })), shown = hits.slice(0, n).filter(h => flags.n || h.score >= 0.3 * hits[0].score)
    const rest = pool.filter(m => !shown.some(h => h.move === m)), also = rest.length <= FEW ? rest : [], left = hits.length - shown.length
    const lines = shown.length ? shown.flatMap(({ move: m, caution }, i) => [
      `${i + 1}. ${m.id}  (${m.facet}${sourceOf(m) ? `, ${sourceOf(m)}` : ''})`,
      ...(m.note ? [`   kept because: "${whole(m.note, 160)}"`] : []),
      `   ${whole(m.claim, 240)}`, `   ${caution ? `CAREFUL, you mentioned ${caution.join(', ')}. It fails` : 'fails'} when: ${whole(m.fails, 180)}`]) : [`No move${where} shares a word with "${need}".`]
    let image
    if (flags.sheet && shown.length) {
      const cells = shown.flatMap(({ move: m }) => ['with', 'without'].map(k => ({ buf: readFileSync(moveFile(store, m.id, `${k}.png`)), label: `${m.id}: ${k}` })))
      image = store.file('sheets', 'find.png'); writeFileSync(image, await sheet(cells, { cols: 2, maxCell: 560 })); lines.push(`Pairs: ${image}`)
    }
    if (also.length) lines.push(shown.length ? 'Also here:' : `All ${pool.length} there are${where}, since words are all it can match:`, ...also.map(m => `   ${m.id}  (${m.facet})  ${whole(m.claim, 130)}`))
    else if (left > 0) lines.push(`${left} weaker match${left > 1 ? 'es' : ''} left out (--n ${hits.length}).`)
    else if (!shown.length) lines.push(`Try the problem in other words, or see all ${pool.length}: magpie move list${facet ? ` --facet ${facet}` : ''}`)
    print(lines.concat(`Code and knobs: magpie move show ${(shown[0]?.move || also[0])?.id || '<id>'}`).join('\n'), { hits: shown.map(h => ({ id: h.move.id, facet: h.move.facet, score: +h.score.toFixed(3), matched: h.matched, caution: h.caution, claim: h.move.claim, fails: h.move.fails, note: h.move.note })), also: also.map(m => m.id), image })
  },
}
