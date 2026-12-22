// Some sites lay a part out at one size and let something around it draw it larger, smaller or turned, often by script and by the size of
// the window. A draft holds only the part, so it has to do that itself.

const n = (v, d = 5) => String(+v.toFixed(d)), even = (a, b) => Math.abs(a - b) < 5e-6 * Math.max(1, Math.abs(a))
/** k as a share of a length of the window: the whole number of px it stands for at full size, if there is one. Styles give six digits, so by chance that is one in hundreds. */
const whole = (length, k) => { const v = length / k, r = Math.round(v); return r > 99 && Math.abs(v - r) < Math.max(1e-3, 4e-6 * r / Math.min(1, k)) ? r : null }
const round = k => even(k * 20, Math.round(k * 20)) // 0.5, 0.75, 1: somebody's choice, not the outcome of a division

/**
 * One rule for a scale that differs from width to width, if the size of the window explains it at every one of them: { text, says }; otherwise null.
 * k, w, h: the scale and the window's width and height, one of each per width.
 */
export function follow(k, w, h) {
  const by = new Map(); w.forEach((v, i) => { const r = whole(v, k[i]); if (r) by.set(r, (by.get(r) || 0) + 1) })
  const [wide, times] = [...by].sort((a, b) => b[1] - a[1])[0] || []; if (!(times > 1)) return null
  const across = `tan(atan2(100vw, ${wide}px))`, rest = k.map((_, i) => i).filter(i => whole(w[i], k[i]) !== wide); if (!rest.length) return { text: across, says: `the width of the window / ${wide}` }
  const less = rest.every(i => k[i] < w[i] / wide), more = rest.every(i => k[i] > w[i] / wide), pick = less ? 'min' : 'max', word = less ? 'smaller' : 'larger'; if (!less && !more) return null
  const high = new Set(rest.map(i => round(k[i]) ? null : whole(h[i], k[i]))), tall = [...high][0]
  if (high.size === 1 && tall && w.every((_, i) => rest.includes(i) || (less ? k[i] <= h[i] / tall + 1e-5 : k[i] >= h[i] / tall - 1e-5))) return { text: `${pick}(${across}, tan(atan2(100vh, ${tall}px)))`, says: `the width of the window / ${wide} or its height / ${tall}, whichever is ${word}` }
  if (rest.every(i => even(k[i], k[rest[0]]))) return { text: `${pick}(${across}, ${n(k[rest[0]])})`, says: `the width of the window / ${wide}, but ${less ? 'at most' : 'at least'} ${n(k[rest[0]])}` }
  return null
}

/** What the section needs as its own transform to be drawn as on the page: { texts: per width, says }, or null if nothing around it stretches or turns it. */
export function turned(snaps) {
  if (!snaps.some(s => s.turn)) return null
  const all = snaps.map(s => s.turn || [1, 0, 0, 1]), plain = all.every(([a, b, c, d]) => even(a, d) && Math.abs(b) < 1e-5 && Math.abs(c) < 1e-5 && a > 0)
  const one = ([a, b, c, d]) => even(a, 1) && even(d, 1) && !+n(b) && !+n(c) ? 'none' : Math.abs(b) < 1e-5 && Math.abs(c) < 1e-5 ? `scale(${n(a)}${even(a, d) ? '' : `, ${n(d)}`})`
    : even(a, d) && even(b, -c) && even(Math.hypot(a, b), 1) ? `rotate(${n(Math.atan2(b, a) * 180 / Math.PI, 2)}deg)` : `matrix(${[a, b, c, d].map(v => n(v)).join(', ')}, 0, 0)`
  const rule = plain && new Set(all.map(t => n(t[0]))).size > 1 ? follow(all.map(t => t[0]), snaps.map(s => s.width), snaps.map(s => s.vh)) : null
  return { texts: all.map(t => rule ? `scale(${rule.text})` : one(t)), computed: all.map(t => `matrix(${t.map(v => n(v, 6)).join(', ')}, 0, 0)`), plain, says: rule?.says || '' }
}
/** The size of the section as it is laid out, before anything around it stretches it. */
export const laidOut = s => s.laid || s.size
