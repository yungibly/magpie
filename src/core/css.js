// Reads CSS as it was written, not as it was computed. Works for cross-origin
// stylesheets too, because the DevTools protocol is not bound by CORS.
import { ATTR } from './handles.js'

/** Opens a CSS reader on a page. Call close() when done. */
export async function openCss(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable'); await cdp.send('CSS.enable')
  let root
  const doc = async () => (root ??= (await cdp.send('DOM.getDocument', { depth: 0 })).root.nodeId)
  return {
    cdp,
    async nodeId(selector) { return (await cdp.send('DOM.querySelector', { nodeId: await doc(), selector })).nodeId || null },
    /** handle -> nodeId for every tagged element under a selector (and the element itself). */
    async nodeIds(rootSelector) {
      const r = await this.nodeId(rootSelector); if (!r) return new Map()
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: r, selector: `[${ATTR}]` })
      const out = new Map()
      for (const id of [r, ...nodeIds]) { const { attributes: a } = await cdp.send('DOM.getAttributes', { nodeId: id }); const i = a.indexOf(ATTR); if (i >= 0 && i % 2 === 0) out.set(a[i + 1], id) }
      return out
    },
    /** Authored declarations for a node at the CURRENT viewport and state. See `cascade` for the shape. */
    async authored(nodeId, { inherited = true } = {}) {
      const m = await cdp.send('CSS.getMatchedStylesForNode', { nodeId })
      return {
        own: cascade(m.matchedCSSRules, m.inlineStyle, m.attributesStyle),
        pseudo: Object.fromEntries((m.pseudoElements || []).map(p => [p.pseudoType + (p.pseudoIdentifier ? `(${p.pseudoIdentifier})` : ''), cascade(p.matches)]).filter(([, d]) => d.length)),
        /** nearest ancestor first */
        inherited: !inherited ? [] : (m.inherited || []).map(i => cascade(i.matchedCSSRules, i.inlineStyle)),
        keyframes: (m.cssKeyframesRules || []).map(k => ({ name: k.animationName.text, steps: k.keyframes.map(f => ({ at: f.keyText.text, css: f.style.cssText.replace(/\s+/g, ' ').trim() })) })),
      }
    },
    /** authored() for many nodes: Map key -> result. ~18ms per node on a heavy site, so call it once and keep the result.
     *  Inherited rules are left out by default; they are ~95% of the payload and rarely needed in bulk. */
    async authoredAll(ids, opts = { inherited: false }) {
      const all = [...ids], out = new Map()
      for (let i = 0; i < all.length; i += 32) for (const [k, v] of await Promise.all(all.slice(i, i + 32).map(async ([k, id]) => [k, await this.authored(id, opts)]))) out.set(k, v)
      return out
    },
    /** Holds pseudo-classes such as ['hover','focus-visible'] on a node until cleared with []. */
    force: (nodeId, states) => cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: states }),
    close: () => cdp.detach().catch(() => {}),
  }
}

const SIDES = ['top', 'right', 'bottom', 'left'], each = (f, l = SIDES) => l.map(f)
const FONT = ['font-style', 'font-variant', 'font-weight', 'font-stretch', 'font-size', 'line-height', 'font-family']
const BG = ['background-color', 'background-image', 'background-position', 'background-size', 'background-repeat', 'background-attachment', 'background-origin', 'background-clip']
/** What each shorthand sets. The protocol leaves this out when the value holds a var(). */
export const SHORT = {
  margin: each(s => `margin-${s}`), 'margin-inline': ['margin-left', 'margin-right'], 'margin-block': ['margin-top', 'margin-bottom'],
  padding: each(s => `padding-${s}`), 'padding-inline': ['padding-left', 'padding-right'], 'padding-block': ['padding-top', 'padding-bottom'],
  inset: SIDES, 'inset-inline': ['left', 'right'], 'inset-block': ['top', 'bottom'], font: FONT, background: BG, gap: ['row-gap', 'column-gap'], 'grid-gap': ['row-gap', 'column-gap'],
  'border-radius': ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(c => `border-${c}-radius`), flex: ['flex-grow', 'flex-shrink', 'flex-basis'], 'flex-flow': ['flex-direction', 'flex-wrap'],
  'grid-column': ['grid-column-start', 'grid-column-end'], 'grid-row': ['grid-row-start', 'grid-row-end'], 'grid-area': ['grid-row-start', 'grid-column-start', 'grid-row-end', 'grid-column-end'],
  'grid-template': ['grid-template-rows', 'grid-template-columns', 'grid-template-areas'], grid: ['grid-template-rows', 'grid-template-columns', 'grid-template-areas', 'grid-auto-rows', 'grid-auto-columns', 'grid-auto-flow'],
  overflow: ['overflow-x', 'overflow-y'], 'place-items': ['align-items', 'justify-items'], 'place-content': ['align-content', 'justify-content'], 'place-self': ['align-self', 'justify-self'],
  transition: ['transition-property', 'transition-duration', 'transition-timing-function', 'transition-delay'], animation: ['name', 'duration', 'timing-function', 'delay', 'iteration-count', 'direction', 'fill-mode', 'play-state', 'timeline'].map(k => `animation-${k}`),
  border: ['width', 'style', 'color'].flatMap(k => SIDES.map(s => `border-${s}-${k}`)), 'border-width': each(s => `border-${s}-width`), 'border-style': each(s => `border-${s}-style`), 'border-color': each(s => `border-${s}-color`),
  ...Object.fromEntries(SIDES.map(s => [`border-${s}`, ['width', 'style', 'color'].map(k => `border-${s}-${k}`)])), 'border-inline': ['left', 'right'].flatMap(s => ['width', 'style', 'color'].map(k => `border-${s}-${k}`)), 'border-block': ['top', 'bottom'].flatMap(s => ['width', 'style', 'color'].map(k => `border-${s}-${k}`)),
  outline: ['outline-width', 'outline-style', 'outline-color'], 'text-decoration': ['text-decoration-line', 'text-decoration-style', 'text-decoration-color', 'text-decoration-thickness'], columns: ['column-width', 'column-count'], mask: ['mask-image', 'mask-position', 'mask-size', 'mask-repeat'], 'text-wrap': ['text-wrap-mode', 'text-wrap-style'], 'white-space': ['white-space-collapse', 'text-wrap-mode'],
}
// Older and logical names, mapped to the side they mean in left-to-right text.
export const physical = p => ({ 'inline-size': 'width', 'block-size': 'height', 'min-inline-size': 'min-width', 'max-inline-size': 'max-width', 'min-block-size': 'min-height', 'max-block-size': 'max-height', 'grid-row-gap': 'row-gap', 'grid-column-gap': 'column-gap', 'border-start-start-radius': 'border-top-left-radius', 'border-start-end-radius': 'border-top-right-radius', 'border-end-end-radius': 'border-bottom-right-radius', 'border-end-start-radius': 'border-bottom-left-radius', 'text-decoration-line': 'text-decoration-line' })[p]
  || p.replace(/^inset-inline-start$/, 'left').replace(/^inset-inline-end$/, 'right').replace(/^inset-block-start$/, 'top').replace(/^inset-block-end$/, 'bottom').replace(/^-webkit-(?=mask|backdrop|transform|transition|animation|box-shadow|background-clip|filter|flex|align|justify)/, '').replace(/-inline-start/, '-left').replace(/-inline-end/, '-right').replace(/-block-start/, '-top').replace(/-block-end/, '-bottom')
/** The single properties a declaration sets, under their physical names. */
export const longhands = p => { const q = physical(p); return SHORT[q] || [q] }

/**
 * Flattens CDP rule matches (already in cascade order, lowest first) into authored declarations:
 *   { prop, value, important, selector, media:[], container:[], supports:[], layer:[], origin, wins:[longhand,…] }
 * `wins` lists the longhands this declaration actually decides. Empty means it is overridden: dead code here.
 * User-agent rules are dropped unless keepUA is set.
 */
export function cascade(matches = [], inline, attributes, { keepUA = false } = {}) {
  const decls = []
  const add = (style, meta) => {
    for (const p of style?.cssProperties || []) {
      if (p.disabled || p.parsedOk === false || (!p.text && !p.range)) continue // expanded longhands have neither
      const parts = p.longhandProperties?.length ? p.longhandProperties.map(l => physical(l.name)) : longhands(p.name)
      decls.push({ prop: p.name, value: p.value.replace(/\s*!important\s*$/, ''), important: !!p.important, ...meta, parts })
    }
  }
  if (attributes) add(attributes, { selector: '(attribute)', media: [], container: [], supports: [], layer: [], origin: 'attribute' })
  for (const { rule: r } of matches || []) {
    add(r.style, {
      selector: r.selectorList.text, media: (r.media || []).map(x => x.text).filter(Boolean),
      container: (r.containerQueries || []).map(x => [x.name, x.text].filter(Boolean).join(' ')), supports: (r.supports || []).map(x => x.text),
      layer: (r.layers || []).map(x => x.text).filter(x => x && x !== 'implicit outer layer'), origin: r.origin,
    })
  }
  if (inline) add(inline, { selector: '(inline)', media: [], container: [], supports: [], layer: [], origin: 'inline' })
  const winner = new Map()
  decls.forEach((d, i) => { for (const l of d.parts) { const w = winner.get(l); if (w === undefined || d.important || !decls[w].important) winner.set(l, i) } })
  return decls.map(({ parts, ...d }, i) => ({ ...d, wins: parts.filter(l => winner.get(l) === i) })).filter(d => keepUA || d.origin !== 'user-agent')
}

/** Resolved values of every custom property mentioned in `values`, as seen by one element. */
export async function resolveVars(page, handle, values) {
  const names = [...new Set(values.flatMap(v => v.match(/--[\w-]+/g) || []))]
  return page.evaluate(([h, A, names]) => { const c = getComputedStyle(document.querySelector(`[${A}="${h}"]`)); return Object.fromEntries(names.map(n => [n, c.getPropertyValue(n).trim()])) }, [handle, ATTR, names])
}
/** Substitutes var() using a map from resolveVars, honouring fallbacks. */
export function substitute(value, vars) {
  let out = value
  for (let guard = 0; guard < 20 && out.includes('var('); guard++) {
    const i = out.lastIndexOf('var('); let d = 0, j = i + 3
    for (; j < out.length; j++) { if (out[j] === '(') d++; else if (out[j] === ')' && --d === 0) break }
    const body = out.slice(i + 4, j), c = body.indexOf(','), name = (c < 0 ? body : body.slice(0, c)).trim(), fb = c < 0 ? '' : body.slice(c + 1).trim()
    out = out.slice(0, i) + (vars[name] || fb) + out.slice(j + 1)
  }
  return out
}
