import { writeFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { privateBrowser } from '../core/browser.js'
import { sheet } from '../core/image.js'
import { review, codeSize, withFonts } from '../core/distil-check.js'
import { nameOf, rewording } from '../core/distil-facts.js'
import { excuses } from '../core/distil-pictures.js'
import { elsewhen } from '../core/distil-lost.js'
import { sticking } from '../core/distil-room.js'
import { honest, lacking } from '../core/distil-gaps.js'
import { UserError, table } from '../core/util.js'

export default {
  name: 'check', group: 'study', summary: 'Compare your rewrite (clean.html) with the reference shots and say what is off, and why',
  usage: `magpie check <ref> [--file path] [--width N] [--all]

Renders clean.html if there is one, otherwise draft.html (or --file), at every width of the reference.
Never visits the site. Findings come largest first and name the element in your file and the property to look at;
a wrong margin is reported where it starts, not for everything below it. What is only built differently is counted apart.
The section's outermost element needs data-ref-root; without it the whole body is compared.
Parts that move by themselves are scored apart, since your version may be at another moment.
A thin line or a dot hardly changes a score. If one is gone it is named, and the score stays as it is.
Sticky parts count twice: at rest, as in the shots, and where they are when the page is opened. If they stick at once,
the room above the section is missing; the draft keeps it as a commented margin-top on body.

--width  only this width, with a larger comparison image
--all    every finding instead of the first 14`,
  flags: { bool: ['all'] },
  async run(ctx) {
    const { store, flags } = ctx, [name] = ctx.args, ref = store.ref(name || ''), dir = path.join(store.home, 'refs', ref.name), known = store.read('refs', ref.name, 'facts.json')
    if (!known) throw new UserError(`${ref.name} has no shots to compare with yet. Take it first: magpie take ${ref.handle || '<handle>'} --as ${ref.name}`)
    const file = flags.file ? path.resolve(flags.file) : [ref.clean || 'clean.html', ref.draft].filter(Boolean).map(f => path.join(dir, f)).find(existsSync)
    if (!file || !existsSync(file)) throw new UserError(flags.file ? `There is no file at ${file}.` : `${ref.name} has neither clean.html nor draft.html.`)
    const widths = flags.width ? [+flags.width] : ref.widths
    if (flags.width && !known.widths[widths[0]]) throw new UserError(`${ref.name} was taken at ${ref.widths.join(', ')}. For another width, take it again with --widths.`)

    const browser = await privateBrowser(); let r
    try { r = await review(browser, { dir, file, widths, known, draft: file === path.join(dir, ref.draft || 'draft.html'), html: withFonts(file, path.join(dir, ref.draft || 'draft.html')) }) } finally { await browser.close() }
    // Show the widest and the worst; four rows would be too small to read.
    const worst = [...r.widths].sort((a, b) => a.score - b.score)[0], rows = [...new Set([r.widths[0], worst])], label = path.basename(file), out = path.join(dir, 'check.png')
    writeFileSync(out, await sheet(rows.flatMap(w => [{ buf: w.ref, label: `original ${w.width}` }, { buf: w.shot, label: `${label} ${w.width}` }, { buf: w.heat, label: 'difference in red' }]), { cols: 3, maxCell: rows.length > 1 ? 800 : 1500 }))

    const size = codeSize(readFileSync(file, 'utf8')), src = known.source, less = Math.round((1 - size.declarations / src.declarations) * 100), blocked = [...new Set(r.widths.flatMap(w => w.blocked))]
    const list = r.findings.filter(f => f.looks), built = r.findings.filter(f => !f.looks), pictures = r.widths.flatMap(w => w.pictures), shown = flags.all ? list : list.slice(0, 14), at = f => f.widths.length === widths.length ? (widths.length > 1 ? 'every width' : '') : `at ${f.widths.join(', ')}`
    const who = f => f.who.length ? nameOf(f.who[0]) + (f.who.length > 1 ? ` and ${f.who.length - 1} more` : '') : 'section'
    const result = { file, at: new Date().toISOString(), widths: r.widths.map(({ width, score, structure, changed, distance, still, apart, words, size, want, reworded }) => ({ width, score: +score.toFixed(4), structure: +structure.toFixed(4), changed: +changed.toFixed(4), distance: +distance.toFixed(4), still, apart, words, size, want, ...(reworded.length && { reworded }) })), code: { ...size, source: src }, sheet: out,
      findings: list.map(f => ({ element: who(f), what: f.what, look: f.prop, widths: f.widths, weight: Math.round(f.weight) })), built: built.map(f => ({ element: who(f), what: f.what, widths: f.widths })), pictures }
    if (!flags.width && path.dirname(file) === dir) store.saveRef({ ...store.ref(ref.name), clean: existsSync(path.join(dir, 'clean.html')) ? 'clean.html' : null, check: { ...result, findings: result.findings.slice(0, 20) } })
    ctx.print([`${ref.name}: ${label} against ${widths.length} shot${widths.length > 1 ? 's' : ''} of the original`, '',
      table([['width', 'alike', ''], ...r.widths.map(w => [w.width, w.score.toFixed(3), `${honest(w.words, ref.omitted)}${Math.abs(w.tall) > 1 ? `; ${Math.round(w.size[1])}px tall, should be ${Math.round(w.want[1])}px` : ''}${w.found ? '' : '; no element has data-ref-root, so the whole body was compared'}`])]), lacking(ref.omitted), ...excuses(pictures), ...sticking(r.widths), ...rewording(r.widths), ...elsewhen(r.widths), '',
      list.length ? 'what looks different, largest first' : r.widths.some(w => w.score < 0.98) ? 'no single cause found, yet the pictures differ: open the sheet' : r.widths.some(w => w.still !== null) ? 'nothing looks different in what stands still' : 'nothing looks different', ...shown.map((f, i) => `${String(i + 1).padStart(3)}  ${who(f)}: ${f.what}${f.prop && !f.what.startsWith(f.prop) ? `  [${f.prop}]` : ''}${at(f) ? `  (${at(f)})` : ''}`), list.length > shown.length ? `     and ${list.length - shown.length} smaller ones (--all)` : null,
      ...(built.length ? ['', `built differently but looks the same: ${built.length} ${built.length > 1 ? 'places' : 'place'} (boxes, wrappers, spacing). Nothing to do${flags.all ? ':' : '; --all lists them'}`, ...(flags.all ? built.map(f => `     ${who(f)}: ${f.what}${at(f) ? `  (${at(f)})` : ''}`) : [])] : []), '',
      blocked.length ? `not loaded: ${blocked.slice(0, 3).join(', ')} (a reference has to stand alone)` : null,
      `code   ${size.declarations} declarations, ${size.classes} classes, ${size.elements} elements; the page itself: ${src.declarations}, ${src.classes}, ${src.elements} (${less >= 0 ? `${less}% fewer` : `${-less}% more`} declarations)`,
      `sheet  ${out}`].filter(x => x !== null).join('\n'), result)
  },
}
