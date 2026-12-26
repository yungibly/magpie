// Image work. Buffers in, buffers out. Sheets are kept under 1600px wide so an agent sees them unscaled.
import sharp from 'sharp'
export const MAX = 1600

// A decoded screenshot can be shared by the marker, edge sampler and all
// picture crops. Keep its channel count for alpha and expose Sharp's format
// for raw composite inputs. No process-wide cache of screenshots.
export async function pixels(buf) {
  if (buf.raw) return buf
  return rawImage(sharp(buf))
}
export async function rawImage(source) {
  const { data, info: { width, height, channels } } = await source.raw().toBuffer({ resolveWithObject: true })
  return { input: data, raw: { width, height, channels } }
}

/** Zero-copy, full-width strip from a decoded image. */
export function rowsOf({ input, raw }, top, height) {
  const stride = raw.width * raw.channels
  return { input: input.subarray(top * stride, (top + height) * stride), raw: { ...raw, height } }
}

export async function size(buf) { const m = await sharp(buf).metadata(); return { width: m.width, height: m.height } }
export const fit = (buf, w, h) => sharp(buf).resize({ width: w, height: h, fit: 'inside', withoutEnlargement: true }).png().toBuffer()
export const crop = (buf, { x, y, width, height }) => sharp(buf).extract({ left: Math.round(x), top: Math.round(y), width: Math.round(width), height: Math.round(height) }).png().toBuffer()
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
export const labelSvg = (text, width, { height = 26, bg = '#111', fg = '#fff', px = 13 } = {}) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${bg}"/><text x="8" y="${height / 2 + px * 0.36}" font-family="Inter, Arial, sans-serif" font-size="${px}" font-weight="500" fill="${fg}">${esc(text)}</text></svg>`)

// These grids contain only opaque RGB rectangles and our opaque SVG
// labels. Stamp each row into place once instead of alpha-compositing
// every layer into the entire page. Stream unusually tall grids as before.
export async function opaqueGrid({ width, height, background }, layers) {
  const create = { width, height, background, channels: 3 }
  if (width * height > 16000000) return sharp({ create }).composite(layers)
  const color = await sharp({ create: { ...create, width: 1, height: 1 } }).raw().toBuffer()
  const pixels = Buffer.alloc(width * height * 3, color)
  for (const { input, raw, left, top } of layers) {
    const { data, info } = raw ? { data: input, info: raw }
      : await sharp(input).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const stride = info.width * 3
    if (info.channels !== 3 || stride * info.height !== data.length || left < 0 || top < 0 ||
        left + info.width > width || top + info.height > height) throw Error('Invalid RGB tile.')
    for (let y = 0; y < info.height; y++)
      data.copy(pixels, ((top + y) * width + left) * 3, y * stride, (y + 1) * stride)
  }
  return sharp(pixels, { raw: { width, height, channels: 3 } })
}

/** items: [{buf, label}]. Lays them out in a labelled grid. */
export async function sheet(items, { cols = 2, gap = 12, width = MAX, bg = '#d4d4d8', maxCell = 1400, webp } = {}) {
  cols = Math.min(cols, items.length)
  const cw = Math.floor((width - gap * (cols + 1)) / cols), cells = []
  for (const it of items) {
    // Blind review boards can share the decoded tile across all rotations.
    const raw = it.thumb?.format === 'raw'
      ? { width: it.thumb.width, height: it.thumb.height, channels: it.thumb.channels }
      : undefined
    if (it.thumb?.width <= cw && it.thumb?.height <= maxCell) {
      cells.push({ b: it.buf, raw, label: it.label, width: it.thumb.width, height: it.thumb.height })
    } else {
      const { data, info } = await sharp(it.buf, raw && { raw }).resize({ width: cw, height: maxCell, fit: 'inside', withoutEnlargement: true }).png().toBuffer({ resolveWithObject: true })
      cells.push({ b: data, label: it.label, width: info.width, height: info.height })
    }
  }
  const comp = []; let y = gap
  for (let i = 0; i < cells.length; i += cols) {
    const row = cells.slice(i, i + cols), lh = row.some(c => c.label) ? 26 : 0
    row.forEach((c, k) => {
      const x = gap + k * (cw + gap)
      if (c.label) comp.push({ input: labelSvg(c.label, cw), left: x, top: y })
      comp.push({ input: c.b, raw: c.raw, left: x, top: y + lh })
    })
    y += lh + Math.max(...row.map(c => c.height)) + gap
  }
  const create = { width, height: y, channels: 3, background: bg }
  const image = webp && cells.every(c => c.raw?.channels === 3)
    ? await opaqueGrid(create, comp)
    : sharp({ create }).composite(comp)
  return (webp ? image.webp(webp) : image.png()).toBuffer()
}

const lin = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
async function oklab(buf, W, H) {
  const { data } = await sharp(buf).flatten({ background: '#fff' }).resize({ width: W, height: H, fit: 'contain', position: 'left top', background: '#f0f', withoutEnlargement: true }).extend({ top: 0, left: 0, right: 0, bottom: 0 }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const n = W * H, out = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) {
    const r = lin[data[i * 3]], g = lin[data[i * 3 + 1]], b = lin[data[i * 3 + 2]]
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    out[i * 3] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s; out[i * 3 + 1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s; out[i * 3 + 2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  }
  return out
}
/**
 * How different two renders look. Sizes may differ; the shared canvas is the larger of each side.
 *   changed   share of pixels whose OKLab distance passes `threshold` (0..1)
 *   distance  mean OKLab distance (0 identical; 0.02 is barely visible)
 *   structure mean SSIM on lightness in 8px blocks (1 identical)
 *   box       bounding box of the changed pixels, or null
 */
export async function compare(a, b, { threshold = 0.04, heat = false } = {}) {
  const [sa, sb] = [await size(a), await size(b)], W = Math.max(sa.width, sb.width), H = Math.max(sa.height, sb.height)
  const [A, B] = [await oklab(a, W, H), await oklab(b, W, H)], n = W * H
  let changed = 0, sum = 0, x0 = W, y0 = H, x1 = -1, y1 = -1; const map = heat ? Buffer.alloc(n * 3) : null
  for (let i = 0; i < n; i++) {
    const j = i * 3, d = Math.hypot(A[j] - B[j], A[j + 1] - B[j + 1], A[j + 2] - B[j + 2]); sum += d
    if (d > threshold) { changed++; const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y }
    if (map) { const g = 235 - (1 - A[j]) * 60, k = Math.min(1, d / 0.25); map[j] = g + (230 - g) * k; map[j + 1] = g * (1 - k); map[j + 2] = g * (1 - k) + 60 * k }
  }
  let ss = 0, blocks = 0; const S = 8, C1 = 1e-4, C2 = 9e-4
  for (let y = 0; y + S <= H; y += S) for (let x = 0; x + S <= W; x += S) {
    let ma = 0, mb = 0, aa = 0, bb = 0, ab = 0
    for (let v = 0; v < S; v++) for (let u = 0; u < S; u++) { const k = ((y + v) * W + x + u) * 3, p = A[k], q = B[k]; ma += p; mb += q; aa += p * p; bb += q * q; ab += p * q }
    const N = S * S; ma /= N; mb /= N; const va = aa / N - ma * ma, vb = bb / N - mb * mb, c = ab / N - ma * mb
    ss += ((2 * ma * mb + C1) * (2 * c + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2)); blocks++
  }
  return { changed: changed / n, distance: sum / n, structure: blocks ? ss / blocks : 1, box: x1 < 0 ? null : { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
    ...(map && { heat: await sharp(map, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer() }) }
}

/** The one flat colour along the left and right edges, as hex, or null when they are not mostly one colour. */
export async function edgeColour(buf, { strip = 6, share = 0.6 } = {}) {
  const { input: px, raw: { width, height, channels } } = await pixels(buf)
  if (width < strip * 4) return null
  const n = new Map()
  for (const left of [0, width - strip]) for (let y = 0; y < height; y++) {
    for (let x = 0, i = (y * width + left) * channels; x < strip; x++, i += channels) {
      const k = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2]
      n.set(k, (n.get(k) || 0) + 1)
    }
  }
  const [k, c] = [...n].sort((a, b) => b[1] - a[1])[0]
  return c / (2 * strip * height) >= share ? '#' + k.toString(16).padStart(6, '0') : null
}
