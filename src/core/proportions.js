// How much of each thing: the type steps in use, how much area each colour really holds, the spacing
// rhythm, corners, shadows, and the vertical lines that content lines up on.
import sharp from 'sharp'
import { inPage } from './scan.js'
import { position, scrollerOf, scrollToY, shootBox, wake, withoutFloating } from './scroll.js'
import { shootElement } from './page.js'
import { inkText, lab, look } from './seen.js'
import { round, clip } from './util.js'
import { units } from './facts.js'

/** Measurements for a selector, or the whole page when it is null. */
export async function proportions(page, sel, base, session) {
  const dom = await inPage(page, readDom, { sel, base }); if (!dom) return null
  // Text colours as they are seen; what the stylesheet says goes into `as`.
  const tinted = dom.text.filter(x => x.ex && x.n >= dom.chars * 0.02); await look(page, tinted.map(x => x.ex), { sel })
  const inks = new Map(); for (const { k, n, ex } of dom.text) { const ink = ex?.seen || k.split(' ')[0], as = ex?.seen && `${ex.ink}, ${ex.why}`, id = ink + (as || ''), o = inks.get(id); if (o) o.n += n; else inks.set(id, { k: ink, n, ...(as && { as }) }) } dom.text = [...inks.values()].sort((a, b) => b.n - a.n)
  // Colour share comes from pixels, because gradients, images and canvases have no single declaration.
  let shots = []
  if (sel) { const b = await shootElement(page, sel, { maxHeight: 6000 }); if (b) shots.push(b) } else {
    const scroll = session?.scroll || await scrollerOf(page), back = await position(page), H = session?.height || dom.box.h, vh = await page.evaluate(() => innerHeight), n = Math.min(12, Math.ceil(H / vh))
    await withoutFloating(page, null, async () => { for (let i = 0; i < n; i++) { await scrollToY(page, scroll, n > 1 ? (H - vh) * i / (n - 1) : 0, { dwell: 60 }); await wake(page); shots.push(await page.screenshot({ animations: 'allow', caret: 'hide' })) } }); await scrollToY(page, scroll, back, { dwell: 60 })
  }
  return { ...dom, colours: await colourShare(shots, dom), sampled: sel ? null : shots.length }
}

function readDom(L, { sel, base }) {
  const { tree, walk, parts, hex, rgba, over } = L, root = tree(sel ? document.querySelector(sel) : document.body)
  if (!root) return null
  const px = v => Math.round(parseFloat(v) * 10) / 10 || 0, R = root.box, add = (m, k, v = 1, x) => { const o = m.get(k) || { n: 0, ex: x }; o.n += v; m.set(k, o) }, list = m => [...m].map(([k, o]) => ({ k, n: o.n, ex: o.ex })).sort((a, b) => b.n - a.n)
  const type = new Map(), text = new Map(), fills = new Map(), lines = new Map(), radii = new Map(), shadows = new Map(), borders = new Map(), gaps = new Map(), pads = new Map(), left = new Map(), right = new Map(), centre = new Map(); let chars = 0; const covered = []
  const seen = new Set(), said = new Set()
  walk(root, n => {
    const c = n.cs
    if (n.e.getAttribute('aria-hidden') === 'true' && n.count > 20) { covered.push(n.box); return false } // illustrations made of elements
    if (n.media && n.area > 900) covered.push(n.box)
    // A copy laid over the same words is one text, seen once.
    const twin = n.own && n.own.length > 3 && `${n.own}|${Math.round(n.textBox.x / 4)}|${Math.round(n.textBox.y / 4)}`
    if (n.own && !(twin && said.has(twin))) {
      if (twin) said.add(twin)
      const size = px(c.fontSize), k = [size, c.fontWeight, c.fontFamily.split(',')[0].replace(/["']/g, '').trim(), c.letterSpacing === 'normal' ? 0 : Math.round(parseFloat(c.letterSpacing) / size * 1000) / 1000, c.lineHeight === 'normal' ? 'normal' : Math.round(parseFloat(c.lineHeight) / size * 100) / 100, c.textTransform === 'uppercase' ? 'caps' : ''].join('|')

      let cut = false; if (rgba(c.webkitTextFillColor)[3] < 0.05) for (let p = n.e, i = 0; p && i < 6; p = p.parentElement, i++) if (/text/.test(getComputedStyle(p).webkitBackgroundClip || '')) cut = true // letters filled with a gradient have no colour of their own
      if (cut || rgba(c.color)[3] > 0.04) { add(type, k, n.own.length, L.phraseText(n.e).slice(0, 60)); chars += n.own.length; const t = cut ? null : L.tint(n.e), ink = cut ? 'gradient' : hex(c.color) + (t ? ' ' + t.why : ''); add(text, ink, n.own.length, t); const o = text.get(ink); if (t && t.box.w > o.ex.box.w) o.ex = t }
    }
    // Where blocks start, end and centre. Only things a reader would line up by eye.
    const solid = n.bg || n.border || n.media, b = n.own ? n.textBox : solid && n.box.w < R.w * 0.96 && n.box.w > 24 ? n.box : null
    if (b && b.w > 8) { const k = v => Math.round(v), id = k(b.x) + ',' + k(b.y) + ',' + k(b.w); if (!seen.has(id)) { seen.add(id); if (c.textAlign === 'center' && n.own) add(centre, k(b.x + b.w / 2)); else { add(left, k(b.x)); if (solid) add(right, k(b.x + b.w)) } } }
    const solidFill = n.bg && n.bg[3] > 0.03 && n.box.w * n.box.h > 200; if (solidFill) add(fills, hex(n.bg), n.box.w * n.box.h)
    const r = [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomLeftRadius].map(px), painted = n.bg || n.bgImage || n.border || n.shadow || n.media
    if (painted && r.some(Boolean) && n.box.w > 12 && n.box.h > 12) add(radii, r[0] >= Math.min(n.box.w, n.box.h) / 2 - 1 ? 'pill' : r[0] || r[1] || r[2], 1, `${Math.round(n.box.w)}x${Math.round(n.box.h)}`)
    if (n.shadow) { const v = n.shadow.split(/,(?![^(]*\))/).map(x => { const m = x.match(/(rgba?|color|oklab|oklch|lab|lch)\([^)]*\)/)?.[0] || 'black', d = (x.replace(m, '').match(/-?[\d.]+(?=px)/g) || []).map(Number); return rgba(m)[3] < 0.005 || !d.some(Boolean) ? null : `${/inset/.test(x) ? 'inset ' : ''}${d.slice(0, d[3] ? 4 : 3).join(' ')} ${hex(m)}` }).filter(Boolean); if (v.length) add(shadows, v.join(' & ')) }
    if (n.border) { const i = n.border.findIndex(Boolean), s = ['Top', 'Right', 'Bottom', 'Left'][i]; add(borders, `${n.border[i]}px ${hex(c[`border${s}Color`])}${n.border.filter(Boolean).length < 4 ? ' on some sides' : ''}`) }
    // Distances between neighbours as they appear, whatever margin or gap produced them.
    const ks = parts(n).filter(k => k.ink && !/absolute|fixed/.test(k.cs.position)).sort((a, b) => a.full.y - b.full.y)
    for (let i = 1; i < ks.length; i++) { const d = Math.round(ks[i].ink.y - ks[i - 1].ink.y - ks[i - 1].ink.h); if (d >= 4 && d <= 400) add(gaps, d) }
    const g = parseFloat(c.columnGap); if (/grid|flex/.test(c.display) && g >= 4 && n.kids.length > 1) add(gaps, Math.round(g))
    if (painted && n.kids.length) for (const p of [c.paddingTop, c.paddingLeft].map(px)) if (p >= 4) add(pads, Math.round(p))
  })
  // Pictures often lie on top of each other, so count covered ground on a grid instead of adding areas up.
  const G = 60, cell = new Uint8Array(G * G); for (const b of covered) for (let y = Math.max(0, Math.round((b.y - R.y) / R.h * G)); y < Math.min(G, Math.round((b.y + b.h - R.y) / R.h * G)); y++) for (let x = Math.max(0, Math.round((b.x - R.x) / R.w * G)); x < Math.min(G, Math.round((b.x + b.w - R.x) / R.w * G)); x++) cell[y * G + x] = 1
  const media = cell.reduce((a, v) => a + v, 0) / cell.length
  return { base, box: { w: Math.round(R.w), h: Math.round(R.h), x: Math.round(R.x) }, chars, media, type: list(type), text: list(text), fills: list(fills), radii: list(radii), shadows: list(shadows), borders: list(borders), gaps: list(gaps), pads: list(pads), left: list(left), right: list(right), centre: list(centre) }
}

const VIVID = 0.1 // OKLab chroma. Slate, forest green and pastels stay below it, brand blues and warning reds well above.
const HUES = [[20, 'red'], [50, 'orange'], [80, 'amber'], [112, 'yellow'], [135, 'lime'], [165, 'green'], [200, 'teal'], [240, 'cyan'], [275, 'blue'], [300, 'violet'], [330, 'purple'], [355, 'pink'], [361, 'red']]
async function colourShare(shots, dom) {
  const flat = new Map(), hues = new Map(); let total = 0, vivid = 0
  for (const s of shots) {
    const { data, info } = await sharp(s).removeAlpha().raw().toBuffer({ resolveWithObject: true }), step = Math.max(1, Math.round(Math.sqrt(info.width * info.height / 400000)))
    for (let y = 0; y < info.height; y += step) for (let x = 0; x < info.width; x += step) { const i = (y * info.width + x) * 3, k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]; flat.set(k, (flat.get(k) || 0) + 1); total++ }
  }
  const labs = new Map()
  for (const [k, n] of flat) { const c = [k >> 16, (k >> 8) & 255, k & 255], o = lab(c), C = Math.hypot(o[1], o[2]); labs.set(k, o); if (C > VIVID) { vivid += n; const h = (Math.atan2(o[2], o[1]) * 180 / Math.PI + 360) % 360, name = HUES.find(([d]) => h < d)[1]; hues.set(name, (hues.get(name) || 0) + n) } }
  // Merge what the eye takes as one colour.
  const groups = []
  for (const [k, n] of [...flat].sort((a, b) => b[1] - a[1]).slice(0, 4000)) { const o = labs.get(k), g = groups.find(g => Math.hypot(g.o[0] - o[0], g.o[1] - o[1], g.o[2] - o[2]) < 0.025); if (g) g.n += n; else if (groups.length < 60) groups.push({ hex: '#' + k.toString(16).padStart(6, '0'), o, n }) }
  const share = n => n / total, vividOf = o => Math.hypot(o[1], o[2]) > VIVID
  return { areas: groups.sort((a, b) => b.n - a.n).filter(g => share(g.n) >= 0.004).slice(0, 7).map(g => ({ hex: g.hex, share: round(share(g.n), 4), vivid: vividOf(g.o) })), vivid: round(share(vivid), 4), hues: [...hues].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([h, n]) => ({ hue: h, share: round(share(n), 4) })) }
}

const pct = v => (v >= 0.1 ? `${Math.round(v * 100)}%` : v >= 0.001 ? `${round(v * 100, 1)}%` : '<0.1%')
export function proportionsText(f) {
  if (!f?.box) return '  Nothing visible to measure.'
  const b = f.base, u = b.unit, out = []
  // Type: one line per size, with the settings that carry most text at that size.
  const sizes = new Map(); for (const t of f.type) { const [size, w, face, ls, lh, caps] = t.k.split('|'), s = sizes.get(+size) || { n: 0, sets: [] }; s.n += t.n; s.sets.push({ w, face, ls: +ls, lh, caps, n: t.n, ex: t.ex }); sizes.set(+size, s) }
  // The sizes that carry the text, plus the largest, which carries the page.
  const steps = [...sizes].sort((a, z) => z[0] - a[0]), kept = steps.filter(([, s]) => s.n >= f.chars * 0.005 || s.n > 12).sort((a, z) => z[1].n - a[1].n).filter((x, i) => i < 8 || x[0] === steps[0][0]).sort((a, z) => z[0] - a[0])
  out.push(`type  ${steps.length} sizes, body ${b.body}px ${b.face}`)
  const rows = kept.map(([size, s]) => { const m = s.sets[0], ws = [...new Set(s.sets.filter(x => x.n >= s.n * 0.1).map(x => x.w))].slice(0, 3); return [`${round(size, 1)}px`, `${round(size / b.body, 2)}x`, `w${ws.join('/')}`, m.ls ? `${m.ls > 0 ? '+' : ''}${m.ls}em` : '0', `/${m.lh}`, `${pct(s.n / f.chars)} of text`, (m.caps ? 'caps, ' : '') + (m.face !== b.face ? m.face + ', ' : '') + `"${clip(m.ex, 28)}"`] })
  if (rows.length) out.push(aligned(rows)); if (steps.length > kept.length) out.push(`  … and ${steps.length - kept.length} rarely used`)
  const c = f.colours
  out.push('', `colour  share of area${f.sampled ? `, from ${f.sampled} screens spread over the page` : ''}`)
  const role = h => { const near = l => l.find(x => close(x.k, h)); return near(f.fills) ? (near(f.text) ? 'fill, also text' : 'fill') : near(f.text) ? 'text' : '' }
  out.push(aligned(c.areas.map((a, i) => [a.hex, pct(a.share), [i === 0 ? 'ground' : role(a.hex), a.vivid ? 'vivid' : ''].filter(Boolean).join(', ')])))
  out.push(`  vivid colour of any kind covers ${pct(c.vivid)}${c.vivid >= 0.001 && c.hues.length ? ` (${c.hues.map(h => `${h.hue} ${pct(h.share)}`).join(', ')})` : ''}; pictures, canvases and illustrations cover ${pct(f.media)}`)
  const t = f.text.filter(x => x.n >= f.chars * 0.02).slice(0, 5); if (t.length) out.push(`  text is ${t.map(x => `${inkText(x.k, x.as)} ${pct(x.n / f.chars)}`).join(', ')}`)
  const nums = (l, n = 7) => l.slice(0, n).map(x => `${units(+x.k, u)} x${x.n}`).join(', ')
  out.push('', `space  u = ${u}px`)
  if (f.gaps.length) { const mid = near(f.gaps); out.push(`  between things  ${mid.map(x => `${units(x.k, u)} x${x.n}`).join(', ')}`) }
  if (f.pads.length) out.push(`  inside boxes    ${nums(f.pads, 6)}`)
  out.push('', 'shape')
  out.push(`  corners   ${f.radii.length ? f.radii.slice(0, 6).map(x => `${x.k === 'pill' ? 'pill' : x.k + 'px'} x${x.n}`).join(', ') : 'all square'}`)
  out.push(`  borders   ${f.borders.length ? f.borders.slice(0, 4).map(x => `${x.k} x${x.n}`).join(', ') + (f.borders.length > 4 ? `, ${f.borders.length - 4} more` : '') : 'none'}`)
  out.push(`  shadows   ${f.shadows.length ? f.shadows.slice(0, 2).map(x => `${clip(x.k, 90)} x${x.n}`).join('\n            ') + (f.shadows.length > 2 ? `\n            ${f.shadows.length - 2} more` : '') : 'none'}`)
  const edge = l => { const m = near(l, 3); return m.filter(x => x.n >= 3).slice(0, 5).map(x => `${x.k - f.box.x} (x${x.n})`).join(', ') }
  const L = edge(f.left), R = edge(f.right), C = edge(f.centre)
  if (L || R || C) out.push('', `alignment  pixels from the left edge of ${f.box.w}`); if (L) out.push(`  left edges   ${L}`); if (R) out.push(`  right edges  ${R}`); if (C) out.push(`  centred on   ${C}${f.centre[0] && Math.abs(f.centre[0].k - f.box.x - f.box.w / 2) < 3 ? ', the middle' : ''}`)
  return out.join('\n')
}
const aligned = rows => { const w = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i]).length))); return rows.map(r => '  ' + r.map((c, i) => (i === r.length - 1 ? c : String(c).padEnd(w[i]))).join('  ').trimEnd()).join('\n') }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const close = (a, b) => { if (!/^#[0-9a-f]{6}($|\/)/.test(a)) return false; const p = lab(rgb(a)), q = lab(rgb(b)); return !a.includes('/') && Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.03 }
/** Counts of near-equal lengths pooled onto the commonest of them. */
function near(l, tol = 1.5) { const out = []; for (const x of l) { const o = out.find(o => Math.abs(o.k - x.k) <= tol); if (o) o.n += x.n; else out.push({ ...x }) } return out.sort((a, b) => b.n - a.n).slice(0, 8) }
