// A selector for use outside magpie: it matches one element, on the page as it stands and in the HTML the server sends. What the
// source says about the element comes first (id, class, attribute, what is in it), its place among its siblings last.
import { readFileSync } from 'node:fs'
import { dehash, sel } from './handles.js'

/** Where open keeps the HTML as it came. Its first line names the address it came from. */
export const servedFile = (store, name) => `${store.dir('sessions', name)}/served.html`

/** Returns {handle: {css, here, served, place}}: how many elements it matches here and there (null: not known), and whether it goes by place. */
export async function selectors(page, handles, { store, session } = {}) {
  let html = null; try { const t = readFileSync(servedFile(store, session.name), 'utf8'), i = t.indexOf('\n'); if (t.slice(5, i - 4) === page.url().split('#')[0]) html = t.slice(i + 1) } catch {}
  const lists = await page.evaluate(() => [...new Set([...document.querySelectorAll('[class]')].map(e => e.getAttribute('class').trim()))].map(c => c.split(/\s+/))), names = [...new Set(lists.flat())]
  // styled-components puts a hash right after its name for a component, and one can look like a word.
  const hashed = new Set(lists.flatMap(l => l.filter((c, i) => /-sc-[a-z0-9]+-\d+$|^sc-/.test(l[i - 1] || '') && /^[A-Za-z\d]{5,7}$/.test(c))))
  return page.evaluate(pick, { list: handles.map(h => [h, sel(h)]), html, words: Object.fromEntries(names.filter(c => !hashed.has(c)).map(c => [c, wording(c)]).filter(x => x[1])) })
}

const SHORT = /^(btn|bg|img|svg|css|cta|faq|hdr|ftr|txt|col|row|nav|grid|tbl|h[1-6]|\d{1,2}|xs|sm|md|lg|xl|ui|js|3d|2d|of|to|in|on|by|up|no|is|at|us|my|vs|ai|api|sdk|cms|crm|seo|b2b)$/i
const UTILITY = /[:[\]()/!%@.&]|^-|^(flex|grid|block|inline(-\w+)?|hidden|contents|relative|absolute|fixed|sticky|static|isolate|truncate|italic|underline|uppercase|lowercase|capitalize|antialiased|group|peer|visible|invisible|grow|shrink|border|rounded|shadow|transition|transform|filter|blur|ring|outline|not-prose|sr-only|container|clearfix|flow-root|(tabular|lining|oldstyle|proportional)-nums)$|^scrollbar-|^(m|p)[trblxyse]?-|^(w|h|min|max|size|gap|space|text|bg|border|rounded|flex|grid|col|row|auto|items|justify|content|self|place|z|top|left|right|bottom|inset|opacity|font|leading|tracking|shadow|overflow|object|order|basis|divide|ring|outline|fill|stroke|translate|scale|rotate|origin|duration|ease|delay|animate|transition|cursor|select|pointer|touch|whitespace|break|line|list|decoration|aspect|columns|snap|scroll|will|backdrop|blur|from|via|to|mix|grow|shrink|align|indent|start|end)-/
const LOOSE = /^(root|wrapper|wrap|inner|outer|content|base|component|main|section|block|element|item|module|box|layout|title|text|image|(is|has|no)-.*|js-.*)$/i
/** What of a class name was written by a person: {name, part, dull}, or null for a build's hash or a utility. `part`: the rest was a hash. */
function wording(c) {
  if (UTILITY.test(c)) return null
  const name = dehash('.' + c).slice(1), bits = name.replace(/^(css|sc|jsx|jss|svelte|astro|emotion|c)-/, '?').split(/[-_]+/).flatMap(w => w.split(/(?<=[a-z\d])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/))
  if (!bits.length || !name || !bits.every(w => SHORT.test(w) || /^[A-Za-z][a-z]+\d{0,2}$/.test(w) && /[aeiouy]/i.test(w) && w.length > 2 && !/[bcdfghjklmnpqrstvwxz]{5}|^(?!s[cpt]r|spl|thr|shr|chr|sch|phr)[bcdfghjklmnpqrstvwxz]{3}/i.test(w)) || bits.filter(w => w.length < 3).length > bits.length / 2) return null
  return { name, ...(name !== c && { part: true }), ...(LOOSE.test(name) && { dull: true }) }
}

/** In the page. */
function pick({ list, html, words }) {
  let there = null
  if (html !== null) try { there = new DOMParser().parseFromString(html, 'text/html') } catch { try { there = new DOMParser().parseFromString(trustedTypes.createPolicy('magpie-read', { createHTML: s => s }).createHTML(html), 'text/html') } catch {} }
  const cache = new Map(), all = (d, css) => { const k = (d === document ? 'h' : 't') + css; if (!cache.has(k)) { let l = []; try { l = [...d.querySelectorAll(css)] } catch {} cache.set(k, l) } return cache.get(k) }
  const said = e => (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 400).split(' ').filter(w => w.length > 1), attr = (e, n) => e.getAttribute(n) || ''
  /** Whether an element of the server's HTML is this one, judged by its words, or by its attributes if it has none. */
  const same = (a, b, d = 0) => {
    if (a.localName !== b.localName) return false; const p = said(a), q = said(b); if (p.length && q.length) { const s = new Set(q); return p.filter(w => s.has(w)).length >= Math.min(p.length, q.length) * 0.5 }
    // Another element may stand in the same place there. What has words here and none there, or an id or class only there, is not taken for the same.
    if (!p.length !== !q.length || attr(b, 'id') !== attr(a, 'id')) return false
    for (const n of ['src', 'href', 'alt', 'd']) if (attr(a, n) && attr(b, n)) return attr(a, n) === attr(b, n)
    const c = new Set(b.classList); if (c.size) return !!a.classList.length && [...a.classList].filter(x => c.has(x)).length >= Math.min(a.classList.length, c.size) * 0.5
    return d > 2 || !a.parentElement || !b.parentElement || same(a.parentElement, b.parentElement, d + 1)
  }
  const here = (css, e) => { const l = all(document, css); return l.length === 1 && l[0] === e }, sent = (css, e) => { if (!there) return true; const l = all(there, css); return l.length === 1 && l[0].localName === e.localName && (/[#.][^\s>:]+$|\[class[^\s>]+$/.test(css) || same(e, l[0])) } // an id or class of its own is proof enough, whatever its words are by now
  const q = v => `"${v.replace(/["\\]/g, '\\$&')}"`, wordy = v => /^[a-z][a-z-]*[a-z]\d?$/i.test(v) && v.length < 40 && /[aeiouy]/i.test(v) && !/[bcdfghjklmnpqrstvwxz]{5}/i.test(v) && !/[a-z][A-Z]{2,}[a-z]?|[A-Z][a-z]?[A-Z][a-z]?[A-Z]/.test(v)
  const PLAIN = /^(html|body|main|header|footer|nav|h1|aside|form)$/, STATE = /^(data-(mp|state|status|active|visible|in-?view|loaded|ready|open|theme|scroll|index|react|highlight|focus|hover|select|motion|gsap|aos|anim)|aria-(?!label$)|style|class|id|tabindex|src|srcset|d$)/
  /** Ways to point at an element without saying where it is: [cost, css]. */
  const ways = e => {
    const tag = e.localName, out = [[PLAIN.test(tag) ? 1 : 2.2, tag]]; if (e.id && wordy(e.id) && !/^(radix|headlessui|react|gatsby|__)/.test(e.id)) out.push([1, `#${CSS.escape(e.id)}`])
    const own = [...e.classList].map(c => words[c] && { c, ...words[c] }).filter(Boolean).slice(0, 5).map(w => [w.part ? 3 : w.dull ? 2.6 : 2, w.part ? `[class*=${q(w.name)}]` : `.${CSS.escape(w.c)}`])
    for (const [n, c] of own) out.push([n, c], [n + 0.3, tag + c]); for (let i = 0; i < own.length; i++) for (let j = i + 1; j < own.length; j++) out.push([own[i][0] + own[j][0] - 0.5, own[i][1] + own[j][1]])
    for (const a of e.attributes) { const n = a.name, v = a.value; if (STATE.test(n) || !wordy(n)) continue; if (/^data-/.test(n)) { if (!v) out.push([2.8, `[${n}]`]); else if (wordy(v)) out.push([2.5, `[${n}=${q(v)}]`]) } else if (/^(href|aria-label|alt|name|title|placeholder|type|role|for)$/.test(n) && v && v.length <= 60 && !/[\n?]|\d{4}/.test(v)) out.push([n === 'href' ? 2.7 : 2.9, `${tag}[${n}=${q(v)}]`]) }
    if (/^(div|section|article|main|header|li|figure|a|ul)$/.test(tag)) {
      if (e.querySelector('h1')) out.push([3, `${tag}:has(h1)`]); let n = 0
      for (const k of e.querySelectorAll('[id],[class]')) { if (n > 12) break; if (k.ownerSVGElement) continue; if (k.id && wordy(k.id)) { n++; out.push([3.2, `${tag}:has(#${CSS.escape(k.id)})`]) } else { const w = [...k.classList].find(c => words[c] && !words[c].part && !words[c].dull); if (w && !out.some(o => o[1].includes(`.${CSS.escape(w)})`))) { n++; out.push([3.5, `${tag}:has(.${CSS.escape(w)})`]) } } }
    }
    return out
  }
  const nth = e => { const l = [...e.parentElement.children].filter(k => k.localName === e.localName), i = l.indexOf(e); return [`${e.localName}:nth-of-type(${i + 1})`, `${e.localName}:nth-last-of-type(${l.length - i})`] }
  const known = new Map()
  /** The cheapest that passes: [cost, css, goes by place]. `strict`: also in the server's HTML. */
  const best = (e, strict) => {
    const k = strict ? 0 : 1; if (known.get(e)?.[k] !== undefined) return known.get(e)[k]; const good = css => here(css, e) && (!strict || sent(css, e)), keep = v => { const m = known.get(e) || []; m[k] = v; known.set(e, m); return v }
    const mine = ways(e).sort((a, b) => a[0] - b[0]), single = mine.find(w => good(w[1])), up = e.parentElement; let top = single ? [...single, false] : null; if (!up) return keep(top)
    // Below something that can be named, near it if possible. A name of its own beats this unless it is much longer.
    let d = 0; for (let a = up; a && a !== document.documentElement && d < 7 && (!top || top[0] > 3); a = a.parentElement, d++) { const A = a === document.body && !a.id ? null : best(a, strict); if (!A || A[2] || top && A[0] + 1.2 >= top[0]) continue; for (const [n, css] of mine) { const c = A[0] + n + (d ? 0.4 + d * 0.1 : 0.2); if (top && c >= top[0]) break; const s = `${A[1]}${d ? ' ' : ' > '}${css}`; if (good(s)) { top = [c, s, false]; break } } }
    if (top) return keep(top)
    // Then right after a neighbour that has a name, then by counting from either end.
    const before = e.previousElementSibling, near = before && !/^(script|style|link|meta|template|noscript)$/.test(before.localName) && ways(before).filter(w => w[1] !== before.localName).sort((a, b) => a[0] - b[0]).map(w => `${w[1]} + ${e.localName}`).find(good); if (near) return keep([4, near, false])
    const A = best(up, strict), s = A && nth(e).map(n => `${A[1]} > ${n}`).find(good); return keep(s ? [A[0] + 5, s, true] : null)
  }
  const out = {}
  for (const [h, s] of list) {
    const e = document.querySelector(s); if (!e) continue; const both = there && best(e, true), b = both || best(e, false); if (!b) { out[h] = { css: null }; continue }
    out[h] = { css: b[1], place: b[2], here: 1, served: there ? all(there, b[1]).length : null, ...(there && !both && { other: true }) }
  }
  return out
}

/** One line to print. */
export function selectorText(s, { parts = 0 } = {}) {
  if (!s?.css) return 'selector  none matches this element alone'
  const where = s.served === null ? 'unique here; the HTML the server sends is not at hand to check' : !s.other ? 'unique here and in the HTML the server sends' : `unique here; none was found that is unique in the HTML the server sends too, where this one matches ${['nothing', 'another element'][s.served] || `${s.served} elements`}`
  return `selector  ${s.css}  (${where}${s.place ? '; by its place among its siblings' : ''}${parts ? `; the largest of the section's ${parts} parts` : ''})`
}
