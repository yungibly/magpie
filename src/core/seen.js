// The colour lettering really has on screen. A blend mode, fading, a filter or a layer on top can turn the
// authored colour into something else entirely, and an agent that copies the authored one gets it wrong.
import sharp from 'sharp'
import { position, scrollToY, scrollerOf, shootBox, withoutFloating } from './scroll.js'

const linear = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
// Most calls are 8-bit samples. A composited CSS colour can be fractional.
const channels = Float64Array.from({ length: 256 }, (_, i) => linear(i))
const lin = c => channels[c] ?? linear(c)
/** OKLab of [r, g, b]. */
export const lab = ([r, g, b]) => { const R = lin(r), G = lin(g), B = lin(b), l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s] }
const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), alpha = h => (h.includes('/') ? parseFloat(h.split('/')[1]) / 100 : 1)
/** [r, g, b] as #rrggbb. */
export const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')

/** The flat colour inside the letters of an enlarged picture of one line, and the ground around them: {ink, ground} or null. */
export async function lettering(buf) {
  const { data, info: { width: w, height: h } } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const at = (x, y) => { const i = (y * w + x) * 3; return [data[i], data[i + 1], data[i + 2]] }, near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) <= 9
  // A line of text has little but ground along its top and bottom, so each column brings its own ground, gradient or not.
  const inks = [], grounds = []
  for (let x = 2; x < w - 2; x += 1) {
    const top = lab(at(x, 1)), low = lab(at(x, h - 2)); grounds.push(at(x, 1))
    for (let y = 2; y < h - 2; y++) { const c = at(x, y); if (![at(x - 2, y), at(x + 2, y), at(x, y - 2), at(x, y + 2)].every(n => near(c, n))) continue; const o = lab(c); if (apart(o, top) > 0.05 && apart(o, low) > 0.05) inks.push([c, o]) }
  }
  if (inks.length < w * h * 0.004) return null
  const groups = []; for (const [c, o] of inks) { const g = groups.find(g => apart(g.o, o) < 0.03); if (g) g.l.push(c); else if (groups.length < 200) groups.push({ o, l: [c] }) }
  const common = l => { const m = new Map(); for (const c of l) m.set(hex(c), (m.get(hex(c)) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1])[0][0] }
  const g = groups.sort((a, b) => b.l.length - a.l.length)[0], mid = i => grounds.map(c => c[i]).sort((a, b) => a - b)[grounds.length >> 1]
  return { ink: common(g.l), ground: hex([0, 1, 2].map(mid)) }
}

/**
 * Looks at each tint (see L.tint in scan.js) enlarged and sets `seen` on those whose colour differs from the authored one.
 * The first `limit` different ones are looked at, so pass the important ones first. `sel` keeps a floating target in the picture.
 */
export async function look(page, tints, { sel = null, limit = 8 } = {}) {
  const kinds = new Map(); for (const t of tints) { const k = `${t.ink} ${t.why} ${t.on}`; if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(t) }
  const todo = [...kinds.values()].slice(0, limit).map(l => ({ l, t: l.reduce((a, b) => (b.box.w * b.box.h > a.box.w * a.box.h ? b : a)) })).sort((a, b) => a.t.box.y - b.t.box.y); if (!todo.length) return
  const scroll = await scrollerOf(page), back = await position(page)
  try {
    await withoutFloating(page, sel, async () => {
      for (const { l, t } of todo) {
        const scale = Math.max(3, Math.min(8, Math.ceil(110 / t.box.h))), shot = await shootBox(page, scroll, { ...t.box, w: Math.min(t.box.w, 1200 / scale), h: Math.min(t.box.h, 200) }, { scale }), f = shot && await lettering(shot); if (!f) continue
        const a = alpha(t.ink), meant = rgb(t.ink).map((v, i) => v * a + rgb(f.ground)[i] * (1 - a))
        if (apart(lab(rgb(f.ink)), lab(meant)) > 0.035) for (const x of l) x.seen = f.ink
      }
    })
  } finally { await scrollToY(page, scroll, back, { dwell: 60 }) }
}

/** "#41658c on screen (#81b81a, hard-light)", or the plain colour when nothing comes between. */
export const inkText = (ink, as) => (as ? `${ink} on screen (${as})` : ink)

/** Gives the page's main text colour as it is seen. The authored one stays in `inkAs`. */
export async function seenBase(page, base) {
  if (!base?.tint) return base
  const { tint, ...b } = base; await look(page, [tint]); return tint.seen ? { ...b, ink: tint.seen, inkAs: `${tint.ink}, ${tint.why}` } : b
}
