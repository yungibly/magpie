import { writeFileSync, rmSync, existsSync } from 'node:fs'
import path from 'node:path'
import open from './open.js'
import { privateBrowser } from '../core/browser.js'
import { resolve } from '../core/handles.js'
import { settle, freeze, thaw, resize } from '../core/page.js'
import { capture, inlineDecls } from '../core/distil-capture.js'
import { here, regain } from '../core/distil-keep.js'
import { fetcher } from '../core/distil-assets.js'
import { distil } from '../core/distil.js'
import { emit } from '../core/distil-emit.js'
import { allFacts, nameOf, summary } from '../core/distil-facts.js'
import { codeSize, review } from '../core/distil-check.js'
import { honest, lacking } from '../core/distil-gaps.js'
import { makeRoom } from '../core/distil-room.js'
import { UserError, clip, slug, table } from '../core/util.js'

export const WIDTHS = [1440, 1024, 768, 390]

export default {
  name: 'take', group: 'study', summary: 'Turn a section into a reference: shots at several widths, its assets, and a small readable draft.html',
  usage: `magpie take <handle|selector> --as <name> [--widths 1440,1024,768,390] [--note "why it is worth keeping"]
magpie take <url> --select <css> --as <name>

Writes refs/<name>/ with shots/ (the truth to compare with), assets/, and draft.html: one self-contained page that
renders like the section, written from the site's own rules (clamp, fr, variables, breakpoints), not from computed values.
Lines, wrappers and variables that change nothing at any of the widths are left out.

--note  what the person liked about it, in their words; kept in ref.json

Parts that loop by themselves are shown at the same moment at every width. What the photos lack is listed under "left out".
Taking the same name again renews the shots and the draft; your clean.html, the note and the decisions stay.
Next: read draft.html, write clean.html beside it with data-ref-root on the section's outermost element (check
compares that element), and run: magpie check <name>`,
  flags: {},
  async run(ctx) {
    const { store, flags, note } = ctx, [target] = ctx.args, t0 = Date.now()
    if (!target) throw new UserError('What should I take? Pass a handle such as s3 from "magpie open", a CSS selector, or an address with --select.')
    if (!flags.as) throw new UserError('Give the reference a name: --as <name>')
    const name = slug(flags.as), widths = readWidths(flags.widths), url = /^(https?|file):\/\//i.test(target) || (flags.select && !/^[se]\d+$/.test(target))
    if (url && !flags.select) throw new UserError('Which part of the page? Add --select <css>, or open it first (magpie open <url>) and take a handle.')
    if (url) { note(`opening ${target}`); await open.run({ ...ctx, args: [target], flags: { ...(flags.session && { as: flags.session }) }, print() {} }) }

    const session = store.session(flags.session), page = await (await ctx.browser()).page(session), handle = await resolve(page, url ? flags.select : target)
    const label = await page.evaluate(h => { const e = document.querySelector(`[data-mp="${h}"]`); return (e.querySelector('h1,h2,h3')?.innerText || e.getAttribute('aria-label') || e.innerText || '').trim() }, handle)
    // The page outlives this command, so it goes back to the session's size (not whatever size we found it at), settled and held still.
    let away = true; const home = async () => { if (!away) return; away = false; await thaw(page); await resize(page, session.viewport)
      // On the way back the site may draw the section anew once more. It keeps the handle the agent knows.
      for (let go = 0; go < 3; go++) { await settle(page, { quiet: 250, limit: 2500 }); if (await here(page, handle) === false) await regain(page, handle); await freeze(page); if (await here(page, handle) !== false) break; await thaw(page) } await freeze(page) }
    note(`photographing ${handle} at ${widths.join(', ')}`)
    let m; try { m = await capture(page, handle, { widths, note, session, store }) } catch (e) { await home().catch(() => {}); throw await stayedAway(page, handle, session, e) }
    const count = m.snaps[0].nodes.length; if (count > LARGE) note(`${count} elements is a lot for one draft: this takes a minute or two, and one card or row of it would come out better`)

    const dir = store.dir('refs', name), old = store.read('refs', name, 'ref.json')
    for (const d of ['shots', 'assets']) rmSync(path.join(dir, d), { recursive: true, force: true })
    store.dir('refs', name, 'shots'); for (const w of widths) writeFileSync(path.join(dir, 'shots', `${w}.png`), m.shots[w])

    note('writing the draft')
    const browser = await privateBrowser()
    try {
      const r = await distil(m, { dir, get: await fetcher(page, m.cdp), browser }), file = path.join(dir, 'draft.html')
      const { html, room, sticks } = await makeRoom(browser, file, emit(r, { name, m, dir, putAsset: (b, h, e) => r.assets.put(b, h, e) }).html, { widths, above: m.snaps.map(s => s.above), layer: v => r.doc.layer('margin-top', v) }); writeFileSync(file, html)
      if (room) for (const o of r.omitted) if (/^scrolling: /.test(o.what)) o.why += '; for that it has some empty room above it, which is not part of the section'
      const known = { painted: true, source: sourceSize(m), sticks, widths: allFacts(m) }
      store.write(known, 'refs', name, 'facts.json')
      await m.cdp.detach().catch(() => {}); await home()

      const seen = await review(browser, { dir, file, widths, known, draft: true }), size = codeSize(html), src = known.source, about = summary(known.widths[widths[0]])
      const omitted = [...r.omitted, ...failed(r.assets.failed), { what: 'hover, focus and other states, and motion', why: 'the draft shows the section at rest; see magpie act and magpie motion' }]
      const ref = store.saveRef({ ...old, name, url: m.url, title: clip(label, 70) || m.title, handle, session: session.name, select: url ? flags.select : /^[se]\d+$/.test(target) ? undefined : target, takenAt: new Date().toISOString(), widths,
        shots: Object.fromEntries(widths.map(w => [w, `shots/${w}.png`])), ...about, note: (typeof flags.note === 'string' && flags.note.trim()) || old?.note, omitted, draft: 'draft.html', clean: existsSync(path.join(dir, 'clean.html')) ? 'clean.html' : null, code: { source: src, draft: size },
        fidelity: Object.fromEntries(seen.widths.map(w => [w.width, Math.round(w.score * 1e4) / 1e4])), check: old?.check ?? null, decisions: old?.decisions || [], behaviour: old?.behaviour || {} })
      const worst = seen.widths.reduce((a, b) => b.score < a.score ? b : a), advice = count <= LARGE && worst.score >= 0.93 ? [] : ['',
        count > LARGE ? `This section has ${count} elements, more than one draft holds together well: ${worst.score.toFixed(3)} at worst, at ${worst.width}. The shots are right; read the draft with care.` : `The draft misses something: ${worst.score.toFixed(3)} at ${worst.width}. The shots are right; ${seen.findings.some(f => f.looks) ? `magpie check ${name} says what is off` : `no single cause was found: compare the two on the sheet of magpie check ${name}`}.`,
        `Taking one part of it works better: magpie look ${handle} marks the parts, then magpie take <part> --as ${name}-part`]
      ctx.print([`${name}: "${ref.title}" from ${m.url}, taken in ${Math.round((Date.now() - t0) / 1000)}s`, '',
        table([['width', 'size', 'draft against the original'], ...seen.widths.map(w => [w.width, w.want.map(Math.round).join('x'), `${w.score.toFixed(3)}  ${honest(w.words, omitted)}`])]), lacking(omitted), ...seen.findings.filter(f => f.key.startsWith('lost')).slice(0, 3).map(f => `missing in the draft at ${f.widths.join(', ')}: ${nameOf(f.o)}, ${f.what}`), ...advice, '',
        `code     ${size.declarations} declarations in ${size.classes} classes on ${size.elements} elements`,
        `         the page itself applies ${src.declarations} declarations from ${src.rules} rules on ${src.elements} elements (${(p => p >= 0 ? `${p}% fewer` : `the draft needs ${-p}% more to stand alone`)(Math.round((1 - size.declarations / src.declarations) * 100))})`,
        `colours  ${about.palette.filter(p => p.role === 'fill').map(p => p.colour).slice(0, 5).join(', ') || 'none'}  text ${about.palette.filter(p => p.role === 'text').map(p => p.colour).slice(0, 4).join(', ')}${about.palette.some(p => p.p3) ? '  (some are wider display-p3 colours on the page: ref.json)' : ''}`,
        ...about.type.slice(0, 4).map((t, i) => `${i ? '        ' : 'type    '} ${t.size}/${t.leading} ${t.family} ${t.weight}${t.tracking ? ` ${t.tracking}em` : ''}  "${clip(t.sample, 34)}"`), '',
        ref.note ? `note     ${ref.note}\n` : null, 'left out', ...omitted.slice(0, 8).map(o => `  ${o.what}: ${o.why}`), omitted.length > 8 ? `  and ${omitted.length - 8} more in ref.json` : null, '',
        `draft    ${file}`, `shots    ${path.join(dir, 'shots')}`, `next     read the draft, write clean.html beside it in your own words with data-ref-root on its outermost element, then: magpie check ${name}`].filter(x => x !== null).join('\n'), { ...ref, dir, scores: seen.widths.map(({ width, score, structure, changed, distance, still, apart, words }) => ({ width, score, structure, changed, distance, still, apart, words: honest(words, omitted) })) })
    } finally { await home().catch(() => {}); await browser.close() }
  },
}

/** Above this many elements a draft gets long and small faults add up. */
const LARGE = 500

function readWidths(v) {
  if (!v) return WIDTHS
  const l = [...new Set(String(v).split(',').map(Number))].sort((a, b) => b - a)
  if (!l.length || l.length > 6 || l.some(w => !(w >= 280 && w <= 2560))) throw new UserError('--widths takes up to six numbers from 280 to 2560, for example --widths 1440,768,390')
  return l
}
/** Another layout goes when the width goes. A section that is still missing at the size it was found at was lost to something else, such as the site's own error page. */
async function stayedAway(page, handle, { viewport, name }, e) {
  if (!/^The (section disappeared|site put something else)/.test(e.message) || await here(page, handle).catch(() => null) !== false) return e
  const says = await page.evaluate(() => (document.querySelector('main') || document.body).innerText.replace(/\s+/g, ' ').trim()).catch(() => '')
  return new UserError(`${e.message.match(/^[^:,]*?(?: at \d+px)?(?=[:,])/)[0]}, and it did not come back at ${viewport.width}px: the page itself has changed.${says ? ` It now begins with "${clip(says, 90)}".` : ''} Open it again and take the section once more: magpie open '${page.url().replace(/'/g, '%27')}' --as ${name}`)
}
const failed = l => l.length ? [{ what: `${l.length} file${l.length > 1 ? 's' : ''} (${l.slice(0, 2).map(u => clip(u.split('?')[0].split('/').pop(), 40)).join(', ')}${l.length > 2 ? ', …' : ''})`, why: 'could not be downloaded' }] : []

/** What the page itself needs for this section: every rule that matches something in it, at any of the widths. */
export function sourceSize(m) {
  const rules = new Set(), inline = new Map(), classes = new Set()
  for (const s of m.snaps) { const up = new Set(s.up); for (const [id, l] of s.hits) if (!up.has(id)) for (const h of l) rules.add(h.rule)
    for (const n of s.nodes) { if (up.has(n.id)) continue; if (n.attrs?.style) inline.set(n.id, inlineDecls(n.attrs.style).length); for (const c of (n.attrs?.class || '').split(/\s+/)) if (c) classes.add(c) } }
  return { elements: m.snaps[0].nodes.length - m.snaps[0].up.length, rules: rules.size, declarations: [...rules].reduce((n, i) => n + m.css.rules[i].decls.length, 0) + [...inline.values()].reduce((a, b) => a + b, 0), classes: classes.size }
}
