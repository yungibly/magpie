import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { UserError, clip, table } from '../core/util.js'
import { privateBrowser } from '../core/browser.js'
import { CLOSE, NEAR, VERSION, likeness, open, print as fingerprint } from '../core/similarity.js'

const RANK = { 'too close': 2, leaning: 1, inspired: 0 }
const CHANGE = {
  palette: f => `Keep how light and dark relate, and where the strong colour sits. Turn its hue at least 40 degrees from ${f.loudest || 'theirs'} and derive the tints again from yours.`,
  type: f => f.family?.length ? `Choose another typeface than ${f.family[0]}, then set tracking and line height again by eye: theirs were fitted to that face.` : 'Set your own scale: another base size or ratio, and tracking fitted to your typeface.',
  layout: () => 'Change the order, the column split or which side leads in that section. Start from your content, not from their boxes.',
  spacing: () => 'Pick your own step and rebuild the gaps from it. Keep the ratios if they are the point; drop the exact numbers.',
  copy: () => 'Rewrite those lines from scratch.',
  assets: () => 'Remove them and draw or commission your own. Nothing from the source may ship.',
  code: () => 'Rewrite those rules and names by hand. Pasted code carries their design with it.',
}

export default {
  name: 'similar', group: 'library', summary: 'Originality check: is a finished design too close to one of its sources?',
  usage: `magpie similar <file.html|url> [--ref <name|file|url>]… [--fresh]
    Compares palette, type, layout, spacing, copy, assets and code with every reference, or with those you name.
    Scores run 0 to 1 and count only unusual evidence: ${NEAR} is near, ${CLOSE} is close. White pages, Inter and 8px steps never count.
    A page scores 1 against itself. "not measured" means one side has too little to judge by: it is not a zero.
    inspired: fine. leaning: two facets from one source, move one. too close: three facets, or any copied words, pictures or code.
    --fresh  read the references again instead of using their stored fingerprints`,
  flags: { bool: ['fresh'], multi: ['ref'] },
  async run({ args, flags, store, print, note }) {
    if (!args[0]) throw new UserError('Which design? magpie similar <file.html|url>')
    const design = locate(args[0]), skipped = [], named = (flags.ref || []).flatMap(r => /^https?:|\.html?$/.test(r) ? [r] : r.split(',')).concat(args.slice(1))
    const refs = (named.length ? named : store.list('refs')).map(n => source(store, n, skipped, !!named.length)).filter(Boolean)
    if (!refs.length) throw new UserError(skipped.length ? `Nothing to compare with: ${skipped.map(told).join('; ')}` : 'There are no references yet. Take one first (magpie take <handle> --as <name>), or name a page: --ref <file|url>')
    const browser = await privateBrowser(), results = [], gaps = []; let mine
    try {
      mine = await fingerprint(browser, design.url).catch(e => { throw new UserError(`Could not render ${args[0]}: ${clip(e.message, 200)}`) })
      if (!mine.text.length && !mine.sections.length) throw new UserError(`${args[0]} rendered empty, so there is nothing to compare.`)
      const queue = [...refs]
      await Promise.all((refs.every(r => r.file) ? [0, 1] : [0]).map(async () => { // websites are visited one at a time
        for (let r; (r = queue.shift());) try { const theirs = await cached(store, browser, r, flags.fresh); results.push({ name: r.name, ...likeness(mine, theirs) }); if (theirs.unread?.length) gaps.push(`${pics(theirs.unread.length)} of ${r.name} (${files(theirs.unread)})`) } catch (e) { if (e instanceof UserError) throw e; skipped.push({ name: r.name, why: `could not be read: ${clip(e.message, 120)}` }) } }))
    } finally { await browser.close() }
    if (!results.length) throw new UserError(`No reference could be read: ${skipped.map(told).join('; ')}`)
    const weight = r => RANK[r.verdict] * 100 + Object.values(r.facets).reduce((s, f) => s + (f.level === 'close' ? 5 : f.level === 'near' ? 2 : 0) + f.score, 0)
    results.sort((a, b) => weight(b) - weight(a))
    const top = results[0], shown = results.slice(0, 4), facets = Object.keys(top.facets)
    const cell = f => f.score === null ? 'not measured' : `${f.score.toFixed(2)}${f.level === 'far' ? '' : ` ${f.level.toUpperCase()}`}`, known = r => facets.filter(k => r.facets[k].score !== null)
    const flag = f => f.level === 'close' || f.level === 'near', blank = facets.filter(k => top.facets[k].score === null), or = l => l.length > 1 ? `${l.slice(0, -1).join(', ')} or ${l.at(-1)}` : l[0]
    // What was left out belongs in the verdict, or a clean one is read as more than it is.
    const partial = [skipped.length && `compared with ${results.length} of ${results.length + skipped.length} references, not with ${or(skipped.map(s => s.name))}`, blank.length && `judged on ${known(top).length} of ${facets.length} facets`].filter(Boolean)
    // With this much unknown, "inspired" is only what is left when nothing could be proved.
    const doubt = top.verdict === 'inspired' && results.find(r => open(r.facets))
    const unseen = mine.unread.length && `${pics(mine.unread.length)} on your page did not load, so nothing was compared with ${mine.unread.length > 1 ? 'them' : 'it'}: ${files(mine.unread)}`
    const flagged = results.filter(r => Object.values(r.facets).some(flag)).slice(0, 3)
    print([
      `Verdict: ${top.verdict.toUpperCase()}${top.verdict === 'inspired' ? (unseen || skipped.length || doubt ? ' AS FAR AS IT GOES' : '') : ` ${top.verdict === 'leaning' ? 'on' : 'to'} ${top.name}`}. ${top.reason[0].toUpperCase() + top.reason.slice(1)}.${partial.length ? ` ${partial.join('; ').replace(/^./, c => c.toUpperCase())}.` : ''}`,
      ...(doubt ? [`NOT SURE: the layout could not be measured against ${doubt.name}, and other things are close. If the layout is the same too, your page leans on it. Open both side by side.`] : []),
      ...(unseen ? [`NOT CHECKED: ${unseen}. Fix the path and run it again.`] : []),
      table([['', ...shown.map(r => clip(r.name, 26))], ...facets.map(k => [k, ...shown.map(r => cell(r.facets[k]))])]),
      ...(results.length > shown.length ? [`  ${results.length - shown.length} more compared, none closer: ${clip(results.slice(4).map(r => r.name).join(', '), 120)}`] : []),
      ...flagged.flatMap(r => [`${r.name}: ${r.verdict}`, ...facets.filter(k => flag(r.facets[k])).flatMap(k => [`  ${k.padEnd(8)} ${clip(r.facets[k].why, 190)}`, ...(r.verdict === 'inspired' ? [] : [`  ${''.padEnd(8)} -> ${CHANGE[k](r.facets[k])}`])])]),
      ...(blank.length ? [`Not measured${results.length > 1 ? ` against ${top.name}` : ''}: ${blank.map(k => `${k}, ${top.facets[k].why}`).join('; ')}. ${blank.length > 1 ? 'These say' : 'It says'} nothing either way.`] : []),
      ...(skipped.length || gaps.length ? [`Not compared: ${[...skipped.map(told), ...gaps].join('; ')}`] : []),
      ...(top.verdict === 'inspired' ? ['Measured on code, text and images the page loads. Canvas, video and overall mood are for your eyes: open both side by side.'] : []),
    ].join('\n'), { design: args[0], verdict: top.verdict, against: top.name, reason: top.reason, refs: results, skipped: skipped.map(told), unread: mine.unread, unsure: !!(top.verdict === 'inspired' && (unseen || skipped.length || doubt)) })
  },
}

const told = s => `${s.name} ${s.why}`
const pics = n => `${n} picture${n > 1 ? 's' : ''}`
const files = l => clip(l.slice(0, 3).map(u => u.startsWith('data:') ? 'a data: address' : u.split(/[?#]/)[0].split('/').pop() || u).join(', ') + (l.length > 3 ? ' …' : ''), 160)

function locate(target) {
  if (/^https?:\/\//.test(target)) return { url: target }
  const f = path.resolve(target); if (!existsSync(f) || !statSync(f).isFile()) throw new UserError(`No file at ${f}. Pass an .html file or a URL starting with https://`)
  return { url: pathToFileURL(f).href, file: f }
}
/** The draft is closest to the source, so it is what a design gets compared with. */
function source(store, name, skipped, strict) {
  if (/^https?:|\.html?$/.test(name)) return { name: name.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '').split('/').slice(-2).join('/'), ...locate(name) }
  let ref; try { ref = store.ref(name) } catch (e) { if (strict) throw e; return null }
  const file = [ref.draft || 'draft.html', ref.clean].filter(Boolean).map(f => path.join(store.home, 'refs', name, f)).find(existsSync)
  if (!file) { skipped.push({ name, why: `has no saved code yet (magpie take ${ref.handle || '<handle>'} --as ${name})` }); return null }
  return { name, url: pathToFileURL(file).href, file, ref: true }
}
async function cached(store, browser, r, fresh) {
  const stamp = r.file && `${path.basename(r.file)} ${statSync(r.file).mtimeMs}`, old = r.ref && !fresh && store.read('refs', r.name, 'print.json')
  if (old && old.v === VERSION && old.stamp === stamp) return old
  const p = await fingerprint(browser, r.url, { offline: !!r.ref })
  if (r.ref) store.write({ ...p, stamp }, 'refs', r.name, 'print.json')
  return p
}
