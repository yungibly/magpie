// Puts several moves on one page before anyone builds with them. Rules can be compared on paper, but only a render shows
// that a picture now covers the headline.
import { sheet } from './image.js'
import { ROLE_OF, collisions, inspect, join, loadDemo, photograph } from './demo.js'
import { legible } from './legible.js'
import { ON_SCROLL, between, covered, ready, scrollOn, answers } from './scrolled.js'
import { clip, steady } from './util.js'

const BLOCK = /<style\b[^>]*\bdata-move\b[^>]*>[\s\S]*?<\/style>/i
/**
 * parts: [{move, html (its demo), css (its rules, with knobs renamed)}], root: every knob as one :root rule,
 * drop(id, role, prop): true when another move decides that property on that role.
 * One of the demos is the host; the other moves' rules reach it by role ("heading 1", "media"). Two are tried: the one that gives
 * most moves something to act on, and the best one with a picture in it, since pictures are what covers words. A break wins.
 * Moves that act only while scrolling (acts: their ids) are also followed on the way down.
 * Returns {host, landed, missed, acts, unscrolled, problems: [{widths, text, cause}], image}, or null when nothing lands anywhere.
 * unscrolled: those of acts that had nothing to act on in this demo, so that nobody knows how they behave with the others.
 */
export async function tryTogether(browser, parts, root, drop = () => false) {
  const ctxOf = width => browser.newContext({ viewport: { width, height: 900 }, colorScheme: 'light', deviceScaleFactor: 2 })
  const ctx = { 1440: await ctxOf(1440), 390: await ctxOf(390) }, withBlock = (p, css) => p.html.replace(BLOCK, () => `<style data-move>${root}\n${css}</style>`)
  try {
    const read = width => Promise.all(parts.map(async p => { const page = await loadDemo(ctx[width], withBlock(p, p.css)), r = await page.evaluate(`(${READ})(${ROLE_OF})`); await page.close(); return r })), rules = { 1440: await read(1440), 390: await read(390) }, seen = rules[1440]
    const lands = (i, host) => i !== host && seen[i].rules.some(r => r.hits.some(([role]) => SHARED.has(role) && seen[host].roles.includes(role)))
    const worth = h => parts.filter((_, i) => lands(i, h)).length + (parts[h].move.facet === 'composition' ? 0.5 : 0) + (seen[h].roles.includes('media') ? 0.3 : 0)
    const hosts = parts.map((_, i) => i).filter(h => parts.some((_, i) => lands(i, h))).sort((a, b) => worth(b) - worth(a)), two = [...new Set([hosts[0], hosts.find(h => seen[h].roles.includes('media'))])].filter(h => h !== undefined)
    let best = null; for (const h of two) { const r = await tryOn(h); if (!best || (r.problems.length && !best.problems.length) || (!best.problems.length && best.unscrolled.length && !r.unscrolled.length)) best = r }
    return best && { ...best, acts: parts.filter(p => ON_SCROLL.test(p.css)).map(p => p.move.id), missed: parts.filter((_, i) => !two.includes(i) && !two.some(h => lands(i, h))).map(p => p.move.id) }
    async function tryOn(h) {
      const others = parts.map((_, i) => i).filter(i => lands(i, h)), render = async (width, ids) => {
        const page = await loadDemo(ctx[width], withBlock(parts[h], parts[h].css)), theirs = ids.map(i => ({ ...rules[width][i], rules: rules[width][i].rules.map(r => ({ ...r, decls: r.decls.filter(([p]) => !r.hits.length || !r.hits.every(([role]) => drop(parts[i].move.id, role, p))) })) }))
        await page.evaluate(`(${APPLY})(${ROLE_OF}, ${JSON.stringify(theirs)}, ${JSON.stringify([...SHARED])})`); return page
      }
      const problems = [], shots = {}
      await Promise.all([1440, 390].map(async width => {
        const look = async ids => { const page = await render(width, ids), shot = ids.length === others.length && await photograph(page, width), r = await inspect(page, width); await page.close(); return { shot, list: [...r.unfair, ...r.warnings.filter(w => !(w.share > 0.85))].map(p => p.key ? p : { key: p.split(':')[0], text: p }) } }
        const [all, alone] = [await look(others), await look([])], fresh = all.list.filter(p => !alone.list.some(a => a.key === p.key)).map(p => ({ widths: [width], ...p })); shots[width] = all.shot; problems.push(...fresh)
        // Whose doing is it? Leave each one out in turn.
        if (fresh.length && others.length > 1) for (const i of others) { const { list } = await look(others.filter(o => o !== i)); for (const p of fresh.filter(p => !p.cause)) if (!list.some(q => q.key === p.key)) p.cause = parts[i].move.id }
        else for (const p of fresh) p.cause = parts[others[0]].move.id
      }))
      // A pile of rows is an ordinary list until somebody scrolls.
      const acting = [h, ...others].filter(i => ON_SCROLL.test(parts[i].css)), down = {}
      if (acting.length) await Promise.all([1440, 390].map(async width => {
        const page = await render(width, others), seen = await onTheWay(page); await page.close(); down[width] = seen; if (!seen?.list.length) return
        const bare = await render(width, []), before = await onTheWay(bare); await bare.close()
        for (const p of seen.list) if (!before?.list.some(q => q.key === p.key)) problems.push({ widths: [width], ...p, cause: acting.some(i => i !== h) ? parts[acting.find(i => i !== h)].move.id : others.length === 1 ? parts[others[0]].move.id : undefined })
      }))
      const cells = width => [{ buf: shots[width], label: `together, ${width} wide` }, ...(down[width] ? [{ buf: down[width].shot, label: `${width} wide, scrolled ${down[width].at}px` }] : [])]
      const image = await join([await sheet(cells(1440), { cols: 1, width: 1160 }), await sheet(cells(390), { cols: 1, width: 414 })])
      problems.sort((a, b) => b.widths[0] - a.widths[0]); const told = []
      for (const p of problems) { const same = told.find(q => q.key === p.key && q.cause === p.cause); if (same) same.widths.push(...p.widths); else told.push(p) }
      return { host: parts[h].move.id, landed: others.map(i => parts[i].move.id), unscrolled: acting.length && !down[1440] && !down[390] ? acting.map(i => parts[i].move.id) : [], problems: told, image }
    }
  } finally { await Promise.all(Object.values(ctx).map(c => c.close())) }
}
/** Follows the page down. Returns {list: what goes wrong on the way, shot and at: the worst moment, or the middle}, or null when nothing on it answers to scrolling. */
async function onTheWay(page) {
  const { at, max } = await ready(page); if (max < 8) return null
  const stops = between(0, max, 13), seen = Object.values(await answers(page, at, stops)), busy = stops.map((_, i) => i > 0 && seen.some(v => v[i] !== v[i - 1])); if (!busy.includes(true)) return null
  const from = stops[Math.max(0, busy.indexOf(true) - 1)], to = stops[busy.lastIndexOf(true)], list = [], say = (key, text, y) => { if (!list.some(p => p.key === `scrolled ${key}`)) list.push({ key: `scrolled ${key}`, text, y }) }
  // Rows that pile up cover each other on purpose. What that costs is told below, by which words go first.
  const pile = await page.evaluate(() => [...document.body.querySelectorAll('*')].filter(e => getComputedStyle(e).position === 'sticky' && e.innerText?.trim()).length > 1)
  for (const y of between(from, to, 6).slice(1, 5)) {
    await scrollOn(page, at, y); const [over] = await collisions(page), gone = !pile && (await legible(page)).find(w => w.lost && w.by)
    if (over) say('overlap', `once scrolled by ${y}px, text lies on text: "${clip(over[0], 28)}" on "${clip(over[1], 28)}"`, y)
    if (gone) say('gone', `once scrolled by ${y}px, ${gone.by} covers text: "${clip(gone.lost, 40)}"`, y)
  }
  const [first] = (await covered(page, at, max)).sort((a, b) => a.gone / a.longest - b.gone / b.longest)
  if (first) {
    const goes = `"${clip(first.text, 32)}" ${first.gone ? `is covered after ${first.gone}px of scrolling` : 'is covered at once'}, while "${clip(first.stays, 32)}" stays for ${first.longest}px`
    say('early', first.under ? `a row is held partly under what is already held above it: ${goes}. Hold it lower` : first.foot ? `each row is held while the next slides over it, and the words at its foot go first: ${goes}. Put nothing there that has to be read last` : `in a row that is held while scrolling, some words go long before the others: ${goes}`, null)
  }
  const y = list.find(p => p.y)?.y ?? Math.round((from + to) / 2); await scrollOn(page, at, y)
  return { list, at: y, shot: await steady(() => page.screenshot({ scale: 'css' })) }
}
/** Roles that mean the same thing on any page. Wrappers and labels do not, so rules for those stay at home. */
const SHARED = new Set(['page', 'heading', 'subheading', 'text', 'action', 'link', 'media', 'item', 'list'])

/** In a move's own demo: its rules, each with the elements it reaches as [role, how many-th of that role], or [role, null] for all of them. */
const READ = role => {
  const all = {}, place = new Map(); for (const e of [document.body, ...document.body.querySelectorAll('*')]) { if (e.closest('svg') && e.localName !== 'svg') continue; const r = role(e); if (r === 'media' && e.parentElement?.closest('[data-mp-media]')) continue; if (r === 'media') e.dataset.mpMedia = ''; (all[r] ??= []).push(e); place.set(e, [r, all[r].length - 1]) }
  const rules = [], split = s => s.split(/,(?![^(]*\))/).map(x => x.trim())
  // "inherit" would now inherit from a stranger: write out what it came to here.
  const authored = (style, e) => style.cssText.split(/;(?![^("]*[)"])/).map(d => /^\s*([\w-]+)\s*:\s*([\s\S]+)$/.exec(d)?.slice(1)).filter(Boolean).flatMap(([p, v]) => !/^inherit\b/.test(v) || !e ? [[p, v]] : (p === 'font' ? ['font-size', 'line-height', 'font-weight', 'letter-spacing'] : [p]).map(q => [q, getComputedStyle(e).getPropertyValue(q)]))
  const visit = (list, at, parent) => { for (const r of list) {
    if (r instanceof CSSStyleRule) {
      const sel = parent ? (r.selectorText.includes('&') ? r.selectorText.replaceAll('&', `:is(${parent})`) : `:is(${parent}) ${r.selectorText}`) : r.selectorText
      if (r.style.length && !/^:root$/.test(sel)) for (const s of split(sel)) {
        const extra = /(::?(before|after|marker|selection|hover|active|first-letter|first-line|focus[\w-]*))+$/.exec(s)?.[0] || '', els = [...document.querySelectorAll(s.slice(0, s.length - extra.length) || '*')], at0 = els.map(e => place.get(e)).filter(Boolean), hits = []
        for (const k of new Set(at0.map(p => p[0]))) { const mine = at0.filter(p => p[0] === k); if (mine.length === all[k].length && mine.length > 1) hits.push([k, null]); else hits.push(...mine) }
        rules.push({ at, extra, hits, placed: els.some(e => getComputedStyle(e).position !== 'static'), decls: authored(r.style, els[0]) })
      }
      if (r.cssRules?.length) visit(r.cssRules, at, sel)
    } else if (r.cssRules && r.conditionText !== undefined) visit(r.cssRules, [...at, `@${r instanceof CSSMediaRule ? 'media' : r instanceof CSSSupportsRule ? 'supports' : 'container'} ${r.conditionText}`], parent)
    else if (!(r instanceof CSSStyleRule)) rules.push({ raw: r.cssText, hits: [], decls: [] })
  } }
  visit(document.querySelector('style[data-move]').sheet.cssRules, [], null)
  // Copies of a text kept in an attribute, for a second layer drawn with content: attr(…).
  const copies = [...place].flatMap(([e, p]) => [...e.attributes].filter(a => a.name.startsWith('data-') && a.value && a.value === e.textContent.trim()).map(a => [p[0], a.name]))
  // Values the rules count on that are written on the elements themselves, such as each row's own number.
  const own = [...place].flatMap(([e, [r, n]]) => [...e.style].filter(p => p.startsWith('--') && rules.some(q => (q.raw || q.decls.join()).includes(`var(${p}`))).map(p => [r, n, p, e.style.getPropertyValue(p).trim()]))
  return { rules, copies, own, roles: Object.keys(all) }
}
/** In the host: the other moves' rules, aimed at the same roles. */
const APPLY = (role, others, shared) => {
  const all = {}; for (const e of [document.body, ...document.body.querySelectorAll('*')]) { if (e.closest('svg') && e.localName !== 'svg') continue; const r = role(e); if (r === 'media' && e.parentElement?.closest('[data-mp-role=media]')) continue; e.dataset.mpRole = r; e.dataset.mpNth = (all[r] ??= []).length; all[r].push(e) }
  let css = ''; const lift = new Set()
  for (const m of others) {
    for (const key of new Set(m.own.map(([r, , p]) => `${r} ${p}`))) {
      const [r, p] = key.split(' '), given = m.own.filter(o => o[0] === r && o[2] === p).map(o => o[3]), n = given.map(Number), step = n.length > 1 ? n[1] - n[0] : 0
      // More rows here than there: go on counting, or start over with the values given.
      for (const [i, e] of (all[r] || []).entries()) e.style.setProperty(p, given[i] ?? (n.every((x, j) => x === n[0] + step * j) ? String(n[0] + step * i) : given[i % given.length]))
    }
    for (const [r, name] of m.copies) for (const e of all[r] || []) e.setAttribute(name, e.textContent.trim())
    for (const r of m.rules) {
      if (r.raw) { css += r.raw; continue }
      const to = r.hits.filter(([k, n]) => shared.includes(k) && all[k] && (n === null || all[k][n])); if (!to.length || !r.decls.length) continue
      const body = r.decls.map(([p, v]) => `${p}:${v}`).join(';'), sel = to.map(([k, n]) => `:is([data-mp-role="${k}"]${n === null ? '' : `[data-mp-nth="${n}"]`},#mp#mp)${r.extra}`).join(',')
      css += r.at.map(a => a + '{').join('') + `${sel}{${body}}` + '}'.repeat(r.at.length)
      if (r.placed) for (const [k, n] of to) for (const e of n === null ? all[k] : [all[k][n]]) lift.add(e)
    }
  }
  const s = document.createElement('style'); s.textContent = css; document.querySelector('style[data-move]').after(s)
  for (const e of lift) if (getComputedStyle(e).position === 'static') e.style.position = 'relative'
}
