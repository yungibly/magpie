// Writes the pruned tree as a page a front-end developer would be happy to receive.
import { fold, WHOLE } from './distil-css.js'
import { close } from './distil-build.js'
import { byCond, tokenDefs, tidyValue } from './distil-build.js'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseClass, role, modifier, namer, GENERIC, STATE } from './distil-names.js'
import { varsIn, reset } from './distil.js'
import { clip } from './util.js'

const esc = s => s.replace(/&/g, '&amp;').replace(/\u00a0/g, '&nbsp;').replace(/\u200b/g, '&#8203;').replace(/</g, '&lt;').replace(/>/g, '&gt;'), attr = s => esc(s).replace(/"/g, '&quot;')
const isEl = k => k.id !== undefined
/** Collapses source whitespace the way a browser does. Non-breaking spaces are somebody's decision and stay. */
const ws = s => s.replace(/[ \t\n\r\f]+/g, ' '), trimWs = s => ws(s).replace(/^ | $/g, '')
const num = n => String(Math.round(n * 1000) / 1000)

/** The way a person writes it: 0 rather than 0px (but not in a variable: calc(1px - 0) is an error), four decimals at most in a colour, none for no border. */
export const plain = (p, v) => { if (!/\(/.test(v) && !p.startsWith('--')) v = v.replace(/(^|\s)-?0(?:px|rem|em)(?=\s|$)/g, '$10'); if (/^border/.test(p)) v = v.replace(/^medium none currentcolor$/i, 'none')
  return v.replace(/\bcolor\([^)]*\)/g, m => m.replace(/\d*\.\d{4,}/g, x => String(Math.round(x * 1e4) / 1e4))) }

/** Works out arithmetic on plain numbers, e.g. calc(-1 * 183px) or (4 - 1). Anything with a variable or mixed units is left as written. */
export function simplifyCalc(v) {
  let out = v, last
  const N = '(-?[\\d.]+)([a-z%]*)'
  while (out !== last) { last = out
    out = out.replace(new RegExp(`(calc)?\\(\\s*${N}\\s*([-+*/])\\s*${N}\\s*\\)`, 'g'), (m, c, a, u, op, b, w, at, s) => { const prev = s[at - 1] || ''; if (/[\w-]/.test(prev) || (c === undefined && /\w/.test(prev))) return m
      let r; if (op === '*' && (!u || !w)) r = num(a * b) + (u || w); else if (op === '/' && !w && +b) r = num(a / b) + u; else if ((op === '+' || op === '-') && u === w) r = num(op === '+' ? +a + +b : a - b) + u; else return m; return r })
      .replace(/calc\(\s*(-?[\d.]+[a-z%]*|var\(--[\w-]+\))\s*\)/g, '$1') }
  // calc() inside another math function is just a parenthesis.
  for (let i = out.indexOf('calc('); i >= 0; i = out.indexOf('calc(', i + 1)) { let d = 0; for (let j = i - 1; j >= 0; j--) { if (out[j] === ')') d++; else if (out[j] === '(' && d-- === 0) { if (/(calc|min|max|clamp|[\s(*/+-])$/.test(out.slice(0, j))) out = out.slice(0, i) + out.slice(i + 4); break } } }
  // A bracket that is a whole argument needs no bracket: clamp(1rem, (1rem + 2vw), 3rem).
  for (let i = 0; (i = out.indexOf('(', i)) >= 0; i++) { if (!/(^|[(,])\s*$/.test(out.slice(0, i))) continue; const j = close(out, i); if (j > 0 && /^\s*[,)]/.test(out.slice(j + 1))) out = out.slice(0, i) + out.slice(i + 1, j) + out.slice(j + 1) }
  return out
}

export function emit({ doc, res, sp, ft, rename, tags }, { name, m, dir, putAsset }) {
  const { sec } = doc, rulesOf = new Map(); for (const r of res.rules) if (r.decls.length) (rulesOf.get(r.g) ?? rulesOf.set(r.g, []).get(r.g)).push(r)
  const nodes = []; const index = (n, p, i) => { n.parent = p; nodes.push(n); n.kids.forEach((k, j) => isEl(k) && index(k, n, j)) }; index(res.tree, null, 0)
  const info = (id, k) => { for (let wi = 0; wi < sec.W.length; wi++) { const n = sec.at[wi].get(id); if (n && (n.rect[2] || n.rect[3])) return n[k] } return [0, 0, 0, 0] }

  // Style of an element, pseudo-elements included: Map(pseudo -> Map(cond -> Map(prop -> text)))
  const styleOf = n => { const s = new Map(), put = (p, g, extra) => { const c = new Map(); if (extra) c.set('', new Map([['content', extra]])); for (const r of rulesOf.get(g) || []) { const q = c.get(r.cond) ?? c.set(r.cond, new Map()).get(r.cond); for (const d of r.decls) q.set(d.prop, d.text) } if (c.size) s.set(p, c) }
    put('', n.g); for (const k of n.kids) if (k.pseudo) put(k.pseudo, k.g, k.content); return s }
  const flat = s => { const o = []; for (const [p, c] of s) for (const [q, d] of c) for (const [k, v] of d) o.push(`${p}|${q}|${k}|${v}`); return o.sort() }

  const classes = new Map(); let bodyStyle
  for (const n of nodes) { if (n.pseudo) continue; const s = styleOf(n)
    if (n.tag === 'BODY') { bodyStyle = s; continue }
    n.style = s; if (!s.size) continue
    const T = n.retag || n.tag, key = (/^H\d$/.test(T) ? 'H' : /^(DIV|SPAN|SECTION|ARTICLE|HEADER|FOOTER|FIGURE|UL|OL|LI|STRONG|P)$/.test(T) ? 'box' : T) + flat(s).join('\n')
    if (!classes.has(key)) classes.set(key, { key, style: s, members: [], lines: flat(s) }); classes.get(key).members.push(n); n.cl = classes.get(key) }

  // ---- names
  const h1 = nodes.some(n => n.tag === 'H1'), heads = nodes.filter(n => /^H[1-6]$/.test(n.retag || n.tag)), root = nodes.find(n => n.root)
  const bigHead = heads.length ? heads.reduce((a, b) => (parseFloat(sec.computed(b.id, 0, 'font-size')) || 0) > (parseFloat(sec.computed(a.id, 0, 'font-size')) || 0) ? b : a) : null
  const order = new Map(nodes.map((n, i) => [n, i]))
  const text = n => n.kids.some(k => k.text !== undefined && /\S/.test(k.text))
  const mods = new Map()
  const rawName = c => {
    const votes = new Map(), vote = (k, w) => votes.set(k, (votes.get(k) || 0) + w), n0 = c.members[0], n0T = n0.retag || n0.tag
    for (const n of c.members) { const toks = (n.cls || '').split(/\s+/).map(parseClass).filter(Boolean)
      for (const t of toks) { if (t.mod) { const k = c.key; mods.set(k, [...(mods.get(k) || []), t.mod]) }
        // Words that repeat across unrelated elements ("hds-text") say less than the block's own part name.
        const g = GENERIC.has(t.name); vote(g ? (t.block && !g ? t.block : '') : t.name, (t.block ? 3 : 1) * (g ? 0.1 : 1)) } }
    votes.delete(''); const best = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0]
    const r = info(n0.id, 'rect'), base = c.style.get('')?.get('') || new Map(), wide = new Map(); for (const d of c.style.get('')?.values() || []) for (const [k, v] of d) if (!wide.has(k)) wide.set(k, v)
    const by = role(n0, { decls: wide, h1, big: c.members.includes(bigHead), siblings: n0.parent?.kids.filter(isEl).length || 0, width: r[2], height: r[3], text: text(n0), kidsText: n0.kids.some(k => isEl(k) && text(k)), kidsBlock: n0.kids.some(k => isEl(k) && /^(DIV|H\d|P|IMG)$/.test(k.tag)), beforeTitle: bigHead && order.get(n0) < order.get(bigHead) && n0T === 'P' })
    if (n0.root) return (best && !/^(relative|section|block)$/.test(best) ? best.replace(/-section$|^section-/, '') : by)
    return best && best.length < 26 ? best : by
  }
  for (const c of classes.values()) { c.raw = rawName(c); c.block = (c.members[0].cls || '').split(/\s+/).map(parseClass).find(t => t && t.name === c.raw && t.block)?.block || '' }
  // A name used by many different looks ("text") is a kit part, not a role: fall back to where it sits.
  const parentName = n => { for (let p = n.parent; p; p = p.parent) if (p.cl?.raw && !/^(group|row|stack|layer|grid|container|section|copy)$/.test(p.cl.raw) && !p.root) return p.cl.raw; return '' }

  // ---- shared base + modifier for looks that differ in a line or two
  const list = [...classes.values()].sort((a, b) => order.get(a.members[0]) - order.get(b.members[0])), sheet = [], unique = namer()
  const byRaw = new Map(); for (const c of list) { const T = c.key.slice(0, c.key.search(/[|]|$/)); const k = c.raw; (byRaw.get(k) ?? byRaw.set(k, []).get(k)).push(c) }
  const toStyle = lines => { const s = new Map(); for (const l of lines) { const [p, q, k, ...v] = l.split('|'); const c = s.get(p) ?? s.set(p, new Map()).get(p), d = c.get(q) ?? c.set(q, new Map()).get(q); d.set(k, v.join('|')) } return s }
  for (const c of list) {
    if (c.names) continue
    let mates = [c]
    for (const o of byRaw.get(c.raw)) { if (o === c || o.names) continue; const set = new Set(o.lines), common = mates.reduce((l, x) => l.filter(y => new Set(x.lines).has(y)), c.lines).filter(l => set.has(l)); if (common.length >= 3 && common.length >= 0.55 * Math.max(...[...mates, o].map(x => x.lines.length))) mates.push(o) }
    // A telling word on one look of many ("gradient--pre-dawn") is often the only trace of an idea. It stays, also where nothing is shared.
    const told = mates.length === 1 && (mods.get(c.key) || []).find(k => !STATE.test(k) && !c.raw.includes(k) && c.raw.length + k.length < 30); if (told) c.raw = `${c.raw}-${told}`
    const p = parentName(c.members[0]), short = p && c.raw.startsWith(p) ? c.raw : `${p}-${c.raw}`
    const blk = c.block && !c.raw.startsWith(c.block) ? `${c.block}-${c.raw}` : '', base = unique(c.raw, blk && blk.length < 32 ? blk : null, p && short.length < 28 ? short : null)
    if (mates.length === 1) { c.names = [base]; sheet.push({ name: base, style: c.style }); continue }
    let common = mates.reduce((l, x) => l.filter(y => new Set(x.lines).has(y)), c.lines)
    // Where one look simply overrides the base, let the base keep its line and the modifier override it.
    const lead = mates.reduce((a, b) => b.members.length > a.members.length ? b : a), overridable = lead.lines.filter(l => !common.includes(l) && mates.every(x => x === lead || x.lines.some(y => y.split('|').slice(0, 3).join('|') === l.split('|').slice(0, 3).join('|'))))
    common = [...common, ...overridable]; sheet.push({ name: base, style: toStyle(common) })
    const set = new Set(common), usedMods = new Set()
    // A modifier stands after its base, so a line of it also beats what the base says for a later condition. That has to be said again.
    const beaten = (l, by) => { const [p, q, k] = l.split('|'), [P, Q, K] = by.split('|'), of = v => WHOLE[v] || [v]; return p === P && q !== Q && byCond(Q, q) < 0 && of(k).some(v => of(K).includes(v)) }
    for (const x of mates) { const mine = x.lines.filter(l => !set.has(l)), rest = x.lines.filter(l => mine.includes(l) || mine.some(m => beaten(l, m))); if (!rest.length) { x.names = [base]; continue }
      const nearby = y => y.members.flatMap(n => [n.parent, n.parent?.parent].flatMap(p => (p?.cls || '').split(/\s+/).map(parseClass).filter(t => t?.mod).map(t => t.mod)))
      const own = [...(mods.get(x.key) || []), ...nearby(x)].find(k => !usedMods.has(k) && !/^(xs|sm|md|lg|xl|xxl)$/.test(k) && mates.every(y => y === x || ![...(mods.get(y.key) || []), ...nearby(y)].includes(k))); let mod = own || modifier(rest.map(l => l.split('|')[2])); let i = 2; const b0 = mod; while (usedMods.has(mod)) mod = `${b0}-${i++}`; usedMods.add(mod)
      x.names = [base, `${base}--${mod}`]; sheet.push({ name: `${base}--${mod}`, of: base, style: toStyle(rest) }) }
  }

  // ---- variables: kept when they are shared or say something a literal cannot
  const all = [...sheet.map(s => s.style), ...(bodyStyle ? [bodyStyle] : [])], uses = new Map()
  const eachText = f => { for (const s of all) for (const c of s.values()) for (const d of c.values()) for (const [k, v] of d) d.set(k, f(v, k)) }
  eachText(v => { for (const n of varsIn(v)) uses.set(n, (uses.get(n) || 0) + 1); return v })
  const defs = tokenDefs(doc, uses.keys()); for (const l of defs.values()) for (const e of l) e.text = simplifyCalc(rename(e.text))
  // "--s12: 12px" and "--color-black: #000" only repeat themselves; the value reads better.
  const repeats = (n, v) => { const w = v.match(/^(\d*\.?\d+)(px|rem|ms|s|%)?$/); return (w && n.replace(/[-_]/g, '.').split(/[^\d.]+/).some(x => x && (+x.replace(/^\.|\.$/g, '') === +w[1] || x.replace(/\D/g, '') === w[1]))) || /^--(color-)?(black|white|transparent)$/.test(n) }
  // Steps of a spacing scale, such as calc(var(--spacing) * 6), are lengths.
  const fixed = n => { const l = defs.get(n); return l?.length === 1 && !l[0].cond && /^-?[\d.]+(px|rem|em)$/.test(l[0].text) ? l[0].text : null }
  eachText(v => { const o = v.replace(/calc\((?:var\((--[\w-]+)\) \* (-?[\d.]+)|(-?[\d.]+) \* var\((--[\w-]+)\))\)/g, (x, a, k, k2, b) => { const f = fixed(a || b), t = +(k ?? k2); return t === 1 ? `var(${a || b})` : f && Math.abs(t) !== 1 ? num(parseFloat(f) * t) + f.replace(/^-?[\d.]+/, '') : x }); return o })
  uses.clear(); eachText(v => { for (const n of varsIn(v)) uses.set(n, (uses.get(n) || 0) + 1); return v }); for (const l of [...defs.values()]) for (const e of l) for (const n of varsIn(e.text)) uses.set(n, (uses.get(n) || 0) + 1)
  for (const n of [...defs.keys()]) if (!uses.has(n)) defs.delete(n)
  const inline = new Set(); for (const [n, l] of defs) if (l.length === 1 && !l[0].cond && (uses.get(n) < 2 && l[0].text.length < 40 || /^(0|none|auto|normal|inherit|\d)$/.test(l[0].text) || repeats(n, l[0].text))) inline.add(n)
  eachText(v => simplifyCalc(v.replace(/var\((--[\w-]+)\)/g, (x, n) => inline.has(n) ? defs.get(n)[0].text : x)))
  for (const n of inline) defs.delete(n)
  // A variable read in one place only is clearer written there, breakpoints included.
  for (const [n, l] of defs) { if (uses.get(n) !== 1) continue
    for (const s of all) for (const c of s.values()) { const b = c.get(''); if (!b) continue
      for (const [k, v] of b) if (varsIn(v).includes(n) && !WHOLE[k] && ![...c].some(([q, d]) => q && d.has(k)) && l.every(e => !/@container/.test(e.cond)) && l[0].cond === '') { for (const e of l) { const d = c.get(e.cond) ?? c.set(e.cond, new Map()).get(e.cond); d.set(k, simplifyCalc(v.replace(`var(${n})`, () => e.text))) } defs.delete(n) } } }

  // ---- css text
  const block = (sel, conds, base) => { // base: the class this one modifies, if any
    const keys = [...conds.keys()].sort(byCond), out = []
    const lines = d => fold(new Map([...d].sort((a, b) => (WHOLE[b[0]] ? 1 : 0) - (WHOLE[a[0]] ? 1 : 0))), new Set([...(d === conds.get('') ? [] : conds.values()), ...(base?.values() || [])].filter(o => o !== d).flatMap(o => [...o.keys()]))).map(([p, v]) => `${p}: ${plain(p, v)};`)
    if (conds.has('')) out.push(...lines(conds.get('')).map(l => '  ' + l))
    for (const k of keys) { if (!k) continue; const parts = k.split(' { '), l = lines(conds.get(k)); let pad = '  '; for (const p of parts) { out.push(`${pad}${p} {`); pad += '  ' } out.push(...l.map(x => pad + x)); for (const _ of parts) { pad = pad.slice(2); out.push(`${pad}}`) } }
    if (out.length === 1 && !out[0].includes('{')) return `${sel} { ${out[0].trim()} }`
    return `${sel} {\n${out.join('\n')}\n}`
  }
  const css = [], T = new Map()
  for (const e of doc.rem) (T.get(e.cond) ?? T.set(e.cond, new Map()).get(e.cond)).set('font-size', e.text)
  for (const [n, l] of [...defs].sort((a, b) => a[0] < b[0] ? -1 : 1)) for (const e of l) (T.get(e.cond) ?? T.set(e.cond, new Map()).get(e.cond)).set(n, e.text)
  if (T.size) css.push(block(':root', T))
  const usedTags = new Set(nodes.map(n => n.retag || n.tag))
  if (bodyStyle?.get('')) css.push(block('body', bodyStyle.get('')))
  const rules = sheet.map(s => [...s.style].map(([p, c]) => block(`.${s.name}${p}`, c, s.of && sheet.find(b => b.name === s.of).style.get(p))).join('\n')).filter(Boolean)
  // Whoever reads the draft should know that this line is not the section's own.
  if (doc.turn) { const at = rules.findIndex(r => root.cl?.names.some(c => r.startsWith(`.${c} `)) && r.includes('transform: ')), say = `/* ${doc.turn.says ? `Something around the section draws it at a share of its size: ${doc.turn.says}. tan(atan2(a, b)) is a / b.` : `Something around the section draws it like this${new Set(doc.turn.texts).size > 1 ? ' at the widths taken; between them it may differ' : ''}.`} */`
    if (at >= 0) rules[at] = /\n  transform: /.test(rules[at]) ? rules[at].replace('\n  transform: ', () => `\n  ${say}\n  transform: `) : `${say}\n${rules[at]}` }
  const anims = new Set(); for (const s of all) for (const c of s.values()) for (const d of c.values()) for (const [k, v] of d) if (/^animation(-name)?$/.test(k)) for (const n of m.css.keyframes.keys()) if (new RegExp(`(^|[\\s,])${n.replace(/[^\w-]/g, '\\$&')}([\\s,]|$)`).test(v)) anims.add(n)
  const frames = [...anims].map(n => keyframesText(n, doc, m))

  // ---- html text
  const symbols = new Map(); let ids = 0
  // A picture file cannot see the page's fonts, so it brings those of its words along.
  const lettering = body => { const fams = /<text[\s>]/.test(body) ? new Set([...body.matchAll(/font-family="([^"]*)"/g)].map(x => x[1].replace(/&quot;/g, '"').split(',')[0].replace(/["']/g, '').trim())) : [], css = ft.css.filter(l => [...fams].some(f => l.includes(`font-family: "${f}"`))).map(l => l.replace(/url\("(assets\/[^"]+)"\)/g, (x, f) => { try { return `url(data:font/${f.split('.').pop()};base64,${readFileSync(path.join(dir, f)).toString('base64')})` } catch { return x } }))
    return css.length ? `<style>${css.join('')}</style>` : '' }
  const svgTag = (n, cls) => {
    const src = m.svgs[n.svgId ?? n.id] || { html: n.svg || '', defs: [] }; let h = src.html, mm = h.match(/^<svg([^>]*)>([\s\S]*)<\/svg>$/i); if (!mm) return ''
    const at = {}; for (const a of mm[1].matchAll(/([\w:-]+)="([^"]*)"/g)) at[a[1]] = a[2]
    let body = mm[2].replace(/<!--[\s\S]*?-->|<(title|desc|metadata)[\s\S]*?<\/\1>/g, '').replace(/\s+/g, ' ').replace(/> </g, '><').trim(), extra = src.defs.filter(d => !d.startsWith('external')).join('')
    const own = n.style?.get('')?.get('') || new Map(), size = own.has('width') && own.has('height') ? '' : ['width', 'height'].filter(a => at[a] && !own.has(a)).map(a => ` ${a}="${at[a]}"`).join('')
    const par = at.preserveAspectRatio ? ` preserveAspectRatio="${at.preserveAspectRatio}"` : '', paint = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin'].filter(a => at[a] && !own.has(a)).map(a => ` ${a}="${at[a]}"`).join(''), vb = at.viewBox ? ` viewBox="${at.viewBox}"` : ''
    const out = at.overflow === 'visible' && !own.has('overflow-x') ? ' overflow="visible"' : '' // it draws beyond its box, which neither a file nor a plain symbol would show
    if (body.length + extra.length < 160 && !/ id="/.test(body)) return `<svg${cls}${vb}${par}${size}${paint}${out}>${body}</svg>`
    // Artwork, or a shape too long to read past: a file of its own, unless its colour is decided by the page and changes from width to width.
    const steady = !['fill', 'stroke'].some(p => own.has(p)) && ['color', 'fill', 'stroke'].every(p => new Set(sec.W.map((w, wi) => sec.at[wi].has(n.id) ? sec.computed(n.id, wi, p) : null).filter(Boolean)).size < 2)
    if (at.overflow !== 'visible' && (body.length + extra.length > 9000 || body.length + extra.length > 1200 && steady) && putAsset) {
      const c = src.color || '#000', given = !at.fill && steady && sec.computed(n.id, 0, 'fill'), tint = given && !/^(rgb\(0, 0, 0\)|none)$/.test(given) ? ` fill="${attr(given)}"` : '', key = body + paint + tint + c
      const file = symbols.get(key) || putAsset(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"${vb}${par}${['width', 'height'].filter(a => at[a]).map(a => ` ${a}="${at[a]}"`).join('')}${paint}${tint}>${lettering(body)}${extra ? `<defs>${extra}</defs>` : ''}${body}</svg>`.replace(/currentColor/gi, c)), n.label || n.cl?.names[0] || 'artwork', 'svg'); symbols.set(key, file); n.asImg = true
      // Drawings may be wider than the box they are in, pictures by the baseline below may not.
      const wider = n.bound && usedTags.has('IMG') && !own.has('max-width')
      return `<img${cls} src="${file}" alt="${attr(n.label || '')}"${size}${wider ? ' style="max-width: none"' : ''}>` }
    const over = at.overflow === 'visible' ? ' overflow="visible"' : '', key = body + paint + vb + over; if (!symbols.has(key)) { const id = `${(n.label || n.cl?.names[0] || 'icon').toLowerCase().replace(/[^a-z\d]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'icon'}`; let k = id, i = 2; while ([...symbols.values()].some(s => s.id === k)) k = `${id}-${i++}`
      const prefix = `${k}-paint-`, local = new Map([...(body + extra).matchAll(/ id="([^"]+)"/g)].map((x, i) => [x[1], prefix + (i + 1)])), fix = s => { for (const [a, b] of local) s = s.replaceAll(` id="${a}"`, ` id="${b}"`).replaceAll(`url(#${a})`, `url(#${b})`).replaceAll(`url(&quot;#${a}&quot;)`, `url(#${b})`).replaceAll(`href="#${a}"`, `href="#${b}"`); return s }
      symbols.set(key, { id: k, text: `<symbol id="${k}"${vb}${paint}${over}>${extra ? `<defs>${fix(extra)}</defs>` : ''}${fix(body)}</symbol>` }) }
    return `<svg${cls}${vb}${par}${size}${out}><use href="#${symbols.get(key).id}"/></svg>`
  }
  const INLINE = /^(A|ABBR|B|BDI|BR|CITE|CODE|EM|I|IMG|KBD|LABEL|MARK|Q|S|SMALL|SPAN|STRONG|SUB|SUP|TIME|U|VAR|WBR|svg|BUTTON|INPUT|SELECT|TEXTAREA)$/, VOID = /^(IMG|INPUT|BR|WBR|HR)$/, BLOCKY = /^(DIV|UL|OL|P|H[1-6]|SECTION|ARTICLE|FIGURE|TABLE|FORM|NAV|HEADER|FOOTER|ASIDE|BLOCKQUOTE|DL|LI)$/
  const kidTag = n => n.kids.some(k => isEl(k) && !k.pseudo && (BLOCKY.test(k.retag || k.tag) || kidTag(k)))
  const tagOf = n => { const T = n.retag || n.tag; if (T === 'P' && kidTag(n)) return 'DIV'; if (T === 'A' || T === 'BUTTON') for (let p = n.parent; p; p = p.parent) if (/^(A|BUTTON)$/.test(p.retag || p.tag)) return 'SPAN'; if (T === 'LI' && !/^(UL|OL|MENU)$/.test(n.parent?.retag || n.parent?.tag || '')) return 'DIV'; return T }
  const open = n => { const T = tagOf(n), a = [], C = n.cl?.names.join(' ')
    if (n.root) a.push('data-ref-root'); if (C) a.push(`class="${C}"`)
    for (const [k, v] of Object.entries(n.attrs || {})) { if (k === 'type' && T === 'BUTTON') continue; if ((k === 'href') && T !== 'A') continue; if (/^(width|height)$/.test(k) && T !== 'IMG' && T !== 'svg') continue; a.push(v === '' && !/^(alt|value)$/.test(k) ? k : `${k}="${attr(v)}"`) }
    if (/^(A|BUTTON)$/.test(T) && n.label && !hasText(n)) a.push(`aria-label="${attr(n.label)}"`)
    return `<${T.toLowerCase()}${a.length ? ' ' + a.join(' ') : ''}>` }
  const hasText = n => n.kids.some(k => isEl(k) ? hasText(k) : /\S/.test(k.text))
  const one = (n) => { // everything on one line, exact whitespace
    if (!isEl(n)) return esc(ws(n.text)); if (n.pseudo) return ''
    const T = tagOf(n), C = n.cl?.names.join(' '), cls = C ? ` class="${C}"` : ''
    if (T === 'svg') return svgTag(n, cls)
    if (T === 'IMG' && n.art) return picture(n)
    if (VOID.test(T)) return open(n)
    return `${open(n)}${n.pre ? n.kids.map(k => isEl(k) ? one(k) : esc(k.text)).join('') : n.kids.map(one).join('')}</${T.toLowerCase()}>` }
  const cutAt = i => doc.cuts[i], W = [...sec.W].sort((a, b) => a - b)
  const picture = (n) => { const by = W.map((w, i) => [w, n.art[w], i]).filter(x => x[1]), runs = []
    // Neighbouring widths with one file share a source, which reaches down to the narrowest of them.
    for (const [, f, i] of by.slice().reverse()) if (runs.at(-1)?.f === f) runs.at(-1).i = i; else runs.push({ f, i })
    const src = by[0][1], out = runs.slice(0, -1).map(r => `<source media="(min-width: ${cutAt(r.i - 1)}px)" srcset="${r.f}">`); return `<picture>${out.join('')}${open({ ...n, attrs: { ...n.attrs, src } })}</picture>` }
  const write = (n, pad) => {
    if (!isEl(n)) return [pad + esc(trimWs(n.text))]; if (n.pseudo) return []
    const T = tagOf(n), kids = n.kids.filter(k => !k.pseudo && (isEl(k) || /\S/.test(k.text))), flexy = /flex|grid/.test(n.disp || ''), line = one(n)
    if (line.startsWith('<picture>') && line.length > 130) return line.replace(/<picture>|<source[^>]*>|<img[^>]*>|<\/picture>/g, x => /picture/.test(x) ? `\n${pad}${x}` : `\n${pad}  ${x}`).slice(1).split('\n')
    if (T === 'svg' || VOID.test(T) || !kids.length || n.pre) return [pad + line]
    const inlineRun = !flexy && kids.some((k, i) => !isEl(k) || k.inline && i && kids[i - 1].inline) // a line break next to a block is no space
    if (kids.length === 1 && !isEl(kids[0]) || inlineRun) return [pad + (/^\s|\s$/.test(line) ? line : line)]
    if (line.length < 90 && kids.length < 3) return [pad + line]
    return [pad + open(n), ...kids.flatMap(k => write(k, pad + '  ')), ...(n.more ? [`${pad}  <!-- ${n.more} more like these on the page, out of sight at every width -->`] : []), `${pad}</${T.toLowerCase()}>`]
  }
  const body = res.tree.kids.flatMap(k => write(k, ''))
  const syms = [...symbols.values()].filter(s => s.id), svgs = nodes.filter(n => (n.retag || n.tag) === 'svg'), files = svgs.filter(n => n.asImg).length
  if (files && files === svgs.length && !syms.length) usedTags.delete('svg')
  const base = reset(usedTags).join('\n').replace(/^svg \{ display/m, files ? 'svg, img { display' : 'svg { display') + (files && !usedTags.has('svg') && !usedTags.has('IMG') ? '\nimg { display: block }' : '')
  const src = sec.at.map(a => a.get(sec.root)).find(Boolean), from = `<${src.tag.toLowerCase()}${['id', 'class'].map(k => src.attrs?.[k]?.trim() && ` ${k}="${clip(src.attrs[k].trim().replace(/\s+/g, ' '), 140)}"`).filter(Boolean).join('')}>`.replace(/-->|--!>/g, '')
  const out = [`<!doctype html>`, `<html lang="${attr(m.lang || 'en')}">`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<title>${esc(name)}: study draft</title>`, `<!-- Made from ${from} on ${m.url.split(/[?#]/)[0].replace(/^\w+:\/\/|--+>|\/$/g, '')}. The class names below are the draft's own. -->`,
    `<style>`, css.join('\n'), '', '/* baseline */', base, '', rules.join('\n\n'), frames.length ? '\n' + frames.join('\n') : null, `</style>`,
    ft.css.length ? `<!-- The source's fonts, for comparing only. Swap for your own; the stacks above already name fallbacks. -->\n<style data-ref-fonts>\n${ft.css.join('\n')}\n</style>` : null,
    '', res.tree.root ? '<body data-ref-root>' : '<body>', ...body, syms.length ? `\n<!-- shapes -->\n<svg style="position: absolute; width: 0; height: 0" aria-hidden="true">\n${syms.map(s => s.text).join('\n')}\n</svg>` : null, '</body>', '</html>', ''].filter(x => x !== null).join('\n')
  return { html: out, classes: sheet.length, elements: nodes.filter(n => !n.pseudo && n.tag !== 'BODY').length, tokens: defs.size }
}

export function keyframesText(name, doc, m) {
  const k = m.css.keyframes.get(name); if (!k) return ''
  const user = doc.sec.root, val = v => simplifyCalc(tidyValue(doc.sec.rewrite(v, user, 0, () => false)?.text ?? v))
  return `@keyframes ${name} { ${k.steps.map(s => `${s.at} { ${s.decls.filter(d => !d.prop.startsWith('-webkit-')).map(d => `${d.prop}: ${val(d.value)}`).join('; ')} }`).join(' ')} }`
}
