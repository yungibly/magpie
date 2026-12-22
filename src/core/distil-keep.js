// Keeps hold of a section whose site puts a fresh copy in its place while we go from width to width, or just after we have measured it.
// The copy is found again and takes over the numbers and handles of what it replaces, part by part, so that one thing stays one thing.
// What is not the same section is not taken for it: a page may well draw something else at another width.
import { sel } from './handles.js'
import { sleep } from './util.js'

function keepLib() {
  const L = window.__mpLib, P = window.__mpPhase, A = 'data-mp', things = new WeakMap(), bags = []
  let top = null, spot = [], fresh = false
  const text = e => (e.textContent || '').replace(/\s+/g, ' ').trim(), own = e => [...e.childNodes].filter(k => k.nodeType === 3).map(k => k.nodeValue).join(' ').replace(/\s+/g, ' ').trim()
  const words = t => t.toLowerCase().match(/[\p{L}\d]+/gu) || [], type = e => `${e.tagName}|${e.id}|${P.kind({ class: e.getAttribute('class') })}`, kids = e => L.kidsOf(e).filter(k => k.nodeType === 1)
  const count = l => { const m = new Map(); for (const x of l) m.set(x, (m.get(x) || 0) + 1); return m }
  /** What two lists have in common, from 0 to 1. Two empty ones say nothing: null. */
  const share = (a, b) => { const x = count(a), n = Math.max(a.length, b.length); let k = 0; for (const [w, c] of count(b)) k += Math.min(c, x.get(w) || 0); return n ? k / n : null }
  const way = e => { const out = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { let n = 0; for (let q = x; (q = q.previousElementSibling);) if (q.tagName === x.tagName) n++; out.unshift([x.tagName, n]) } return out }
  const stands = () => spot.reduce((e, [tag, n]) => e && [...e.children].filter(k => k.tagName === tag)[n], document.documentElement)
  const bag = e => ({ words: words(text(e)), types: [e, ...e.querySelectorAll('*')].map(type) })

  /** Remembers the section as it stands: every part, what it says, and what is in it. */
  function note(s) {
    const e = document.querySelector(s); if (!e || fresh) return !!e // a copy is not written down before it is complete
    const go = x => { const t = things.get(x) || { lists: [] }; things.set(x, t); Object.assign(t, { el: x, type: type(x), tag: x.tagName, text: text(x), own: own(x) })
      const l = kids(x).map(go), last = t.lists[0]; if (!last || last.length !== l.length || last.some((k, i) => k !== l[i])) { t.lists.unshift(l); t.lists.length = Math.min(t.lists.length, 6) } return t }
    top = go(e); spot = way(e); bags.unshift(bag(e)); bags.length = Math.min(bags.length, 12); return true
  }
  /** Is it still the very element we know, and on the page? */
  const here = s => !!top?.el.isConnected && document.querySelector(s) === top.el

  /** The same section: most of its words are there again, or a good part of them in the same build, since some take turns. Where it says nothing, most of its build. 0: another one. */
  const alike = e => { const b = bag(e); return Math.max(...bags.map(k => { const w = share(k.words, b.words), t = share(k.types, b.types); return w === null ? (t >= 0.6 ? t : 0) : w >= 0.5 || w >= 0.3 && t >= 0.8 ? w + t / 10 : 0 })) }

  /** x stands where the thing t was: it takes over its number, its handle and what was seen of its motion. */
  function pair(t, x) {
    const old = t.el; things.set(x, t); if (old === x) return
    const id = L.ids.get(old), mine = L.ids.get(x); if (id !== undefined) { if (mine !== undefined && mine !== id && L.els[mine] === x) L.els[mine] = undefined; L.ids.set(x, id); L.els[id] = x }
    P.inherit(old, x); hand(old, x); t.el = x
    if (x.tagName === 'svg') { const a = old.querySelectorAll('*'), b = x.querySelectorAll('*'); if (a.length === b.length) a.forEach((e, i) => hand(e, b[i])) }
  }
  let given; const hand = (old, x) => { const h = old.getAttribute(A); if (h && !x.hasAttribute(A) && !given.has(h)) { x.setAttribute(A, h); given.add(h) } }

  /** Which of the new elements is which of the things that were there: those that say the same first, then those of one kind that say much the same, then what else is left in the same place. */
  function match(t, x) {
    pair(t, x); let rest = kids(x)
    for (const list of t.lists) {
      let old = list.filter(k => !k.el.isConnected || rest.includes(k.el)); if (!rest.length) break
      const join = test => { rest = rest.filter(e => { const i = old.findIndex(k => test(k, e)); if (i < 0) return true; match(old.splice(i, 1)[0], e); return false }) }
      join((k, e) => k.el === e)
      const said = new Map(rest.map(e => [e, { type: type(e), text: text(e), own: own(e) }])), of = e => said.get(e), near = (k, e) => share(words(k.text), words(of(e).text))
      join((k, e) => k.type === of(e).type && k.text === of(e).text)
      join((k, e) => k.type === of(e).type && !k.own && !of(e).own && (near(k, e) ?? 1) >= 0.5 || k.tag === e.tagName && k.text && k.text === of(e).text)
      // Numbers count, words take turns, a tab shows its next page. Where as many of a kind are left as there were, each is the one it replaces.
      const now = count(rest.map(e => of(e).type)), was = count(old.map(k => k.type)); join((k, e) => k.type === of(e).type && now.get(k.type) === was.get(k.type))
    }
  }

  /** Looks for the section among what the page has now. True when it was found and has its handle and its numbers back. */
  function back(s) {
    if (here(s)) return true
    if (!top) return false
    const marked = document.querySelector(s), there = stands(), [, id, kind] = top.type.split('|'), like = [...document.getElementsByTagName(top.el.localName)].filter(e => { const t = type(e).split('|'); return id && t[1] === id || t[2] === kind })
    let best = null, most = 0; for (const e of new Set([marked, there, ...like].filter(Boolean).slice(0, 60))) { const n = alike(e); if (n && n + (e === there ? 0.05 : 0) > most) { most = n + (e === there ? 0.05 : 0); best = e } }
    if (!best) return false
    if (marked && marked !== best) marked.removeAttribute(A)
    given = new Set([...document.querySelectorAll(`[${A}]`)].map(e => e.getAttribute(A))); match(top, best); fresh = true; spot = way(best); return true
  }
  /** Before measuring: a copy fills up bit by bit, and what came last has to be recognised too. */
  function ready(s) { if (fresh && here(s)) { given = new Set([...document.querySelectorAll(`[${A}]`)].map(e => e.getAttribute(A))); match(top, top.el) } fresh = false; return note(s) }
  return { note, here, back, ready }
}
export const KEEP_SOURCE = `(${keepLib})()`

/** Remembers the section behind a handle as it stands now. The page has to have the libraries of a capture. */
export const note = (page, handle) => page.evaluate(s => window.__mpKeep.note(s), sel(handle))
/** The same just before measuring. */
export const ready = (page, handle) => page.evaluate(s => window.__mpKeep.ready(s), sel(handle))
/** Is the handle still on the element we know? null if the page itself is another one by now. */
export const here = (page, handle) => page.evaluate(s => window.__mpKeep ? window.__mpKeep.here(s) : null, sel(handle)).catch(() => null)
/** Waits for the section to come back and gives it its handle again. A fresh one often mounts a moment after the old one has left. */
export async function regain(page, handle, limit = 4000) {
  for (const t0 = Date.now(); ;) { if (await page.evaluate(s => window.__mpKeep ? window.__mpKeep.back(s) : null, sel(handle)).catch(() => false)) return true
    if (Date.now() - t0 >= limit) return false
    await sleep(150) }
}
