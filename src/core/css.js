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
      const longhands = p.longhandProperties?.length ? p.longhandProperties.map(l => l.name) : [p.name]
      decls.push({ prop: p.name, value: p.value.replace(/\s*!important\s*$/, ''), important: !!p.important, ...meta, longhands })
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
  decls.forEach((d, i) => { for (const l of d.longhands) { const w = winner.get(l); if (w === undefined || d.important || !decls[w].important) winner.set(l, i) } })
  return decls.map(({ longhands, ...d }, i) => ({ ...d, wins: longhands.filter(l => winner.get(l) === i) })).filter(d => keepUA || d.origin !== 'user-agent')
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
