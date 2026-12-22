// Turns a capture into the smallest readable document that still renders the same.
import { build, tokenDefs, byCond } from './distil-build.js'
import { PROPS, INHERITED } from './distil-page.js'
import { WHOLE, split } from './distil-css.js'
import { openLab, labShots, changedCells, squares, hurt, better, asGood } from './distil-lab.js'
import { serve } from './render.js'
import { Assets, localise, fonts } from './distil-assets.js'
import { keyframesText } from './distil-emit.js'
import { gaps } from './distil-gaps.js'
import { laidOut } from './distil-turn.js'

const T = process.env.MAGPIE_TIME ? (l => { const n = Date.now(); console.error('  ' + l.padEnd(16), n - T.at, 'ms'); T.at = n }) : () => {}

/** The baseline every draft starts from. Only the lines whose tags occur are written. */
export function reset(tags) {
  const has = l => l.filter(t => tags.has(t)).map(t => t.toLowerCase()).join(', ')
  const lines = ['*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0 }']
  const media = has(['IMG', 'svg']); if (media) lines.push(`${media} { display: block }`)
  if (tags.has('IMG')) lines.push('img { max-width: 100% }')
  const hs = has(['H1', 'H2', 'H3', 'H4', 'H5', 'H6']); if (hs) lines.push(`${hs} { font-size: inherit; font-weight: inherit }`)
  if (tags.has('A')) lines.push('a { color: inherit; text-decoration: none }')
  const ls = has(['UL', 'OL', 'MENU']); if (ls) lines.push(`${ls} { list-style: none }`)
  const fs = has(['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT']); if (fs) lines.push(`${fs} { font: inherit; letter-spacing: inherit; color: inherit; background: none; border: 0; border-radius: 0 }`)
  return lines
}

const NO_COMPARE = /^(width|height|top|left|right|bottom|inset|min-.*|max-.*|grid-template-(rows|columns)|transform-origin|perspective-origin|content|animation-.*|appearance|zoom|box-sizing|cursor|container-.*|isolation|overflow-.*|flex-.*|-webkit-text-fill-color|text-decoration-color|outline-.*|z-index|order|direction|border-spacing|border-collapse|list-style-position|text-wrap-style|column-width|column-count|margin-.*|padding-.*|corner-shape|backface.*|fill|stroke|stroke-width|fill-opacity)$/
const COMPARE = PROPS.map((p, i) => [p, i]).filter(([p]) => !NO_COMPARE.test(p) || /^(padding-|flex-(direction|wrap|grow|shrink)|overflow-)/.test(p))
const INH = new Set(INHERITED)

const LAB_TAG = n => /^(H[1-6]|P|A|BUTTON|UL|OL|LI|INPUT|TEXTAREA|SVG|IMG|BODY)$/i.test(n.tag) ? (/^H[1-6]$/.test(n.tag) ? 'H' : n.tag) : 'box'

/** Pseudo-elements become real elements in the lab, so their boxes can be measured. */
function expandPseudos(doc) {
  const out = []
  for (const n of doc.nodes.values()) for (const p of ['::before', '::after']) {
    const d = n.decls.filter(x => x.pseudo === p); if (!d.length) continue
    const c = d.find(x => x.prop === 'content')?.text ?? '""', m = c.match(/^(["'])([\s\S]*)\1$/)
    const text = m ? m[2].replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/\\(.)/g, '$1') : /counter|attr|quote/.test(c) ? '' : ''
    out.push({ id: `${n.id}${p}`, tag: 'I-', pseudo: p, host: n.id, attrs: {}, kids: text ? [{ text }] : [], decls: d.filter(x => x.prop !== 'content').map(x => ({ ...x, pseudo: '' })), content: c })
  }
  return out
}

/** Elements with the same lines share a class. Returns lab rules and assigns node.g. */
function group(list) {
  const keys = new Map(), rules = []
  for (const n of list) {
    const live = n.decls.filter(d => !d.pseudo), by = new Map(), places = live.filter(d => d.prop === 'position')
    // Where it sticks: those conditions. A part that is absolute or moved aside elsewhere needs its offsets there, so that one is judged by its looks.
    const sticks = !n.root && !n.outer && places.every(d => /sticky|static/.test(d.text)) ? places.filter(d => /sticky/.test(d.text)).map(d => d.cond) : [], idle = d => !sticks.includes(d.cond) && sticks.every(c => live.some(x => x.prop === d.prop && x.cond === c))
    for (const d of live) (by.get(d.cond) ?? by.set(d.cond, []).get(d.cond)).push(d)
    const conds = [...by.keys()].sort(byCond)
    const k = LAB_TAG(n) + (n.pseudo || '') + (n.root ? 'root' : '') + (n.outer ? 'o' + n.id : '') + conds.map(c => c + '{' + by.get(c).map(d => d.prop + ':' + d.text).sort().join(';') + '}').join('')
    if (!keys.has(k)) { const g = keys.size; keys.set(k, g); for (const c of conds.length ? conds : ['']) rules.push({ g, cond: c, decls: (by.get(c) || []).sort((a, b) => (WHOLE[b.prop] ? 1 : 0) - (WHOLE[a.prop] ? 1 : 0)).map(d => ({ prop: d.prop, text: d.text, unit: d.unit, ...(sticks.length && stay(d, idle(d))), ...(d.keep && { fixed: true }) })) }) }
    n.g = keys.get(k)
  }
  return rules
}

/** What to know about pictures that come in several files. */
function files(shown) {
  const all = [...shown.values()].map(at => Object.entries(at).map(([w, f]) => ({ w: +w, ...f })).sort((a, b) => b.w - a.w)), out = [], n = l => `${l.length} picture${l.length > 1 ? 's' : ''}`
  const less = all.filter(l => l.some(f => !f.as && f.px[0] < Math.max(...l.filter(x => !x.as).map(x => x.px[0])))), px = less.flat().filter(f => !f.as).map(f => f.px[0])
  if (less.length) out.push({ what: `smaller files of ${n(less)}`, why: `the page picks a file by width, ${Math.min(...px)} to ${Math.max(...px)}px wide; the draft always uses the largest, so it can look sharper than the photo` })
  for (const [as, what] of [['other', 'a different picture'], ['crop', 'another crop'], ['unsure', 'another file, be it a different picture or another cut,']]) { const l = all.filter(l => l.some(f => f.as === as)); if (l.length) out.push({ what: `${n(l)} change${l.length > 1 ? '' : 's'} with the width`, why: `the page ${as === 'other' ? 'seems to show' : 'shows'} ${what} at ${[...new Set(l.flatMap(l => l.filter(f => f.as === as).map(f => f.w)))].join(', ')}; the draft keeps that with <picture>` }) }
  return out
}

/** Sticking shows only when somebody scrolls, so trying it out would find it useless. It is kept as written, and laid at rest in the lab. */
const stay = (d, idle) => d.prop === 'position' ? { fixed: true, ...(/sticky/.test(d.text) && { at: 'relative' }) } : /^(top|right|bottom|left|inset.*)$/.test(d.prop) ? { fixed: !idle, at: 'auto' } : /^(align|justify)-self$/.test(d.prop) ? { fixed: true } : {} // a stretched part has no room to stick

const cssTokens = (defs, rem) => { const by = new Map(), put = (c, l) => (by.get(c) ?? by.set(c, []).get(c)).push(l)
  for (const e of rem) put(e.cond, `font-size: ${e.text}`)
  for (const [n, l] of defs) for (const e of l) put(e.cond, `${n}: ${e.text}`)
  return [...by.keys()].sort(byCond).map(c => c ? c.split(' { ').join(' { ') + ` { :root { ${by.get(c).join('; ')} } }` + ' }'.repeat(c.split(' { ').length - 1) : `:root { ${by.get(c).join('; ')} }`).join('\n') }
export const varsIn = t => [...t.matchAll(/var\((--[\w-]+)/g)].map(m => m[1])

export async function distil(m, { dir, get, browser }) {
  T.at = Date.now()
  const doc = build(m), assets = new Assets(dir, get), omitted = [...await gaps(m), ...m.notes]; T('build')
  // Stand-ins for things only a running page can draw.
  for (const n of doc.nodes.values()) if (n.frozen) {
    n.art = {}; const seen = m.widths.filter(w => m.frozen[w]?.[n.id])
    for (const w of seen) n.art[w] = assets.put(m.frozen[w][n.id].png, `${n.frozen}-${w}`, 'png')
    if (seen.length) { n.attrs.src = n.art[seen[0]]; omitted.push({ what: `${n.frozen} (${n.attrs.src})`, why: n.frozen === 'video' ? 'plays on the page; one frame stands in' : 'drawn by script; one frame stands in' }) } else n.dead = true
    if (seen.length < 2) n.art = null
  }
  for (const n of [...doc.nodes.values()]) if (n.dead && n.parent) { n.parent.kids = n.parent.kids.filter(k => k !== n); doc.nodes.delete(n.id) }
  const shown = await localise(doc, assets); T('assets')
  for (const s of m.snaps) s.file = n => shown.get(n.id)?.[s.width]
  omitted.push(...files(shown))
  const texts = []; m.snaps.forEach((s, wi) => { const P = i => s.pool[i], at = p => PROPS.indexOf(p); for (const n of s.nodes) { const t = (n.kids || []).filter(k => k.text).map(k => k.text).join('') + (n.value || '') + (n.attrs?.placeholder || ''); if (t.trim() && n.rect[2]) texts.push({ text: t, family: P(n.cs[at('font-family')]), weight: P(n.cs[at('font-weight')]), style: P(n.cs[at('font-style')]) }) 
    for (const p of Object.values(n.pseudo || {})) texts.push({ text: P(p[at('content')]), family: P(p[at('font-family')]), weight: P(p[at('font-weight')]), style: P(p[at('font-style')]) }) } })
  // Lettering inside drawings names its font on the shapes, not in the page's styles.
  for (const [id, v] of Object.entries(m.svgs)) { const n = m.snaps.map(s => [s, s.nodes.find(n => n.id === +id)]).find(x => x[1]); if (!n || !n[1].rect[2]) continue
    const own = p => n[0].pool[n[1].cs[PROPS.indexOf(p)]], attr = (t, k) => [...t.matchAll(new RegExp(`${k}(?:="|:\\s*)([^";]+)`, 'g'))].map(x => x[1].replace(/&quot;/g, '"'))
    for (const [t] of v.html.matchAll(/<text[\s>][\s\S]*?<\/text>/g)) { const say = (k, d) => { const l = attr(t, k); return l.length ? [...new Set(l)] : [d] }
      for (const family of say('font-family', own('font-family'))) for (const weight of say('font-weight', own('font-weight'))) texts.push({ text: t.replace(/<[^>]*>/g, ''), family, weight: weight === 'bold' ? '700' : weight === 'normal' ? '400' : weight, style: 'normal' }) } }
  const ft = await fonts(m, texts, assets); T('fonts')
  const plainName = f => f.trim().replace(/^["']|["']$/g, ''), saved = f => ft.css.some(c => c.includes(`"${ft.families.get(f)}"`)), used = new Set(texts.flatMap(t => split(t.family, ',').map(plainName)))
  for (const f of new Set(m.loaded || [])) if (used.has(f) && !saved(f)) omitted.push({ what: `font ${f}`, why: 'the page loads it by script or from somewhere that could not be read; the next font of the stack stands in' })
  const rename = v => { for (const [a, b] of ft.families) if (a !== b) v = v.replaceAll(`"${a}"`, `"${b}"`).replaceAll(`'${a}'`, `"${b}"`).replaceAll(a, /\s/.test(b) ? `"${b}"` : b); return v }
  for (const n of doc.nodes.values()) for (const d of n.decls) if (d.prop === 'font-family') d.text = rename(d.text)
  for (const v of Object.values(m.svgs)) v.html = v.html.replace(/font-family="([^"]*)"/g, (x, f) => `font-family="${rename(f.replace(/&quot;/g, '"')).replace(/"/g, '&quot;')}"`)

  const tags = new Set([...doc.nodes.values()].map(n => n.tag)); 
  const page = await openLab(browser, p => serve(p, dir, { 'lab.html': '<!doctype html><body></body>' }), INHERITED, Math.max(...m.widths)); if (process.env.MAGPIE_DEBUG) page.on('console', x => console.error('lab:', x.text())); T('lab open')
  try {
    const spec = () => {
      const ps = expandPseudos(doc), all = [...doc.nodes.values(), ...ps], rules = group(all)
      const defs = tokenDefs(doc, new Set(all.flatMap(n => n.decls.flatMap(d => varsIn(d.text))))); for (const l of defs.values()) for (const e of l) e.text = rename(e.text)
      const strip = n => n.text !== undefined ? { text: n.text } : { id: n.id, tag: n.tag, attrs: n.attrs, g: n.g, outer: n.outer, root: n.root, cls: n.cls, label: n.label, frozen: n.frozen, art: n.art, viewBox: n.viewBox, svg: n.svg !== undefined ? m.svgs[n.svg]?.html : undefined, defs: n.svg !== undefined ? m.svgs[n.svg]?.defs.filter(d => !d.startsWith('external')).join('') : undefined, pseudo: n.pseudo, content: n.content,
        kids: [...ps.filter(p => p.host === n.id && p.pseudo === '::before'), ...n.kids, ...ps.filter(p => p.host === n.id && p.pseudo === '::after')].map(strip) }
      return { widths: m.widths, height: m.vh, reset: reset(new Set([...tags])).join('\n'), tokens: cssTokens(defs, doc.rem), fonts: ft.css.join('\n'), keyframes: [...m.css.keyframes.keys()].filter(k => all.some(n => n.decls.some(d => /^animation(-name)?$/.test(d.prop) && d.text.includes(k)))).map(k => keyframesText(k, doc, m)).join('\n'), rules, tree: strip(doc.body), defs }
    }
    let sp = spec(); await page.evaluate(s => lab.mount(s), sp); T('mount')
    const fixes = repair(doc, m, await page.evaluate(() => lab.snapshot())); T('repair')
    if (fixes) { sp = spec(); await page.evaluate(s => lab.mount(s), sp); T('remount') }
    let drift = compareBoxes(m, await page.evaluate(() => lab.snapshot([])))
    // Neighbours that are not in the draft (the other cards of a row) may have set the size of the root. Without them it must not grow into
    // their place; if that is not enough, the measured size has to do.
    const root = [...doc.nodes.values()].find(n => n.root), off = () => drift.some(d => d.id === root.id && (Math.abs(d.d[2]) > 0.6 || Math.abs(d.d[3]) > 0.6)), live = k => m.snaps.map(s => `${Math.round(laidOut(s)[k] * 100) / 100}px`), all = v => m.widths.map(() => v)
    for (const plan of [{ 'flex-grow': all('0') }, { 'flex-grow': all('0'), 'flex-shrink': all('0'), 'flex-basis': all('auto'), 'max-width': all('none'), width: live(0) }, { height: live(1), 'aspect-ratio': all('auto'), 'max-height': all('none') }]) {
      if (!off()) break; for (const [p, v] of Object.entries(plan)) doc.patch(root, '', p, v)
      sp = spec(); await page.evaluate(s => lab.mount(s), sp); drift = compareBoxes(m, await page.evaluate(() => lab.snapshot([])))
      if (plan.width && !omitted.some(o => o.what === 'neighbours')) omitted.push({ what: 'neighbours', why: 'they decide how wide this part is on the page, so the draft states the measured width' })
    }
    T('compare')
    const before = await labShots(page, m.widths); T('pictures')
    if (process.env.MAGPIE_DEBUG) console.error('after pictures', (await page.evaluate(() => lab.diffNow())).slice(0, 8).join('\n'))
    const hid = await page.evaluate(() => lab.sweepHidden()); T('sweep')
    const joined = await page.evaluate(() => lab.joinText()); T('join')
    // Boxes and styles cannot tell who covers whom, or what a mask or a blend mode does. Pictures can. They are asked before wrappers
    // are merged, because a line that was taken out can only be put back while its element is still there.
    const big = m.snaps[0].nodes.length > 400, pixels = [], look = async () => changedCells(before, await labShots(page, m.widths)); let cells
    const mend = async room => { const t0 = Date.now(), late = () => Date.now() - t0 > room; cells = await look()
      for (let i = 0, idle = 0; i < 10 && idle < 3 && squares(cells) > (i ? 8 : 4) && !late(); i++) {
        const b = await page.evaluate(c => lab.blame(c), cells); if (!b.back) break
        const next = await look(); pixels.push([squares(cells), b.back, squares(next)])
        if (process.env.MAGPIE_DEBUG) console.error('pixels', squares(cells), hurt(cells), '->', squares(next), hurt(next), JSON.stringify(b).slice(0, 600))
        if (!better(cells, next)) { idle++; await page.evaluate(() => lab.undoBlame()) } else { cells = next; idle = 0; await page.evaluate(() => lab.keepBlame()) }
      }
      // Everything on the spot came back; halve it down to the lines that made the difference.
      const queue = [[0, await page.evaluate(() => lab.restored())]]
      for (let shots = 0; queue.length && shots < 24 && !late(); shots++) {
        const [x, y] = queue.shift(); if (y === x) continue; await page.evaluate(([x, y]) => lab.flip(x, y, false), [x, y])
        if (asGood(cells, await look())) continue
        await page.evaluate(([x, y]) => lab.flip(x, y, true), [x, y]); if (y - x > 1) { const z = (x + y) >> 1; queue.push([x, z], [z, y]) }
      }
      await page.evaluate(() => lab.lockKept()) }
    const p1 = await page.evaluate(() => lab.prune()); T('prune')
    await mend(big ? 50000 : 20000); T('pixel check')
    const u = await page.evaluate(() => lab.unwrap()); T('unwrap')
    const p2 = await page.evaluate(() => lab.prune()); T('prune 2')
    const u2 = await page.evaluate(() => lab.unwrap()); T('unwrap 2')
    await mend(big ? 20000 : 10000); T('pixel check 2')
    const res = await page.evaluate(() => lab.result())
    return { doc, res, sp, ft, rename, assets, omitted, fixes, drift, lab: { hid, joined, p1, u, p2, u2, pixels, left: cells.map(c => c.length) }, tags }
  } finally { if (!process.env.MAGPIE_LAB) await page.close() }
}

/** Where the rebuilt page computes something else than the live one did, state the live value. Returns the number of fixes. */
function repair(doc, m, labs) {
  const wantsFix = new Map(); let n = 0
  labs.forEach((lab, wi) => {
    const L = i => lab.pool[i], live = m.snaps[wi], V = i => live.pool[i], byId = doc.sec.at[wi], lp = new Map(lab.nodes.flatMap(x => (x.kids || []).filter(k => typeof k !== 'object').map(k => [k, x.id]))), labAt = new Map(lab.nodes.map(x => [x.id, x]))
    const liveCs = id => typeof id === 'string' ? byId.get(+id.split('::')[0])?.pseudo?.['::' + id.split('::')[1]] : byId.get(id)?.cs
    for (const x of lab.nodes) {
      const a = liveCs(x.id); if (!a) continue
      const up = lp.get(x.id), ua = up !== undefined && liveCs(up), ub = up !== undefined && labAt.get(up)?.cs
      const gone = V(a[PROPS.indexOf('display')]) === 'none'
      for (const [p, i] of COMPARE) {
        const va = V(a[i]), vb = L(x.cs[i]); if (va === vb || (gone && p !== 'display')) continue
        if (/^background-/.test(p) && once(va) === once(vb)) continue // one value for all layers, or the same value once per layer
        if (p === 'position' && va === 'sticky' && vb === 'relative') continue // see stay()
        if (near(va, vb) || (/-radius$/.test(p) && parseFloat(va) > 999 && parseFloat(vb) > 999)) continue
        if (INH.has(p) && ua && ub && V(ua[i]) === va && L(ub[i]) === vb) continue // the parent's fix will reach it
        if (p === 'font-family' || /url\(/.test(va) || (p === 'aspect-ratio' && /^auto /.test(va))) continue
        if (/^border-.*-(color|style)$/.test(p) && V(a[PROPS.indexOf(p.replace(/color|style/, 'width'))]) === '0px') continue
        const node = doc.nodes.get(typeof x.id === 'string' ? +x.id.split('::')[0] : x.id); if (!node) continue
        const k = x.id + '|' + p; if (!wantsFix.has(k)) wantsFix.set(k, { node, pseudo: typeof x.id === 'string' ? '::' + x.id.split('::')[1] : '', p, v: [], was: [] }); wantsFix.get(k).v[wi] = va; wantsFix.get(k).was[wi] = vb
      }
    }
  })
  // Measured pixels hide the relationship: 28.8px on 24px text is a line-height of 1.2, 0.48px of tracking is 0.02em.
  const fs = PROPS.indexOf('font-size'), tidy = f => f.v.map((v, wi) => { const n = doc.sec.at[wi].get(f.node.id), c = f.pseudo ? n?.pseudo?.[f.pseudo] : n?.cs, px = v?.match(/^(-?[\d.]+)px$/)?.[1], size = c && parseFloat(m.snaps[wi].pool[c[fs]]); if (!px || !size) return v
    const r = Math.round(px / size * 1000) / 1000; return Math.abs(r * size - px) > 0.02 ? v : f.p === 'line-height' ? String(r) : `${r}em` })
  for (const f of wantsFix.values()) { if (f.p === 'line-height' || f.p === 'letter-spacing') f.v = tidy(f); doc.patch(f.node, f.pseudo, f.p, f.v); n++; if (process.env.MAGPIE_DEBUG) console.error('fix', f.node.tag, f.node.cls.slice(0, 40), f.pseudo, f.p, JSON.stringify(f.was), '->', JSON.stringify(f.v)) }
  return n
}
const once = v => [...new Set(split(v, ',').map(x => x.trim()))].join()
const near = (a, b) => { const x = a.match(/-?[\d.]+/g), y = b.match(/-?[\d.]+/g); return !!x && !!y && x.length === y.length && a.replace(/-?[\d.]+/g, '#') === b.replace(/-?[\d.]+/g, '#') && x.every((v, i) => Math.abs(v - y[i]) < 0.02) }

const textMoved = (a, x) => { const t = n => (n.kids || []).filter(k => k.r).map(k => k.r), p = t(a), q = t(x); return p.length === q.length && p.some((r, i) => r.some((v, j) => Math.abs(v - q[i][j]) > 0.6)) }
/** Elements that sit somewhere else than on the live page, outermost first. */
function compareBoxes(m, labs) {
  const out = []
  labs.forEach((lab, wi) => { const at = new Map(m.snaps[wi].nodes.map(n => [n.id, n])), parent = new Map(lab.nodes.flatMap(x => (x.kids || []).filter(k => typeof k !== 'object').map(k => [k, x.id]))), bad = new Set()
    for (const x of lab.nodes) { const a = at.get(x.id); if (!a || (!a.rect[2] && !a.rect[3] && !x.rect[2])) continue; const d = x.rect.map((v, i) => Math.round((v - a.rect[i]) * 10) / 10); if (d.some(v => Math.abs(v) > 0.6) || textMoved(a, x)) { bad.add(x.id); if (!bad.has(parent.get(x.id))) out.push({ width: m.widths[wi], id: x.id, tag: a.tag, cls: String(a.attrs?.class || '').slice(0, 60), d, live: a.rect }) } } })
  return out
}
