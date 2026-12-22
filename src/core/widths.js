// One reference can be ablated at several widths, and no run may touch what was found, photographed or judged at another one.
// The width measured first has plain ids (d3) and its pictures straight in ablate/. At any other width the same decision has
// the same number with the width behind it (d3@390), and a folder of its own (ablate/390/). In ref.json:
//   decisions    those of every width, each with its `width`
//   ablation     the run at the first width; `ablations` has the others, by width
//   dropped      what an earlier run found and the last one at that width did not: the id stays taken and its verdicts are kept
import { UserError } from './util.js'

/** The width whose ids are plain. Null when nothing was ablated yet. */
export const firstWidth = ref => ref?.ablation?.width ?? (ref?.decisions?.length ? ref.decisions[0].width ?? 1440 : null)
export const widthOf = (ref, d) => d.width ?? firstWidth(ref) ?? 1440
export const runAt = (ref, width) => (width === firstWidth(ref) ? ref.ablation : ref?.ablations?.[width]) || null
export const decisionsAt = (ref, width) => (ref?.decisions || []).filter(d => widthOf(ref, d) === width)
/** Every width with results, the first one first. */
export const widthsOf = ref => [...new Set([firstWidth(ref), ...(ref?.decisions || []).map(d => widthOf(ref, d)), ...Object.keys(ref?.ablations || {}).map(Number)])].filter(Boolean)
/** Where the pictures (kind: 'ablate') or the open round of questions ('judge') of a width are, under the reference. */
export const folder = (ref, kind, width) => (width === (firstWidth(ref) ?? width) ? [kind] : [kind, String(width)])
export const idAt = (ref, n, width) => `d${n}${width === (firstWidth(ref) ?? width) ? '' : `@${width}`}`
/** The option that names a width, where there is more than one to choose from. */
export const flagFor = (ref, width) => (widthsOf(ref).length > 1 ? ` --width ${width}` : '')

/** The decision an id speaks of: d3, d3@390, or d3 with a width given beside it. d3@1440 finds d3 when 1440 came first. */
export function named(ref, id, width) {
  const [, n, at] = /^(d\d+)(?:@(\d+))?$/.exec(id) || [], w = +at || width || firstWidth(ref)
  return n ? decisionsAt(ref, w).find(d => d.id.split('@')[0] === n) : undefined
}
export function wantWidth(ref, value) {
  const w = +value; if (value === undefined) return undefined; if (widthsOf(ref).includes(w)) return w
  throw new UserError(`${ref.name} has no results at ${value} wide. ${widthsOf(ref).length ? `It has them at: ${widthsOf(ref).join(', ')}. ` : ''}Make them with: magpie ablate ${ref.name} --width ${w > 0 ? w : 1440}`)
}

/**
 * Gives every decision of a run at this width its number: the one it has had before, at any width, or one never used.
 * list: [{key, selector}]; answers with numbers in the same order. A key with a counter (columns:ul#2) says only that there were several,
 * and which one is second can change, so there the selector has to agree as well.
 */
export function numbers(ref, width, list) {
  const base = d => (d.key.startsWith('try:') ? d.key : d.key.replace(/#\d+$/, '')), several = (l, d) => l.filter(q => base(q) === base(d)).length > 1
  const past = [...(ref?.decisions || []), ...(ref?.dropped || [])].map(d => ({ key: d.key, selector: d.selector, n: parseInt(d.id.slice(1)), at: widthOf(ref, d) })).sort((a, b) => (b.at === width) - (a.at === width))
  const got = new Map(), used = new Set(); let next = Math.max(0, ...past.map(p => p.n))
  for (const fits of [(p, d) => p.key === d.key && p.selector === d.selector, (p, d) => base(p) === base(d) && p.selector === d.selector, (p, d) => p.key === d.key && !several(list, d) && !several(past.filter(q => q.at === p.at), d)])
    for (const d of list) { if (got.has(d)) continue; const p = past.find(p => !used.has(p.n) && fits(p, d)); if (p) { got.set(d, p.n); used.add(p.n) } }
  return list.map(d => got.get(d) ?? ++next)
}
