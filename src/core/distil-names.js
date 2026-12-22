// Names a person would give. The source's own words win when they mean something; otherwise the element's role decides.
import { split } from './distil-css.js'

const UTIL = /[:[\]()/!%@.]|^-|^(flex|grid|block|inline|inline-block|inline-flex|inline-grid|hidden|contents|relative|absolute|fixed|sticky|static|isolate|container|truncate|italic|underline|uppercase|lowercase|capitalize|antialiased|group|peer|prose|visible|invisible|grow|shrink|border|rounded|shadow|transition|transform|filter|blur|ring|outline|resize|appearance-none|not-prose|sr-only|clearfix|col|row)$|^(p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|w|h|size|min-w|min-h|max-w|max-h|gap|gap-x|gap-y|space-x|space-y|top|right|bottom|left|inset|inset-x|inset-y|start|end|z|order|col|col-span|col-start|col-end|row|row-span|row-start|row-end|grid-cols|grid-rows|grid-flow|auto-cols|auto-rows|flex|basis|grow|shrink|items|justify|content|self|place|text|font|leading|tracking|indent|align|whitespace|break|hyphens|line-clamp|list|decoration|underline-offset|bg|from|via|to|gradient|border|rounded|divide|outline|ring|shadow|opacity|mix-blend|blur|brightness|contrast|saturate|grayscale|backdrop|transition|duration|ease|delay|animate|scale|rotate|translate|translate-x|translate-y|skew|origin|perspective|cursor|select|resize|scroll|snap|touch|will|fill|stroke|object|overflow|overscroll|aspect|columns|float|clear|box|isolation|display|pointer-events|mask|hide|show|sm|md|lg|xl|u|is|has|js|gutter)-/
const GENERIC = new Set('root wrapper wrap inner outer container content base component default main section div span element block item-wrapper module sc styled box layout'.split(' '))
/** Modifiers that say which size, place or state, but not what the thing is. */
const STATE = /^(xs|sm|md|lg|xl|xxl|\d.*|active|inactive|current|selected|open|closed|visible|hidden|default|primary|secondary|loaded|ready|animated|in|out|first|last|top|bottom|left|right|start|end|centre|center|centered|large|small|medium|full|wide|narrow|light|dark|desktop|mobile|tablet|horizontal|vertical|reverse|disabled|enabled|(is|has|no|with|on|at)-.*)$/
const kebab = s => s.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/[_\s]+/g, '-').toLowerCase().replace(/[^a-z\d-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '')
/** Hash-like: digits mixed into letters, or no vowel rhythm. */
const junk = w => !w || w.length < 2 || w.length > 34 || /\d[a-z]+\d|[a-z]\d[a-z]/i.test(w) || !/[aeiouy]/i.test(w) || /[bcdfghjklmnpqrstvwxz]{5}/i.test(w) || /^[a-z]*\d+$/i.test(w) && !/^(h\d|heading|title|text|card|col|step|level)/i.test(w)

/** One class token -> {block, name, mod} or null. Reads BEM, CSS modules and styled-components names. */
export function parseClass(tok, i = 0, all = []) {
  if (UTIL.test(tok) || /-sc-[a-z\d]+-\d+$/.test(all[i - 1] || '') && /^[A-Za-z\d]{5,7}$/.test(tok)) return null // styled-components puts a hash right after its name
  let t = tok, mod = '', block = ''
  const sc = t.match(/^([A-Z][A-Za-z\d]*?)(?:__|-)([A-Z][A-Za-z\d]*)-sc-[a-z\d]+-\d+$/); if (sc) return { block: kebab(sc[1]), name: kebab(sc[2]), mod: '' }
  if (/(^|[-_])(theme|scheme|color-?mode|colour-?mode|dark-?mode|light-?mode|dark|light)$/i.test(t)) return null
  if (/^(sc|css|emotion|jsx|svelte|astro)-|^(sx|x)-?[a-z\d]{5,}$/.test(t)) return null
  t = t.replace(/__?[A-Za-z\d+_-]{5,7}$/, h => /\d|[a-z][A-Z]|[A-Z]{2}/.test(h) ? '' : h) // Name_local__a1B2c
  const cm = t.match(/^_?[A-Za-z\d-]{5,8}_([a-z][A-Za-z\d-]*)$/); if (cm && !/__/.test(t)) t = cm[1] // a1B2c_local
  else { const h = t.match(/^_?([A-Za-z\d_-]{5,7})_([a-z][A-Za-z\d-]*)$/); if (h && /\d|[a-z][A-Z]|[A-Z]{2}/.test(h[1])) t = h[2] } // _1aBc_D_local: the hash itself may hold a "_"
  const m = t.indexOf('--'); if (m > 0) { mod = kebab(t.slice(m + 2)); t = t.slice(0, m) }
  const e = t.lastIndexOf('__'); if (e > 0) { block = kebab(t.slice(0, e)); t = t.slice(e + 2) } else if (/^[A-Z][A-Za-z\d]+_[a-zA-Z\d-]+$/.test(t)) { block = kebab(t.split('_')[0]); t = t.split('_')[1] }
  // No class can start with a digit: the browser would drop the whole rule.
  const lead = s => s.replace(/^(\d[^-]*-?)+/, ''); block = lead(block)
  const name = lead(kebab(t)); if (junk(name.replace(/-/g, ''))) return null
  return { block: junk(block.replace(/-/g, '')) ? '' : block, name, mod: junk(mod) && !/^(sm|md|lg|xl|xxl|xs|h\d)$/.test(mod) ? '' : mod }
}

/** ctx: {decls: Map(prop->text) base lines, conds, kids, parentName, big, siblings, width, height, text} */
export function role(n, c) {
  const d = c.decls, has = p => d.has(p), T = n.retag || n.tag, painted = has('background-color') || has('background-image') || has('background'), bordered = has('border-top-width') || has('border-bottom-width'), abs = d.get('position') === 'absolute' || d.get('position') === 'fixed'
  if (n.root) return c.h1 ? 'hero' : 'section'
  if (n.frozen) return n.frozen
  if (/^H[1-6]$/.test(T)) return c.big ? 'title' : 'heading'
  if (T === 'svg') return c.width && c.width <= 40 ? 'icon' : c.siblings > 3 ? 'logo' : 'graphic'
  if (T === 'IMG') return c.siblings > 3 && c.height < 80 ? 'logo' : c.width && c.width <= 40 ? 'icon' : 'image'
  if (T === 'BUTTON' || T === 'A') return painted || (bordered && c.height < 70) ? 'button' : c.kidsBlock ? 'card' : 'link'
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(T)) return 'field'
  if (T === 'LI') return 'item'
  if (T === 'UL' || T === 'OL') return 'list'
  if (T === 'NAV') return 'nav'; if (T === 'HEADER') return 'header'; if (T === 'FOOTER') return 'footer'; if (T === 'FIGURE') return 'figure'; if (T === 'BLOCKQUOTE') return 'quote'
  if (c.text) { if (T === 'P') return c.beforeTitle ? 'eyebrow' : 'text'; if (painted && c.height < 40) return 'badge'; return T === 'SPAN' ? 'label' : 'text' }
  if (abs && !n.kids.length) return c.width > 300 || !c.width ? 'backdrop' : 'dot'
  if (!n.kids.length) return c.height <= 2 || c.width <= 2 ? 'rule' : 'shape'
  if ((painted || bordered || has('box-shadow')) && (has('border-top-left-radius') || bordered)) return c.height > 60 ? 'card' : 'pill'
  if (/grid/.test(d.get('display') || '') || d.has('grid-template-columns')) return 'grid'
  if (d.get('margin-left') === 'auto' && has('max-width')) return 'container'
  if (/flex/.test(d.get('display') || '')) return d.get('flex-direction') === 'column' ? 'stack' : 'row'
  if (abs) return 'layer'
  return c.kidsText ? 'copy' : 'group'
}

const MOD = [[/^grid-(column|row)/, 'wide'], [/^(color|-webkit-text-fill)/, 'muted'], [/^background/, 'tinted'], [/^(font-size|line-height)/, 'large'], [/^font-weight/, 'strong'], [/^text-align/, 'centred'], [/^display/, 'toggled'], [/^(margin|padding|gap|row-gap|column-gap)/, 'spaced'], [/^(width|max-width|height|flex)/, 'sized'], [/^(left|right|top|bottom|transform|position)/, 'placed']]
export const modifier = props => { for (const [re, n] of MOD) if (props.some(p => re.test(p))) return n; return 'alt' }

export function namer() {
  const used = new Set()
  return (want, ...more) => { for (const w of [want, ...more].filter(Boolean)) if (!used.has(w)) { used.add(w); return w } const b = more.at(-1) || want; let i = 2; while (used.has(`${b}-${i}`)) i++; used.add(`${b}-${i}`); return `${b}-${i}` }
}
export { GENERIC, STATE, kebab, split }
