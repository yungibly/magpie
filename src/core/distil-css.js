// Stylesheet text in, authored declarations out: parsing, cascade order, shorthands.
// The browser does the selector matching (it is exact and fast); this file does the bookkeeping.
import * as csstree from 'css-tree'

const RAW = { parseValue: false, parseCustomProperty: false, parseRulePrelude: false, parseAtrulePrelude: false, onParseError() {} }

/** Splits on a separator outside brackets and quotes. sep: ',' | '/' | ' ' */
export function split(text, sep = ' ') {
  const out = []; let d = 0, q = '', cur = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') { cur += c + (text[++i] ?? ''); continue }
    if (q) { cur += c; if (c === q) q = ''; continue }
    if (c === '"' || c === "'") { q = c; cur += c; continue }
    if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--
    if (d === 0 && (sep === ' ' ? /\s/.test(c) : c === sep)) { if (cur.trim()) out.push(cur.trim()); cur = '' } else cur += c
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}
export const absUrls = (v, base) => /url\(/i.test(v) ? v.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi, (m, a, b, c) => { const u = (a ?? b ?? c ?? '').trim(); if (!u || u[0] === '#' || /^data:/i.test(u)) return m; try { return `url("${new URL(u, base).href}")` } catch { return m } }) : v

const PSEUDO_EL = /::?(before|after)$/i, OTHER_PSEUDO_EL = /::[\w-]+(\([^)]*\))?$|:(first-line|first-letter)$/i

export function parseSheets(sheets) {
  // Names such as --leading-135\% are legal but trip every later step, so they get a plain spelling; `real` leads back.
  const real = new Map(), plain = s => s.includes('\\') ? s.replace(/--(?:[\w-]|\\.)*\\.(?:[\w-]|\\.)*/g, n => { const p = n.replace(/\\(.)/g, (_, c) => c === '%' ? 'pct' : '-'); real.set(p, n.replace(/\\(.)/g, '$1')); return p }) : s
  const rules = [], fontFaces = [], keyframes = new Map(), registered = new Map(), layers = { kids: new Map() }
  const layerNode = path => { let n = layers; for (const p of path) { if (!n.kids.has(p)) n.kids.set(p, { kids: new Map() }); n = n.kids.get(p) } return n }
  let anon = 0
  const declsOf = (block, base) => { const out = []; block.children.forEach(n => { if (n.type === 'Declaration') out.push({ prop: n.property.startsWith('--') ? plain(n.property) : n.property.toLowerCase(), value: plain(absUrls((n.value.value ?? '').trim(), base)), important: !!n.important }) }); return out }
  const walk = (list, cx) => list.forEach(n => {
    if (n.type === 'Rule') return rule(n.prelude.value ?? csstree.generate(n.prelude), n.block, cx)
    if (n.type === 'Raw' && cx.parent) { const t = csstree.parse(n.value, RAW); return walk(t.children, cx) }
    if (n.type !== 'Atrule') return
    const name = n.name.toLowerCase(), pre = (n.prelude?.value ?? '').trim()
    if (name === 'layer') {
      if (!n.block) { for (const l of split(pre, ',')) layerNode([...cx.layer, ...l.split('.')]); return }
      const path = [...cx.layer, ...(pre ? pre.split('.') : [`(anon ${++anon})`])]; layerNode(path); return body(n, { ...cx, layer: path })
    }
    if (name === 'media' || name === 'container' || name === 'supports') return body(n, { ...cx, [name]: [...cx[name], pre.replace(/\s+/g, ' ')] })
    if (name === 'scope' || name === 'starting-style') return
    if (name === 'font-face') return fontFaces.push(Object.fromEntries(declsOf(n.block, cx.base).map(d => [d.prop, d.value])))
    if (/^(-webkit-)?keyframes$/.test(name)) { if (!keyframes.has(pre) || name === 'keyframes') keyframes.set(pre.replace(/^["']|["']$/g, ''), { steps: n.block.children.toArray().map(k => ({ at: k.prelude?.value ?? csstree.generate(k.prelude), decls: declsOf(k.block, cx.base) })) }) ; return }
    if (name === 'property') return registered.set(pre, Object.fromEntries(declsOf(n.block, cx.base).map(d => [d.prop, d.value])))
  })
  /** An at-rule nested in a style rule can hold bare declarations; they belong to the parent selector. */
  const body = (n, cx) => { if (!n.block) return; if (cx.parent) emit(cx.parent, n.block, cx); walk(n.block.children, cx) }
  const rule = (prelude, block, cx) => {
    if (!block) return
    let list = split(prelude, ',')
    if (cx.parent) { const p = cx.parent.length > 1 ? `:is(${cx.parent.join(', ')})` : cx.parent[0]; list = list.map(s => /(^|[^\\])&/.test(s) ? s.replace(/&/g, p) : `${p} ${s}`) }
    emit(list, block, cx); walk(block.children, { ...cx, parent: list })
  }
  const emit = (list, block, cx) => { const decls = declsOf(block, cx.base); if (decls.length) rules.push({ order: rules.length, selectors: list, decls, scope: cx.scope, media: cx.media, container: cx.container, supports: cx.supports, layer: cx.layer }) }
  for (const s of sheets) walk(csstree.parse(s.text, RAW).children, { base: s.base, scope: s.scope, media: s.media ? [s.media] : [], container: [], supports: [], layer: [], parent: null })
  // Later layers win; a layer's own rules beat its sublayers; unlayered rules beat them all.
  const rank = new Map(); let r = 0
  ;(function visit(n, path) { for (const [k, c] of n.kids) visit(c, [...path, k]); rank.set(path.join('.'), path.length ? ++r : 1e6) })(layers, [])
  for (const x of rules) x.rank = rank.get(x.layer.join('.'))
  return { rules, fontFaces, keyframes, registered, real }
}

/** "a:hover::before" -> {match:'a:hover', pseudo:'::before'}; null for pseudo-elements we do not reproduce. */
export function subject(sel) {
  const m = sel.match(PSEUDO_EL)
  if (m) return { match: sel.slice(0, m.index).replace(/([\s>+~]|^)$/, '$1*') || '*', pseudo: '::' + m[1].toLowerCase() }
  if (OTHER_PSEUDO_EL.test(sel)) return null
  return { match: sel, pseudo: '' }
}

const specCache = new Map()
export function specificity(sel) {
  if (specCache.has(sel)) return specCache.get(sel)
  const max = l => l.reduce((m, x) => cmp3(x, m) > 0 ? x : m, [0, 0, 0])
  const of = n => {
    const s = [0, 0, 0], add = x => { s[0] += x[0]; s[1] += x[1]; s[2] += x[2] }
    n.children?.forEach(c => {
      if (c.type === 'IdSelector') s[0]++
      else if (c.type === 'ClassSelector' || c.type === 'AttributeSelector') s[1]++
      else if (c.type === 'TypeSelector') { if (!/(^|\|)\*$/.test(c.name)) s[2]++ }
      else if (c.type === 'PseudoElementSelector') s[2]++
      else if (c.type === 'PseudoClassSelector') {
        const lists = c.children?.toArray().filter(x => x.type === 'SelectorList') || [], nm = c.name.toLowerCase()
        if (nm === 'where') return
        if (/^(is|not|has|matches|-webkit-any)$/.test(nm)) return add(max(lists.flatMap(l => l.children.toArray().map(of))))
        s[1]++; const nth = c.children?.first; if (nth?.type === 'Nth' && nth.selector) add(max(nth.selector.children.toArray().map(of)))
      }
    })
    return s
  }
  let v = [0, 1, 0]
  try { v = of(csstree.parse(sel, { context: 'selector' })) } catch {}
  specCache.set(sel, v); return v
}
const cmp3 = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
/** Cascade order of two candidates: >0 when a beats b. */
export function beats(a, b) {
  const i = (a.important ? 1 : 0) - (b.important ? 1 : 0); if (i) return i
  const n = (a.inline ? 1 : 0) - (b.inline ? 1 : 0); if (n) return n
  const l = a.important ? b.rank - a.rank : a.rank - b.rank; if (l) return l
  return cmp3(a.spec, b.spec) || a.order - b.order || a.seq - b.seq
}

// ---- shorthands -------------------------------------------------------------------------------
const S4 = ['top', 'right', 'bottom', 'left'], four = f => S4.map(f)
export const BOX = {
  margin: four(s => `margin-${s}`), padding: four(s => `padding-${s}`), inset: S4,
  'border-width': four(s => `border-${s}-width`), 'border-style': four(s => `border-${s}-style`), 'border-color': four(s => `border-${s}-color`),
  'border-radius': ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'],
}
const PAIR = {
  'margin-inline': ['margin-left', 'margin-right'], 'margin-block': ['margin-top', 'margin-bottom'], 'padding-inline': ['padding-left', 'padding-right'], 'padding-block': ['padding-top', 'padding-bottom'],
  'inset-inline': ['left', 'right'], 'inset-block': ['top', 'bottom'], gap: ['row-gap', 'column-gap'], 'grid-gap': ['row-gap', 'column-gap'], overflow: ['overflow-x', 'overflow-y'],
  'place-items': ['align-items', 'justify-items'], 'place-content': ['align-content', 'justify-content'], 'place-self': ['align-self', 'justify-self'],
  'border-inline-width': ['border-left-width', 'border-right-width'], 'border-block-width': ['border-top-width', 'border-bottom-width'], 'border-inline-color': ['border-left-color', 'border-right-color'], 'border-block-color': ['border-top-color', 'border-bottom-color'],
  'border-inline-style': ['border-left-style', 'border-right-style'], 'border-block-style': ['border-top-style', 'border-bottom-style'],
}
const RENAME = {
  'margin-inline-start': 'margin-left', 'margin-inline-end': 'margin-right', 'margin-block-start': 'margin-top', 'margin-block-end': 'margin-bottom',
  'padding-inline-start': 'padding-left', 'padding-inline-end': 'padding-right', 'padding-block-start': 'padding-top', 'padding-block-end': 'padding-bottom',
  'inset-inline-start': 'left', 'inset-inline-end': 'right', 'inset-block-start': 'top', 'inset-block-end': 'bottom',
  'inline-size': 'width', 'block-size': 'height', 'min-inline-size': 'min-width', 'max-inline-size': 'max-width', 'min-block-size': 'min-height', 'max-block-size': 'max-height',
  'border-start-start-radius': 'border-top-left-radius', 'border-start-end-radius': 'border-top-right-radius', 'border-end-end-radius': 'border-bottom-right-radius', 'border-end-start-radius': 'border-bottom-left-radius',
  'grid-row-gap': 'row-gap', 'grid-column-gap': 'column-gap', 'word-wrap': 'overflow-wrap', 'font-smoothing': '-webkit-font-smoothing',
}
const LOGICAL_SIDE = { 'border-inline-start': 'border-left', 'border-inline-end': 'border-right', 'border-block-start': 'border-top', 'border-block-end': 'border-bottom' }
const KEEP_PREFIX = /^-webkit-(font-smoothing|text-fill-color|text-stroke|text-stroke-width|text-stroke-color|line-clamp|box-orient|box-reflect)$/
const BG = ['background-image', 'background-position-x', 'background-position-y', 'background-size', 'background-repeat', 'background-attachment', 'background-origin', 'background-clip', 'background-color']
/** Shorthands left whole. The value lists what each one covers, so the cascade stays right. */
export const WHOLE = {
  transition: ['transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay', 'transition-behavior'],
  animation: ['animation-name', 'animation-duration', 'animation-timing-function', 'animation-delay', 'animation-iteration-count', 'animation-direction', 'animation-fill-mode', 'animation-play-state', 'animation-timeline'],
  mask: ['mask-image', 'mask-position', 'mask-position-x', 'mask-position-y', 'mask-size', 'mask-repeat', 'mask-origin', 'mask-clip', 'mask-composite', 'mask-mode'],
  background: BG, 'background-position': ['background-position-x', 'background-position-y'],
  'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'], grid: ['grid-template-rows', 'grid-template-columns', 'grid-template-areas', 'grid-auto-rows', 'grid-auto-columns', 'grid-auto-flow'],
  columns: ['column-width', 'column-count'], 'text-wrap': ['text-wrap-mode', 'text-wrap-style'], 'white-space': ['white-space-collapse', 'text-wrap-mode'],
  'font-variant': ['font-variant-caps', 'font-variant-ligatures', 'font-variant-numeric'], 'mask-position': ['mask-position-x', 'mask-position-y'], 'border-image': ['border-image-source', 'border-image-slice', 'border-image-width', 'border-image-outset', 'border-image-repeat'],
  '-webkit-text-stroke': ['-webkit-text-stroke-width', '-webkit-text-stroke-color'], 'list-style': ['list-style-type', 'list-style-position', 'list-style-image'],
}
const COLOR_WORDS = new Set('transparent currentcolor white black red green blue gray grey silver orange purple yellow pink teal navy gold canvas canvastext buttonface buttontext snow ivory beige tomato coral'.split(' '))
const STYLES = new Set('none hidden dotted dashed solid double groove ridge inset outset wavy'.split(' '))
export const GLOBAL = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer'])
export function kind(tok) {
  const t = tok.toLowerCase()
  if (/^#[0-9a-f]{3,8}$/.test(t) || COLOR_WORDS.has(t) || /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(/.test(t)) return 'color'
  if (/^(url|image-set|(-webkit-)?(repeating-)?(linear|radial|conic)-gradient|-webkit-image-set)\(/.test(t)) return 'image'
  if (STYLES.has(t)) return 'style'
  if (/^[+-]?[\d.]+(e[+-]?\d+)?$/.test(t)) return 'number'
  if (/^[+-]?[\d.]+m?s$/.test(t)) return 'time'
  if (/^[+-]?[\d.]+(%|[a-z]+)$/.test(t) || /^(calc|min|max|clamp|round|env|anchor|anchor-size|fit-content|minmax)\(/.test(t)) return 'length'
  return 'word'
}

/**
 * One authored declaration -> longhand/value pairs, keeping the authored text of each part.
 * `peek(token)` gives the resolved text of a token such as var(--x), used only to tell what kind of value it is.
 */
export function expand(prop, value, peek = t => t) {
  if (prop.startsWith('--')) return [[prop, value]]
  if (/^-(moz|ms|o)-/.test(prop)) return []
  if (prop.startsWith('-webkit-') && !KEEP_PREFIX.test(prop)) { if (/^-webkit-(box|tap|touch|user|overflow|print|locale|line-break|margin|hyphens|highlight|flex|order|align|justify)/.test(prop)) return []; prop = prop.slice(8) }
  if (RENAME[prop]) return [[RENAME[prop], value]]
  for (const k in LOGICAL_SIDE) if (prop.startsWith(k)) return expand(prop.replace(k, LOGICAL_SIDE[k]), value, peek)
  const g = GLOBAL.has(value.toLowerCase()), k = t => kind(peek(t))
  if (BOX[prop]) {
    if (prop === 'border-radius' && split(value, '/').length > 1) return BOX[prop].map((l, i) => { const [a, b] = split(value, '/').map(h => { const t = split(h); return t[i] ?? t[i - 2] ?? t[0] }); return [l, `${a} ${b}`] })
    const t = split(value); return BOX[prop].map((l, i) => [l, t[i] ?? t[i === 3 ? 1 : i - 2] ?? t[0]])
  }
  if (PAIR[prop]) { const t = split(value); return PAIR[prop].map((l, i) => [l, t[i] ?? t[0]]) }
  let m
  if (prop === 'border' || (m = prop.match(/^border-(top|right|bottom|left|inline|block)$/))) {
    const sides = prop === 'border' ? S4 : { inline: ['left', 'right'], block: ['top', 'bottom'] }[m[1]] || [m[1]]
    let w = 'medium', s = 'none', c = 'currentcolor'
    if (g) w = s = c = value
    else for (const t of split(value)) { const x = k(t), r = peek(t).toLowerCase(); if (x === 'style') s = t; else if (x === 'length' || x === 'number' || /^(thin|medium|thick)$/.test(r)) w = t; else c = t }
    return sides.flatMap(d => [[`border-${d}-width`, w], [`border-${d}-style`, s], [`border-${d}-color`, c]])
  }
  if (prop === 'outline') { let w = 'medium', s = 'none', c = 'auto'; for (const t of split(value)) { const x = k(t); if (x === 'style' || t === 'auto') s = t; else if (x === 'length' || x === 'number') w = t; else c = t } return [['outline-width', w], ['outline-style', s], ['outline-color', c]] }
  if (prop === 'text-decoration') { const o = { l: [], c: 'currentcolor', s: 'solid', t: 'auto' }; for (const t of split(value)) { const x = k(t), r = peek(t); if (/^(none|underline|overline|line-through|blink|inherit|initial|unset)$/.test(r)) o.l.push(t); else if (x === 'style') o.s = t; else if (x === 'length' || /^(auto|from-font)$/.test(r)) o.t = t; else o.c = t } return [['text-decoration-line', o.l.join(' ') || 'none'], ['text-decoration-color', o.c], ['text-decoration-style', o.s], ['text-decoration-thickness', o.t]] }
  if (prop === 'flex') {
    const t = split(value), v = value.toLowerCase(); let a = '1', b = '1', c = '0%'
    if (g) a = b = c = value; else if (v === 'none') a = b = '0', c = 'auto'; else if (v === 'auto') c = 'auto'
    else { const n = t.filter(x => k(x) === 'number'), l = t.filter(x => k(x) !== 'number'); a = n[0] ?? '1'; b = n[1] ?? '1'; if (n[2] !== undefined) c = n[2] === '0' ? '0%' : n[2]; else if (l[0]) c = l[0] }
    return [['flex-grow', a], ['flex-shrink', b], ['flex-basis', c]]
  }
  if (prop === 'flex-flow') { const t = split(value), w = t.find(x => /wrap/.test(peek(x))), d = t.find(x => x !== w); return [['flex-direction', d || 'row'], ['flex-wrap', w || 'nowrap']] }
  if (prop === 'grid-column' || prop === 'grid-row') { const [a, b] = split(value, '/'); return [[`${prop}-start`, a], [`${prop}-end`, b ?? (/^[a-z_-][\w-]*$/i.test(a) && a !== 'auto' ? a : 'auto')]] }
  if (prop === 'grid-area') { const t = split(value, '/'), id = x => /^[a-z_-][\w-]*$/i.test(x) && x !== 'auto'; const a = t[0], b = t[1] ?? (id(a) ? a : 'auto'); return [['grid-row-start', a], ['grid-column-start', b], ['grid-row-end', t[2] ?? (id(a) ? a : 'auto')], ['grid-column-end', t[3] ?? (id(b) ? b : 'auto')]] }
  if (prop === 'container') { const [n, t] = split(value, '/'); return [['container-name', n], ['container-type', t ?? 'normal']] }
  if (prop === 'background') {
    const layers = split(value, ','), t = split(value)
    if (g) return [['background-image', value], ['background-color', value]]
    if (value === 'none' || value === '0 0' || value === '0') return [['background-image', 'none'], ['background-color', 'transparent']]
    if (layers.length === 1 && t.length === 1) return k(t[0]) === 'image' ? [['background-image', t[0]], ['background-color', 'transparent']] : k(t[0]) === 'color' ? [['background-image', 'none'], ['background-color', t[0]]] : [['background', value]]
    if (layers.every(l => split(l).length === 1 && k(l) === 'image')) return [['background-image', value], ['background-color', 'transparent']]
    return [['background', value]]
  }
  if (prop === 'background-position' && split(value, ',').length === 1) { const t = split(value); return [['background-position-x', /^(top|bottom)$/.test(t[0]) ? t[1] ?? 'center' : t[0]], ['background-position-y', /^(top|bottom)$/.test(t[0]) ? t[0] : t[1] ?? 'center']] }
  if (prop === 'font') {
    if (g) return ['font-style', 'font-weight', 'font-size', 'line-height', 'font-family'].map(p => [p, value])
    const t = split(value), i = t.findIndex(x => /^(length)$/.test(k(split(x, '/')[0])) || /^(x+-)?(small|large)(er)?$|^medium$/.test(x))
    if (i < 0) return [['font', value]]
    let [fs, lh] = split(t[i], '/'), rest = t.slice(i + 1)
    if (rest[0]?.startsWith('/')) { lh = rest[0].length > 1 ? rest[0].slice(1) : rest[1]; rest = rest.slice(rest[0].length > 1 ? 1 : 2) } else if (t[i].endsWith('/')) { lh = rest[0]; rest = rest.slice(1) }
    let st = 'normal', wt = 'normal'; for (const x of t.slice(0, i)) { const r = peek(x); if (/^(italic|oblique)/.test(r)) st = x; else if (/^(\d+|bold|bolder|lighter)$/.test(r)) wt = x }
    return [['font-style', st], ['font-weight', wt], ['font-size', fs], ['line-height', lh ?? 'normal'], ['font-family', rest.join(' ')]]
  }
  if (prop === 'all') return g ? [['all', value]] : []
  return [[prop, value]]
}

// ---- the way back: longhands -> the shortest shorthand a person would write ---------------------
const box = v => v[0] === v[1] && v[1] === v[2] && v[2] === v[3] ? v[0] : v[0] === v[2] && v[1] === v[3] ? `${v[0]} ${v[1]}` : v[1] === v[3] ? `${v[0]} ${v[1]} ${v[2]}` : v.join(' ')
/** map: Map(prop -> value). Returns [[prop, value]] with shorthands folded. */
export function fold(map, others = new Set()) {
  const safe = l => !l.some(p => others.has(p) && !map.has(p)) // a shorthand also resets what it does not mention
  const m = new Map(map), has = l => l.every(p => m.has(p)), take = l => l.map(p => { const v = m.get(p); m.delete(p); return v }), clean = v => !v.some(x => GLOBAL.has(x))
  const put = (p, v) => m.set(p, v)
  if (has(BOX['border-width']) && has(BOX['border-style']) && has(BOX['border-color'])) {
    const per = S4.map(s => `${m.get(`border-${s}-width`)} ${m.get(`border-${s}-style`)} ${m.get(`border-${s}-color`)}`)
    if (new Set(per).size === 1 && clean(split(per[0]))) { [...BOX['border-width'], ...BOX['border-style'], ...BOX['border-color']].forEach(p => m.delete(p)); put('border', per[0]) }
  }
  for (const s of S4) { const l = [`border-${s}-width`, `border-${s}-style`, `border-${s}-color`]; if (has(l) && clean(l.map(p => m.get(p)))) put(`border-${s}`, take(l).join(' ')) }
  for (const [p, a, b] of [['border-inline', 'border-left', 'border-right'], ['border-block', 'border-top', 'border-bottom']]) if (m.has(a) && m.get(a) === m.get(b)) { const v = m.get(a); m.delete(a); m.delete(b); put(p, v) }
  for (const p of ['border-width', 'border-style', 'border-color', 'border-radius', 'margin', 'padding', 'inset']) if (has(BOX[p])) {
    const v = BOX[p].map(l => m.get(l)); if (!clean(v) && new Set(v).size > 1) continue
    if (p === 'border-radius' && v.some(x => split(x).length > 1) && new Set(v).size > 1) continue
    take(BOX[p]); put(p, p === 'border-radius' && split(v[0]).length > 1 ? split(v[0]).join(' / ') : box(v))
  }
  for (const [p, l] of [['margin-inline', PAIR['margin-inline']], ['margin-block', PAIR['margin-block']], ['padding-inline', PAIR['padding-inline']], ['padding-block', PAIR['padding-block']], ['inset-inline', PAIR['inset-inline']], ['inset-block', PAIR['inset-block']]])
    if (has(l) && clean(l.map(x => m.get(x)))) { const v = take(l); put(p, v[0] === v[1] ? v[0] : v.join(' ')) }
  for (const [p, l] of [['gap', PAIR.gap], ['overflow', PAIR.overflow], ['place-items', PAIR['place-items']], ['place-content', PAIR['place-content']]])
    if (has(l) && clean(l.map(x => m.get(x))) && (p === 'gap' || p === 'overflow' || m.get(l[0]) === m.get(l[1]))) { const v = take(l); put(p, v[0] === v[1] ? v[0] : v.join(' ')) }
  const ar = ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end']; if (has(ar) && new Set(ar.map(p => m.get(p))).size === 1 && /^[a-z_]/i.test(m.get(ar[0]))) put('grid-area', take(ar)[0])
  for (const p of ['grid-column', 'grid-row']) { const l = [`${p}-start`, `${p}-end`]; if (has(l)) { const v = take(l); put(p, v[1] === 'auto' || (v[0] === v[1] && /^[a-z]/i.test(v[0])) ? v[0] : `${v[0]} / ${v[1]}`) } else if (m.has(l[0]) && !GLOBAL.has(m.get(l[0])) && safe(l)) put(p, take([l[0]])[0]) }
  const fl = ['flex-grow', 'flex-shrink', 'flex-basis']
  if (has(fl) && clean(fl.map(x => m.get(x)))) { const [a, b, c] = take(fl); put('flex', a === '0' && b === '0' && c === 'auto' ? 'none' : a === '1' && b === '1' && c === 'auto' ? 'auto' : b === '1' && c === '0%' ? a : `${a} ${b} ${c === '0px' ? '0' : c}`) }
  if (m.has('background-position-x') && m.has('background-position-y')) { const [x, y] = take(['background-position-x', 'background-position-y']); put('background-position', split(x, ',').length === 1 && split(y, ',').length === 1 ? (x === y && x === 'center' ? 'center' : `${x} ${y}`) : split(x, ',').map((v, i) => `${v} ${split(y, ',')[i] ?? split(y, ',')[0]}`).join(', ')) }
  const td = ['text-decoration-line', 'text-decoration-style', 'text-decoration-color', 'text-decoration-thickness'], bg = ['background-color', 'background-image', 'background-size', 'background-position', 'background-position-x', 'background-position-y', 'background-repeat', 'background-clip', 'background-origin', 'background-attachment']
  if (m.has('text-decoration-line') && safe(td)) { const o = td, v = o.map(p => m.get(p)); o.forEach(p => m.delete(p)); put('text-decoration', [v[0], v[1] && v[1] !== 'solid' ? v[1] : '', v[2] && !/^currentcolor$/i.test(v[2]) ? v[2] : '', v[3] && v[3] !== 'auto' ? v[3] : ''].filter(Boolean).join(' ')) }
  { const l = ['background-image', 'background-position', 'background-size', 'background-repeat']
    if (has(l) && l.every(p => split(m.get(p), ',').length === 1) && clean(l.map(p => m.get(p))) && !['background', 'background-clip', 'background-origin', 'background-attachment'].some(p => m.has(p)) && safe([...bg, 'background'])) {
      const [i, pos, size, rep] = take(l), c = m.get('background-color'); m.delete('background-color'); put('background', [c, i, `${/^(50% 50%|center center)$/.test(pos) ? 'center' : pos} / ${size}`, rep === 'repeat' ? '' : rep].filter(Boolean).join(' ')) } }
  if (m.has('background-color') && !bg.slice(1).some(p => m.has(p)) && !m.has('background') && safe([...bg, 'background'])) put('background', take(['background-color'])[0])
  else if (m.has('background-image') && !['background', ...bg].some(p => p !== 'background-image' && m.has(p)) && safe([...bg, 'background'])) put('background', take(['background-image'])[0])
  const oc = ['outline-width', 'outline-style', 'outline-color']; if (has(oc)) put('outline', take(oc).join(' '))
  const cn = ['container-name', 'container-type']; if (has(cn)) { const [n, t] = take(cn); put(n === 'none' ? 'container-type' : 'container', n === 'none' ? t : `${n} / ${t}`) }
  return order([...m])
}
const ORDER = `content container container-type container-name position inset inset-block inset-inline top right bottom left z-index isolation float clear order grid-area grid-column grid-row
display flex-direction flex-wrap grid-template grid-template-areas grid-template-columns grid-template-rows grid-auto-flow grid-auto-columns grid-auto-rows columns place-items place-content align-items align-content justify-items justify-content gap row-gap column-gap
flex flex-grow flex-shrink flex-basis align-self justify-self box-sizing width min-width max-width height min-height max-height aspect-ratio margin margin-block margin-inline margin-top margin-right margin-bottom margin-left
padding padding-block padding-inline padding-top padding-right padding-bottom padding-left overflow overflow-x overflow-y object-fit object-position
font font-family font-size font-weight font-style font-variant font-feature-settings font-variation-settings line-height letter-spacing text-align text-wrap white-space text-transform text-decoration text-indent text-overflow color -webkit-text-fill-color
background background-color background-image background-position background-size background-repeat background-clip border border-block border-inline border-top border-right border-bottom border-left border-width border-style border-color border-radius box-shadow outline fill stroke
opacity mix-blend-mode filter backdrop-filter mask mask-image clip-path transform transform-origin translate rotate scale perspective transition animation`.split(/\s+/)
const RANK = new Map(ORDER.map((p, i) => [p, i]))
export const order = pairs => pairs.map((p, i) => [p, p[0].startsWith('--') ? -1 : RANK.get(p[0]) ?? 60.5, i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(x => x[0])

/**
 * Minified styles leave out the space where one value ends by itself: color-mix(in oklab, var(--ink)10%, transparent). As soon as something shorter
 * stands in for the var() or the rgb(), the two run into each other (#00010%), and the browser throws the line away. So the space comes back first.
 */
export const spaced = v => /[)%][\w#.-]/.test(v) ? v.replace(/url\((?:"[^"]*"|'[^']*'|[^)"']*)\)|"[^"]*"|'[^']*'|[)%](?=[\w#.-])/g, m => m.length === 1 ? m + ' ' : m) : v
