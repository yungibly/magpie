// From a capture to a small tree where every element carries the authored declarations that decide its look,
// each under the conditions (media, container) that made it win.
import { PROPS, INHERITED } from './distil-page.js'
import { expand, split, beats, spaced, absUrls, WHOLE, GLOBAL } from './distil-css.js'
import { inlineDecls } from './distil-capture.js'
import { turned } from './distil-turn.js'

const INHERIT = new Set(INHERITED), PI = new Map(PROPS.map((p, i) => [p, i]))
/** Nothing a still page can show. Motion and interaction are studied separately. */
const IGNORE = /^(cursor|pointer-events|user-select|will-change|contain|contain-intrinsic.*|content-visibility|touch-action|scroll-.*|scrollbar-.*|overscroll-.*|outline.*|resize|caret-color|accent-color|appearance|transition.*|backface-visibility|transform-style|animation-(play-state|fill-mode|timeline|range.*)|orphans|widows|page-break.*|break-(before|after|inside)|text-rendering|text-size-adjust|font-synthesis|font-display|zoom|color-scheme|forced-color-adjust|print-color-adjust|image-rendering|text-decoration-skip-ink|quotes|speak|src|unicode-bidi|view-transition-.*|interpolate-size|field-sizing|will-.*|all|perspective-origin|-webkit-box-reflect|font-kerning|border-collapse|table-layout|anchor-name|position-anchor)$/
const RESET_ALL = ['box-sizing', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left']
/** What our own reset takes away from the browser's defaults, per tag: these must be restated if the source relied on them. */
const RESET_TAG = { H: ['font-size', 'font-weight'], A: ['color', 'text-decoration-line'], UL: ['list-style-type'], OL: ['list-style-type'], MENU: ['list-style-type'], IMG: ['display', 'max-width'], VIDEO: ['display', 'max-width'], svg: ['display'], CANVAS: ['display'], IFRAME: ['display'],
  FORM: ['font-family', 'font-size', 'font-weight', 'letter-spacing', 'line-height', 'color', 'text-align', 'background-color', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-left-radius', 'border-bottom-right-radius'] }
const resetFor = tag => [...RESET_ALL, ...(/^H[1-6]$/.test(tag) ? RESET_TAG.H : /^(BUTTON|INPUT|TEXTAREA|SELECT)$/.test(tag) ? RESET_TAG.FORM : RESET_TAG[tag] || [])]
export const PLUMBING = /^--(tw-|_|[a-z]?[0-9a-f]{5,}$|[a-zA-Z0-9]{1,2}$|framer-|chakra-|mantine-)/

export class Section {
  constructor(m) {
    this.m = m; this.W = m.widths; this.root = m.snaps[0].root; this.up = m.snaps[0].up
    this.at = m.snaps.map(s => new Map(s.nodes.map(n => [n.id, n])))
    this.parent = new Map(); m.snaps.forEach(s => { for (const n of s.nodes) for (const k of n.kids || []) if (typeof k === 'number') this.parent.set(k, n.id) })
    let c = this.root; for (const u of this.up) { this.parent.set(c, u); c = u }
    this.outside = new Set(this.up)
    this.varAt = m.snaps.map(s => new Map(s.vars)); this.memo = new Map(); this.condMemo = new Map()
    this.tokens = new Map(); this.usage = new Map()
  }
  computed(id, wi, prop, pseudo = '') { const n = this.at[wi].get(id), a = pseudo ? n?.pseudo?.[pseudo] : n?.cs; return a && this.m.snaps[wi].pool[a[PI.get(prop)]] }
  state(id, wi, prop, value) { const { pool } = this.m.snaps[wi]; this.at[wi].get(id).cs[PI.get(prop)] = pool.push(value) - 1 }
  varValue(id, wi, name) { for (let e = id; e !== undefined; e = this.parent.get(e)) { const d = this.varAt[wi].get(e); if (d && name in d) return d[name] } return '' }

  holds(cond, id, wi) {
    if (cond.kind === 'media') { const s = this.m.snaps[wi].media; return s.has(cond.text) ? s.get(cond.text) : cond.test?.(this.W[wi]) ?? false }
    return this.m.snaps[wi].container.get(cond.text)?.has(id) ?? false
  }
  cond(kind, text) { const k = kind + text; if (!this.condMemo.has(k)) this.condMemo.set(k, { kind, text, key: k }); return this.condMemo.get(k) }

  /** Declarations that win on this element at this width: Map(longhand -> {text, conds, cand}). */
  winners(id, wi, pseudo = '') {
    const key = `${id}|${wi}|${pseudo}`; if (this.memo.has(key)) return this.memo.get(key)
    const out = new Map(); this.memo.set(key, out)
    const n = this.at[wi].get(id), { css } = this.m, cands = []; if (!n) return out
    for (const h of this.m.snaps[wi].hits.get(id) || []) {
      if (h.pseudo !== pseudo) continue
      const r = css.rules[h.rule]
      if (!r.media.every(x => this.m.snaps[wi].media.get(x)) || !r.container.every(x => this.m.snaps[wi].container.get(x)?.has(id))) continue
      const conds = [...r.media.map(x => this.cond('media', x)), ...r.container.map(x => this.cond('container', x))]
      r.decls.forEach((d, seq) => cands.push({ ...d, rank: r.rank, spec: h.spec, order: r.order, seq, conds, rule: h.rule }))
    }
    if (!pseudo) inlineDecls(n.attrs?.style).forEach((d, seq) => cands.push({ ...d, value: absUrls(d.value, this.m.base), inline: true, rank: 0, spec: [0, 0, 0], order: 0, seq, conds: [], rule: -1 }))
    cands.sort((a, b) => beats(b, a))
    const covered = new Set()
    // Custom properties first: other values depend on them.
    for (const c of cands) if (c.prop.startsWith('--') && !covered.has(c.prop)) { covered.add(c.prop); out.set(c.prop, { text: c.value, conds: c.conds, cand: c }) }
    const at = pseudo ? id + pseudo : id, peek = t => t.includes('var(') ? this.literal(t, at, wi) : t
    for (const c of cands) {
      if (c.prop.startsWith('--')) continue
      let value = c.value, extra = []
      if (value.includes('var(')) { // a variable holding several parts has to be opened before the shorthand can be split
        for (let g = 0; g < 6; g++) { const t = split(value).find(x => /^var\(/.test(x) && close(x, 3) === x.length - 1 && split(peek(x)).length !== 1); if (!t) break; const o = this.open(t, at, wi); if (!o) { value = null; break } value = value.replace(t, () => o.text); extra.push(...o.conds) }
        if (value === null || value.trim() === '') continue
      }
      for (const [p, text] of expand(c.prop, value, peek)) {
        const cover = WHOLE[p] || [p]; if (cover.every(l => covered.has(l))) continue
        if (WHOLE[p] && cover.some(l => covered.has(l))) covered.add(p)
        cover.forEach(l => covered.add(l)); covered.add(p)
        out.set(p, { text, conds: extra.length ? [...c.conds, ...extra] : c.conds, cand: c })
      }
    }
    return out
  }

  /** Where a custom property comes from: {text, conds, owner}. A pseudo-element ("12::before") may state its own, and has its element's. */
  define(name, id, wi) { for (let e = id; e !== undefined; e = typeof e === 'string' ? parseInt(e) : this.parent.get(e)) { const w = (typeof e === 'string' ? this.winners(parseInt(e), wi, e.slice(e.indexOf(':'))) : this.winners(e, wi)).get(name); if (w) return /^(initial|unset)$/.test(w.text) && w.text === 'initial' ? null : w.text === 'inherit' ? this.define(name, typeof e === 'string' ? parseInt(e) : this.parent.get(e), wi) : { ...w, owner: e } } return null }

  /** Opens one var(...) a single level. */
  open(expr, id, wi) {
    const { name, fallback } = parseVar(expr), d = this.define(name, id, wi)
    if (d) return { text: d.text, conds: d.conds, owner: d.owner }
    const reg = this.m.css.registered.get(name)?.['initial-value']; if (reg !== undefined) return { text: reg, conds: [], owner: id }
    return fallback === null ? null : { text: fallback, conds: [], owner: id }
  }

  /** Authored text with every variable written out. */
  literal(text, id, wi, depth = 0) { return this.rewrite(text, id, wi, () => false, depth)?.text ?? '' }

  /**
   * Replaces var() calls. Those that `keep` accepts stay as variables; the rest are written out, recursively.
   * Returns {text, conds, used:Set}, or null when a variable has no value (the declaration is then void).
   */
  rewrite(text, id, wi, keep, depth = 0) {
    const conds = [], used = new Set(); let out = '', i = 0
    if (depth > 24) return null
    text = spaced(text)
    while (i < text.length) {
      const j = text.indexOf('var(', i); if (j < 0 || (j && /[\w-]/.test(text[j - 1]))) { if (j < 0) { out += text.slice(i); break } out += text.slice(i, j + 4); i = j + 4; continue }
      out += text.slice(i, j); const e = close(text, j + 3), expr = text.slice(j, e + 1), { name } = parseVar(expr), d = this.define(name, id, wi)
      i = e + 1
      if (d && keep(name, d.owner)) { out += `var(${name})`; used.add(name); continue }
      const o = this.open(expr, id, wi); if (!o) return null
      const r = this.rewrite(o.text, o.owner, wi, keep, depth + 1); if (!r) return null
      conds.push(...o.conds, ...r.conds); r.used.forEach(u => used.add(u))
      out += /[-+*/]/.test(text[j - 1] ?? '') || !/^[^()]*\s[-+*/]\s/.test(r.text) || !insideCalc(text, j) ? r.text : `(${r.text})`
    }
    return { text: out.trim(), conds, used }
  }
}
export const close = (s, i) => { let d = 0; for (; i < s.length; i++) { if (s[i] === '(') d++; else if (s[i] === ')' && --d === 0) return i } return s.length - 1 }
const parseVar = e => { const b = e.slice(4, -1), c = split(b, ','), name = c[0], k = b.indexOf(','); return { name, fallback: k < 0 ? null : b.slice(k + 1).trim() } }
const insideCalc = (t, j) => /(calc|min|max|clamp)\([^)]*$/.test(t.slice(0, j))

// ---- conditions -----------------------------------------------------------------------------
const px = v => { const m = v.match(/^([\d.]+)(px|r?em)$/); return m ? +m[1] * (m[2] === 'px' ? 1 : 16) : null }
/** "(width >= 48rem)", "screen and (min-width:768px)" -> "(min-width: 768px)". Non-width features are left as they are. */
export function tidyMedia(text) {
  // "not all and (min-width: 62rem)" is how some tools write "narrower than 62rem". Only a single bound can be turned round.
  const not = text.trim().match(/^not\s+(?:(?:all|screen)\s+and\s+)?(\(.+\))$/is)
  if (not) { const t = tidyMedia(not[1]), low = t.min > 0, high = t.max < Infinity; if (!t.rest && low !== high) return { min: high ? t.max + 0.02 : 0, max: low ? t.min - 0.02 : Infinity, rest: '', width: true }
    return { min: 0, max: Infinity, rest: `(not ${/^\([^()]*\)$/.test(not[1]) ? not[1] : `(${not[1]})`})`, width: false } }
  const keep = [], rest = []
  for (let p of text.split(/\s+and\s+/i)) {
    p = p.trim(); if (/^(only\s+)?(screen|all)$/i.test(p)) continue
    let m
    if ((m = p.match(/^\(\s*(min|max)-width\s*:\s*([\d.]+(?:px|r?em))\s*\)$/i))) keep.push([m[1].toLowerCase(), px(m[2])])
    else if ((m = p.match(/^\(\s*width\s*(>=|<=|>|<)\s*([\d.]+(?:px|r?em))\s*\)$/i))) keep.push([m[1][0] === '>' ? 'min' : 'max', px(m[2]) + (m[1] === '<' ? -0.02 : m[1] === '>' ? 0.02 : 0)])
    else if ((m = p.match(/^\(\s*([\d.]+(?:px|r?em))\s*<=?\s*width\s*(<=?)\s*([\d.]+(?:px|r?em))\s*\)$/i))) keep.push(['min', px(m[1])], ['max', px(m[3]) + (m[2] === '<' ? -0.02 : 0)])
    else rest.push(p)
  }
  return { min: Math.max(0, ...keep.filter(k => k[0] === 'min').map(k => k[1])), max: Math.min(Infinity, ...keep.filter(k => k[0] === 'max').map(k => k[1])), rest: rest.join(' and '), width: keep.length > 0 }
}
const num = n => String(Math.round(n * 100) / 100)
export function condText(t) { return [t.min > 0 && `(min-width: ${num(t.min)}px)`, t.max < Infinity && `(max-width: ${num(t.max)}px)`, t.rest].filter(Boolean).join(' and ') }

/** Combines the conditions of one winner into a single at-rule key, dropping whatever is true at every width. */
export function condition(sec, conds, id) {
  const live = [...new Map(conds.map(c => [c.key, c])).values()].filter(c => !sec.W.every((_, wi) => !sec.at[wi].has(id) || sec.holds(c, id, wi)))
  if (!live.length) return { key: '', test: () => true }
  const media = live.filter(c => c.kind === 'media'), cont = live.filter(c => c.kind === 'container'), parts = []
  if (media.length) {
    let min = 0, max = Infinity; const rest = []; let simple = true
    for (const c of media) { if (c.text.includes(',')) { rest.push(c.text); simple = false; continue } const t = tidyMedia(c.text); min = Math.max(min, t.min); max = Math.min(max, t.max); if (t.rest) rest.push(t.rest) }
    // We only looked between the smallest and largest width; a bound beyond them would switch the look off where nobody checked.
    if (min <= Math.min(...sec.W)) min = 0
    if (max >= Math.max(...sec.W)) max = Infinity
    parts.push('@media ' + (simple || media.length > 1 ? [condText({ min, max, rest: '' }), ...rest].filter(Boolean).join(' and ') : rest[0]))
  }
  for (const c of cont) parts.push('@container ' + c.text)
  return { key: parts.join(' { '), test: wi => live.every(c => sec.holds(c, id, wi)) }
}
export function condRank(key) {
  if (!key) return [0, 0]
  const min = +(key.match(/min-width: ([\d.]+)px/)?.[1] ?? 0), max = +(key.match(/max-width: ([\d.]+)px/)?.[1] ?? 0)
  return min && !max ? [1, min] : max && !min ? [2, 1e5 - max] : min ? [3, min] : [4, 0]
}
export const byCond = (a, b) => { const x = condRank(a), y = condRank(b); return x[0] - y[0] || x[1] - y[1] || (a < b ? -1 : a > b ? 1 : 0) }

/** Width boundary between two sampled widths: an authored breakpoint if there is one, the midpoint otherwise. */
export function breakpoints(sec) {
  const votes = new Map()
  for (const s of sec.m.snaps) for (const t of s.media.keys()) { if (t.includes(',')) continue; const q = tidyMedia(t); if (q.min) votes.set(q.min, (votes.get(q.min) || 0) + 1); if (q.max < Infinity) votes.set(Math.ceil(q.max + 0.001), (votes.get(Math.ceil(q.max + 0.001)) || 0) + 1) }
  const asc = [...sec.W].sort((a, b) => a - b)
  return asc.slice(1).map((hi, i) => { const lo = asc[i], c = [...votes].filter(([v]) => v > lo && v <= hi).sort((a, b) => b[1] - a[1]); return c.length ? Math.round(c[0][0]) : Math.round((lo + hi) / 2) })
}

/**
 * wants: per width {text, conds} or undefined. Returns [{cond, text}] such that, applied in condition order,
 * every width ends up with the text it had. Falls back to plain width bands when authored conditions cannot express it.
 */
export function layer(sec, id, wants, cuts) {
  const W = sec.W, present = W.map((_, wi) => sec.at[wi].has(id))
  const ents = new Map()
  wants.forEach((w, wi) => { if (!w || !present[wi]) return; const c = condition(sec, w.conds, id), k = c.key + '\n' + w.text; if (!ents.has(k)) ents.set(k, { cond: c.key, text: w.text, test: c.test, unit: w.unit }) })
  let list = [...ents.values()].sort((a, b) => byCond(a.cond, b.cond))
  if (list.length === 1 && wants.every((w, wi) => w || !present[wi])) return [{ ...list[0], cond: '' }]
  const ok = l => W.every((_, wi) => { if (!present[wi]) return true; let t; for (const e of l) if (e.test(wi)) t = e.text; return t === wants[wi]?.text })
  if (ok(list)) {
    // Every width covered by a condition: let one of them be the plain line, so the rest read as exceptions to it.
    if (!list.some(e => !e.cond) && wants.every((w, wi) => w || !present[wi])) for (const e of [...list].sort((a, b) => condRank(b.cond)[0] === 2 ? 1 : condRank(a.cond)[0] === 2 ? -1 : 0)) { const l = [{ ...e, cond: '', test: () => true }, ...list.filter(x => x !== e)]; if (ok(l)) { list = l; break } }
    // Repeats of a value that already holds.
    for (let i = list.length - 1; i > 0; i--) { const l = list.filter((_, j) => j !== i); if (ok(l)) list = l }
    return list
  }
  // Bands, smallest width first.
  const asc = W.map((w, wi) => [w, wi]).sort((a, b) => a[0] - b[0]).filter(([, wi]) => present[wi] && wants[wi]); const out = []
  let last
  const sorted = [...W].sort((a, b) => a - b)
  for (const [w, wi] of asc) { const t = wants[wi].text; if (t === last) continue; const i = sorted.indexOf(w), cut = i ? cuts[i - 1] : 0
    out.push({ cond: out.length || (i && wants.some((x, k) => !x && present[k])) ? `@media (min-width: ${cut}px)` : '', text: t, unit: wants[wi].unit, test: k => W[k] >= cut }); last = t }
  return out
}

// ---- the tree ---------------------------------------------------------------------------------
const BLOCKS = new Set('ADDRESS ARTICLE ASIDE BLOCKQUOTE DETAILS DIV DL FIELDSET FIGCAPTION FIGURE FOOTER FORM H1 H2 H3 H4 H5 H6 HEADER HR MAIN NAV OL P PRE SECTION TABLE UL'.split(' '))
const KNOWN = new Set([...BLOCKS, ...'A ABBR B BDI BDO BR BUTTON CITE CODE DATA DD DEL DFN DT EM I IMG INPUT INS KBD LABEL LEGEND LI MARK OPTION OUTPUT PROGRESS Q S SAMP SELECT SMALL SPAN STRONG SUB SUMMARY SUP TBODY TD TEXTAREA TFOOT TH THEAD TIME TR U VAR VIDEO WBR BODY CAPTION COL COLGROUP HGROUP SEARCH'.split(' ')])
const ATTRS = new Set('alt href type placeholder value width height colspan rowspan open checked disabled dir start rows cols datetime'.split(' '))

/**
 * A script may hang an element elsewhere at another width. One element cannot stand in two places of a draft, so where it does not have
 * the parent it has at the widest, it counts as an element of its own from here on, with everything in it.
 */
function separate(m) {
  const home = new Map(), twins = new Map(); let next = Math.max(...m.snaps.flatMap(s => s.nodes.map(n => n.id)))
  for (const s of m.snaps) {
    const by = new Map(s.nodes.map(n => [n.id, n])), fresh = new Map()
    const go = (n, at) => { for (const k of n.kids || []) { if (typeof k !== 'number') continue
      if (!home.has(k)) home.set(k, at); else if (home.get(k) !== at) { const key = `${k}|${at}`; if (!twins.has(key)) twins.set(key, ++next); fresh.set(k, twins.get(key)) }
      if (by.has(k)) go(by.get(k), fresh.get(k) ?? k) } }
    go(by.get(s.root), s.root); if (!fresh.size) continue
    const now = id => fresh.get(id) ?? id, frozen = m.frozen[s.width] || {}
    for (const n of s.nodes) { n.id = now(n.id); if (n.scope !== undefined) n.scope = now(n.scope); if (n.kids) n.kids = n.kids.map(k => (typeof k === 'number' ? now(k) : k)) }
    s.hits = new Map([...s.hits].map(([id, l]) => [now(id), l])); s.vars = s.vars.map(([id, v]) => [now(id), v]); s.container = new Map([...s.container].map(([c, l]) => [c, new Set([...l].map(now))]))
    for (const p of s.moving || []) p.id = now(p.id)
    for (const [id, to] of fresh) { if (m.svgs[id]) m.svgs[to] = m.svgs[id]; if (frozen[id]) { frozen[to] = frozen[id]; delete frozen[id] } }
  }
}

export function build(m) {
  separate(m); const sec = new Section(m), nodes = new Map(), notes = [], cuts = breakpoints(sec)
  const first = id => { for (let wi = 0; wi < sec.W.length; wi++) { const n = sec.at[wi].get(id); if (n) return n } }
  // Indentation: white space that meets the edge of a block draws nothing, at any width.
  const idle = (id, k, prev, next) => !/\S/.test(k.text) && sec.W.every((_, wi) => {
    if (!sec.at[wi].has(id)) return true
    const of = p => sec.computed(id, wi, p) || '', block = x => typeof x === 'number' && sec.at[wi].has(x) && /^(block|flex|grid|table|list-item|flow-root)/.test(sec.computed(x, wi, 'display') || '') && !/^(absolute|fixed)$/.test(sec.computed(x, wi, 'position') || '') && (sec.computed(x, wi, 'float') || 'none') === 'none'
    if (/^(pre|break-spaces)/.test(of('white-space')) || /preserve|break-spaces/.test(of('white-space-collapse'))) return false
    const d = of('display'); return /flex|grid/.test(d) || block(prev) || block(next) || (/^(block|list-item|table-cell|flow-root|inline-block)/.test(d) && (prev === undefined || next === undefined)) })
  const hidden = id => sec.W.every((_, wi) => { const n = sec.at[wi].get(id); return !n || sec.computed(id, wi, 'display') === 'none' })
  const blank = id => { const n = first(id); return n.svg && !/<(path|rect|circle|ellipse|line|poly|text|image|use|foreignObject)/i.test(m.svgs[id]?.html.replace(/<defs[\s\S]*?<\/defs>/g, '') ?? '<path') }
  const stats = { source: sec.at.reduce((s, a) => Math.max(s, a.size), 0) - sec.up.length, hidden: 0 }
  /** Union of children over widths: sites that render different markup per width keep both, each hidden where it was absent. */
  const kids = id => {
    let out = null
    sec.W.forEach((_, wi) => { const k = sec.at[wi].get(id)?.kids; if (!k) return
      if (!out) { out = [...k]; return }
      let last = -1
      for (const x of k) { if (typeof x !== 'number') continue; const i = out.indexOf(x); if (i >= 0) last = i; else { out.splice(last + 1, 0, x); last++; stats.swapped = (stats.swapped || 0) + 1 } } })
    return out || []
  }
  const make = (id, parent) => {
    const n = first(id), T = n.tag
    const node = { id, parent, tag: T, attrs: {}, kids: [], cls: String(n.attrs?.class || '') }
    for (const [k, v] of Object.entries(n.attrs || {})) if (ATTRS.has(k)) node.attrs[k] = v
    if ('href' in node.attrs) node.attrs.href = '#'
    node.label = n.attrs?.['aria-label'] || n.attrs?.title || ''
    if (n.svg) { node.tag = 'svg'; node.svg = id; if (n.attrs.viewBox) node.viewBox = n.attrs.viewBox; node.attrs = Object.fromEntries(['width', 'height'].filter(a => n.attrs[a]).map(a => [a, n.attrs[a]])) }
    else if (T === 'CANVAS' || T === 'IFRAME' || T === 'OBJECT' || T === 'EMBED' || T === 'VIDEO') { node.tag = 'IMG'; node.frozen = T.toLowerCase(); node.attrs = { alt: '' } }
    else if (T === 'IMG') { // where it is hidden, its file says nothing: often a blank dot that saves the download
      const at = sec.W.map((w, wi) => [w, sec.at[wi].get(id)]).filter(([, s]) => s?.src), seen = at.filter(([, s]) => s.rect[2] > 0 && s.rect[3] > 0)
      node.src = Object.fromEntries((seen.length ? seen : at).map(([w, s]) => [w, { url: s.src, natural: s.natural }])); delete node.attrs.value; node.attrs.alt ??= '' }
    else if (!KNOWN.has(T)) node.tag = /^(inline|contents)/.test(sec.computed(id, sec.W.findIndex((_, wi) => sec.at[wi].has(id)), 'display') || '') ? 'SPAN' : 'DIV'
    if (T === 'INPUT' || T === 'TEXTAREA') { if (n.value) node.attrs.value = n.value }
    nodes.set(id, node)
    const list = node.tag !== 'svg' && node.tag !== 'IMG' ? kids(id) : []
    for (const [i, k] of list.entries()) {
      if (typeof k !== 'number' && idle(id, k, list[i - 1], list[i + 1])) continue
      if (typeof k === 'number') { if (hidden(k) || blank(k)) { stats.hidden++; continue } node.kids.push(make(k, node)) } else node.kids.push({ text: k.text })
    }
    return node
  }
  const root = make(sec.root, null); root.root = true
  // Ancestors come along as wrappers, so container widths, grids and percentages keep working; unhelpful ones are dropped later.
  let top = root
  for (const u of sec.up) { const n = first(u); if (n.tag === 'HTML') break
    const w = { id: u, tag: n.tag === 'BODY' ? 'BODY' : KNOWN.has(n.tag) ? 'DIV' : 'DIV', attrs: {}, kids: [top], cls: '', outer: true, parent: null }; top.parent = w; nodes.set(u, w); top = w }
  const body = top

  // ---- styles
  const keepToken = (name, owner) => (sec.outside.has(owner) || owner === sec.root) && !PLUMBING.test(name)
  const styleOf = (node, pseudo) => {
    const id = node.id, per = sec.W.map((_, wi) => sec.at[wi].has(id) ? sec.winners(id, wi, pseudo) : new Map()), props = new Set(per.flatMap(p => [...p.keys()]))
    const out = []
    const want = (wi, prop, from = id) => {
      const w = sec.winners(from, wi, from === id ? pseudo : '').get(prop); if (!w) return undefined
      if (GLOBAL.has(w.text)) return { text: w.text, conds: w.conds, unit: w.cand }
      const r = sec.rewrite(w.text, pseudo && from === id ? id + pseudo : from, wi, keepToken); if (!r || !r.text) return undefined
      return { text: tidyValue(r.text), conds: [...w.conds, ...r.conds], used: r.used, unit: w.cand }
    }
    if (node.outer || node.root) for (const p of INHERIT) props.add(p)
    else if (!pseudo) for (const p of resetFor(first(id).tag)) props.add(p)
    if (node.root) for (const p of resetFor(first(id).tag)) props.add(p)
    for (const prop of props) {
      if (prop.startsWith('--') || IGNORE.test(prop) && !(prop === 'resize' && node.tag === 'TEXTAREA')) continue // a text field shows its grip
      if (first(id).tag === 'HTML') continue
      const anim = prop.startsWith('animation') // entrances are over by now; only endless loops belong to a still page
      const wants = sec.W.map((_, wi) => {
        if (!sec.at[wi].has(id)) return undefined
        if (anim && !/infinite/.test(sec.computed(id, wi, 'animation-iteration-count', pseudo) || '')) return undefined
        let w = want(wi, prop)
        if (w && !/^(inherit|unset)$/.test(w.text)) return w
        if (w?.text === 'unset' && !INHERIT.has(prop)) return w
        // The section's surroundings hand down type and colour; the outermost element we keep has to state them.
        if (node === body && INHERIT.has(prop)) { const h = sec.up.at(-1), x = want(wi, prop, h); if (x && !/(^|[^\w])[\d.]+r?em|%/.test(x.text)) return x; if (x && PI.has(prop)) return { text: sec.computed(id, wi, prop), conds: x.conds, unit: x.unit } }
        if (!w && !pseudo && !node.outer && PI.has(prop) && resetFor(first(id).tag).includes(prop)) return { text: sec.computed(id, wi, prop), conds: [], unit: { ua: prop } }
        return w
      })
      if (wants.every(w => !w)) continue
      node.wants.set(pseudo + '|' + prop, wants)
      for (const e of layer(sec, id, wants, cuts)) out.push({ pseudo, cond: e.cond, prop, text: e.text, unit: e.unit })
    }
    return out
  }
  /** Replaces what one property should be, per width, and rewrites its lines. */
  const patch = (node, pseudo, prop, values) => {
    const k = pseudo + '|' + prop, old = node.wants.get(k) || [], wants = sec.W.map((_, wi) => values[wi] === undefined ? old[wi] : { text: tidyValue(values[wi]), conds: [], unit: { fix: prop } })
    node.wants.set(k, wants); node.decls = node.decls.filter(d => !(d.pseudo === pseudo && d.prop === prop))
    for (const e of layer(sec, node.id, wants, cuts)) node.decls.push({ pseudo, cond: e.cond, prop, text: e.text, unit: ++un })
  }
  /** A value per width for something that is not in the tree, as [{cond, text}]. */
  const spread = (prop, values) => layer(sec, body.id, values.map(text => ({ text: tidyValue(text), conds: [], unit: { fix: prop } })), cuts).map(({ cond, text }) => ({ cond, text }))
  const UNIT = new Map(); let un = 0
  for (const node of nodes.values()) {
    node.wants = new Map()
    node.decls = styleOf(node, '')
    const ps = new Set(sec.at.flatMap(a => Object.keys(a.get(node.id)?.pseudo || {})))
    if (!node.outer) for (const p of ps) { const d = styleOf(node, p); if (d.length) node.decls.push(...d) }
    // Absent at some widths: hidden there.
    const gone = sec.W.map((_, wi) => !sec.at[wi].has(node.id) && (!node.parent || sec.at[wi].has(node.parent.id)))
    if (gone.some(Boolean) && !node.outer) {
      const wants = sec.W.map((_, wi) => ({ text: gone[wi] ? 'none' : sec.computed(node.id, wi, 'display') || 'none', conds: [], unit: { gone: 1 } }))
      node.decls = node.decls.filter(d => !(d.prop === 'display' && !d.pseudo)); const keep = sec.at; sec.at = sec.W.map(() => new Map([[node.id, 1]]))
      for (const e of layer(sec, node.id, wants, cuts)) node.decls.push({ pseudo: '', cond: e.cond, prop: 'display', text: e.text, unit: e.unit }); sec.at = keep
    }
    for (const d of node.decls) { if (!UNIT.has(d.unit)) UNIT.set(d.unit, ++un); d.unit = UNIT.get(d.unit) }
  }
  // Html font-size drives every rem.
  const html = sec.up.at(-1), rem = []
  if (html !== undefined) { const wants = sec.W.map((_, wi) => { const w = sec.winners(html, wi).get('font-size'); if (!w || sec.computed(html, wi, 'font-size') === '16px') return { text: '16px', conds: [] }; const r = sec.rewrite(w.text, html, wi, () => false); return { text: r?.text ?? sec.computed(html, wi, 'font-size'), conds: [...w.conds, ...(r?.conds || [])] } })
    for (const e of layer(sec, html, wants, cuts)) if (e.cond || e.text !== '16px') rem.push(e) }

  // ---- what stands behind the section
  // A page may be shown in a frame: something around the section is cut with clip-path, and what lies behind that shows at the edges.
  const frame = sec.W.map((_, wi) => {
    if (sec.computed(sec.root, wi, 'clip-path') !== 'none') return null
    for (const u of sec.up) { const c = inset(sec.computed(u, wi, 'clip-path'), sec.at[wi].get(u)?.rect, sec.m.snaps[wi].size); if (!c) continue
      const at = sec.up.indexOf(u), own = sec.computed(sec.root, wi, 'background-color'), by = [sec.root, ...sec.up.slice(0, at + 1)].map(x => sec.computed(x, wi, 'background-color')).find(x => x && !clear(x))
      return clear(own) || own === by && !/\/|rgba/.test(own) ? { at, clip: c, by: clear(own) && by } : null }
    return null })
  // From here on that counts as the section's own look, for the draft as for the facts a rewrite is compared with.
  frame.forEach((f, wi) => { if (f) { sec.state(sec.root, wi, 'clip-path', f.clip); if (f.by) sec.state(sec.root, wi, 'background-color', f.by) } })
  if (frame.some(Boolean)) { patch(root, '', 'clip-path', frame.map(f => f?.clip.replace(/\b0px/g, '0') || 'none')); if (frame.some(f => f?.by)) patch(root, '', 'background-color', frame.map(f => f?.by || undefined)) }
  const bg = sec.W.map((_, wi) => {
    for (const u of [sec.root, ...sec.up].slice(frame[wi] ? frame[wi].at + 2 : 0)) { const c = sec.computed(u, wi, 'background-color'); if (u === sec.root) { if (!clear(c)) return undefined; continue }
      if (c && !clear(c)) { const w = sec.winners(u, wi).get('background-color'), r = w && sec.rewrite(w.text, u, wi, keepToken); return { text: r?.text && !GLOBAL.has(r.text) ? tidyValue(r.text) : c, conds: r ? [...w.conds, ...r.conds] : [], unit: 'bg' } } } })
  if (!body.root) body.decls = body.decls.filter(d => !/^(background|min-height|height|overflow|position|display|margin|padding)/.test(d.prop) || (body.kids.length && /^(display|padding|margin)/.test(d.prop)))
  for (const w of nodes.values()) if (w.outer) w.decls = w.decls.filter(d => !/^(background|border.*color|box-shadow|min-height|opacity|transform|visibility|animation|filter|mask|clip-path)/.test(d.prop))
  // Something around the section may stretch or turn it. The section does that itself then, from its own corner, so that it stays where a reader finds it.
  const turn = turned(sec.m.snaps); if (turn) {
    const own = sec.W.map((_, wi) => { const t = sec.computed(sec.root, wi, 'transform'); return t && t !== 'none' ? t : '' }), bare = !own.some(Boolean)
    patch(root, '', 'transform', turn.texts.map((t, wi) => [t === 'none' ? '' : t, own[wi]].filter(Boolean).join(' ') || 'none')); if (bare) patch(root, '', 'transform-origin', sec.W.map(() => '0 0'))
    for (const d of root.decls) if (/^transform/.test(d.prop)) d.keep = true
    if (bare) turn.computed.forEach((t, wi) => sec.state(sec.root, wi, 'transform', turn.texts[wi] === 'none' ? 'none' : t))
    for (const w of nodes.values()) if (w.outer) w.decls = w.decls.filter(d => !/^(scale|rotate)$/.test(d.prop))
    // An offset of half the window goes with a shift back by half of oneself, and that shift stayed behind.
    for (const w of nodes.values()) if (w.outer && sec.W.some((_, wi) => ['transform', 'translate'].some(p => !/^(none|)$/.test(sec.computed(w.id, wi, p) || ''))) && w.decls.some(d => d.prop === 'position' && /absolute|fixed/.test(d.text)) && !(['left', 'right'].every(p => w.decls.some(d => d.prop === p)))) w.decls = w.decls.filter(d => !/^(top|right|bottom|left|inset.*|translate)$/.test(d.prop))
  }
  if (bg.some(Boolean)) { const full = bg.map(b => b || { text: 'transparent', conds: [], unit: 'bg' }); for (const e of layer(sec, body.id, full, cuts)) body.decls.push({ pseudo: '', cond: e.cond, prop: 'background-color', text: e.text, unit: -1 }) }

  return { sec, body, root, nodes, rem, cuts, notes, stats, patch, layer: spread, turn }
}

/** The part of an ancestor's `clip-path: inset(…)` that reaches into a section of this size, written for the section itself; null if none does. rect: the ancestor's box, seen from the section. */
export function inset(clip, rect, [W, H]) {
  const m = clip?.match(/^inset\(([^()]*?)(?:\s+round\s+([^()/]*))?\)$/); if (!m || !rect) return null
  const four = (t, f) => { const [a, b = a, c = a, d = b] = t.trim().split(/\s+/).map(f); return [a, b, c, d] }, len = (v, of) => v.endsWith('%') ? parseFloat(v) / 100 * of : parseFloat(v), raw = four(m[1], v => v)
  const edge = [rect[1] + len(raw[0], rect[3]), W - rect[0] - rect[2] + len(raw[1], rect[2]), H - rect[1] - rect[3] + len(raw[2], rect[3]), rect[0] + len(raw[3], rect[2])], cut = edge.map(v => Math.max(0, Math.round(v * 100) / 100))
  // A round corner of the frame belongs to the section if both its edges are in it.
  const on = edge.map(v => v > -0.5), round = m[2] ? four(m[2], v => (v.endsWith('%') ? 0 : parseFloat(v))).map((r, i) => (on[[0, 0, 2, 2][i]] && on[[3, 1, 1, 3][i]] ? r : 0)) : [0, 0, 0, 0]
  if (cut.every(v => v < 0.5) && !round.some(Boolean)) return null
  const say = l => (l[1] === l[3] ? (l[0] === l[2] ? (l[0] === l[1] ? [l[0]] : l.slice(0, 2)) : l.slice(0, 3)) : l).map(v => `${v}px`).join(' ')
  return `inset(${say(cut)}${round.some(Boolean) ? ` round ${say(round)}` : ''})`
}

/** Token definitions for the names still in use: Map(name -> [{cond, text}]). Values are written out in full, so there is one level. */
export function tokenDefs(doc, names) {
  const { sec, cuts } = doc, out = new Map(), html = sec.up.at(-1) ?? sec.root
  for (const n of names) {
    const wants = sec.W.map((_, wi) => { const d = sec.define(n, sec.root, wi); if (!d) return undefined; const r = sec.rewrite(d.text, d.owner, wi, () => false); return r && { text: tidyValue(r.text), conds: [...d.conds, ...r.conds] } })
    if (wants.some(Boolean)) out.set(n, layer(sec, html, wants, cuts))
  }
  return out
}

/** Fully transparent, as computed styles spell it. Note rgb(0, 0, 0) is black. */
export const clear = c => !c || c === 'transparent' || /^rgba\(.*, 0\)$|\/ 0\)$/.test(c)
const hex = n => Math.round(n).toString(16).padStart(2, '0')
const APART = /url\((?:"[^"]*"|'[^']*'|[^)"']*)\)|"[^"]*"|'[^']*'/g
/** Small notation clean-ups that never change meaning. */
export function tidyValue(v) {
  const as = []; v = v.replace(APART, m => `\u0001${as.push(m) - 1}\u0001`) // an address or a text is not notation: in a data: address even a # would end it
  return spaced(v).replace(/\s+/g, ' ')
    .replace(/rgba?\((\d+), ?(\d+), ?(\d+)\)/g, (m, r, g, b) => `#${hex(+r)}${hex(+g)}${hex(+b)}`)
    .replace(/#([0-9a-f])\1([0-9a-f])\2([0-9a-f])\3(?![0-9a-f])/gi, '#$1$2$3')
    .replace(/(^|[\s(,*/+-])(0)\.(\d)/g, '$1$2.$3').replace(/(^|[\s(,+*/-])\.(\d)/g, '$10.$2')
    .replace(/(^|[\s(])calc\(((?:[^()])+)\)/g, (m, a, b) => /[\s][-+]\s|[*/]/.test(b) ? m : a + b.trim())
    .replace(/,(?=\S)/g, ', ')
    .replace(/matrix\(1, 0, 0, 1, (-?[\d.]+), (-?[\d.]+)\)/g, (_, x, y) => +y === 0 ? `translateX(${x}px)` : +x === 0 ? `translateY(${y}px)` : `translate(${x}px, ${y}px)`)
    .replace(/\s*\)/g, ')').replace(/\(\s+/g, '(').replace(/\b(\d{5,}(\.\d+)?|[\d.]+e\+?\d+)px\b/g, '9999px').trim().replace(/\u0001(\d+)\u0001/g, (_, i) => as[i])
}
