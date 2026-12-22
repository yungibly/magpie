import { writeFileSync, readFileSync, existsSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { ablate, cssOf, NOOP } from '../core/ablate.js'
import { RULES } from '../core/bland.js'
import { pairSheet, cut, frame, inLine } from '../core/pairs.js'
import { privateBrowser } from '../core/browser.js'
import { openCss, cascade } from '../core/css.js'
import { resolve, sel, tagAll } from '../core/handles.js'
import { arrive } from '../core/arrive.js'
import { lab, unlab } from '../core/decisions.js'
import { HELPERS, compile, parseTries } from '../core/tries.js'
import { revealed, live as runPage } from '../core/scroll.js'
import { serve, ORIGIN } from '../core/render.js'
import { LIB_SOURCE } from '../core/distil-page.js'
import { visit } from '../core/visit.js'
import { UserError, clip, slug, sleep, table } from '../core/util.js'

const FACETS = ['type', 'colour', 'space', 'composition', 'surface', 'motion', 'detail']

export default {
  name: 'ablate', group: 'study', summary: 'Undo a design one decision at a time to see which few carry it, or test your own idea of why it works',
  usage: `magpie ablate <handle|selector|ref> [--as name] [--facet type,colour,…] [--max 12] [--width 1440]
magpie ablate <handle|selector|ref> --try 'name: .selector { css }'   [--try …] [--try-file ideas.css]

Each decision found in the section is swapped for what a generic page would do, re-rendered and compared.
  on a handle   works on the open page and puts it back; creates or updates the reference named by --as
  on a ref      works on its clean.html (or draft.html), so each decision points at a line in that file

reach  how much changes at a glance when only this decision is undone. It is not a measure of quality.
alone  how much the decision does by itself, added to a version where everything else is generic.
--max  how many decisions to show as pairs and measure alone. --facet limits the search (${FACETS.filter(f => f !== 'motion').join(', ')}).

--try  tests your own idea. Write the version without the thing you think matters, and it is measured and judged like the rest:
         --try 'quiet cards: .card { box-shadow: none } .card h3 { color: #888 }'
       Selectors are looked up inside the section. Handles work too: e12 { … } or e12 img { … }.
       What plain CSS makes awkward:
${Object.entries(HELPERS).map(([k, v]) => `         ${`{ ${k === 'recolour' ? 'recolour: #a > #b' : k} }`.padEnd(24)}${v}`).join('\n')}
       An idea that shows only while scrolling, such as what sticks, gets reach 0 and a pair taken at the moment that differs most.
       --try-file reads several ideas from a file, one after another in the same form. After a first run, ideas take a second or two.
Then judge the pairs blind: magpie judge <ref>`,
  flags: { multi: ['try'] },
  async run(ctx) {
    const { args: [target], flags, store } = ctx
    if (!target) throw new UserError('Which section? Pass a handle such as s3 (see "magpie look"), or the name of a reference.')
    const facets = flags.facet?.split(',').map(f => f.trim()).filter(Boolean), top = +(flags.max || 12), width = +(flags.width || 0)
    if (facets?.some(f => !FACETS.includes(f))) throw new UserError(`--facet takes any of: ${FACETS.filter(f => f !== 'motion').join(', ')}.`)
    if (facets?.every(f => f === 'motion')) throw new UserError('Ablation compares still pictures, so it says nothing about motion. Use: magpie motion <handle>')
    if (!(top >= 1 && top <= 60)) throw new UserError('--max takes 1 to 60.')
    if (flags['try-file'] && !existsSync(flags['try-file'])) throw new UserError(`There is no file ${flags['try-file']}.`)
    const ideas = [...(flags.try || []), ...(flags['try-file'] ? [readFileSync(flags['try-file'], 'utf8')] : [])].flatMap(parseTries), twice = ideas.find((t, i) => ideas.some((u, k) => k < i && u.name === t.name)); if (twice) throw new UserError(`Two ideas are called "${twice.name}". Give each its own name.`)
    const known = store.list('refs').includes(target) && store.ref(target), file = known && [known.clean, known.draft].filter(Boolean).find(f => existsSync(path.join(store.home, 'refs', target, f)))
    if (known && !file) throw new UserError(`${target} has no clean.html or draft.html yet. Ablate the live section instead: magpie ablate ${known.handle || '<handle>'} --as ${target}`)
    return known ? local(ctx, known, file, { facets, top, width: width || 1440, ideas }) : live(ctx, target, { facets, top, width, ideas })
  },
}

/**
 * What to run. With ideas given and an earlier run of the same thing to compare with, only the ideas are measured.
 * Otherwise everything is, along with the ideas kept from before, so that they stay comparable.
 */
function plan(ref, { ideas, facets, source, width, since = 0 }) {
  const a = ref?.ablation, stock = (ref?.decisions || []).filter(d => d.origin !== 'agent'), quick = ideas.length > 0 && !facets && stock.length > 0 && a?.source === source && a.width === width && Date.parse(a.at) > since
  const stored = quick || facets ? [] : (ref?.decisions || []).filter(d => d.source && !ideas.some(t => `try:${t.name}` === d.key)).flatMap(d => parseTries(d.source).map(t => ({ ...t, stored: true })))
  return { quick, tries: [...ideas, ...stored], known: quick ? new Set(stock.map(d => d.key)) : undefined }
}
const colours = { lab, unlab }

async function live(ctx, target, opts) {
  const { store, flags } = ctx, { session, page, width, height, changed, leave } = await visit(ctx, { width: opts.width || undefined })
  if (changed) await runPage(page, () => sleep(1500)) // sites mount other parts at another width, and those animate in
  let handle, name, sec, come, found, r, p, tries
  try {
    handle = await resolve(page, target); name = slug(flags.as || `${session.name}-${handle}`); sec = session.sections?.find(s => s.handle === handle)
    come = await arrive(page, handle, { session, store }); await tagAll(page, sel(handle))
    p = plan(store.read('refs', name, 'ref.json'), { ...opts, source: 'live', width }); tries = p.tries.length ? compile(page, sel(handle), p.tries, colours) : null
    r = await revealed(page, () => ablate(page, handle, { rules: RULES, ...opts, tries, known: p.known, kind: sec?.kind, view: { width, height, scroll: session.scroll, axis: session.axis } }))
    if (r.kept.length) { const css = await openCss(page); try { found = await trace(css, sel(handle), r.kept) } finally { await css.close() } }
  } finally { await leave() }
  const make = () => ({ name, url: session.url, title: sec?.label || session.title, handle, session: session.name, takenAt: new Date().toISOString(), widths: [width], shots: {}, palette: [], type: [], omitted: [], draft: null, clean: null, check: null, decisions: [], behaviour: {} })
  return finish(ctx, r, { ...opts, ...p, name, make, width, target: flags.as ? `${handle} --as ${name}` : handle, source: 'live', found, notes: [...(come?.text || []), ...(tries?.notes || [])], heading: `${session.name} ${handle}${sec?.label ? `, ${clip(sec.label, 60)}` : ''}` })
}

async function local(ctx, ref, file, opts) {
  const dir = path.join(ctx.store.home, 'refs', ref.name), browser = await privateBrowser(), sec = ctx.store.list('sessions').includes(ref.session) && ctx.store.read('sessions', ref.session, 'session.json')?.sections?.find(s => s.handle === ref.handle)
  try {
    const page = await browser.newPage({ viewport: { width: opts.width, height: 900 } }); await serve(page, dir)
    await page.goto(ORIGIN + file, { waitUntil: 'load' }); await page.evaluate(`window.__mpLib = ${LIB_SOURCE}`); await page.evaluate(() => document.fonts.ready.then(() => { window.__mpLib.rest(document) }))
    const root = await page.$('[data-ref-root]') ? '[data-ref-root]' : 'body', handle = await resolve(page, root); await tagAll(page, sel(handle))
    const p = plan(ref, { ...opts, source: file, since: statSync(path.join(dir, file)).mtimeMs }), tries = p.tries.length ? compile(page, sel(handle), p.tries, colours) : null
    const r = await ablate(page, handle, { rules: RULES, ...opts, tries, known: p.known, kind: sec?.kind, view: { width: opts.width, height: 900 } })
    const css = await openCss(page), found = await trace(css, sel(handle), r.kept, file)
    return await finish(ctx, r, { ...opts, ...p, name: ref.name, target: ref.name, source: file, found, notes: tries?.notes || [], heading: `${ref.name}, from ${file}` })
  } finally { await browser.close() }
}

/** For each decision, the declaration that makes it: as written, and where. */
async function trace(css, root, kept, file) {
  const ids = await css.nodeIds(root), out = new Map(), sheets = new Map(), seen = new Map()
  css.cdp.on('CSS.styleSheetAdded', e => sheets.set(e.header.styleSheetId, e.header)); await css.cdp.send('CSS.disable'); await css.cdp.send('CSS.enable')
  const matched = async h => { if (!seen.has(h)) seen.set(h, ids.has(h) ? await css.cdp.send('CSS.getMatchedStylesForNode', { nodeId: ids.get(h) }) : null); return seen.get(h) }
  for (const d of kept) {
    const hit = await declared(matched, [...new Set([d.probe[0], d.of[0], ...d.targets.slice(0, 5).map(t => t.h)])], d.props.map(p => ({ names: LONG[p.prop] || [p.prop], word: /^[a-z][a-z-]*$/.test(p.from) && !/color|background|border/.test(p.prop) ? p.from : null }))); if (!hit) continue
    const h = sheets.get(hit.sheet), line = hit.range && h ? h.startLine + hit.range.startLine + 1 : null
    out.set(d, { text: `${hit.prop}: ${hit.value}`, selector: hit.selector, ...(file && line && { file, line }), ...(!file && h?.sourceURL && { sheet: h.sourceURL }) })
  }
  return out
}
/** What to look for behind each property we report. A shorthand that contains var() is not expanded, so both forms count. */
const LONG = { 'text-wrap': ['text-wrap', 'text-wrap-style'], padding: ['padding', 'padding-top', 'padding-left', 'padding-block-start', 'padding-inline-start'], 'padding-top': ['padding', 'padding-top', 'padding-block', 'padding-block-start'], 'padding-bottom': ['padding', 'padding-bottom', 'padding-block', 'padding-block-end'], border: ['border', 'border-color', 'border-width', 'border-top', 'border-bottom', 'border-left', 'border-top-color', 'border-bottom-color', 'border-left-color', 'border-block-start-color', 'border-block-end-color', 'border-inline-start-color'], 'border-radius': ['border-radius', 'border-top-left-radius'], background: ['background', 'background-image', 'background-color'], 'background-color': ['background', 'background-color'], 'padding-inline': ['padding', 'padding-inline', 'padding-left', 'padding-inline-start'], margin: ['margin', 'margin-top', 'margin-left', 'margin-block-start', 'margin-inline-start'], gap: ['gap', 'row-gap', 'margin-top', 'margin-block-start'], 'column-gap': ['gap', 'column-gap'], 'mask-image': ['mask', 'mask-image', '-webkit-mask-image'], 'grid-template': ['grid-template', 'grid-template-columns', 'grid-column', 'grid-column-start'], 'font-size': ['font', 'font-size'], 'font-weight': ['font', 'font-weight'], 'line-height': ['font', 'line-height'], 'font-family': ['font', 'font-family'] }
// `* { margin: 0 }` and `h2 { font-weight: inherit }` clear the ground; the decision is made somewhere else.
const reset = (value, selector = '') => value === 'inherit' || (/^(0(px)?|none)$/.test(value) && !!selector && !/[.#[]/.test(selector))
async function declared(matched, handles, wants) {
  for (const { names: want, word } of wants) for (const h of handles) {
    const m = await matched(h); if (!m) continue
    for (const layer of [m, ...(/^(font|letter|line|color|text|hanging)/.test(want.at(-1)) ? m.inherited || [] : [])]) {
      const rules = layer.matchedCSSRules || [], d = cascade(rules.map((r, i) => ({ rule: { ...r.rule, selectorList: { text: String(i) } } })), layer.inlineStyle).findLast(d => d.wins.some(w => want.includes(w)) && !reset(d.value, rules[+d.selector]?.rule.selectorList.text) && (!word || d.value.includes(word) || /var\(/.test(d.value))); if (!d) continue
      const r = rules[+d.selector]?.rule, p = r?.style.cssProperties.findLast(p => p.name === d.prop && p.range); return { prop: d.prop, value: d.value, selector: r?.selectorList.text || 'style attribute', sheet: r?.style.styleSheetId, range: p?.range }
    }
  }
  return null
}

const PAPER = [212, 212, 216] // the sheet's own grey, so that a section that ends sooner is seen to end
const pc = x => (x * 100).toFixed(1)
const measured = m => m && { score: +m.score.toFixed(5), changed: +m.changed.toFixed(5), distance: +m.distance.toFixed(5), structure: +m.structure.toFixed(4) }

const values = d => JSON.stringify([d.source || '', ...d.props.map(p => [p.from, p.to])])

async function finish(ctx, r, { name, make, width, source, found, heading, top, facets, quick, notes, target }) {
  const { store } = ctx, dir = store.dir('refs', name, 'ablate'), nothing = r.kept.filter(d => d.none), kept = r.kept.filter(d => !d.none)
  const said = [...notes, ...nothing.map(d => { const same = d.props.length && d.props.every(p => p.from === p.to); return `"${d.title}": matches ${d.count}, but nothing you could see changes${d.unseen?.looked ? `, at rest or at the ${d.unseen.looked} places looked at while scrolling past` : ''}${same ? `, because ${d.props.map(p => p.prop).join(', ')} already ${d.props.length > 1 ? 'have those values' : 'has that value'}` : ''}.${d.unseen?.why ? ` That is at rest. It may show while scrolling, but ${d.unseen.why}.` : ''}` })]
  if (!kept.length) return ctx.print([`${heading}: ${quick ? 'none of your ideas changed anything you could see.' : `tried ${r.idle.length + r.broken.length + nothing.length} decisions and none made a visible difference. Either the section is close to a generic page already, or what matters is drawn in pictures or canvas.`}`, ...said].join('\n'), { name, decisions: [], notes: said })
  const before = store.read('refs', name, 'ref.json')?.decisions || []; let next = before.reduce((n, d) => Math.max(n, +d.id.slice(1) || 0), 0)
  if (!facets && !quick) rmSync(dir, { recursive: true, force: true }); store.dir('refs', name, 'ablate')
  const blank = r.F.behind(r.F.top), texts = new Map(r.F.blocks.flatMap(b => { const room = [b.el, ...r.F.up(b.el)].find(e => e !== r.F.top && e.r[3] < 90 && (e.kind === 'button' || r.F.boxed(e)))?.r, t = box => ({ size: b.size, box: box.map(Math.round), ...(room && { room: room.map(Math.round) }) }); return [...b.runs.map(q => [r.index.get(q.o.h), t(q.r)]), [r.index.get(b.el.h), t(b.r)]] })), pairs = [], decisions = [], spots = l => (l || []).map(h => r.index.get(h)).filter(x => x !== undefined)
  const place = new Map(r.F.els.map(e => [r.index.get(e.h), e])), parents = [...r.index].map(([, i]) => { const p = place.get(i)?.parent; return p ? r.index.get(p.h) : i ? 0 : -1 })
  const things = [...place].filter(([, e]) => r.F.seen(e) && !e.art && (e.media || e.artRoot || e.kind || r.F.boxed(e) || r.F.blocks.some(b => b.el === e))).map(([i]) => i)
  /** What has to be in the picture of a decision about where things sit: what it is about, and what those things were in line with. */
  const lined = d => { if (d.hold !== 'parent' || d.whole) return []; const scope = new Set(spots([...d.targets.map(t => t.h), ...(d.scope || [])])), within = i => { for (let p = i; p >= 0; p = parents[p]) if (scope.has(p)) return true; return false }
    return inLine(r.base, d.shot, { moved: things.filter(within), things, parents, texts, turned: new Set(spots(d.targets.filter(t => t.css['text-align']).map(t => t.h))) }) }
  for (const d of kept) {
    // The same decision keeps its id across runs, and its verdict as long as its values have not changed.
    const was = before.find(o => o.key === d.key), id = was?.id || `d${++next}`, code = found?.get(d), save = {}, vs = d.against, p = d.passing
    if (p) { // a moment while scrolling: all of the window that the section fills
      const pics = await Promise.all([p.a, p.b].map(s => cut(s, p.box, PAPER))); for (const [i, k] of ['with', 'without'].entries()) { writeFileSync(path.join(dir, `${id}-${k}.png`), pics[i]); save[k] = `ablate/${id}-${k}.png` }
      save.scale = 0.45; pairs.push({ id, pics, label: `${id}  ${d.title}  (while scrolling)`, tags: ['as designed', 'your version'], need: save.scale })
    } else if (d.shot) {
      const at = frame(r.base, d.shot, d.m, { hold: d.hold, whole: d.whole, targets: spots([...d.targets, ...(d.places || []).flatMap(p => p.els)].map(t => t.h)), texts, about: [...spots(d.about), ...lined(d)], third: vs && { shot: vs.shot, m: vs.m } })
      const views = [['with', r.base, at.a], ['without', d.shot, at.b], ...(vs ? [['rival', vs.shot, at.c]] : [])], pics = []
      for (const [k, shot, box] of views) { const buf = await cut(shot, box, d.whole || d.hold ? PAPER : blank); writeFileSync(path.join(dir, `${id}-${k}.png`), buf); save[k] = `ablate/${id}-${k}.png`; pics.push(buf) }
      pairs.push({ id, pics: pics.slice(0, 2), label: `${id}  ${d.title}`, tags: ['as designed', d.own ? 'your version' : 'generic'], need: at.scale }); save.scale = at.scale
    }
    decisions.push({ id, key: d.key, ...(d.own && { origin: 'agent', source: d.source }), facet: d.facet, title: d.title, selector: d.selector, count: d.count, props: d.props, why: d.why, code: code?.line ? { file: code.file, line: code.line, text: code.text } : null, ...(code && { authored: code.text, rule: clip(code.selector, 120) }),
      reach: measured(d.m), lift: measured(d.lift), pair: save.with ? { with: save.with, without: save.without, heat: null, scale: +save.scale.toFixed(2) } : null, ...(vs && { rival: { title: vs.title, picture: save.rival, reach: measured(vs.m), css: cssOf(vs.css).slice(0, 20000) } }), ...(d.fault && { fault: d.fault }), ...(p && { moment: { at: p.at, reach: measured(p.m) } }), // `moment`: its pictures show the section scrolled to there
      verdict: was && values(was) === values(d) && !was.moment === !p ? was.verdict || null : null, handles: d.of.slice(0, 40), css: cssOf(d.css || d.targets).slice(0, 20000) })
  }
  const idOf = key => (decisions.find(d => d.key === key) || before.find(d => d.key === key))?.id
  for (const [i, d] of kept.entries()) if (d.shares) decisions[i].shares = d.shares.map(idOf).filter(Boolean)
  const c = r.bland?.closed, closed = c && !quick && { by: c.by.map(d => idOf(d.key)), share: +c.share.toFixed(3) }, telling = closed?.share >= 0.6
  if (r.bland && !quick) {
    const three = [r.base, telling && c.shot, r.bland.shot].filter(Boolean), h = Math.min(1400, Math.max(...three.map(s => s.height)))
    pairs.unshift({ pics: await Promise.all(three.map(s => cut(s, { x: 0, y: 0, w: s.width, h }, PAPER))), label: 'Everything at once', tags: ['as designed', telling && `generic, with ${closed.by.join(' ')} put back`, 'every decision generic'].filter(Boolean), need: 0.3 })
    writeFileSync(path.join(dir, 'generic.png'), r.bland.shot.png)
  }
  if (!quick) writeFileSync(path.join(dir, 'original.png'), r.base.png)
  const sheets = []; for (let from = 0; from < pairs.length && sheets.length < 3;) { const s = await pairSheet(pairs.slice(from), { maxHeight: 2000 }), file = path.join(dir, `${quick ? 'try' : 'sheet'}-${sheets.length + 1}.png`); writeFileSync(file, s.buf); sheets.push({ file, ids: pairs.slice(from, from + s.count).map(p => p.id || 'everything at once') }); from += s.count }

  // Other commands write to the same file: read it again now and change only what is ours.
  const ref = store.read('refs', name, 'ref.json') || make(), fresh = new Set(decisions.map(d => d.key)), others = (ref.decisions || []).filter(d => !fresh.has(d.key)), unsteady = moves(r.floor)
  ref.decisions = (quick ? [...others, ...decisions] : facets ? [...decisions, ...others.filter(d => d.origin === 'agent' || !facets.includes(d.facet))] : decisions).sort((a, b) => worth(b) - worth(a))
  if (!quick) {
    delete ref.judged; ref.ablation = { at: new Date().toISOString(), source, width, height: r.base.height, tried: r.kept.length + r.idle.length + r.broken.length, idle: r.idle.map(d => d.title), broken: r.broken, clash: r.clash.map(d => idOf(d.key)), noise: { changed: r.floor.changed, score: r.floor.score, unsteady }, generic: r.bland && { file: 'ablate/generic.png', reach: measured(r.bland), closed }, sheets: sheets.map(s => path.relative(store.dir('refs', name), s.file)) }
  }
  store.saveRef(ref)
  const rank = quick && (d => `${ref.decisions.findIndex(x => x.id === d.id) + 1} of ${ref.decisions.length}`)
  ctx.print(report(r, decisions, ref, { name, heading, width, sheets, dir, source, quick, rank, said, target, telling }), { name, ...ref.ablation, notes: said, decisions: decisions.map(({ css, rival, ...d }) => ({ ...d, ...(rival && { rival: { title: rival.title, picture: rival.picture } }) })), sheets: sheets.map(s => s.file) })
}
const worth = d => (d.moment || d).reach?.score || 0
/** Has the section moved by itself, by more than half of the smallest change we would list? */
const moves = floor => floor.score > NOOP / 2 || floor.changed > 0.00005
const names = (list, n, w) => list.slice(0, n).map(t => clip(t, w)).join('; ') + (list.length > n ? `; +${list.length - n}` : '')

function report(r, decisions, ref, { name, heading, width, sheets, dir, source, quick, rank, said, target, telling }) {
  const a = ref.ablation, still = moves(r.floor) ? '' : ` Left alone, the section stayed ${r.floor.changed ? `still (${(r.floor.changed * 100).toFixed(3)}% of pixels changed)` : 'identical'} throughout.`
  const out = [quick ? `${heading}, ${width} wide. ${decisions.length} idea${decisions.length > 1 ? 's' : ''} of yours tried in ${r.seconds.toFixed(0)}s, beside the decisions found on ${a.at.slice(0, 10)}.${still}` : `${heading}, ${width} wide. ${a.tried} decisions tried in ${r.seconds.toFixed(0)}s: ${decisions.length} show, ${a.tried - decisions.length - r.broken.length} change nothing${r.broken.length ? `, ${r.broken.length} left out because the generic version broke the layout` : ''}.${still}`]
  if (moves(r.floor)) out.push(`WARNING: the untouched section changed by itself while being measured (${(r.floor.changed * 100).toFixed(3)}% of pixels, reach ${(r.floor.score * 100).toFixed(2)}), so something in it is still moving. Do not trust reach near or below that; look at the pairs.`)
  out.push(...said.map(s => `! ${s}`))
  if (telling && !quick) { const c = a.generic.closed; out.push(`To borrow this look, start with ${[...c.by].sort((x, y) => x.slice(1) - y.slice(1)).join(' ')}: they alone bring a generic version about ${Math.round(c.share * 100)}% of the way back (top row of the sheet).`) }
  const shown = decisions.filter(d => d.pair), rest = decisions.filter(d => !d.pair)
  const note = d => { if (d.moment) return `while scrolling ${pc(d.moment.reach.score)}${rank ? `, ${rank(d)}` : ''}`; if (rank) return rank(d); const l = d.lift && d.lift.score / d.reach.score; return d.shares?.length ? `overlaps ${d.shares.join(' ')}` : !d.lift ? '' : d.reach.score < 2 * r.floor.score ? 'within the noise' : l < 0.5 && d.reach.score > 0.004 ? 'leans on others' : l > 2 && d.lift.score > 0.004 ? 'others hide its loss' : '' }
  const where = d => (d.code ? `${d.code.line}: ${clip(d.code.text, 44)}` : d.authored ? clip(d.authored, 44) : '')
  out.push('', table([['id', 'facet', 'decision', 'n', 'reach', 'alone', quick ? 'rank' : '', source === 'live' ? 'as written' : `line in ${source}`], ...shown.map(d => [d.id, d.facet, clip(d.title, 78) + (d.origin === 'agent' && !quick ? ' (yours)' : ''), d.count, pc(d.reach.score), d.lift ? pc(d.lift.score) : '-', note(d), where(d)])]), '')
  if (rest.length) out.push(`${rest.length} weaker, ${pc(rest[0].reach.score)} and under: ${names(rest.map(d => `${d.id} ${d.title}`), 14, 38)}. Show them with --max ${decisions.length}.`)
  if (r.idle.length) out.push(`Changed nothing: ${names(r.idle.map(d => d.title), 8, 48)}.`)
  if (r.broken.length) out.push(`Left out: ${r.broken.map(b => `${b.title} (text ${b.fault})`).slice(0, 4).join('; ')}${r.broken.length > 4 ? `; +${r.broken.length - 4}` : ''}.`)
  for (const d of decisions) if (d.fault) out.push(`${d.id}: your version breaks something (text ${d.fault}), so it loses for that reason alone. Mend it and try again.`)
  for (const d of decisions) if (d.moment) out.push(`${d.id}: ${d.reach.score < NOOP ? 'at rest nothing changes; this shows only while scrolling' : 'this shows most while scrolling'}. Its pair is the window at the moment that differs most, ${d.moment.at < 0 ? `${-d.moment.at}px before the section reaches the top` : `${d.moment.at}px into the section`}.`)
  if (decisions.some(d => d.shares?.length)) out.push('overlaps: both change the same property of the same elements, so with everything generic only one of them shows.')
  if (r.clash.length && !quick) out.push(`${a.clash.join(', ')} could not join the fully generic version, because the layout broke once everything else was generic too. Hence no figure under alone.`)
  if (r.failed.length) out.push(`Rules that failed here: ${r.failed.map(f => f.rule).join(', ')}.`)
  if (r.cut) out.push(`Only the first ${r.cut}px of the section were measured.`); if (r.F.skipped) out.push(`${r.F.skipped} elements past the first ${r.F.els.length} were not looked at.`)
  const art = r.F.els.filter(e => e.artRoot).length; if (art && !quick) out.push(`${art} drawn illustration${art > 1 ? 's were' : ' was'} treated as ${art > 1 ? 'pictures' : 'a picture'}; decisions inside ${art > 1 ? 'them' : 'it'} are not listed.`)
  if (out.at(-1) !== '') out.push('')
  out.push(`reach: how much changes at a glance when only that decision is ${quick ? 'changed your way' : 'made generic'}. alone: what it adds by itself to a fully generic version. Neither says the original is better; your eyes decide that.`)
  if (!quick) out.push(`These sheets are labelled. Whoever has not seen them judges better, so for a verdict run "magpie judge ${name}" first and leave these until after.`)
  out.push(...sheets.map(q => `${q.file}  ${q.ids.length > 1 ? `${q.ids[0]} to ${q.ids.at(-1)}` : q.ids[0]}`)); if (sheets.reduce((n, s) => n + s.ids.length, 0) < shown.length) out.push(`The other pairs are single pictures in ${dir}`)
  out.push(quick ? `next: magpie judge ${name} --only ${decisions.map(d => d.id).join(',')}` : `Not on the list? Test your own idea: magpie ablate ${target} --try 'name: .selector { css }'   (see magpie ablate --help)`)
  return out.join('\n')
}
