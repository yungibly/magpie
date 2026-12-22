import { writeFileSync, existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { ablate, cssOf, NOOP } from '../core/ablate.js'
import { RULES } from '../core/bland.js'
import { pairSheet, cut, frame } from '../core/pairs.js'
import { privateBrowser } from '../core/browser.js'
import { openCss, cascade } from '../core/css.js'
import { resolve, sel, tagAll } from '../core/handles.js'
import { shootElement, freeze, thaw } from '../core/page.js'
import { revealed, live as runPage } from '../core/scroll.js'
import { serve, ORIGIN } from '../core/render.js'
import { LIB_SOURCE } from '../core/distil-page.js'
import { visit } from '../core/visit.js'
import { UserError, clip, slug, sleep, table } from '../core/util.js'

const FACETS = ['type', 'colour', 'space', 'composition', 'surface', 'motion', 'detail']

export default {
  name: 'ablate', group: 'study', summary: 'Undo a design one decision at a time to see which few carry it',
  usage: `magpie ablate <handle|selector|ref> [--as name] [--facet type,colour,…] [--max 12] [--width 1440]

Each decision found in the section is swapped for what a generic page would do, re-rendered and compared.
  on a handle   works on the open page and puts it back; creates or updates the reference named by --as
  on a ref      works on its clean.html (or draft.html), so each decision points at a line in that file

reach  how much changes at a glance when only this decision is undone. It is not a measure of quality.
alone  how much the decision does by itself, added to a version where everything else is generic.
--max  how many decisions to show as pairs and measure alone. --facet limits the search (${FACETS.filter(f => f !== 'motion').join(', ')}).
Then judge the pairs blind: magpie judge <ref>`,
  flags: {},
  async run(ctx) {
    const { args: [target], flags, store } = ctx
    if (!target) throw new UserError('Which section? Pass a handle such as s3 (see "magpie look"), or the name of a reference.')
    const facets = flags.facet?.split(',').map(f => f.trim()).filter(Boolean), top = +(flags.max || 12), width = +(flags.width || 0)
    if (facets?.some(f => !FACETS.includes(f))) throw new UserError(`--facet takes any of: ${FACETS.filter(f => f !== 'motion').join(', ')}.`)
    if (facets?.every(f => f === 'motion')) throw new UserError('Ablation compares still pictures, so it says nothing about motion. Use: magpie motion <handle>')
    if (!(top >= 1 && top <= 60)) throw new UserError('--max takes 1 to 60.')
    const known = store.list('refs').includes(target) && store.ref(target), file = known && [known.clean, known.draft].filter(Boolean).find(f => existsSync(path.join(store.home, 'refs', target, f)))
    if (known && !file) throw new UserError(`${target} has no clean.html or draft.html yet. Ablate the live section instead: magpie ablate ${known.handle || '<handle>'} --as ${target}`)
    return known ? local(ctx, known, file, { facets, top, width: width || 1440 }) : live(ctx, target, { facets, top, width })
  },
}

async function live(ctx, target, opts) {
  const { store, flags } = ctx, { session, page, width, height, changed } = await visit(ctx, { width: opts.width || undefined })
  const usual = session.viewport, mount = () => runPage(page, () => sleep(1500)) // sites mount other parts at another width, and those animate in
  if (changed) await mount()
  const handle = await resolve(page, target), name = slug(flags.as || `${session.name}-${handle}`); await freeze(page)
  await shootElement(page, sel(handle)) // lets scroll reveals arrive before anything is measured
  await tagAll(page, sel(handle))
  let found
  let r
  try {
    r = await revealed(page, () => ablate(page, handle, { rules: RULES, ...opts, view: { width, height, scroll: session.scroll, axis: session.axis } }))
    if (r.kept.length) { const css = await openCss(page); try { found = await trace(css, sel(handle), r.kept) } finally { await css.close() } }
  } finally {
    // Our width ends with our connection. Left to itself the page would change back while held still, with the parts it mounts then stuck invisible.
    if (width !== usual.width) { await thaw(page); await page.setViewportSize(usual); await mount(); await freeze(page) }
  }
  const sec = session.sections?.find(s => s.handle === handle)
  const make = () => ({ name, url: session.url, title: sec?.label || session.title, handle, takenAt: new Date().toISOString(), widths: [width], shots: {}, palette: [], type: [], omitted: [], draft: null, clean: null, check: null, decisions: [], behaviour: {} })
  return finish(ctx, r, { ...opts, name, make, width, source: 'live', found, heading: `${session.name} ${handle}${sec?.label ? `, ${clip(sec.label, 60)}` : ''}` })
}

async function local(ctx, ref, file, opts) {
  const dir = path.join(ctx.store.home, 'refs', ref.name), browser = await privateBrowser()
  try {
    const page = await browser.newPage({ viewport: { width: opts.width, height: 900 } }); await serve(page, dir)
    await page.goto(ORIGIN + file, { waitUntil: 'load' }); await page.evaluate(`window.__mpLib = ${LIB_SOURCE}`); await page.evaluate(() => document.fonts.ready.then(() => { window.__mpLib.rest(document) }))
    const root = await page.$('[data-ref-root]') ? '[data-ref-root]' : 'body', handle = await resolve(page, root); await tagAll(page, sel(handle))
    const r = await ablate(page, handle, { rules: RULES, ...opts, view: { width: opts.width, height: 900 } })
    const css = await openCss(page), found = await trace(css, sel(handle), r.kept, file)
    return await finish(ctx, r, { ...opts, name: ref.name, source: file, found, heading: `${ref.name}, from ${file}` })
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

const pc = x => (x * 100).toFixed(1)
const measured = m => m && { score: +m.score.toFixed(5), changed: +m.changed.toFixed(5), distance: +m.distance.toFixed(5), structure: +m.structure.toFixed(4) }

async function finish(ctx, r, { name, make, width, source, found, heading, top, facets }) {
  const { store } = ctx, dir = store.dir('refs', name, 'ablate')
  if (!r.kept.length) return ctx.print(`${heading}: tried ${r.idle.length + r.broken.length} decisions and none made a visible difference. Either the section is close to a generic page already, or what matters is drawn in pictures or canvas.`, { name, decisions: [] })
  const old = store.read('refs', name, 'ref.json')?.decisions || []; let next = old.reduce((n, d) => Math.max(n, +d.id.slice(1) || 0), 0)
  if (!facets) rmSync(dir, { recursive: true, force: true }); store.dir('refs', name, 'ablate')
  const blank = r.F.behind(r.F.top), texts = new Map(r.F.blocks.flatMap(b => [...b.runs.map(q => [r.index.get(q.o.h), { size: b.size, box: q.r.map(Math.round) }]), [r.index.get(b.el.h), { size: b.size, box: b.r.map(Math.round) }]])), pairs = [], decisions = []
  for (const [i, d] of r.kept.entries()) {
    // The same decision keeps its id across runs, and its verdict as long as its values have not changed.
    const was = old.find(o => o.key === d.key), id = was?.id || `d${++next}`, code = found?.get(d), save = {}
    if (i < top) {
      const targets = d.targets.map(t => r.index.get(t.h)).filter(x => x !== undefined), at = frame(r.base, d.shot, d.m, { hold: d.hold, whole: d.whole, targets, texts })
      const left = await cut(r.base, at.a, blank), right = await cut(d.shot, at.b, blank); for (const [k, buf] of [['with', left], ['without', right]]) writeFileSync(path.join(dir, `${id}-${k}.png`), buf), save[k] = `ablate/${id}-${k}.png`
      pairs.push({ pics: [left, right], label: `${id}  ${d.title}`, tags: ['as designed', 'generic'], need: at.scale }); save.scale = at.scale
    }
    const same = was && JSON.stringify(was.props.map(p => [p.from, p.to])) === JSON.stringify(d.props.map(p => [p.from, p.to]))
    decisions.push({ id, key: d.key, facet: d.facet, title: d.title, selector: d.selector, count: d.count, props: d.props, why: d.why, code: code?.line ? { file: code.file, line: code.line, text: code.text } : null, ...(code && { authored: code.text, rule: clip(code.selector, 120) }),
      reach: measured(d.m), lift: measured(d.lift), pair: save.with ? { with: save.with, without: save.without, heat: null, scale: +save.scale.toFixed(2) } : null, verdict: same ? was.verdict || null : null, handles: d.of.slice(0, 40), css: cssOf(d.targets).slice(0, 20000) })
  }
  if (r.bland) {
    const three = [r.base, r.bland.closed?.shot, r.bland.shot].filter(Boolean), h = Math.min(1400, Math.max(...three.map(s => s.height))), by = r.bland.closed?.by.map(d => decisions[r.kept.indexOf(d)].id).join(' ')
    pairs.unshift({ pics: await Promise.all(three.map(s => cut(s, { x: 0, y: 0, w: s.width, h }, blank))), label: 'Everything at once', tags: ['as designed', by && `generic, with ${by} put back`, 'every decision generic'].filter(Boolean), need: 0.3 })
  }
  if (r.bland) writeFileSync(path.join(dir, 'generic.png'), r.bland.shot.png); writeFileSync(path.join(dir, 'original.png'), r.base.png)
  const sheets = []; for (let from = 0; from < pairs.length && sheets.length < 3;) { const s = await pairSheet(pairs.slice(from), { maxHeight: 2000 }), file = path.join(dir, `sheet-${sheets.length + 1}.png`); writeFileSync(file, s.buf); from += s.count; sheets.push({ file, upTo: from }) }

  // Other commands write to the same file: read it again now and change only what is ours.
  const ref = store.read('refs', name, 'ref.json') || make(), fresh = new Set(decisions.map(d => d.key))
  ref.decisions = facets ? [...decisions, ...(ref.decisions || []).filter(d => !fresh.has(d.key) && !facets.includes(d.facet))] : decisions
  const unsteady = moves(r.floor)
  delete ref.judged; ref.ablation = { at: new Date().toISOString(), source, width, height: r.base.height, tried: r.kept.length + r.idle.length + r.broken.length, idle: r.idle.map(d => d.title), broken: r.broken, clash: r.clash.map(d => decisions[r.kept.indexOf(d)].id), noise: { changed: r.floor.changed, score: r.floor.score, unsteady }, generic: r.bland && { file: 'ablate/generic.png', reach: measured(r.bland), closed: r.bland.closed && { by: r.bland.closed.by.map(d => decisions[r.kept.indexOf(d)].id), share: +r.bland.closed.share.toFixed(3) } }, sheets: sheets.map(s => path.relative(store.dir('refs', name), s.file)) }
  store.saveRef(ref)
  ctx.print(report(r, decisions, ref.ablation, { name, heading, width, top, sheets, lead: r.bland ? 1 : 0, dir, source }), { name, ...ref.ablation, decisions: decisions.map(({ css, ...d }) => d), sheets: sheets.map(s => s.file) })
}
/** Has the section moved by itself, by more than half of the smallest change we would list? */
const moves = floor => floor.score > NOOP / 2 || floor.changed > 0.00005

function report(r, decisions, a, { name, heading, width, top, sheets, lead, dir, source }) {
  const out = [`${heading}, ${width} wide. ${a.tried} decisions tried in ${r.seconds.toFixed(0)}s: ${decisions.length} show, ${r.idle.length} change nothing${r.broken.length ? `, ${r.broken.length} left out because the generic version broke the layout` : ''}.${moves(r.floor) ? '' : ` Left alone, the section stayed ${r.floor.changed ? `still (${(r.floor.changed * 100).toFixed(3)}% of pixels changed)` : 'identical'} throughout.`}`]
  if (moves(r.floor)) out.push(`WARNING: the untouched section changed by itself while being measured (${(r.floor.changed * 100).toFixed(3)}% of pixels, reach ${(r.floor.score * 100).toFixed(2)}), so something in it is still moving. Do not trust reach near or below that; look at the pairs.`)

  const c = a.generic?.closed; if (c) out.push(`${[...c.by].sort((x, y) => x.slice(1) - y.slice(1)).join(' ')} put back into a fully generic version take it about ${Math.round(c.share * 100)}% of the way to the original (top row of the sheet).`)
  const shown = decisions.slice(0, top), note = d => { if (!d.lift) return ''; const q = d.lift.score / d.reach.score; return d.reach.score < 2 * r.floor.score ? 'within the noise' : q < 0.5 && d.reach.score > 0.004 ? 'leans on others' : q > 2 && d.lift.score > 0.004 ? 'others hide its loss' : '' }
  const where = d => (d.code ? `${d.code.line}: ${clip(d.code.text, 44)}` : d.authored ? clip(d.authored, 44) : '')
  out.push('', table([['id', 'facet', 'decision', 'n', 'reach', 'alone', '', source === 'live' ? 'as written' : `line in ${source}`], ...shown.map((d, i) => [d.id, d.facet, clip(d.title, 78), d.count, pc(d.reach.score), d.lift ? pc(d.lift.score) : '-', note(d), where(d)])]))
  if (decisions.length > top) out.push('', `${decisions.length - top} weaker, ${pc(decisions[top].reach.score)} and under: ${decisions.slice(top, top + 14).map(d => `${d.id} ${clip(d.title, 34)}`).join('; ')}${decisions.length > top + 14 ? `; +${decisions.length - top - 14}` : ''}. Show them with --max ${decisions.length}.`)
  if (r.broken.length) out.push('', `Left out: ${r.broken.map(b => `${b.title} (text ${b.fault})`).slice(0, 4).join('; ')}${r.broken.length > 4 ? `; +${r.broken.length - 4}` : ''}.`)
  if (r.clash.length) out.push(`${a.clash.join(', ')} could not join the fully generic version, because the layout broke once everything else was generic too. Hence no figure under alone.`)
  if (r.failed.length) out.push(`Rules that failed here: ${r.failed.map(f => f.rule).join(', ')}.`)
  if (r.cut) out.push(`Only the first ${r.cut}px of the section were measured.`); if (r.F.skipped) out.push(`${r.F.skipped} elements past the first ${r.F.els.length} were not looked at.`)
  const art = r.F.els.filter(e => e.artRoot).length; if (art) out.push(`${art} drawn illustration${art > 1 ? 's were' : ' was'} treated as pictures; decisions inside ${art > 1 ? 'them' : 'it'} are not listed.`)
  out.push('', 'reach is how much changes at a glance when only that decision is made generic; alone is what it adds by itself to a fully generic version. Neither says the original is better. Your eyes decide that.',
    ...sheets.map((q, i) => { const from = i ? sheets[i - 1].upTo - lead : 0, ids = shown.slice(from, q.upTo - lead).map(d => d.id); return `${q.file}  ${ids.length > 1 ? `${ids[0]} to ${ids.at(-1)}` : ids[0] || 'everything at once'}` }),
    ...(sheets.at(-1).upTo - lead < shown.length ? [`The other pairs are single pictures in ${dir}`] : []), `next: magpie judge ${name}`)
  return out.join('\n')
}
