// The same picture comes in many files: small ones for narrow screens, other crops, other formats. Pixels alone cannot tell a sharper
// copy from a wrong picture, so both take and check ask here. File sizes are read from the files: naturalWidth is corrected by srcset.
import sharp from 'sharp'

/** Pixel size of a picture file, or null for drawings, animations and what cannot be read. */
export async function sizeOf(buf) {
  try { const m = await sharp(buf).metadata(); if (m.format === 'svg' || (m.pages || 1) > 1 || !m.width) return null; return m.orientation >= 5 ? [m.height, m.width] : [m.width, m.height] } catch { return null }
}

const SIDE = 128
/** A picture small enough to compare, as running sums, so that the mean of any area is four lookups. */
async function small(buf, limit) {
  let img = sharp(buf).rotate().flatten({ background: '#808080' }).toColourspace('srgb')
  if (limit < SIDE) img = sharp(await img.resize(limit, limit, { fit: 'inside', fastShrinkOnLoad: false }).png().toBuffer()) // no finer than the coarser of the two
  const { data, info: { width: W, height: H, channels: C } } = await img.resize(SIDE, SIDE, { fit: 'inside', fastShrinkOnLoad: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true }), N = W + 1, sum = new Float64Array(N * (H + 1) * 3)
  for (let y = 0; y < H; y++) for (let c = 0; c < 3; c++) { let row = 0; for (let x = 0; x < W; x++) { row += data[(y * W + x) * C + Math.min(c, C - 1)]; sum[((y + 1) * N + x + 1) * 3 + c] = sum[(y * N + x + 1) * 3 + c] + row } }
  return { W, H, sum }
}
/** A window [x, y, w, h] of a small picture in n x n cells: the mean red, green and blue of each, and its lightness. Means, not points: thin strokes fall between points. */
function sample(P, [x, y, w, h], n) {
  const m = n + 1, N = P.W + 1, S = P.sum, g = new Float64Array(m * m * 3), out = new Float32Array(n * n * 4)
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const u = Math.min(P.W, Math.max(0, x + i * w / n)), v = Math.min(P.H, Math.max(0, y + j * h / n)), X = Math.min(P.W - 1, u | 0), Y = Math.min(P.H - 1, v | 0), a = u - X, b = v - Y, k = (Y * N + X) * 3
    for (let c = 0; c < 3; c++) g[(j * m + i) * 3 + c] = (S[k + c] * (1 - a) + S[k + 3 + c] * a) * (1 - b) + (S[k + N * 3 + c] * (1 - a) + S[k + N * 3 + 3 + c] * a) * b
  }
  const area = w * h / n / n
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * m + i) * 3, o = (j * n + i) * 4; for (let c = 0; c < 3; c++) out[o + c] = (g[k + c] - g[k + 3 + c] - g[k + m * 3 + c] + g[k + m * 3 + 3 + c]) / area; out[o + 3] = out[o] * 0.3 + out[o + 1] * 0.59 + out[o + 2] * 0.11 }
  return out
}
/** How alike two sets of samples are: r, the correlation of light and dark; d, the mean difference in colour; off, the share of places that clearly differ. */
function agree(p, q) {
  const n = p.length / 4; let mp = 0, mq = 0, d = 0, off = 0; for (let i = 0; i < p.length; i += 4) { mp += p[i + 3]; mq += q[i + 3]; if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 30) off++; d += (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3 }
  mp /= n; mq /= n; let pq = 0, pp = 0, qq = 0; for (let i = 3; i < p.length; i += 4) { const a = p[i] - mp, b = q[i] - mq; pq += a * b; pp += a * a; qq += b * b }
  return { r: pp / n < 9 && qq / n < 9 ? 1 : pq / Math.sqrt(pp * qq || 1), d: d / n, off: off / n }
}
// Set on 157 real pictures. Copies of one, down to 160px wide and badly compressed, stay above 0.984; a cut of 90% mostly falls below 0.975.
const SAME = 0.98, fits = (a, rough) => a.r >= (rough ? 0.93 : SAME) && a.d <= 8 && a.off <= (rough ? 0.1 : 0.05)

/** The file without its plain margins, or null if it has none. */
async function trimmed(buf) {
  const img = sharp(buf).rotate().flatten({ background: '#808080' }).toColourspace('srgb').resize(1200, 1200, { fit: 'inside', withoutEnlargement: true }), { data, info } = await img.png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true })
  try { const t = await sharp(data).trim({ threshold: 14 }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true }); return Math.min(t.info.width, t.info.height) >= 24 && (t.info.width < info.width * 0.97 || t.info.height < info.height * 0.97) ? t.data : null } catch { return null }
}

/** How much there is to recognise in a window: the variance of its lightness beyond an even gradient, since one sky is like another. */
function detailIn(P, w) {
  const n = 16, s = sample(P, w, n), at = (i, j) => s[(j * n + i) * 4 + 3]; let m = 0, gx = 0, gy = 0, uu = 0, v = 0
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = i - 7.5, b = j - 7.5; m += at(i, j) / 256; gx += a * at(i, j); gy += b * at(i, j); uu += a * a }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) v += (at(i, j) - m - (i - 7.5) * gx / uu - (j - 7.5) * gy / uu) ** 2 / 256
  return v
}

/** Looks for a window of P (all of it, if none is given) inside Q, at any size from 30% up: how well the best place agrees, or null. */
function within(P, Q, part) {
  const [stride, grow, n] = part ? [9, 1.11, 8] : [16, 1.07, 10]; part ??= [0, 0, P.W, P.H]
  const ratio = part[2] / part[3], coarse = sample(P, part, n); let best = [], fine
  for (let w = Q.W; w >= Q.W * 0.3; w /= grow) { const h = w / ratio; if (h > Q.H + 0.5 || h < 10) continue
    const step = Math.min(w, h) / stride; for (let y = 0; y <= Q.H - h + 0.5; y += step) for (let x = 0; x <= Q.W - w + 0.5; x += step) { const a = agree(coarse, sample(Q, [x, y, w, h], n)); if (a.r > 0.7) best.push([a, x, y, w, h, step]) } }
  if (!best.length) return null
  best = best.sort((a, b) => b[0].r - a[0].r).slice(0, 5); fine = sample(P, part, 24); let top = null
  for (const b of best) { let [, x, y, w, h, step] = b, now = agree(fine, sample(Q, [x, y, w, h], 24)), k = 0.035
    for (let turn = 0; turn < 24; turn++) { let better = null // to the best neighbour, then with half the stride
      for (const [u, v, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const W = w * (1 + z * k), H = W / ratio, X = x + u * step / 2 + (w - W) / 2, Y = y + v * step / 2 + (h - H) / 2; if (X < -1 || Y < -1 || X + W > Q.W + 1 || Y + H > Q.H + 1) continue
        const a = agree(fine, sample(Q, [X, Y, W, H], 24)); if (a.r > (better?.[0] ?? now).r) better = [a, X, Y, W, H] }
      if (better) [now, x, y, w, h] = better; else { step /= 2; k /= 2; if (k < 0.004) break } }
    if (!top || now.r > top.r) top = { ...now, at: [x, y, w, h] } }
  return top
}

/** A window of P was found in Q. Do the two agree wherever they overlap if laid on each other that way? One boat is like another, a harbour is not. */
function overlap(P, Q, part, at) {
  const k = at[2] / part[2], x = at[0] - part[0] * k, y = at[1] - part[1] * k, l = Math.max(0, x), t = Math.max(0, y), w = Math.min(Q.W, x + P.W * k) - l, h = Math.min(Q.H, y + P.H * k) - t, a = agree(sample(P, [(l - x) / k, (t - y) / k, w / k, h / k], 24), sample(Q, [l, t, w, h], 24))
  return a.r >= 0.96 && a.d <= 8 && a.off <= 0.06
}

/** What b is to a: 'same' (at whatever resolution), 'crop' (both show a part of one picture), 'other', or null where that cannot be told. */
export async function kinship(a, b) {
  const least = async (...l) => Math.min(...(await Promise.all(l.map(async x => { const m = await sharp(x).metadata(); return Math.max(m.width, m.height) })))), whole = X => sample(X, [0, 0, X.W, X.H], 24)
  const load = async (x, y) => { const l = await least(x, y), [P, Q] = await Promise.all([small(x, l), small(y, l)]); return { P, Q, rough: l < 100, alike: Math.abs(P.W / P.H - Q.W / Q.H) <= P.W / P.H * 0.04 ? agree(whole(P), whole(Q)) : null } }
  let L; try { L = await load(a, b) } catch { return null }
  if (L.alike && fits(L.alike, L.rough)) return 'same'
  // A nearly plain picture is a part of nearly everything and proves nothing, unless its colour is a wholly other one.
  const full = X => [0, 0, X.W, X.H], p = sample(L.P, full(L.P), 1), q = sample(L.Q, full(L.Q), 1), faint = Math.min(detailIn(L.P, full(L.P)), detailIn(L.Q, full(L.Q))) <= 40 && !p.some((m, i) => Math.abs(m - q[i]) > 60)
  // Cuts of one picture share its colours: above 0.9 where measured. Without that there is no need to search.
  const found = (X, Y) => { const s = sample(X, full(X), 24), t = sample(Y, full(Y), 24); let n = 0; for (let i = 0; i < s.length; i += 4) for (let k = 0; k < t.length; k += 4) if (Math.abs(s[i] - t[k]) < 24 && Math.abs(s[i + 1] - t[k + 1]) < 24 && Math.abs(s[i + 2] - t[k + 2]) < 24) { n++; break } return n / 576 }
  const f = found(L.P, L.Q), g = found(L.Q, L.P), common = Math.min(f, g) > 0.5; if (!faint && !common && Math.max(f, g) < 0.9) return 'other'
  let close = L.alike?.d <= 12 ? L.alike.r : 0; const try_ = (l, rough) => { for (const x of l) if (x) { if (fits(x, rough)) return true; if (x.d <= 12) close = Math.max(close, x.r) } return false }
  // One inside the other; the same thing on more or less plain ground; or two cuts that only share their middle.
  const inside = (X, Y) => detailIn(X, full(X)) > 40 ? within(X, Y) : null
  if (try_([inside(L.P, L.Q), inside(L.Q, L.P)], L.rough)) return 'crop'
  const [x, y] = await Promise.all([trimmed(a), trimmed(b)]); if (x || y) { const T = await load(x || a, y || b); if (try_([T.alike, inside(T.P, T.Q), inside(T.Q, T.P)], T.rough)) return 'crop' }
  if (faint) return null
  const windows = X => [0.06, 0.3, 0.54].flatMap(y => [0.06, 0.3, 0.54].map(x => { const w = [X.W * x, X.H * y, X.W * 0.4, X.H * 0.4]; return { w, v: detailIn(X, w) } })).filter(x => x.v > 40).sort((a, b) => b.v - a.v).slice(0, 5)
  for (const [X, Y] of [[L.P, L.Q], [L.Q, L.P]]) for (const { w } of windows(X)) { const hit = within(X, Y, w); if (hit && fits(hit, L.rough) && overlap(X, Y, w, hit.at)) return 'crop' }
  // Nothing matched. With the same colours it may still be a very different cut, so that stays open.
  return close > 0.93 || common ? null : 'other'
}

/**
 * Sorts the files a page used for one picture at different widths: [{w, url, buf, px}], widest first.
 * Returns per entry {head, as}: the largest file showing the same picture, and what that is to the picture at the widest width.
 */
export async function sortFiles(list) {
  const groups = [], done = new Map()
  for (const f of [...list].sort((a, b) => b.px[0] - a.px[0])) {
    if (done.has(f.url)) continue
    let g; for (const x of groups) { const k = x.head.buf.equals(f.buf) ? 'same' : await kinship(x.head.buf, f.buf); if (k === 'same') { g = x; break } }
    if (!g) groups.push(g = { head: f }); done.set(f.url, g)
  }
  const main = done.get(list[0].url); for (const g of groups) if (g !== main) g.as = await kinship(main.head.buf, g.head.buf) || 'unsure'
  return list.map(f => ({ w: f.w, px: f.px, head: done.get(f.url).head, as: done.get(f.url).as }))
}

/** Pixels of the file per pixel on the page. Above 1 nothing more can be seen in the photographs. */
const detail = (px, r) => Math.min(1, Math.min(px[0] / r[2], px[1] / r[3]))

/**
 * Pictures that differ in the photographs: why, and does it count? A and B are raw pixels {data, W, H}; pairs are the same things on both sides.
 * kin(a.file, b.file) says what the rewrite's file is to the page's; the files are asked, because pixels also differ for other reasons.
 * Returns {data, notes, findings}: B's pixels with the original's wherever only the file is to blame, or null when there is nothing to forgive.
 */
export async function excuse(A, B, pairs, diff, texts, kin) {
  const notes = [], findings = []; let data = null
  for (const [a, b] of pairs) {
    if (a.k !== 'media' || a.soft || !a.file?.px || !b.file?.px || a.r[2] * a.r[3] < 400 || a.r.some((v, i) => Math.abs(v - b.r[i]) > 1.5) || !diff.any(a.r)) continue
    const left = Math.max(0, Math.ceil(a.r[0])), top = Math.max(0, Math.ceil(a.r[1])), width = Math.floor(Math.min(A.W, B.W, a.r[0] + a.r[2])) - left, height = Math.floor(Math.min(A.H, B.H, a.r[1] + a.r[3])) - top; if (width < 12 || height < 12) continue
    const [p, q] = [a.file.px, b.file.px], cut = I => sharp(I.data, { raw: { width: I.W, height: I.H, channels: 3 } }).extract({ left, top, width, height }), who = { width: null, o: a, c: b, page: p, mine: q }, area = Math.sqrt(a.r[2] * a.r[3])
    const put = (x, y) => { data ??= Buffer.from(B.data); const s = ((y + top) * A.W + x + left) * 3, d = ((y + top) * B.W + x + left) * 3; for (let k = 0; k < 3; k++) data[d + k] = A.data[s + k] }
    const mine = detail(q, b.r), page = detail(p, a.r)
    const rel = await kin(a.file, b.file), say = (key, what, prop, w = 5) => diff.mark(a.r) && findings.push({ key, what, prop, weight: w + Math.min(45, area / 10), o: a, c: b, looks: true })
    if (rel === 'other') { say(`picture|${a.file.in}`, a.file.as === 'other' ? `the page seems to show a different picture at this width: ${a.file.in}` : `this seems to be another picture than the page's: ${a.file.in}`, a.file.as === 'other' ? '<picture> with a <source media>' : 'src or srcset', 10); continue }
    if (rel === null) { say(`file|${a.file.in}`, `the page uses another file at this width, be it a different picture or another cut: ${a.file.in}`, a.file.as ? '<picture> with a <source media>' : 'src or srcset'); continue }
    if (rel === 'crop') { // a cut of its own; words on it are still compared
      notes.push({ ...who, kind: 'crop' }); const over = texts.filter(r => r[0] < left + width && r[0] + r[2] > left && r[1] < top + height && r[1] + r[3] > top)
      for (let Y = 0; Y < height; Y++) for (let X = 0; X < width; X++) if (!over.some(r => X + left >= r[0] - 2 && X + left < r[0] + r[2] + 2 && Y + top >= r[1] - 2 && Y + top < r[1] + r[3] + 2)) put(X, Y)
      continue
    }
    if (rel !== 'same') continue
    // Blurred beyond the coarser file, two copies of one picture are the same.
    const blur = 1.5 + 1.2 / Math.min(mine, page), soft = I => cut(I).blur(blur).raw().toBuffer(), [x, y] = await Promise.all([soft(A), soft(B)]), ok = new Uint8Array(width * height); let n = 0
    for (let i = 0; i < ok.length; i++) if (Math.max(Math.abs(x[i * 3] - y[i * 3]), Math.abs(x[i * 3 + 1] - y[i * 3 + 1]), Math.abs(x[i * 3 + 2] - y[i * 3 + 2])) <= 10) { ok[i] = 1; n++ }
    if (n > ok.length * 0.85) {
      if (Math.abs(p[0] - q[0]) <= p[0] * 0.02 && Math.abs(p[1] - q[1]) <= p[1] * 0.02) continue // files of one size: whatever differs has another reason
      if (mine < page * 0.9) { say(`coarse|${q[0]}`, `this picture is coarser than on the page: your file is ${q[0]}px wide, the page's ${p[0]}px, and it is shown ${Math.round(a.r[2])}px wide`, 'the file in src or srcset'); continue }
      notes.push({ ...who, kind: 'size', sharper: mine > page * 1.1 }); for (let i = 0; i < ok.length; i++) if (ok[i]) put(i % width, (i / width) | 0)
      continue
    }
    const png = I => cut(I).png().toBuffer(); if (await kinship(...await Promise.all([png(A), png(B)])) === 'crop') say('part', 'the right picture, but another part of it, or shown larger or smaller', 'object-fit, object-position or a transform')
  }
  return { data, notes, findings }
}

/** The notes as sentences: what was not counted against the rewrite, and the numbers behind it. notes: [{width, kind, page, mine, sharper}] */
export function excuses(notes) {
  const out = [], span = l => { const a = Math.min(...l), b = Math.max(...l); return a === b ? `${a}px` : `${a} to ${b}px` }, many = l => { const n = Math.max(...[...new Set(l.map(x => x.width))].map(w => l.filter(x => x.width === w).length)); return n > 1 ? `${n} pictures` : '1 picture' }
  const at = l => [...new Set(l.map(x => x.width))].join(', ')
  const size = notes.filter(n => n.kind === 'size'), crop = notes.filter(n => n.kind === 'crop')
  if (size.length) out.push(`${many(size)} at ${at(size)}: the same as on the page, but ${size.every(n => n.sharper) ? 'sharper' : 'not pixel for pixel'}, because the files differ in size (the page's ${span(size.map(n => n.page[0]))} wide, yours ${span(size.map(n => n.mine[0]))}). Not counted`)
  if (crop.length) out.push(`${many(crop)} at ${at(crop)}: the page shows another crop there, from a file of its own. Not counted`)
  return out
}
