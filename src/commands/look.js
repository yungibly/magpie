import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { freeze, shootElement } from '../core/page.js'
import { resolve, sel } from '../core/handles.js'
import { selectorText, selectors } from '../core/selector.js'
import { baseFor, visit } from '../core/visit.js'
import { outline, outlineText, layoutFacts, units } from '../core/facts.js'
import { arrive } from '../core/arrive.js'
import { composition } from '../core/palette.js'
import { proportions, proportionsText } from '../core/proportions.js'
import { marked } from '../core/marks.js'
import { inPage } from '../core/scan.js'
import { atRest } from '../core/scroll.js'
import { edgeColour, pixels, size } from '../core/image.js'
import { inkText } from '../core/seen.js'
import { UserError, clip } from '../core/util.js'
import { report } from './open.js'

export default {
  name: 'look', group: 'explore', summary: 'See a section or element with its parts marked, next to what each part is',
  usage: `magpie look                        the page overview again
magpie look <handle|selector>      marked picture + outline: role, text, the facts that matter
magpie look <handle> --depth 1     only the outermost parts (2, 3 … to open more)
magpie look <handle> --width 390   the same at another viewport width
magpie look [handle] --facts       proportions in use: type scale, colour share, spacing, radii, alignment

The handle in the picture, the line in the outline and "magpie why <handle>" are the same element.
In the outline "+24" is the space above an item, ">16" the space beside it, "8u" eight base units.
The selector is for use outside magpie; "magpie why <handle>" gives one for each part.
"sticky top 116" pins there while the page scrolls on, "invisible at rest" has opacity 0 as the page stands.
"#41658c on screen (#81b81a, hard-light)" is the colour you see, then the one in the CSS and what changed it.`,
  flags: { bool: ['facts'], alias: { d: 'depth', w: 'width', f: 'facts' } },
  async run(ctx) {
    const { args, flags, store } = ctx, width = flags.width && +flags.width, depth = flags.depth ? +flags.depth : 0
    if (flags.width && !(width >= 240 && width <= 3000)) throw new UserError('--width takes a number of pixels from 240 to 3000.')
    if (flags.depth && !(depth >= 1 && depth <= 12)) throw new UserError('--depth takes a number from 1 to 12.')
    if (!args[0] && !flags.facts) { if (width) throw new UserError('To see the whole page at another width, open it again: magpie open <url> --width ' + width); const s = store.session(flags.session); return report(ctx, s, '') }
    const v = await visit(ctx, { width })
    try { await freeze(v.page); return await look(ctx, v, depth) } finally { await v.leave() }
  },
}
async function look(ctx, { session, page, width: W, changed }, depth) {
  const { args, flags, store } = ctx
  const base = await baseFor(page, session, changed)
  if (flags.facts) {
    const h = args[0] ? await resolve(page, args[0]) : null; if (h) await arrive(page, h, { session, store })
    const f = await proportions(page, h && sel(h), base, session), name = h ? `${h} ${labelOf(session, h)}` : `${session.name}, whole page`
    return ctx.print(`${name}  at ${W} wide\n${proportionsText(f)}`, { handle: h, width: W, ...f })
  }
  const handle = await resolve(page, args[0]), s = sel(handle), also = (session.sections.find(x => x.handle === handle)?.also || []).map(sel)
  const come = await arrive(page, handle, { session, store })
  const box = await atRest(page, () => inPage(page, (L, s) => L.box(document.querySelector(s).getBoundingClientRect()), s))
  if (box.w < 2 || box.h < 2) throw new UserError(`${handle} has no visible size at ${W} wide. It may be collapsed, closed or hidden at this width.`)
  const pad = /^s/.test(handle) ? 0 : 24, shot = await shootElement(page, s, { pad, maxHeight: 6000, also })
  if (!shot) throw new UserError(box.x >= W || box.x + box.w <= 0 ? `${handle} lies beside the window, at x ${Math.round(box.x)}. look does not follow a page that moves sideways, so there is no close picture of it.${session.axis === 'x' && /^s/.test(handle) ? ' The overview has it: magpie look' : ''}` : `${handle} could not be photographed. Try the section around it.`)
  const [o, image] = await Promise.all([outline(page, s, { base, depth, also }), pixels(shot)])
  // When both edges are clear, what is on screen wins over the DOM.
  if (!pad && !o.fill && o.content.x - o.box.x > 8 && o.box.x + o.box.w - o.content.x - o.content.w > 8)
    o.bg = await edgeColour(image) || o.bg
  const flat = [], walk = l => { for (const i of l) { if (i.unseen) continue; flat.push(i, ...(i.like || []).map(k => ({ ...k, role: i.role }))); walk(i.kids) } }; walk(o.items) // nothing invisible is marked, or given the colours of what is seen in its place
  const at = { x: Math.max(0, o.box.x - pad), y: Math.max(0, o.box.y - pad) }
  // A picture or mock-up says little by its size: name its colours, and where in its box they sit.
  const pictures = flat.filter(i => /media|mock/.test(i.role) && i.box.w >= 110 && i.box.h >= 80 && i.box.w * i.box.h > 16000)
    .sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h).slice(0, 10)
  const [m, names] = await Promise.all([
    marked(image, flat.filter(i => i.role !== 'backdrop'), at),
    selectors(page, [handle], { store, session }),
    Promise.all(pictures.map(async i => {
      i.made = await composition(image, { ...i.box, x: i.box.x - at.x, y: i.box.y - at.y })
    }))
  ])
  const dir = store.dir('sessions', session.name, 'shots'), stem = handle + (W === session.viewport.width ? '' : `-${W}`), files = { marked: path.join(dir, `${stem}-marked.png`), plain: path.join(dir, `${stem}.png`) }
  writeFileSync(files.marked, m.buf); writeFileSync(files.plain, shot)
  const name = names[handle]
  const z = await size(m.buf), text = [head(o, session, W, selectorText(name, { parts: also.length && also.length + 1 })), outlineText(o)]
  if (o.items.every(i => i.media?.kind === 'canvas')) text.push(await emptyReason(page, s))
  text.push('', `marked  ${files.marked}  (${z.width}x${z.height}${m.scale < 0.99 ? `, at ${Math.round(m.scale * 100) / 100} scale` : ''})`, `plain   ${files.plain}`)
  if (box.h > 6000) text.push(`Only the first 6000px of ${Math.round(box.h)} were photographed.`)
  const lost = missing(o); if (lost) text.splice(1, 0, lost, '')
  if (come?.text.length) text.splice(1, 0, ...come.text.map(t => `  ! ${t}`), '')
  const more = o.items.some(function deep(i) { return i.inside || i.kids.some(deep) }); if (more || flat.some(i => i.media?.kind === 'svg' && i.made)) text.push(`${more ? '[+n inside] can' : 'A drawing can'} be opened with: magpie look <that handle>`)
  ctx.print(text.join('\n'), { ...o, width: W, selector: name, files, scale: m.scale, arrival: come })
}
/** A picture without the headline must not pass for the whole section. */
function missing(o) {
  const seen = [], not = [], sort = (l, off) => { for (const i of l) { const hid = off || !!i.unseen; if (i.type) (hid ? not : seen).push(i); sort(i.kids, hid) } }; sort(o.items, false)
  const size = l => Math.max(0, ...l.map(i => i.type.size)), top = not.find(i => i.type.size === size(not)); return top && top.type.size >= o.base.body * 1.4 && top.type.size > size(seen) * 1.1 ? `  ! its largest text is missing from this picture: "${clip(top.text, 60)}" (${top.handle}) is on the page but has opacity 0 here. It may show after a scroll, a click or a wait` : ''
}
const labelOf = (s, h) => s.sections.find(x => x.handle === h)?.label || ''

function head(o, session, W, named) {
  const b = o.base, u = b.unit, { box, content: c } = o, l = labelOf(session, o.handle), inset = c.x - box.x, right = box.x + box.w - c.x - c.w
  const parts = [`${box.w}x${box.h}`, `on ${o.bg}${o.fill ? ` with ${o.fill}` : ''}`]
  if (c.w < box.w - 4) parts.push(Math.abs(inset - right) < 8 ? `content ${c.w} wide, ${units(inset, u)} each side` : `content ${c.w} wide, ${units(inset, u)} left, ${units(right, u)} right`)
  if (o.items.length) parts.push(`${units(Math.max(0, c.y - box.y), u)} above, ${units(Math.max(0, box.y + box.h - c.y - c.h), u)} below`)
  if (o.unseen) parts.unshift('invisible at rest (opacity 0)'); if (o.sticky) parts.splice(1, 0, o.stuck ? `sticky ${o.sticky}` : `inside a part that is sticky ${o.sticky}`)
  if (o.layout && o.layout.widths.filter(w => w > box.w * 0.12).length > 1) parts.push(layoutFacts(o.layout, u))
  return `${o.handle} ${clip(l, 60)}${l ? '  ' : ''}${parts.join(', ')}\nat ${W} wide. Body ${b.body}px ${b.face}, ink ${inkText(b.ink, b.inkAs)}, u = ${b.unit}px. Type reads size/leading weight tracking; colour and face are given only where they differ.\n${named}\n`
}
const emptyReason = (page, s) => page.evaluate(s => { const e = document.querySelector(s), c = e.matches('canvas') || [e, ...e.querySelectorAll('*')].some(k => k.matches('canvas') || window.__mp?.shadow?.(k)?.querySelector('canvas')), f = e.matches('iframe') ? e : e.querySelector('iframe'); return c ? '  Drawn on a canvas: nothing inside has CSS. Use the picture.' : f ? `  An embedded page (${new URL(f.src || 'about:blank', location.href).host}): its inside cannot be read from here.` : '  Nothing inside worth marking. Try "magpie why" on it, or look at its parent.' }, s)
