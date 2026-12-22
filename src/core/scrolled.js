// What a page does while it is scrolled. A pile of sticky rows looks like an ordinary list until somebody scrolls, so a move
// like that has to be photographed on the way down, and two moves can get in each other's way only there.

/** CSS that acts only while something scrolls. */
export const ON_SCROLL = /position\s*:\s*(-webkit-)?sticky|(animation|scroll|view)-timeline|\b(scroll|view)\(|background-attachment\s*:\s*fixed/i
const STOPS = 16

/**
 * Finds what scrolls and gives a short page a screen of room below, so that sticky things can be followed to their end.
 * Returns {at, max}: at is the scroller (-1 for the page, otherwise its place among all elements), max how far it goes, 0 for not at all.
 * Pass at to use the same scroller in the other half of a pair.
 */
export const ready = (page, at = null) => page.evaluate(READY, at)
/** Scrolls there, lets scripts and transitions finish, and stays. */
export const scrollOn = (page, at, y) => page.evaluate(`(${GO})(${at}, ${y})`)
/** Everything that answers to scrolling: {"12": ["value at each stop", …]}, by place among all elements. Position counts relative to the content, so what simply scrolls past does not. */
export const answers = (page, at, stops) => page.evaluate(`(${ANSWERS})(${at}, ${JSON.stringify(stops)}, ${GO})`)
/** Even steps from one place to another. */
export const between = (from, to, n) => Array.from({ length: n }, (_, i) => Math.round(from + (to - from) * i / (n - 1)))

/**
 * Compares two halves of a pair on the way down. Returns null when they answer to scrolling alike (or not at all),
 * otherwise {at, from, to}: the scroller, and the stretch in which the first one does something of its own.
 */
export async function apart(a, b) {
  const { at, max } = await ready(a); await ready(b, at); if (max < 8) return null
  const stops = between(0, max, STOPS), [x, y] = [await answers(a, at, stops), await answers(b, at, stops)], own = Object.entries(x).filter(([k, v]) => v.join() !== y[k]?.join()).map(([, v]) => v).concat(Object.entries(y).filter(([k]) => !x[k]).map(([, v]) => v))
  if (!own.length) return null
  const busy = stops.map((_, i) => i > 0 && own.some(v => v[i] !== v[i - 1])), first = busy.indexOf(true), last = busy.lastIndexOf(true)
  return { at, from: stops[Math.max(0, first - 1)], to: stops[last] }
}

/**
 * Rows that are held while the next one slides over them: which of their words go long before the others?
 * Returns [{text, gone, stays, longest, foot, under}]: text is unreadable after `gone` px of scrolling, while `stays` in the same row lasts `longest` px.
 * foot: it stands below the words that stay. under: what covers it was already held above the row, so it is not the next row that comes too soon.
 */
export const covered = (page, at, max) => page.evaluate(`(${COVERED})(${at}, ${max}, ${GO})`)

const READY = at => {
  const all = [...document.body.querySelectorAll('*')], page = document.scrollingElement, over = e => e.scrollHeight - e.clientHeight
  const inside = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowY) && over(p) > 8) return p; return null }
  if (at === null) {
    const acts = [...all.filter(e => getComputedStyle(e).position === 'sticky'), ...document.getAnimations().filter(a => a.timeline && a.timeline !== document.timeline).map(a => a.effect.target)], boxes = all.filter(e => /auto|scroll/.test(getComputedStyle(e).overflowY) && over(e) > 8)
    const box = acts.length ? inside(acts[0]) : over(page) > 8 ? null : boxes.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)[0]
    at = box ? all.indexOf(box) : -1
  }
  if (at < 0) document.documentElement.style.setProperty('padding-bottom', '100vh', 'important')
  const e = at < 0 ? page : all[at]; e.scrollTo({ top: 0, behavior: 'instant' }); return { at, max: over(e) }
}
const GO = async (at, y) => {
  const e = at < 0 ? document.scrollingElement : document.body.querySelectorAll('*')[at], frame = () => new Promise(r => requestAnimationFrame(r)); e.scrollTo({ top: y, behavior: 'instant' }); await frame(); await frame()
  for (const a of document.getAnimations()) if (a.timeline === document.timeline) try { a.finish() } catch { a.pause() }
  await frame(); return e.scrollTop
}
const ANSWERS = async (at, stops, go) => {
  const all = [...document.body.querySelectorAll('*')].filter(e => !e.ownerSVGElement && !/^(script|style)$/.test(e.localName)).slice(0, 1500), box = at < 0 ? null : document.body.querySelectorAll('*')[at], seen = all.map(() => []), names = [...document.body.querySelectorAll('*')]
  for (const y of stops) {
    const down = await go(at, y), inner = box && box.getBoundingClientRect()
    all.forEach((e, i) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e), within = !box || box.contains(e) && e !== box; seen[i].push([Math.round(r.top + (within ? down : 0) - (box && within ? inner.top : 0)), Math.round(r.left), Math.round(r.width), Math.round(r.height), (+s.opacity).toFixed(2), s.transform, s.filter, s.clipPath, s.visibility, s.color, s.backgroundColor].join(' ')) })
  }
  await go(at, 0); return Object.fromEntries(all.flatMap((e, i) => new Set(seen[i]).size > 1 ? [[names.indexOf(e), seen[i]]] : []))
}
const COVERED = async (at, max, go) => {
  const rows = [...document.body.querySelectorAll('*')].filter(e => getComputedStyle(e).position === 'sticky'), free = document.createElement('style'), step = Math.max(8, Math.round(max / 120)); free.textContent = '*{pointer-events:auto!important}'; document.documentElement.append(free)
  const texts = rows.map(row => { const w = document.createTreeWalker(row, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) { const n = w.currentNode, e = n.parentElement; if (n.data.trim().length > 2 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && rows.filter(r => r.contains(e)).pop() === row) out.push({ e, n, t: n.data.replace(/\s+/g, ' ').trim(), last: 0 }) } return out })
  const top = rows.map(() => null), since = rows.map(() => null)
  const open = ({ e, n }) => { const g = document.createRange(); g.selectNodeContents(n); const l = [...g.getClientRects()].filter(r => r.width > 2), at = (r, x) => { const p = document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2); return !!p && (p === e || p.contains(e) || e.contains(p)) }; return l.length > 0 && l.every(r => at(r, 0.1) && at(r, 0.9)) }
  const mid = ({ n }) => { const g = document.createRange(); g.selectNodeContents(n); const r = [...g.getClientRects()].find(r => r.width > 2); return r ? [r.left + r.width / 2, r.top + r.height / 2] : [0, 0] }
  const box = at < 0 ? document.scrollingElement : document.body.querySelectorAll('*')[at]; await go(at, 0)
  for (let y = 0; y <= max; y += step) {
    box.scrollTo({ top: y, behavior: 'instant' }); const down = box.scrollTop // sticky places are right at once; no need to wait for a frame
    rows.forEach((row, i) => { const t = row.getBoundingClientRect().top, held = top[i] !== null && Math.abs(t - top[i]) < 1.5; top[i] = t; if (!held) { since[i] = null; return } since[i] ??= down - step; for (const x of texts[i]) if (open(x)) x.last = Math.max(x.last, down - since[i]); else if (x.by === undefined) { const p = document.elementFromPoint(...mid(x)); x.by = rows.findIndex(r => p && r.contains(p)) } })
  }
  free.remove(); await go(at, 0)
  return texts.flatMap((l, i) => {
    // Only a row that something slides over: one whose words all stay, or were never on show while it was held, says nothing.
    const long = [...l].sort((a, b) => b.last - a.last)[0], short = [...l].sort((a, b) => a.last - b.last)[0]
    return l.length > 1 && long.last > 80 && short.last < 0.4 * long.last && short.last + step * 2 < max ? [{ text: short.t, gone: short.last, stays: long.t, longest: long.last, foot: mid(short)[1] > mid(long)[1], under: short.by >= 0 && short.by < i }] : []
  })
}
