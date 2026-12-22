// Sticky parts are at rest on a page because something stands above the section: a header, or the sections before it. A draft starts
// with the section, so they would stick, and sit too low, before anyone has scrolled. The draft therefore keeps as much of that room as they need.
import { openAt } from './render.js'
import { nameOf } from './distil-facts.js'

/**
 * Returns {html, room, sticks}. room: px per width (null if none is needed). sticks: per width, the parts that stick at once all the same,
 * such as a bar held to the bottom of the window; no room above can help those.
 * above: per width, how far down its page the section starts. layer: turns a value per width into [{cond, text}].
 */
export async function makeRoom(browser, file, html, { widths, above, layer }) {
  const none = { html, room: null, sticks: {} }; if (!/position: sticky/.test(html)) return none
  const pages = (await Promise.all(widths.map(w => openAt(browser, file, w, { html })))).map(p => p.page)
  try {
    const ask = values => Promise.all(pages.map((p, i) => p.evaluate(v => { const b = document.body; if (v) b.style.marginTop = v; return { px: parseFloat(getComputedStyle(b).marginTop) || 0, parts: window.__mpLib.stuck(document.querySelector('[data-ref-root]')) } }, values?.[i])))
    const lack = l => l.map(p => Math.max(0, ...p.parts.map(x => x.need))), over = l => Object.fromEntries(l.map((p, i) => [widths[i], p.parts.map(({ r, dx, dy, by, from }) => ({ r, dx, dy, by, from }))]).filter(([, l]) => l.length))
    const first = await ask(), need = lack(first), base = first.map(p => p.px); if (!need.some(Boolean)) return { ...none, sticks: over(first) }
    let now, lines
    // The site's own value says more than a number, and holds between the widths too.
    const said = [...new Set(first.map((p, i) => { const x = p.parts.find(x => x.need === need[i]); return !need[i] ? null : x?.said && !base[i] && !/%|\d(em|ex|ch|lh|cq\w*)\b/.test(x.said.replace(/rem\b/g, '')) ? written(x.said, Math.round((parseFloat(x.by.match(/top: ([\d.-]+)/)?.[1]) - x.need) * 10) / 10) : '' }).filter(x => x !== null))]
    if (said.length === 1 && said[0]) { const got = await ask(widths.map(() => said[0])); if (!lack(got).some(Boolean) && got.every((p, i) => p.px <= Math.max(above[i], need[i]) + 1)) { now = got; lines = [{ cond: '', text: said[0] }] } }
    if (!now) {
      const px = need.map((n, i) => Math.ceil(base[i] + n)); now = await ask(px.map(v => `${v}px`))
      for (let k = 0; k < 3 && lack(now).some(Boolean); k++) { lack(now).forEach((n, i) => { px[i] += Math.ceil(n) }); now = await ask(px.map(v => `${v}px`)) }
      lines = layer(px.map(v => `${v}px`)).map(l => ({ ...l, text: l.text.replace(/^0px$/, '0') }))
    }
    const w = need.findIndex(Boolean), room = now.map(p => p.px), short = widths.map((_, i) => i).filter(i => need[i] && above[i] < need[i] - 1)
    const why = short.length ? `On the page there is less of it (${Math.round(above[short[0]])}px at ${widths[short[0]]} wide); the shots show the parts at rest all the same.` : `On the page the section starts ${Math.round(above[w])}px down${widths.length > 1 ? ` at ${widths[w]} wide` : ''}.`
    const css = `/* Room above, not part of the section: its sticky parts need it to be at rest until someone scrolls.\n   ${why} */\nbody {${lines.map(l => l.cond ? ` ${l.cond} { margin-top: ${l.text}; }` : ` margin-top: ${l.text};`).join('')} }`
    return { html: html.replace('\n/* baseline */', () => `\n${css}\n\n/* baseline */`), room: Object.fromEntries(widths.map((x, i) => [x, room[i]])), sticks: over(now) }
  } finally { await Promise.all(pages.map(p => p.close())) }
}

/** `top` as the site writes it, less what already lies between the edge and the part. */
const written = (top, less) => Math.abs(less) < 0.6 ? top : /^[\d.]+px$/.test(top) || !(Math.abs(less) < 1e4) ? '' : `calc(${top.replace(/^calc\(([^()]*)\)$/, '$1')} ${less < 0 ? '+' : '-'} ${Math.abs(less)}px)`

/** Whether a part that sticks at once does so in the draft too: about there, and as far, or held to the same place in the window. */
export const known = (sticks, width, p) => (sticks?.[width] || []).some(k => Math.abs(k.dx - p.dx) < 8 && (Math.abs(k.dy - p.dy) < 8 || !p.need && Math.abs(k.dy + k.from - p.dy - p.from) < 8) && [0, 1].every(i => k.r[i] < p.r[i] + p.r[i + 2] + 1 && p.r[i] < k.r[i] + k.r[i + 2] + 1))

const way = p => [[p.dy, 'too low', 'too high'], [p.dx, 'too far right', 'too far left']].filter(([d]) => Math.abs(d) >= 1).map(([d, a, b]) => `${Math.round(Math.abs(d))}px ${d > 0 ? a : b}`).join(' and ')
/** What to tell someone whose page moves these parts as soon as it is opened. Parts that behave alike are said once. item: how a part is named. */
export function sayStuck(parts, item) {
  const most = Math.ceil(Math.max(0, ...parts.map(p => p.need)))
  return parts.map(p => ({ key: `stuck|${Math.round(p.dx)}|${Math.round(p.dy)}|${p.by}`, looks: true, weight: 100 + Math.min(400, Math.abs(p.dx) + Math.abs(p.dy)), c: item(p), what: `sits ${way(p)} as soon as the page is opened: it is sticky (${p.by})${p.need ? ' with too little room above it' : ''}`,
    prop: p.need ? `room above the section: ${most}px more margin-top on body` : 'position, or the edge it sticks to' }))
}
export const stuckWords = parts => `${parts.length > 1 ? `${parts.length} sticky parts sit` : 'a sticky part sits'} up to ${Math.round(Math.max(...parts.map(p => Math.hypot(p.dx, p.dy))))}px away as soon as the page is opened`
/** Lines on what sticks at once in the draft as well, and is therefore named but not counted. widths: from review(). */
export function sticking(widths) {
  const by = new Map(); for (const w of widths) for (const p of w.sticks) { const k = `${nameOf(p.name)} (sticky, ${p.by}) sits ${way(p).replace(/too low/, 'lower').replace(/too high/, 'higher').replace(/too far (\w+)/, 'further $1')} than in the shot`; by.set(k, [...new Set([...(by.get(k) || []), w.width])]) }
  return [...by].map(([k, l]) => `opened at the top, ${k} at ${l.join(', ')}. The site's own values do that, so it is not counted`)
}
