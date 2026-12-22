// Why an element looks the way it does: the authored declarations that won, what they resolve to,
// how that relates to its surroundings, and which parent put it where it is.
import { SHORT, longhands, physical, substitute } from './css.js'
import { inPage } from './scan.js'
import { sel } from './handles.js'
import { atRest } from './scroll.js'
import { look } from './seen.js'
import { layers, readable } from './layers.js'
import { clip, round } from './util.js'

/** Winning declarations with what they still decide: [{...decl, name, sets:[longhand], part:boolean}], lowest first. */
export function winners(decls) {
  const won = new Map(); decls.forEach((d, i) => { for (const l of longhands(d.prop)) { const w = won.get(l); if (w === undefined || d.important || !decls[w].important) won.set(l, i) } })
  return decls.map((d, i) => { const all = longhands(d.prop), sets = all.filter(l => won.get(l) === i); return { ...d, name: physical(d.prop), sets, part: sets.length < all.length } }).filter(d => d.sets.length)
}

export const FACETS = ['type', 'colour', 'space', 'size', 'layout', 'place', 'surface', 'motion', 'other']
const facetOf = p => /^(font|line-height|letter-spacing|word-spacing|text-(?!shadow|decoration)|-webkit-(font|text)|white-space|hyphens|overflow-wrap|word-break|hanging|quotes|content$)/.test(p) ? 'type'
  : /^(color|text-decoration|text-shadow|fill|stroke|caret|accent|color-scheme|opacity)/.test(p) ? 'colour' : /^(padding|margin|gap|row-gap|column-gap)/.test(p) ? 'space'
  : /^((min-|max-)?(width|height)|aspect-ratio|overflow|object)/.test(p) ? 'size' : /^(display|grid-(template|auto)|grid$|flex-(direction|wrap|flow)|justify-(content|items)|align-(items|content)|place-(items|content)|columns?-?|order-items|container)/.test(p) ? 'layout'
  : /^(position|top$|right$|bottom$|left$|inset|grid-(row|column|area)|flex|align-self|justify-self|place-self|order|z-index|float|clear|isolation|vertical-align|anchor)/.test(p) ? 'place' : /^(background|border|outline|box-shadow|filter|backdrop|mix-blend|mask|clip)/.test(p) ? 'surface'
  : /^(transition|animation|transform|translate|rotate|scale|will-change|scroll|view-|offset|perspective|backface|timeline)/.test(p) ? 'motion' : 'other'
// Computed values that say nothing. A declaration that only restates them is a reset.
const PLAIN = { 'min-width': /^(auto|0px)$/, 'min-height': /^(auto|0px)$/, 'max-width': /^none$/, 'max-height': /^none$/, 'font-style': /^normal$/, 'font-variant': /^normal$/, 'font-stretch': /^(normal|100%)$/, 'letter-spacing': /^normal$/, 'text-transform': /^none$/, 'text-decoration': /^none|^rgb/, 'text-align': /^(start|left)$/, 'text-indent': /^0px$/, 'white-space': /^normal$/, position: /^static$/, 'z-index': /^(auto)$/, 'flex-direction': /^row$/, 'flex-wrap': /^nowrap$/, 'justify-content': /^(normal|flex-start|start)$/, 'align-items': /^(normal|stretch)$/, 'align-self': /^auto$/, order: /^0$/, opacity: /^1$/, 'mix-blend-mode': /^normal$/, 'background-size': /^auto$/, 'background-position': /^0% 0%$/, 'background-repeat': /^repeat$/, 'background-attachment': /^scroll$/, 'background-clip': /^border-box$/, 'background-origin': /^padding-box$/, 'background-image': /^none$/, 'object-position': /^50% 50%$/, 'object-fit': /^fill$/, 'grid-auto-flow': /^row$/, isolation: /^auto$/, float: /^none$/, 'vertical-align': /^baseline$/, visibility: /^visible$/, overflow: /^visible$/, 'flex-shrink': /^[01]$/, 'flex-grow': /^0$/, 'flex-basis': /^auto$/, content: /^(normal|none)$/, 'text-rendering': /./, '-webkit-text-size-adjust': /./, 'text-size-adjust': /./, 'overflow-wrap': /./, 'word-break': /^normal$/, 'text-overflow': /./, quotes: /./, 'transform-origin': /./, 'transform-style': /./, 'transform-box': /./, 'backface-visibility': /./, 'will-change': /./, direction: /^ltr$/, 'font-synthesis': /./, 'text-wrap': /^wrap$/, clear: /./, 'color-scheme': /./, 'list-style': /./, 'box-sizing': /./, cursor: /./, 'pointer-events': /./, 'user-select': /./, appearance: /./, 'touch-action': /./, resize: /./, contain: /./, 'content-visibility': /./, 'scroll-margin': /./, 'text-underline-position': /./, 'outline-offset': /./, 'tab-size': /./, speak: /./, 'border-collapse': /./, 'border-spacing': /./, 'text-underline-offset': /^auto$/ }
const EMPTY = /^(none|#\w{6}\/0%|normal|auto|0|0px|0s|rgba\(0, 0, 0, 0\)|transparent|0px 0px|matrix\(1, 0, 0, 1, 0, 0\)|all 0s( ease)?( 0s)?|all|0px none .*|0px solid .*|none 0s .*|medium)$/
const INHERITED = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'text-align', 'text-transform', 'text-wrap', 'font-feature-settings', 'font-variation-settings', 'font-style']

/** Everything known about one element. `asked` limits it to some properties or facets and switches hiding off. */
export async function reasons(page, css, handle, { base, asked = [], all = false } = {}) {
  const id = await css.nodeId(sel(handle)), a = await css.authored(id)
  const wants = d => !asked.length || asked.some(q => q === d.name || q === d.prop || q === d.facet || d.sets.includes(q) || d.name.startsWith(q + '-') || (SHORT[q] || []).some(l => d.sets.includes(l)))
  const list = []
  const take = (decls, at) => { for (const d of winners(decls)) if (!d.prop.startsWith('--')) { if (/^(inherit|unset|revert)$/.test(d.value) && (at.pseudo || INHERITED.some(p => d.sets.includes(p)))) continue; const it = { ...d, ...at, facet: facetOf(d.name) }; if (wants(it)) list.push(it) } }
  take(a.own, { level: 0, pseudo: '' })
  for (const [p, decls] of Object.entries(a.pseudo)) if (/^(before|after|marker|placeholder|first-letter|first-line)$/.test(p)) take(decls, { level: 0, pseudo: '::' + p })
  // Inherited type: the nearest ancestor that sets it.
  const own = new Set(list.filter(d => !d.pseudo).flatMap(d => d.sets)), text = asked.length > 0 || await inPage(page, wordy, sel(handle))
  if (text) for (const prop of INHERITED) {
    const deep = longhands(prop)[0]; if (own.has(deep)) continue
    for (let i = 0; i < a.inherited.length; i++) { const d = winners(a.inherited[i]).find(d => d.sets.includes(deep) || d.sets.includes(prop)); if (!d || /^(inherit|unset)$/.test(d.value)) continue; const it = { ...d, sets: [prop], name: prop, part: d.prop !== prop, level: i + 1, pseudo: '', facet: facetOf(prop), inherited: true }; if (wants(it)) list.push(it); break }
  }
  // Custom properties are looked up where the declaration was written, one hop at a time, so the token's own name shows.
  const scopes = [a.own, ...a.inherited].map(l => new Map(l.filter(d => d.prop.startsWith('--') && d.wins.length).map(d => [d.prop, d.value])))
  const hop = (name, from, pseudo) => { if (pseudo) { const d = a.pseudo[pseudo.slice(2)]?.findLast(d => d.prop === name && d.wins.length); if (d) return d.value } for (let i = from; i < scopes.length; i++) if (scopes[i].has(name)) return scopes[i].get(name) }
  const names = [...new Set([...list.map(d => d.value), ...scopes.flatMap(m => [...m.values()])].flatMap(v => v.match(/--[\w-]+/g) || []))]
  const ask = list.map(d => ({ level: d.level, pseudo: d.pseudo, props: [d.name, ...d.sets], sel: d.selector, vars: [...new Set(d.value.match(/--[\w-]+/g) || [])] }))
  const facts = await atRest(page, () => inPage(page, readFacts, { s: sel(handle), ask, base })), t = facts.tint
  if (t && (!asked.length || list.some(d => d.name === 'color'))) {
    await look(page, [t], { sel: sel(handle) })
    if (t.seen) { facts.seen = { ink: t.seen, authored: t.ink, why: t.why }; if (/^#\w{6}$/.test(facts.ground.hex)) facts.contrast = contrast(t.seen, facts.ground.hex) }
  }
  // What lies over and under its words, and how well they can be read. Only the screen can tell once there is more than a flat ground.
  const lay = (!asked.length || list.some(d => d.name === 'color')) && facts.self.text ? await layers(page, handle) : null, busy = lay && (lay.over.length || lay.under.length || t || /^a /.test(facts.ground.hex) || facts.effects.length)
  if (busy) facts.read = await readable(page, handle, lay.words, [...lay.under, ...lay.over].filter(l => l.what === 'copy').map(l => l.handle))
  const out = []
  list.forEach((d, i) => {
    const f = facts.asks[i], now = d.part && !d.inherited ? '' : f.now[d.name], sub = f.now[d.sets[0]]
    const it = { prop: d.name, authored: d.value, value: now || '', sets: d.part ? d.sets : null, sides: d.sets.map(l => f.now[l]), selector: f.sel || d.selector, origin: d.origin, important: d.important, facet: d.facet, pseudo: d.pseudo, level: d.level, from: d.level ? facts.up[d.level - 1] : null, conditions: conditions(d), tokens: [] }
    if (d.inherited || (!it.value && d.sets.length === 1)) it.value = sub
    if (!it.value) it.value = d.sets.length ? [...new Set(d.sets.map(l => f.now[l]))].join(' ') : ''
    for (let v = it.authored, from = d.level, n = 0; n < 4; n++) { const m = /^var\(\s*(--[\w-]+)/.exec(v.trim()); if (!m) break; const next = hop(m[1], from, d.pseudo); if (!next || next === v) break; it.tokens.push(m[1]); v = next }
    if (/^(inset|top|right|bottom|left)/.test(d.name) && /auto/.test(it.authored)) { it.value = it.authored; it.sides = it.authored.split(' ').filter(x => /px$/.test(x)) } // the used value of auto explains nothing
    it.value = tidy(d.name, it.value); it.resolved = tidy(d.name, substitute(d.value, f.vars)); it.relation = relation(it, facts, base, f); if (it.relation && it.authored.includes(it.relation)) it.relation = ''
    it.reset = !asked.length && !all && isReset(it, d, facts)
    if (d.level && it.value === '') return
    if (facts.seen && d.name === 'color' && !d.pseudo) it.seen = facts.seen
    out.push(it)
  })
  return { handle, ...facts.self, base, ground: facts.ground, place: facts.place, above: facts.above, skin: facts.skin, core: facts.core, effects: facts.effects, ...(lay && { under: lay.under, over: lay.over }), ...(facts.read && { contrast: facts.read }), ...(facts.seen && { seen: facts.seen }), decls: out.filter(d => !d.reset), hidden: out.filter(d => d.reset).length, dead: a.own.filter(d => !d.wins.length && !d.prop.startsWith('--')).length, keyframes: a.keyframes, names: names.length, pseudos: Object.entries(facts.pseudo).filter(([p, v]) => !/^(none|normal)$/.test(v) && out.some(d => d.pseudo === p && !d.reset)).map(e => e[0]) }
}

/** For comparing: gives each result `rest`, the values it has for what only the others set, leaving out what cannot matter on it. */
export async function defaults(page, all) {
  const props = [...new Set(all.flatMap(r => r.decls.filter(d => !d.pseudo).map(d => d.prop)))]
  for (const r of all) {
    const set = new Set(r.decls.filter(d => !d.pseudo).map(d => d.prop)), ask = props.filter(p => !set.has(p) && !/^(width|height|min-|max-|aspect-ratio)/.test(p) && (r.text || !/^(type|colour)$/.test(facetOf(p)) || p === 'opacity') && (/grid|flex/.test(r.display) || !/gap$|^(align|justify|place)-(items|content)|^(flex-(direction|wrap)|grid-(template|auto))/.test(p)))
    const now = await inPage(page, (L, { s, ask }) => { const c = getComputedStyle(document.querySelector(s)); return Object.fromEntries(ask.map(p => [p, c.getPropertyValue(p).replace(/rgba?\([^)]*\)/g, m => L.hex(m))])) }, { s: sel(r.handle), ask }); r.rest = Object.fromEntries(Object.entries(now).filter(e => e[1]).map(([p, v]) => [p, tidy(p, v)]))
  }
}

/** WCAG contrast of two plain colours. */
const contrast = (a, b) => { const y = h => { const f = i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(1) + 0.7152 * f(3) + 0.0722 * f(5) + 0.05 }, [p, q] = [y(a), y(b)]; return round(Math.max(p, q) / Math.min(p, q), 1) }

/** Do its own words show here, or are they left to elements further in? */
const wordy = (L, s) => { const e = document.querySelector(s); if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName)) return true; return [...e.childNodes].some(n => n.nodeType === 3 && L.clean(n.data)) || (!!L.clean(e.innerText) && ![...e.querySelectorAll('*')].some(k => !/inline|contents|none/.test(getComputedStyle(k).display) && L.clean(k.innerText))) }

function isReset(d, raw, facts) {
  const v = d.value, p = PLAIN[d.prop]
  if (d.pseudo && /^(none|normal)$/.test(facts.pseudo[d.pseudo] || 'none')) return true // a pseudo-element that is never drawn
  if (d.facet === 'other') return true
  if (d.prop === 'content') return /^(""|''|counter|normal|none)/.test(v) || true
  if (d.prop === 'display') return /^(block|inline|inline-block|list-item|contents|flow-root)$/.test(v)
  if (/^-(webkit|moz|ms)-/.test(d.prop) && !/line-clamp|text-fill|text-stroke|font-smoothing/.test(d.prop)) return true
  if (/font-smoothing/.test(d.prop)) return true
  if (/^border(-(top|right|bottom|left))?(-(width|style|color))?$/.test(d.prop)) { const w = (d.sets || SHORT[d.prop] || [d.prop]).map(l => l.match(/border-(\w+)-/)?.[1]).filter(Boolean); return !w.some(s => facts.self.border[s]) }
  if (/^outline/.test(d.prop)) return !facts.self.outline
  if (p) return p.test(v)
  if (/^(padding|margin|inset|top|right|bottom|left|gap|row-gap|column-gap)/.test(d.prop)) return /^(0px|0|normal|auto)( (0px|0|normal|auto))*$/.test(v) && !/auto/.test(raw.value) || (/^(top|right|bottom|left|inset)/.test(d.prop) && facts.self.position === 'static')
  if (/^(width|height)$/.test(d.prop) && raw.value === 'auto') return true
  if (/^transition/.test(d.prop)) return !facts.self.moves
  if (/^animation/.test(d.prop)) return /^none/.test(facts.self.animation)
  return EMPTY.test(v)
}
const conditions = d => [...d.media.map(m => m.replace(/^(only )?(screen|all) and /, '').replace(/\(min-width:\s*([^)]+)\)/g, '>=$1').replace(/\(max-width:\s*([^)]+)\)/g, '<=$1').replace(/\(width\s*([<>]=?)\s*([^)]+)\)/g, '$1$2').replace(/ and /g, ' ')).filter(m => !/^(screen|all|print)$/.test(m)), ...d.container.map(c => `container ${c.replace(/[()]/g, '')}`)]

/** Colours to hex, long decimals shortened, defaults inside background and transition dropped. */
function tidy(prop, v) {
  v = String(v || '').replace(/(-?\d*\.\d{3,})(?=px|em|rem|%|s\b|,|\)|\s|$)/g, n => String(round(+n, 2))).replace(/\s+/g, ' ').trim()
  if (prop === 'background') v = v.replace(/ ?(repeat|scroll|0% 0%|auto|padding-box|border-box|none|\/ (?=auto|$))(?= |$)/g, '').replace(/ ?\/ ?$/, '').trim()
  if (/shadow$/.test(prop) && v !== 'none') v = v.split(/,(?![^(]*\))/).map(x => { const c = x.match(/#\w{6}(\/\d+%)?|[a-z-]+\([^)]*\)/)?.[0] || '', n = (x.replace(c, '').match(/-?[\d.]+(?=px|\s|$)/g) || []).map(Number); return /\/0%/.test(c) || !n.some(Boolean) ? '' : `${/inset/.test(x) ? 'inset ' : ''}${n.slice(0, n[3] ? 4 : 3).join(' ')} ${c}`.trim() }).filter(Boolean).join(', ') || 'none'
  if (/^grid-template/.test(prop)) v = v.replace(/ ?\[\]/g, '')
  if (prop === 'font-family') { const l = v.split(',').map(x => x.trim().replace(/^["']|["']$/g, '')); v = l.length > 2 ? `${l[0]}, … ${l.at(-1)}` : l.join(', ') }
  return v
}
const times = (v, n) => `${round(v / n, 2)}`
function relation(d, facts, base, f) {
  const n = parseFloat(d.value), S = facts.self, u = base.unit, size = parseFloat(f.now['font-size'] || S.size), px = /^-?[\d.]+px$/.test(d.value), out = []
  const inU = l => { const a = [...new Set(l.map(v => parseFloat(v)))].filter(v => v && !Number.isNaN(v)); return a.length && a.every(v => Math.abs(v / u * 2 - Math.round(v / u * 2)) < 0.02) ? a.map(v => `${round(v / u, 1)}u`).join(' ') : '' }
  if (d.prop === 'font-size') out.push(n === base.body ? 'body size' : `${times(n, base.body)}x body`)
  else if (d.prop === 'line-height') { if (px) out.push(`${times(n, size)} x size`) } else if (d.prop === 'letter-spacing') { if (px && n) out.push(`${round(n / size, 3)}em`) }
  else if (/^(padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left)/.test(d.prop)) { const v = inU(d.sides || [d.value]); if (v) out.push(v) }
  else if (d.prop === 'color' && !d.pseudo) { if (facts.contrast && !facts.read) out.push(`${facts.contrast}:1 on ${facts.ground.hex}`) }
  else if (/^(max-|min-)?width$/.test(d.prop) && px) { const p = S.parentW; if (d.prop === 'max-width' && S.w < n - 1) out.push(`not reached, is ${S.w}`); else if (S.measure && facts.wordy && d.prop !== 'min-width') out.push(`~${S.measure} characters a line`); else if (p && n < p - 1) out.push(`${Math.round(n / p * 100)}% of parent`); else if (p && Math.abs(n - p) < 1) out.push('all of parent') }
  else if (/^(max-|min-)?height$/.test(d.prop) && px) { const v = inU([d.value]); if (Math.abs(n - facts.vh) < 2) out.push('the whole screen'); else if (v) out.push(v) }
  else if (/radius$/.test(d.prop) && !d.pseudo) { const r = parseFloat(d.value); if (r) { if (r >= Math.min(S.w, S.h) / 2 - 1) out.push(S.w - S.h < 2 && S.h - S.w < 2 ? 'circle' : 'pill'); else if (facts.nest) { const { r: R, gap, handle } = facts.nest; out.push(Math.abs(R - gap - r) < 1.5 ? `concentric with ${handle}: ${R} - ${gap} inset` : `inside ${handle} with ${R}, ${gap} inset`) } } }
  else if (d.prop === 'aspect-ratio') out.push(`${S.w}x${S.h}`)
  if (/(min|max|clamp)\(/.test(d.resolved)) { const w = workOut(d.resolved, { ...facts.window, em: d.prop === 'font-size' ? S.parentSize : size }); if (w) out.push(w) }
  return out.join(', ')
}

/** For a length that follows the window between limits: which of its parts decides here. '' when nothing in it is fluid or it needs more to know. */
export function workOut(src, { vw, vh, rem, em }) {
  const U = { px: 1, '': 1, rem, em }; for (const [k, v] of [['w', vw], ['h', vh], ['min', Math.min(vw, vh)], ['max', Math.max(vw, vh)], ['i', vw], ['b', vh]]) for (const p of ['v', 'sv', 'lv', 'dv']) U[p + k] = v / 100
  let i = 0; const s = src.trim(), ws = () => { while (s[i] === ' ') i++ }, bad = () => { throw 0 }, leaf = (v, from, fluid, kids = []) => ({ v, text: s.slice(from, i).trim(), fluid: fluid || kids.some(k => k.fluid), kids })
  const prim = () => {
    ws(); const from = i, f = /^(calc|min|max|clamp)?\(/.exec(s.slice(i))
    if (!f) { const n = /^[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?([a-z%]*)/i.exec(s.slice(i)); if (!n || !(n[1] in U)) bad(); i += n[0].length; return leaf(parseFloat(n[0]) * U[n[1]], from, /^[sld]?v/.test(n[1])) }
    i += f[0].length; const a = [sum()]; while (ws(), s[i] === ',') { i++; a.push(sum()) } if (s[i++] !== ')') bad()
    if (!f[1] || f[1] === 'calc') return a.length === 1 ? { ...a[0], text: s.slice(from + f[0].length, i - 1).trim() } : bad()
    const pick = f[1] === 'min' ? a.reduce((p, q) => (q.v < p.v ? q : p)) : f[1] === 'max' ? a.reduce((p, q) => (q.v > p.v ? q : p)) : a[1].v < a[0].v || a[2].v < a[0].v ? a[0] : a[1].v > a[2].v ? a[2] : a[1]
    return { ...leaf(pick.v, from, false, a), by: pick.by || pick, lost: a.filter(x => x !== pick).flatMap(x => (x.by ? [x.by, ...x.lost] : [x])).concat(pick.lost || []) }
  }
  const prod = () => { const from = i; let l = prim(); while (ws(), /[*/]/.test(s[i] || '')) { const op = s[i++], r = prim(); l = leaf(op === '*' ? l.v * r.v : l.v / r.v, from, false, [l, r]) } return l }
  const sum = () => { ws(); const from = i; let l = prod(); while (ws(), /[+-]/.test(s[i] || '')) { const op = s[i++], r = prod(); l = leaf(op === '+' ? l.v + r.v : l.v - r.v, from, false, [l, r]) } return l }
  let n; try { n = sum(); ws(); if (i < s.length) bad() } catch (e) { if (e !== 0) throw e; return '' }
  if (!n.by || !n.fluid) return ''; if (n.by.fluid) return `${n.by.text} decides`
  const lost = n.lost.find(l => l.fluid); return lost ? `${n.by.text} is the limit, ${lost.text} would be ${round(lost.v, 1)}px` : ''
}

/** In the page: computed values, custom properties, matching selectors, and the surroundings. */
function readFacts(L, { s, ask, base }) {
  const e = document.querySelector(s), { hex, rgba, over } = L, ups = []; for (let p = e.parentElement || e.getRootNode().host; p; p = p.parentElement || p.getRootNode().host) ups.push(p)
  const px = v => Math.round(parseFloat(v) * 100) / 100 || 0, cs = getComputedStyle(e), name = p => p.getAttribute('data-mp') || p.tagName.toLowerCase()
  const colours = v => String(v).replace(/(rgba?|hsla?|color|oklab|oklch|lab|lch|color-mix)\((?:[^()]|\([^()]*\))*\)/g, m => { try { return CSS.supports('color', m) ? hex(m) : m } catch { return m } })
  const asks = ask.map(a => {
    const at = a.level ? ups[a.level - 1] : e, c = getComputedStyle(a.level ? e : at, a.pseudo || null), vc = getComputedStyle(at || e, a.pseudo || null)
    const parts = a.sel.split(/,(?![^(\[]*[)\]])/).map(x => x.trim()), hit = parts.filter(x => { try { return (at || e).matches(x.replace(/::?(before|after|marker|placeholder|first-letter|first-line)\b/g, '') || '*') } catch { return false } })
    return { now: Object.fromEntries([...new Set([...a.props, 'font-size'])].map(p => [p, colours(c.getPropertyValue(p))])), vars: Object.fromEntries(a.vars.map(v => [v, colours(vc.getPropertyValue(v).trim())])), sel: (hit.at(-1) || parts.at(-1)) + '' }
  })
  const r = e.getBoundingClientRect(), par = ups[0], pr = par?.getBoundingClientRect(), pc = par && getComputedStyle(par), text = L.clean(e.innerText)
  // The ground it stands on, and anything above it that tints, fades or cuts it.
  let ground = null; for (const p of [e, ...ups]) { const c = getComputedStyle(p), b = rgba(c.backgroundColor); if (/url\(|gradient/.test(c.backgroundImage) && c.webkitBackgroundClip !== 'text') { ground = { hex: /gradient/.test(c.backgroundImage) ? 'a gradient' : 'a picture', by: '', el: p !== e && p }; break } if (b[3] > 0.5) { ground = { hex: hex(b), by: '', el: p !== e && p, rgb: b }; break } }
  ground ||= { hex: base.bg, by: 'the page', rgb: rgba(base.bg.replace(/\/.*/, '')) }
  const lum = c => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
  let contrast = 0; if (ground.rgb && text) { const a = lum(over(rgba(cs.color), ground.rgb)), b = lum(ground.rgb); contrast = Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 10) / 10 }
  const effects = []; for (const p of ups.slice(0, 14)) { const c = getComputedStyle(p); if (+c.opacity < 0.99) effects.push(`${name(p)} fades it to ${Math.round(c.opacity * 100)}%`); if (c.mixBlendMode !== 'normal') effects.push(`${name(p)} blends it with ${c.mixBlendMode}`); if (c.filter !== 'none') effects.push(`${name(p)} applies ${c.filter}`); const m = c.maskImage || c.webkitMaskImage; if (m && m !== 'none') effects.push(`${name(p)} masks it with ${colours(m).slice(0, 90)}`); const t = c.transform !== 'none' && new DOMMatrix(c.transform); if (t && t.is2D && Math.abs(Math.hypot(t.a, t.b) - 1) > 0.01) effects.push(`${name(p)} scales it by ${Math.round(Math.hypot(t.a, t.b) * 100) / 100}`) }
  // Rounded box around it, for corners that follow each other.
  let nest = null; for (const p of ups.slice(0, 6)) { const c = getComputedStyle(p), R = px(c.borderTopLeftRadius), b = p.getBoundingClientRect(); if (R > 0 && b.width > r.width + 1) { const g = Math.round(Math.min(r.left - b.left, r.top - b.top)); if (g > 0 && g < R + 12) nest = { r: R, gap: g, handle: name(p) }; break } }

  // Which parent places it, and how. display:contents parents take no part.
  let at = 0; while (ups[at] && getComputedStyle(ups[at]).display === 'contents') at++
  const P = ups[at], c = P && getComputedStyle(P), place = {}, tag = p => { if (!p.hasAttribute('data-mp')) { window.__mpN = Math.max(window.__mpN || 0, ...[...document.querySelectorAll('[data-mp^="e"]')].map(x => +x.getAttribute('data-mp').slice(1) || 0)) + 1; p.setAttribute('data-mp', 'e' + window.__mpN) } return p.getAttribute('data-mp') }
  if (P && P !== document.documentElement) {
    place.by = P === document.body ? 'body' : tag(P); place.display = c.display; place.position = cs.position
    if (/absolute|fixed/.test(cs.position)) {
      let h = cs.position === 'fixed' ? null : ups.find(p => { const c = getComputedStyle(p); return c.position !== 'static' || c.transform !== 'none' || c.filter !== 'none' || /paint|layout|strict|content/.test(c.contain) }); const b = h ? h.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight }
      Object.assign(place, { kind: cs.position, by: h ? (h === document.body ? 'body' : h === document.documentElement ? 'the page' : tag(h)) : cs.position === 'fixed' ? 'the window' : 'the page', offsets: { top: Math.round(r.top - b.top), right: Math.round(b.right - r.right), bottom: Math.round(b.bottom - r.bottom), left: Math.round(r.left - b.left) }, of: [Math.round(b.width), Math.round(b.height)] })
    } else if (/grid/.test(c.display)) {
      // A subgrid borrows its tracks, so walk up to the grid that owns them.
      let G = P, k = 0, line = 0; while (/^subgrid/.test(getComputedStyle(G).gridTemplateColumns) && G.parentElement && k++ < 6) G = G.parentElement
      const g = getComputedStyle(G), gb = G.getBoundingClientRect(), tracks = (g.gridTemplateColumns.replace(/\[[^\]]*\]/g, '').match(/[\d.]+px/g) || []).map(parseFloat), gap = px(g.columnGap), lefts = []; let x = gb.left + px(g.borderLeftWidth) + px(g.paddingLeft); for (const t of tracks) { lefts.push([x, x + t]); x += t + gap }
      const near = (v, i) => lefts.reduce((a, l, j) => (Math.abs(l[i] - v) < Math.abs(lefts[a][i] - v) ? j : a), 0), ml = px(cs.marginLeft), mr = px(cs.marginRight)
      Object.assign(place, { kind: 'grid', subgridOf: G === P ? '' : tag(G), tracks: tracks.length, even: tracks.length > 1 && Math.max(...tracks) - Math.min(...tracks) < 2, sizes: tracks.slice(0, 8).map(Math.round), gap, rowGap: px(c.rowGap), justify: c.justifyItems, align: cs.alignSelf !== 'auto' ? cs.alignSelf : c.alignItems })
      if (tracks.length > 1) { const a = near(r.left - ml, 0), z = near(r.right + mr, 1); Object.assign(place, { from: a + 1, to: z + 1, snug: Math.abs(lefts[a][0] - r.left) < 3 && Math.abs(lefts[z][1] - r.right) < 3 }) }
      // Rows, when it spans several, and the parent's drawing of the grid when it is placed by an area's name.
      const rows = (c.gridTemplateRows.replace(/\[[^\]]*\]/g, '').match(/[\d.]+px/g) || []).map(parseFloat), tops = []; let y = pr.top + px(c.borderTopWidth) + px(c.paddingTop); if (P !== par) y = P.getBoundingClientRect().top + px(c.borderTopWidth) + px(c.paddingTop); for (const t of rows) { tops.push([y, y + t]); y += t + px(c.rowGap) }
      if (rows.length > 1) { const hit = tops.map(([a, b], i) => [Math.min(b, r.bottom) - Math.max(a, r.top), b - a, i]).filter(([o, h]) => o > Math.max(1, h * 0.3)).map(x => x[2]); if (hit.length > 1 || cs.gridRowEnd !== 'auto') Object.assign(place, { rows: rows.length, rowFrom: hit[0] + 1, rowTo: hit.at(-1) + 1 }) }
      const area = /^[a-z_][\w-]*$/i.test(cs.gridRowStart) && !/^(auto|span)$/.test(cs.gridRowStart) ? cs.gridRowStart : ''; if (area && c.gridTemplateAreas !== 'none') Object.assign(place, { area, areas: c.gridTemplateAreas })
    } else if (/flex/.test(c.display)) Object.assign(place, { kind: 'flex', dir: c.flexDirection, justify: c.justifyContent, align: cs.alignSelf !== 'auto' ? cs.alignSelf : c.alignItems, gap: /column/.test(c.flexDirection) ? px(c.rowGap) : px(c.columnGap), grow: +cs.flexGrow, basis: cs.flexBasis, wrap: c.flexWrap !== 'nowrap', count: [...P.children].filter(k => !/absolute|fixed/.test(getComputedStyle(k).position) && getComputedStyle(k).display !== 'none').length })
    else Object.assign(place, { kind: /inline/.test(cs.display) ? 'inline' : 'flow', centred: Math.abs((r.left - pr.left) - (pr.right - r.right)) < 2 && r.width < pr.width - 4 })
    if (cs.position === 'sticky') place.sticky = cs.top !== 'auto' ? `top ${cs.top}` : `bottom ${cs.bottom}`
  }
  // Where the space above it comes from.
  const out = k => { const c = getComputedStyle(k); return /absolute|fixed/.test(c.position) || c.display === 'none' }
  let above = null; for (let k = e, i = 0; k !== document.body && k.parentElement && i < 6 && !above; k = k.parentElement, i++) {
    const kc = getComputedStyle(k), K = k.parentElement, c = getComputedStyle(K); if (out(k) || c.display === 'contents') break
    let q = k.previousElementSibling; while (q && out(q)) q = q.previousElementSibling
    const via = k === e ? 'own' : `${tag(k)}'s`, mt = px(kc.marginTop), top = r.top
    if (q) { const gap = Math.round(top - q.getBoundingClientRect().bottom); if (gap < -1) break; const rg = /flex|grid/.test(c.display) ? px(c.rowGap) : 0, mb = px(getComputedStyle(q).marginBottom); if (gap > 1) above = { gap, why: [rg && `${rg} gap of ${tag(K)}`, mt && `${mt} ${via} margin-top`, mb && `${mb} margin-bottom of the ${name(q)} before it`].filter(Boolean) }; if (!above) break } else { const gap = Math.round(top - K.getBoundingClientRect().top), pt = px(c.paddingTop); if (gap > 1) above = { gap, why: [pt && `${pt} padding-top of ${tag(K)}`, mt && `${mt} ${via} margin-top`].filter(Boolean) } }
  }
  // A bare wrapper: the box inside that fills it is where the design is.
  let core = ''; for (let k = e, i = 0; i < 8; i++) { const l = [...k.children].filter(c => !out(c)); if (l.length !== 1) break; const b = l[0].getBoundingClientRect(); if (Math.abs(b.width - r.width) > 3 || Math.abs(b.height - r.height) > 3) break; k = l[0]; core = k }
  if (core) core = tag(core)
  // A box that paints nothing may get its looks from a layer stretched over it.
  const paints = k => { const c = getComputedStyle(k); return rgba(c.backgroundColor)[3] > 0.02 || c.backgroundImage !== 'none' || c.boxShadow !== 'none' || (parseFloat(c.borderTopWidth) > 0 && rgba(c.borderTopColor)[3] > 0.02) }
  let skin = ''; if (!paints(e) && r.width > 24 && r.height > 24) for (let l = [...e.children], i = 0; l.length && i < 5 && !skin; i++) { const m = l.filter(k => { const b = k.getBoundingClientRect(); return Math.abs(b.width - r.width) < r.width * 0.04 && Math.abs(b.height - r.height) < r.height * 0.06 }), h = m.find(paints); if (h) skin = tag(h); l = m.flatMap(k => [...k.children]) }
  const says = k => [...k.childNodes].some(n => n.nodeType === 3 && n.data.trim()), speaker = text && [e, ...e.querySelectorAll('*')].find(k => says(k) && getComputedStyle(k).color === cs.color && k.getClientRects().length)
  const range = document.createRange(); range.selectNodeContents(e); const lh = parseFloat(cs.lineHeight) || px(cs.fontSize) * 1.2, lines = text ? Math.round(range.getBoundingClientRect().height / lh) : 0
  const deepBlocks = [...e.querySelectorAll('*')].some(k => !/inline|contents|none/.test(getComputedStyle(k).display) && L.clean(k.innerText))
  const deep = !L.clean([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join('')) && text ? [...e.querySelectorAll('*')].find(k => [...k.childNodes].some(n => n.nodeType === 3 && n.data.trim()) && getComputedStyle(k).display !== 'none') : null
  return {
    asks, tint: speaker ? L.tint(speaker) : null, up: ups.map(p => ({ name: name(p), n: ups.indexOf(p) + 1 })), ground: { hex: ground.hex, by: !ground.el ? ground.by : /^(BODY|HTML)$/.test(ground.el.tagName) ? 'the page' : tag(ground.el) }, contrast, effects: [...new Set(effects)].slice(0, 4), nest, skin, core, wordy: !deepBlocks, vh: innerHeight, window: { vw: innerWidth, vh: innerHeight, rem: parseFloat(getComputedStyle(document.documentElement).fontSize) }, place, above, pseudo: Object.fromEntries(['before', 'after'].map(p => ['::' + p, getComputedStyle(e, '::' + p).content])),
    self: { tag: e.tagName.toLowerCase(), text: text.slice(0, 80), w: Math.round(r.width), h: Math.round(r.height), size: px(cs.fontSize), parentSize: pc ? px(pc.fontSize) : 16, display: cs.display, parentW: pr ? Math.round(pr.width - px(pc.paddingLeft) - px(pc.paddingRight)) : 0, position: cs.position, measure: lines > 1 && text.length > 60 ? Math.round(text.length / (lines - 0.4)) : 0, border: Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].map(k => [k.toLowerCase(), parseFloat(cs[`border${k}Width`]) > 0 && cs[`border${k}Style`] !== 'none' && rgba(cs[`border${k}Color`])[3] > 0.01])), outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0, moves: cs.transitionDuration.split(',').some(t => parseFloat(t) > 0), animation: cs.animationName, inner: deep && L.clean(deep.innerText).length > text.length * 0.5 && getComputedStyle(deep).cssText !== cs.cssText && ['fontSize', 'fontWeight', 'color', 'fontFamily'].some(k => getComputedStyle(deep)[k] !== cs[k]) ? tag(deep) : '' },
  }
}
export { SHORT }
