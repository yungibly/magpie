import { writeFileSync, readFileSync } from 'node:fs'
import { UserError, clip } from '../core/util.js'
import { sheet } from '../core/image.js'
import { STARTER_HINT, facetName, listMoves, moveFile, search, sourceOf } from '../core/library.js'

export default {
  name: 'find', group: 'library', summary: 'Search the moves for a need, in plain words.',
  usage: `magpie find "<need>" [--facet type] [--n 5] [--sheet]
    --sheet  one image with every result's with/without pair
Matches words, not meaning: describe the problem as well as the look ("menu gets lost on the panel").`,
  flags: { bool: ['sheet'] },
  async run({ args, flags, store, print }) {
    const need = args.join(' ').trim(), facet = flags.facet && facetName(flags.facet), n = Math.max(1, parseInt(flags.n) || 5)
    if (!need && !facet) throw new UserError('What do you need? magpie find "make the main action obvious"')
    const all = listMoves(store); if (!all.length) throw new UserError(`No moves yet. ${STARTER_HINT}`)
    const pool = all.filter(m => !facet || m.facet === facet)
    const hits = need ? search(all, need, { facet, n: Infinity }) : pool.map(move => ({ move, score: 0, matched: [] })), shown = hits.slice(0, n).filter(h => flags.n || h.score >= 0.3 * hits[0].score)
    if (!shown.length) return print(`Nothing matches "${need}"${facet ? ` in ${facet}` : ''}. ${pool.length ? `There are ${pool.length} moves${facet ? ` in ${facet}` : ''}: ${pool.slice(0, 12).map(m => m.id).join(', ')}${pool.length > 12 ? ', …' : ''}` : `Nothing is stored for ${facet} yet.`}`, { hits: [] })
    const lines = shown.flatMap(({ move: m, caution }, i) => [
      `${i + 1}. ${m.id}  (${m.facet}${sourceOf(m) ? `, ${sourceOf(m)}` : ''})`,
      ...(m.note ? [`   kept because: "${clip(m.note, 140)}"`] : []),
      `   ${clip(m.claim, 210)}`, `   ${caution ? `CAREFUL, you mentioned ${caution.join(', ')}. It fails` : 'fails'} when: ${clip(m.fails, 150)}`])
    let image
    if (flags.sheet) {
      const cells = shown.flatMap(({ move: m }) => ['with', 'without'].map(k => ({ buf: readFileSync(moveFile(store, m.id, `${k}.png`)), label: `${m.id}: ${k}` })))
      image = store.file('sheets', 'find.png'); writeFileSync(image, await sheet(cells, { cols: 2, maxCell: 560 })); lines.push(`Pairs: ${image}`)
    }
    if (hits.length > shown.length) lines.push(`${hits.length - shown.length} weaker matches left out (--n ${hits.length}).`)
    print(lines.concat(`Code and knobs: magpie move show ${shown[0].move.id}`).join('\n'), { hits: shown.map(h => ({ id: h.move.id, facet: h.move.facet, score: +h.score.toFixed(3), matched: h.matched, caution: h.caution, claim: h.move.claim, fails: h.move.fails, note: h.move.note })), image })
  },
}
