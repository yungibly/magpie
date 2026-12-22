// What a draft does not hold, and what gives it away. A perfect score against an incomplete photo is worse than a low one,
// so everything the page was seen or known to have beyond the photo is listed: late pictures, further states, moving parts,
// layers that were invisible at that moment, empty places held open, and widths at which the section is another design.
import sharp from 'sharp'
import { PROPS } from './distil-page.js'
import { parseClass, GENERIC, STATE } from './distil-names.js'
import { clip } from './util.js'

const AT = p => PROPS.indexOf(p), area = r => Math.max(0, r[2]) * Math.max(0, r[3])
const list = (l, n = 6) => l.length > n ? `${l.slice(0, n).join(', ')} and ${l.length - n} more` : l.join(', ')
/** The most telling word of an element's classes: a modifier ("pre-dawn") says more than the part it modifies ("gradient"). */
const word = cls => { const t = String(cls || '').split(/\s+/).map(parseClass).filter(Boolean); return t.map(x => x.mod).find(m => m && !STATE.test(m)) || t.map(x => x.name).find(n => n && !GENERIC.has(n)) || '' }
const PIC = /^(IMG|VIDEO|CANVAS|svg)$/

/** [{what, why, absent?}] for ref.omitted. `absent`: something a visitor sees and the photo lacks, so the score must not sound complete. */
export async function gaps(m) {
  const out = [], put = (what, why, absent) => { if (!out.some(o => o.what === what)) out.push({ what, why, ...(absent && { absent: true }) }) }, W = m.widths, at = l => l.length === W.length ? '' : ` at ${l.join(', ')}px`
  const sticks = new Set(m.snaps.flatMap(s => s.nodes.filter(n => n.id !== s.root && !s.up.includes(n.id) && s.pool[n.cs[AT('position')]] === 'sticky').map(n => n.id)))
  if (sticks.size) put(`scrolling: ${sticks.size} sticky part${sticks.size > 1 ? 's' : ''}`, `drawn where ${sticks.size > 1 ? 'they are' : 'it is'} laid out; on the page ${sticks.size > 1 ? 'they stay' : 'it stays'} in view while the rest goes by, and the draft keeps that`)
  // A place inside a panel is not in the markup: opened, the draft shows such a panel from its start.
  const gone = new Map(); for (const s of m.snaps) for (const n of s.nodes) if (n.at && n.id !== s.root && !s.up.includes(n.id) && area(n.rect) > 400) (gone.get(n.id) ?? gone.set(n.id, []).get(n.id)).push({ w: s.width, n })
  for (const l of gone.values()) { const { n } = l[0], far = Math.abs(n.at[1]) >= Math.abs(n.at[0]) ? `${n.at[1]}px down` : `${Math.abs(n.at[0])}px along`, name = word(n.attrs?.class)
    put(`the scroll position of a panel${name ? ` (${name})` : ''}, ${Math.round(n.rect[2])}x${Math.round(n.rect[3])}${at(l.map(x => x.w))}`, `on the page it stood ${far}, so the shots show that part; the draft starts at the beginning`) }
  // Seen by the step that waits for a section to arrive
  const per = m.snaps.map(s => (s.moving || []).length), most = Math.max(0, ...per), holes = [], turns = [], late = new Map()
  for (const s of m.snaps) { const a = s.arrived; if (!a) continue
    for (const e of a.empty || []) if (e.sure) holes.push({ w: s.width, e })
    for (const v of a.moves || []) if (v.what === 'states') turns.push(v)
    for (const l of a.late || []) if (l.after >= 700 && l.what !== 'part') { const e = late.get(l.what) ?? late.set(l.what, { ws: new Set(), after: 0, size: `${l.w}x${l.h}` }).get(l.what); e.ws.add(s.width); e.after = Math.max(e.after, l.after) }
    if (a.timedOut) put(`whatever was still loading${at([s.width])}`, 'the wait ended before the section was complete', true) }
  for (const [what, l] of late) put(`late ${what} (${l.size})`, `it only appears after ${Math.round(l.after / 100) / 10}s in view${at([...l.ws])}; the shots waited for it`)
  if (holes.length) { const e = holes[0].e; put(`a picture, probably: ${e.w}x${e.h} with nothing in it${at([...new Set(holes.map(h => h.w))])}`, `${e.why}; open the page again and retake it (it may not have loaded), or see whether it waits for a visitor's action`, true) }
  // Where parts move, the turns are theirs.
  if (turns.length && !most) { const t = turns.reduce((a, b) => b.states > a.states ? b : a); put(`${t.whole ? '' : 'at least '}${t.states - 1} more state${t.states > 2 ? 's' : ''}`, `the section changes by itself every ${Math.round(t.every / 100) / 10}s; the shots show the first state at every width`, true) }

  // Layers that are there and invisible
  const seen = new Set(), hidden = new Map(), controls = new Set()
  for (const s of m.snaps) { const P = (n, p) => s.pool[n.cs[AT(p)]], by = new Map(s.nodes.map(n => [n.id, n])), up = new Set(s.up), whole = s.size[0] * s.size[1], words = i => { const n = by.get(i); return (n?.kids || []).map(k => typeof k === 'object' ? k.text || '' : words(k)).join(' ').replace(/\s+/g, ' ').trim() }
    const go = (id, dim) => { const n = by.get(id); if (!n || P(n, 'display') === 'none') return; const o = dim * parseFloat(P(n, 'opacity')), kids = (n.kids || []).filter(k => typeof k !== 'object')
      if (o < 0.02 && !up.has(id)) { const deep = [id]; for (const i of deep) for (const k of by.get(i)?.kids || []) if (typeof k !== 'object') deep.push(k)
        const show = deep.map(i => by.get(i)).filter(Boolean).find(x => area(x.rect) > whole * 0.06 && (PIC.test(x.tag) || P(x, 'background-image') !== 'none' || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(P(x, 'background-color')))), text = show ? '' : words(id)
        if (show || text.length > 12) hidden.set(id, { name: word(n.attrs?.class) || word(show?.attrs?.class), kind: !show ? 'text' : PIC.test(show.tag) ? show.tag.toLowerCase() : /gradient/.test(P(show, 'background-image')) ? 'gradient' : 'layer', text, rect: (show || n).rect }); return }
      if (!up.has(id)) { seen.add(id); if (n.tag === 'BUTTON' && area(n.rect)) { const t = n.attrs?.['aria-label'] || words(id); if (t) controls.add((n.attrs?.['aria-label'] ? '0' : '1') + clip(t, 30)) } } for (const k of kids) go(k, o) }
    go(s.root, 1) }
  // The still behind a canvas or a film is a stand-in for it, not something a visitor misses.
  const films = m.snaps.flatMap(s => s.nodes.filter(n => /^(CANVAS|VIDEO)$/.test(n.tag) && m.frozen[s.width]?.[n.id]).map(n => n.rect)), alike = r => films.some(f => Math.max(0, Math.min(f[0] + f[2], r[0] + r[2]) - Math.max(f[0], r[0])) * Math.max(0, Math.min(f[1] + f[3], r[1] + r[3]) - Math.max(f[1], r[1])) > area(r) * 0.6)
  const never = [...hidden].filter(([id, h]) => !seen.has(id) && !(h.kind === 'img' && alike(h.rect))).map(([, h]) => h)
  for (const kind of new Set(never.map(h => h.kind))) { const l = never.filter(h => h.kind === kind), names = [...new Set(l.map(h => h.name).filter(Boolean))]
    put(kind === 'text' ? `${l.length} hidden text${l.length > 1 ? 's' : ''} (${list(l.map(h => `"${clip(h.text, 28)}"`), 3)})` : `${l.length} hidden ${kind}${l.length > 1 ? 's' : ''}${names.length ? ` (${list(names)})` : ''}`, `at opacity 0 when the shots were taken: shown later, or behind a control${controls.size ? ` (the section has ${list([...controls].sort((a, b) => a[0] - b[0]).map(c => `"${c.slice(1)}"`), 2)})` : ''}`, true) }

  // Places for a canvas or a video that held nothing
  for (const s of m.snaps) for (const n of s.nodes) if (/^(CANVAS|VIDEO)$/.test(n.tag) && !s.up.includes(n.id) && area(n.rect) > s.size[0] * s.size[1] * 0.04 && !m.frozen[s.width]?.[n.id] && seen.has(n.id)) put(`${n.tag.toLowerCase()} ${Math.round(n.rect[2])}x${Math.round(n.rect[3])}${at([s.width])}`, 'nothing was drawn in it when the shot was taken', true)

  // Moving parts, once for all widths
  const parts = m.snaps.flatMap(s => s.moving || [])
  if (most) { const names = [...new Set(parts.map(p => word(p.name)).filter(Boolean))], props = [...new Set(parts.flatMap(p => p.props))]
    put(`${most} moving part${most > 1 ? 's' : ''}${names.length ? ` (${list(names, 4)})` : ''}`, `${most > 1 ? 'they go on by themselves' : 'it goes on by itself'} (${list(props, 5)}); every width shows the same moment, and check scores ${most > 1 ? 'them' : 'it'} apart. See magpie motion`) }

  // Another design, not a smaller one
  const look = await Promise.all(m.snaps.map(s => tone(m.shots[s.width]))), said = m.snaps.map(s => new Set(s.nodes.flatMap(n => n.rect[2] ? (n.kids || []).filter(k => k.r?.[2] > 0.5).map(k => k.text.trim()) : []).filter(t => t.length > 2))), pics = m.snaps.map(s => new Set(s.nodes.filter(n => PIC.test(n.tag) && area(n.rect) > s.size[0] * s.size[1] * 0.08 && !s.up.includes(n.id)).map(n => n.id)))
  for (let i = 1; i < W.length; i++) { const say = [], a = look[i - 1], b = look[i], dark = b.l < a.l
    if (Math.abs(a.l - b.l) > 90) say.push(`${dark ? 'dark' : 'light'} (${b.hex}) instead of ${dark ? 'light' : 'dark'} (${a.hex})`)
    const both = [...said[i]].filter(t => said[i - 1].has(t)).length, top = Math.max(said[i].size, said[i - 1].size); if (top > 3 && both < top * 0.55) say.push(`other words (${both} of ${top} in common)`)
    const fresh = [...pics[i]].filter(p => !pics[i - 1].has(p)).length, gone = [...pics[i - 1]].some(p => !pics[i].has(p)); if (say.length && fresh) say.push(fresh > 1 ? `${fresh} other pictures` : 'another picture'); else if (say.length && gone) say.push('without the large picture')
    if (say.length) put(`another design below ${edge(m, W[i], W[i - 1])}px`, `not a smaller version of the wide one: ${say.join(', ')}. The draft holds both; study them apart`) }
  return out
}

/** The breakpoint between two widths that most of the section's own rules use. */
function edge(m, lo, hi) {
  const n = new Map(), rules = new Set(m.snaps.flatMap(s => { const up = new Set(s.up); return [...s.hits].filter(([id]) => !up.has(id)).flatMap(([, l]) => l.map(h => h.rule)) }))
  for (const i of rules) for (const q of m.css.rules[i].media) for (const [, kind, v, unit] of String(q).matchAll(/(min|max)-width:\s*([\d.]+)(px|r?em)/g)) { const px = v * (unit === 'px' ? 1 : 16), b = kind === 'max' ? Math.ceil(px + 0.02) : px; if (b > lo && b <= hi) n.set(b, (n.get(b) || 0) + m.css.rules[i].decls.length) }
  return Math.round([...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? hi)
}

/** Mean lightness and commonest colour of a shot. */
async function tone(shot) {
  const d = await sharp(shot).removeAlpha().resize(48, 48, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer(), n = new Map(); let l = 0
  for (let i = 0; i < d.length; i += 3) { l += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; const k = [d[i], d[i + 1], d[i + 2]].map(v => v >> 3).join(), e = n.get(k); e ? e[0]++ : n.set(k, [1, i]) }
  const i = [...n.values()].sort((a, b) => b[0] - a[0])[0][1]; return { l: l / (d.length / 3), hex: '#' + [0, 1, 2].map(k => d[i + k].toString(16).padStart(2, '0')).join('') }
}

/** Score wording that claims no more than was compared, and the line that says what the photo itself lacks. */
export const honest = (words, omitted = []) => omitted.some(o => o.absent) ? words.replace(/^the same to the eye/, 'matches what was photographed') : words
export const lacking = (omitted = []) => { const l = omitted.filter(o => o.absent); return l.length ? `not in the photos, so not in these scores: ${list(l.map(o => o.what.replace(/, probably:.*/, '')), 4)}` : null }
