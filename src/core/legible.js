// Can the words be read? Judged on what is painted, not on what the CSS says: the page is photographed with its text and again
// with the text made transparent, so blends, gradients, artwork and covering layers all count.
import sharp from 'sharp'
import { steady } from './util.js'

const HIDE = `*,*::before,*::after{-webkit-text-fill-color:transparent!important;-webkit-text-stroke-color:transparent!important;text-shadow:none!important;text-decoration-color:transparent!important;transition:none!important}[data-mp-clip-text]{background-image:none!important}svg text,svg tspan{fill:transparent!important;stroke:transparent!important}`
const lum = c => { const f = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const far = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]))

/**
 * Reads every word on the page as it stands (viewport tall enough to hold it, device scale 2 for true ink colours).
 * Returns one entry per run of text: {text, need, best, worst, at, lost, by}
 *   need 3 for large text, 4.5 otherwise    best, worst  contrast of its clearest and faintest spot    at  the faintest word
 *   lost  words that are not painted at all, joined    by  what covers them, when something does
 */
export async function legible(page) {
  const runs = await page.evaluate(WORDS); if (!runs.length) return []
  const cdp = await page.context().newCDPSession(page), { width, height } = page.viewportSize()
  const shoot = async () => { const { data } = await steady(() => cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })); return sharp(Buffer.from(data, 'base64')).removeAlpha().raw().toBuffer({ resolveWithObject: true }) }
  const seen = await shoot(); await page.evaluate(css => { const s = document.createElement('style'); s.dataset.mpHide = ''; s.textContent = css; document.documentElement.append(s) }, HIDE)
  const bare = await shoot(); await page.evaluate(() => { document.querySelector('style[data-mp-hide]').remove(); for (const e of document.querySelectorAll('[data-mp-clip-text]')) e.removeAttribute('data-mp-clip-text') }); await cdp.detach().catch(() => {})
  const W = seen.info.width, H = seen.info.height, k = W / width, at = (img, i) => [img.data[i], img.data[i + 1], img.data[i + 2]]
  return runs.map(run => {
    const spots = [], lost = []; let by = null
    for (const w of run.words) {
      const n = Math.max(1, Math.round(w.w / (run.size * 0.9))), step = w.w / n; let blank = 0
      for (let c = 0; c < n; c++) {
        const x0 = Math.max(0, Math.round((w.x + step * c) * k)), x1 = Math.min(W, Math.round((w.x + step * (c + 1)) * k)), y0 = Math.max(0, Math.round(w.y * k)), y1 = Math.min(H, Math.round((w.y + w.h) * k)); if (x1 - x0 < 3 || y1 - y0 < 3) continue
        const px = []; let peak = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 3, d = far(at(seen, i), at(bare, i)); if (d > 5) { px.push([d, i]); if (d > peak) peak = d } }
        if (peak < 9) { blank++; continue }
        const full = px.filter(p => p[0] >= 0.85 * peak), mean = img => [0, 1, 2].map(j => full.reduce((s, p) => s + img.data[p[1] + j], 0) / full.length), ground = mean(bare); let ink = mean(seen)
        // Thin strokes never reach their full colour on a pixel grid. If the ink lies on the way from the ground to the declared colour, use that one.
        const goal = ground.map((g, j) => g + (run.color[j] - g) * run.color[3]), v = goal.map((g, j) => g - ground[j]), l = v.reduce((s, x) => s + x * x, 0), t = l ? v.reduce((s, x, j) => s + x * (ink[j] - ground[j]), 0) / l : 0
        if (t > 0.6 && t < 1.05 && far(ink, ground.map((g, j) => g + v[j] * t)) < 8) ink = goal
        spots.push({ ratio: contrast(ink, ground), word: w.t })
      }
      if (blank / n > 0.15) { lost.push(w.t); by ||= w.by }
    }
    spots.sort((a, b) => a.ratio - b.ratio)
    return { text: run.text, need: run.size >= 24 || (run.size >= 18.6 && run.weight >= 700) ? 3 : 4.5, best: spots.at(-1)?.ratio ?? 1, worst: lost.length ? 1 : spots[0]?.ratio ?? 1, at: lost[0] || spots[0]?.word || '', lost: lost.join(' '), by }
  })
}

const WORDS = () => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), rgba = c => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255] }
  const name = e => e.closest('svg,img,canvas,video,picture') || e.querySelector('svg,img,canvas,video') ? 'the picture' : `<${e.localName}${e.classList[0] ? ' class="' + e.classList[0] + '"' : ''}>`
  const free = document.createElement('style'); free.textContent = '*{pointer-events:auto!important}'; document.documentElement.append(free)
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let count = 0
  while (w.nextNode() && count < 700) {
    const n = w.currentNode, e = n.parentElement; if (!n.data.trim() || /^(script|style|title|option)$/.test(e.localName) || e.closest('[aria-hidden=true]') || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const s = getComputedStyle(e), c = rgba(s.webkitTextFillColor), run = { text: n.data.replace(/\s+/g, ' ').trim(), size: parseFloat(s.fontSize), weight: +s.fontWeight, words: [] }
    const frames = []; for (let p = e; p && p !== document.body; p = p.parentElement) { const q = getComputedStyle(p); if (/\btext\b/.test(q.webkitBackgroundClip)) p.dataset.mpClipText = ''; c[3] *= +q.opacity; if (q.overflowX !== 'visible' || q.overflowY !== 'visible' || q.clipPath !== 'none') frames.push(p.getBoundingClientRect()) }
    run.color = c
    for (const m of n.data.matchAll(/\S+/g)) {
      if (!/[\p{L}\p{N}]/u.test(m[0])) continue
      const g = document.createRange(); g.setStart(n, m.index); g.setEnd(n, m.index + m[0].length); const r = [...g.getClientRects()].sort((a, b) => b.width - a.width)[0]
      // Words outside a scroller or a frame are cut on purpose or reported as cut; here only what should be on show counts.
      if (!r || r.width < 2 || r.height < 2 || r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1 || frames.some(f => r.right > f.right + 1 || r.left < f.left - 1 || r.bottom > f.bottom + r.height * 0.3 || r.top < f.top - r.height * 0.3)) continue
      const over = [0.04, 0.3, 0.5, 0.7, 0.96].flatMap(t => { const stack = document.elementsFromPoint(r.left + r.width * t, r.top + r.height / 2), i = stack.findIndex(x => x === e || x.contains(e) || e.contains(x)); return i > 0 ? [stack[0]] : [] })
      if (over.some(o => o.closest('body *')?.innerText?.trim())) continue // a menu or a message lying over the page is doing its job
      run.words.push({ t: m[0], x: r.left, y: r.top, w: r.width, h: r.height, by: over[0] ? name(over[0]) : null }); count++
    }
    if (run.words.length) out.push(run)
  }
  free.remove(); return out
}
