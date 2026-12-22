// Holds a draft or a rewrite against the reference: pixels for the score, facts for the explanation.
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import * as csstree from 'css-tree'
import sharp from 'sharp'
import { compare } from './image.js'
import { render, ORIGIN } from './render.js'
import { excuse, kinship, sizeOf } from './distil-pictures.js'
import { clip } from './util.js'
import { facts, explain, gather, channels, reworded } from './distil-facts.js'
import { lost, sayLost } from './distil-lost.js'
import { known as expected, sayStuck, stuckWords } from './distil-room.js'

const WORDS = [[0.995, 0.01, 'the same to the eye'], [0.98, 0.04, 'very close'], [0.95, 0.12, 'close, small differences'], [0.88, 0.3, 'visibly off'], [-1, 2, 'a different picture']]
export const inWords = (structure, changed) => WORDS.find(([s, c]) => structure >= s && changed <= c)[2]

/** Elements, declarations and classes a reader has to take in. Font files and svg shapes are not counted. */
export function codeSize(html) {
  const css = [...html.matchAll(/<style(?![^>]*data-ref-fonts)[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n'); let declarations = 0
  csstree.walk(csstree.parse(css, { parseValue: false, onParseError() {} }), { visit: 'Declaration', enter() { if (this.atrule?.name !== 'font-face') declarations++ } })
  const body = (html.split(/<body[^>]*>/i)[1] ?? html.replace(/<(head|style|script)[\s\S]*?<\/\1>/gi, '')).replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ''), marks = body.replace(/(<svg)[^>]*?style="position: absolute; width: 0[\s\S]*?<\/svg>/gi, '').replace(/<svg([^>]*)>[\s\S]*?<\/svg>/gi, '<svg$1>')
  const inline = [...marks.matchAll(/ style="([^"]*)"/g)].reduce((n, m) => n + m[1].split(';').filter(x => x.trim()).length, 0)
  return { elements: (marks.match(/<[a-z][\w-]*/gi) || []).length, declarations: declarations + inline, classes: new Set([...marks.matchAll(/ class="([^"]*)"/g)].flatMap(m => m[1].split(/\s+/)).filter(Boolean)).size, bytes: Buffer.byteLength(html) }
}

const raw = async b => { const { data, info } = await sharp(b).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, W: info.width, H: info.height } }
const lum = (d, i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, apart = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])))
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
/** Walks the pixels of `r`: f(index into data, x, y). */
const each = (I, r, f) => { const x1 = Math.min(I.W, Math.ceil(r[0] + r[2])), y1 = Math.min(I.H, Math.ceil(r[1] + r[3])); for (let y = Math.max(0, Math.floor(r[1])); y < y1; y++) for (let x = Math.max(0, Math.floor(r[0])); x < x1; x++) f((y * I.W + x) * 3, x, y) }

/** Which pixels differ: 2 for those anyone would see, 1 for faint ones, which matter only on a whole surface or along an edge. */
function unlike(A, B) {
  const W = Math.max(A.W, B.W), H = Math.max(A.H, B.H), map = new Uint8Array(W * H).fill(2), w = Math.min(A.W, B.W), h = Math.min(A.H, B.H)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * A.W + x) * 3, j = (y * B.W + x) * 3, d = Math.max(Math.abs(A.data[i] - B.data[j]), Math.abs(A.data[i + 1] - B.data[j + 1]), Math.abs(A.data[i + 2] - B.data[j + 2])); map[y * W + x] = d > 22 ? 2 : d > 4 ? 1 : 0 }
  const share = (x0, y0, x1, y1, min) => { x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.min(W, Math.round(x1)); y1 = Math.min(H, Math.round(y1)); let n = 0, all = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { all++; if (map[y * W + x] >= min) n++ } return [all ? n / all : 0, n] }
  return { W, H, map,
    /** Words and pictures: does anything differ where they are? */
    mark([x, y, w, h]) { const [s, n] = share(x - 1, y - 1, x + w + 1, y + h + 1, 2); return n > 3 && s > 0.012 },
    any([x, y, w, h]) { return share(x, y, x + w, y + h, 2)[1] > 3 },
    /** A box is its surface and its four edges. What differs inside it belongs to its content. */
    box([x, y, w, h]) { if (share(x, y, x + w, y + h, 1)[0] > 0.4) return true
      const line = (x0, y0, x1, y1) => share(x0, y0, x1, y1, 1)[0] > 0.6
      for (const k of [-1, 0]) if ((h > 6 && (line(x + k, y + 3, x + k + 1, y + h - 3) || line(x + w + k, y + 3, x + w + k + 1, y + h - 3))) || (w > 6 && (line(x + 3, y + k, x + w - 3, y + k + 1) || line(x + 3, y + h + k, x + w - 3, y + h + k + 1)))) return true
      return false } }
}

/** Can the plain ground of this box be seen in the picture, or is it covered by something else? */
function shows(I, i) {
  const c = channels(i.s?.background); if (!c || c[3] < 99 || Object.keys(i.s).some(k => /image|border|shadow/.test(k))) return true
  let n = 0, all = 0; each(I, i.r, k => { all++; if (Math.abs(I.data[k] - c[0]) < 4 && Math.abs(I.data[k + 1] - c[1]) < 4 && Math.abs(I.data[k + 2] - c[2]) < 4) n++ }); return n > all * 0.08
}

/** The commonest colour of an area and the mean of what is drawn on it. */
function ink(I, r) {
  const n = new Map(); let all = 0; each(I, r, i => { all++; const k = (I.data[i] >> 3) << 10 | (I.data[i + 1] >> 3) << 5 | I.data[i + 2] >> 3, e = n.get(k); e ? e[0]++ : n.set(k, [1, i]) }); if (!all) return null
  const at = [...n.values()].sort((a, b) => b[0] - a[0])[0][1], ground = [0, 1, 2].map(k => I.data[at + k]), t = [0, 0, 0], tone = new Map(); let c = 0
  each(I, r, i => { const p = [0, 1, 2].map(k => I.data[i + k]); if (apart(p, ground) > 70) { c++; p.forEach((v, k) => { t[k] += v }); const k = p.map(v => v >> 4).join(), e = tone.get(k); e ? e[0]++ : tone.set(k, [1, p]) } })
  return { ground, share: c / all, colour: c ? t.map(v => v / c) : ground, name: c ? [...tone.values()].sort((a, b) => b[0] - a[0])[0][1] : ground }
}

/** What only the pictures can tell: words that are there but cannot be read, and drawings in another colour. */
function visible(A, B, pairs) {
  const out = [], spread = (I, r) => { let lo = 255, hi = 0; each(I, r, i => { const v = lum(I.data, i); if (v < lo) lo = v; if (v > hi) hi = v }); return hi - lo }
  // Where the words did not move, their outlines must be found again. Anything lying over them has others.
  const lost = (r, s) => { if (r.some((v, i) => Math.abs(v - s[i]) > 0.3)) return false; let xy = 0, xx = 0, yy = 0; each(A, [r[0], r[1], r[2] - 1, r[3]], (i, x, y) => { if (x + 1 >= B.W || y >= B.H) return; const j = (y * B.W + x) * 3, p = lum(A.data, i + 3) - lum(A.data, i), q = lum(B.data, j + 3) - lum(B.data, j); xy += p * q; xx += p * p; yy += q * q }); return xx > r[2] * r[3] * 4 && xy < 0.3 * Math.sqrt(xx * yy || 1) }
  for (const [a, b] of pairs) {
    if (a.k === 'text') { const x = spread(A, a.r); if (x > 24 && (spread(B, b.r) < x * 0.25 || a.font.size === b.font.size && a.font.family === b.font.family && lost(a.r, b.r))) out.push({ key: 'unseen', what: 'this text is there but cannot be read: something lies over it, or it has the colour of its ground', prop: 'z-index, position, opacity or color', weight: 70, o: a, c: b }) }
    if (a.k === 'media' && !a.soft && a.r[2] * a.r[3] < 26000) { const x = ink(A, a.r), y = ink(B, b.r); if (!x || !y) continue
      if (x.share > 0.03 && y.share < 0.004) out.push({ key: `unseen|${a.of || ''}`, what: 'this picture is there but nothing of it can be seen', prop: 'color, fill, opacity or what lies over it', weight: 45, o: a, c: b })
      else if (x.share > 0.03 && y.share > x.share * 0.5 && y.share < x.share * 2 && apart(x.colour, y.colour) > 40 && apart(x.name, y.name) > 40 && apart(x.ground, y.ground) < 60) out.push({ key: `ink|${hex(y.name)}|${hex(x.name)}`, what: `this drawing is ${hex(y.name)}, should be ${hex(x.name)}`, prop: 'color, fill or stroke', weight: 35, o: a, c: b }) }
  }
  return out
}

/** Where the pictures differ although nothing measured explains it: [{x, y, w, h, was, is}], largest first. */
function patches(A, B, diff, skip) {
  const S = 16, cw = Math.ceil(diff.W / S), ch = Math.ceil(diff.H / S), hot = new Uint16Array(cw * ch); for (let y = 0; y < diff.H; y++) for (let x = 0; x < diff.W; x++) if (diff.map[y * diff.W + x] === 2) hot[((y / S) | 0) * cw + ((x / S) | 0)]++
  const covered = (x, y) => skip.some(r => x + S > r[0] - 6 && x < r[0] + r[2] + 6 && y + S > r[1] - 6 && y < r[1] + r[3] + 6), done = new Uint8Array(cw * ch), out = []
  for (let s = 0; s < hot.length; s++) { if (done[s] || hot[s] < 24) continue
    const stack = [s], cells = []; done[s] = 1
    while (stack.length) { const c = stack.pop(), x = c % cw, y = (c / cw) | 0; cells.push([x, y]); for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const X = x + u, Y = y + v, k = Y * cw + X; if (X >= 0 && Y >= 0 && X < cw && Y < ch && !done[k] && hot[k] >= 24) { done[k] = 1; stack.push(k) } } }
    const free = cells.filter(([x, y]) => !covered(x * S, y * S)); if (free.length < 3 || free.length < cells.length * 0.4) continue
    const mean = I => { const t = [0, 0, 0]; let n = 0; for (const [u, v] of free) each(I, [u * S, v * S, S, S], i => { n++; for (let k = 0; k < 3; k++) t[k] += I.data[i + k] }); return t.map(c => c / Math.max(1, n)) }
    const was = mean(A), is = mean(B); if (apart(was, is) < 10) continue // the same colours, a little displaced: nothing anyone could act on
    const xs = free.map(c => c[0]), ys = free.map(c => c[1]), x = Math.min(...xs) * S, y = Math.min(...ys) * S
    out.push({ x, y, w: Math.min(diff.W, (Math.max(...xs) + 1) * S) - x, h: Math.min(diff.H, (Math.max(...ys) + 1) * S) - y, n: free.length, was: hex(was), is: hex(is) })
  }
  return out.sort((p, q) => q.n - p.n)
}

/** Greys out `rects`, but not the words lying on top of them (`keep`). */
const blank = async (img, rects, keep = []) => { const m = await sharp(img).metadata(), l = rects.map(r => ({ left: Math.max(0, Math.floor(r[0])), top: Math.max(0, Math.floor(r[1])), r })).map(({ left, top, r }) => ({ left, top, w: Math.min(m.width, Math.ceil(r[0] + r[2])) - left, h: Math.min(m.height, Math.ceil(r[1] + r[3])) - top })).filter(b => b.w > 0 && b.h > 0)
  return sharp(img).composite(l.map(b => ({ input: { create: { width: b.w, height: b.h, channels: 3, background: '#888' } }, left: b.left, top: b.top })).concat(await Promise.all(keep.map(r => ({ left: Math.max(0, Math.floor(r[0])), top: Math.max(0, Math.floor(r[1])), r })).map(({ left, top, r }) => ({ left, top, width: Math.min(m.width, Math.ceil(r[0] + r[2])) - left, height: Math.min(m.height, Math.ceil(r[1] + r[3])) - top })).filter(b => b.width > 0 && b.height > 0).map(async b => ({ input: await sharp(img).extract(b).png().toBuffer(), left: b.left, top: b.top }))))).png().toBuffer() }

const inside = (a, b) => a[0] + a[2] / 2 >= b[0] && a[0] + a[2] / 2 <= b[0] + b[2] && a[1] + a[3] / 2 >= b[1] && a[1] + a[3] / 2 <= b[1] + b[3]
const count = l => { const n = l.reduce((s, m) => s + m.parts, 0); return `${n} moving part${n > 1 ? 's' : ''}` }

/** Compares what stands still and, area by area, what does not. A greyed-out area agrees with itself, so it must not count as a match. */
async function standing(ref, shot, rects, keep, [W, H]) {
  const c = await compare(await blank(ref, rects, keep), await blank(shot, rects, keep)), hid = new Uint8Array(Math.ceil(W / 8) * Math.ceil(H / 8)), cw = Math.ceil(W / 8), mark = (r, v) => { for (let y = Math.max(0, Math.floor(r[1] / 8)); y < Math.min(Math.ceil(H / 8), Math.ceil((r[1] + r[3]) / 8)); y++) for (let x = Math.max(0, Math.floor(r[0] / 8)); x < Math.min(cw, Math.ceil((r[0] + r[2]) / 8)); x++) hid[y * cw + x] = v }
  for (const r of rects) mark(r, 1); for (const r of keep) mark(r, 0); const share = Math.min(0.95, hid.reduce((a, b) => a + b, 0) / hid.length); let sum = 0, area = 0
  const cut = async (img, r) => { const m = await sharp(img).metadata(), left = Math.max(0, Math.floor(r[0])), top = Math.max(0, Math.floor(r[1])), width = Math.min(m.width, Math.ceil(r[0] + r[2])) - left, height = Math.min(m.height, Math.ceil(r[1] + r[3])) - top; return width > 11 && height > 11 ? sharp(img).extract({ left, top, width, height }).png().toBuffer() : null }
  await Promise.all([...rects].sort((a, b) => b[2] * b[3] - a[2] * a[3]).slice(0, 12).map(async r => { const [a, b] = await Promise.all([cut(ref, r), cut(shot, r)]), n = r[2] * r[3]; if (!a) return; const s = b ? (await compare(a, b)).structure : 0; area += n; sum += n * s }))
  return { structure: 1 - Math.min(2, (1 - c.structure) / (1 - share)), changed: Math.min(1, c.changed / (1 - share)), share, apart: area ? sum / area : 1 }
}

/**
 * Renders `file` at every width and compares it with the shots in the ref folder.
 * draft: it is the draft itself, which holds what moves at the moment of the shots; any other page may be at another.
 * known: {top, sticks, widths:{1440:{size, items}}} written by take. Returns {widths:[…], findings:[…]}
 * The page is judged twice if it has to be: with its sticky parts at rest, as in the shots, and as it looks when opened. The worse one counts.
 */
export async function review(browser, { dir, file, widths, known, html, draft = false }) {
  const shots = await render(browser, file, widths, { html, tops: Object.fromEntries(widths.map(w => [w, known.widths[w]?.top || 0])), minor: (w, p) => expected(known.sticks, w, p) })
  // How large the files behind the pictures are, which the browser does not say.
  const sizes = new Map(), at = path.dirname(path.resolve(file)), within = f => { if (!f.startsWith(at + path.sep)) throw Error('outside the folder'); return f }, local = u => u.startsWith(ORIGIN) ? readFileSync(within(path.join(at, decodeURIComponent(new URL(u).pathname)))) : /^data:[^,]*;base64,/.test(u) ? Buffer.from(u.slice(u.indexOf(',') + 1), 'base64') : null
  for (const s of shots) for (const n of s.snap.nodes) if (n.tag === 'IMG' && n.src && !sizes.has(n.src)) { let b = null, gone; try { b = local(n.src) } catch { gone = n.src.startsWith(ORIGIN) && decodeURIComponent(new URL(n.src).pathname.slice(1)) } const px = b && await sizeOf(b); sizes.set(n.src, gone ? { gone } : px && { px, src: n.src }) }
  const asked = new Map(), kin = (p, q) => { const k = p.in + '|' + q.src; if (!asked.has(k)) asked.set(k, (async () => { try { return await kinship(readFileSync(path.join(dir, p.in)), local(q.src)) } catch { return undefined } })()); return asked.get(k) }
  const out = await Promise.all(shots.map(async s => {
    s.snap.file = n => sizes.get(n.src)
    const w = s.width, ref = readFileSync(path.join(dir, 'shots', `${w}.png`)), orig = known.widths[w], mine = facts(s.snap), why = explain(orig, mine), [A, B] = await Promise.all([raw(ref), raw(s.shot)]), plain = unlike(A, B)
    // Another file of the same picture is nobody's fault, so there the original's pixels stand in. Everything lying over it still counts.
    const files = await excuse(A, B, why.pairs, plain, [...orig.items, ...mine.items].filter(i => i.k === 'text').map(i => i.r), kin), shot = files.data ? await sharp(files.data, { raw: { width: B.W, height: B.H, channels: 3 } }).png().toBuffer() : s.shot
    const diff = files.data ? unlike(A, { ...B, data: files.data }) : plain; let c = await compare(ref, shot, { heat: true })
    // What a script moves or draws is at another moment in any rewrite, so it is judged apart from what stands still.
    const live = (orig.moving || []).map(m => m.r), soft = orig.items.filter(i => i.soft).map(i => i.r), off = [...live, ...soft], over = orig.items.filter(i => i.k === 'text' && !i.live && !i.moving && !live.some(r => inside(i.r, r))).map(i => i.r)
    const split = off.length && c.structure < 0.9995 ? await standing(ref, shot, off, over, [A.W, A.H]) : null, rest = !!split && (live.length > 0 || c.structure < 0.98 && split.structure > c.structure + 0.005), score = { ...(rest ? split : c) }
    // As opened. Held against the same page at rest, so that all it shows is what the sticking does, whatever else moves or differs.
    let early = [], shown = s.shot
    if (s.opened) { const moved = unlike(B, await raw(s.opened)); early = s.stuck.filter(p => !expected(known.sticks, w, p) && (moved.any(p.r) || moved.any([p.r[0] + p.dx, p.r[1] + p.dy, p.r[2], p.r[3]])))
      if (early.length) { const by = await compare(s.shot, s.opened); score.structure *= by.structure; score.changed = Math.min(1, score.changed + by.changed); shown = s.opened; c = await compare(ref, shown, { heat: true }) } }
    const gone = [...new Set(s.snap.nodes.map(n => sizes.get(n.src)?.gone).filter(Boolean))].map(g => ({ key: `gone|${g}`, what: `this picture cannot load: there is no ${g} beside ${path.basename(file)}`, prop: 'src', weight: 900, looks: true, c: mine.items.find(i => i.file?.gone === g) || { k: 'media', tag: 'img', cls: '', r: [0, 0, 0, 0] } }))
    const named = p => { const n = s.snap.nodes.find(n => n.id === p.id); return { k: 'box', tag: n.tag.toLowerCase(), cls: (n.attrs?.class || '').trim(), r: p.r } }
    const findings = [...gone, ...sayStuck(early, named), ...why.findings, ...visible(A, B, why.pairs), ...files.findings]; for (const f of findings) f.looks ||= /^(foot|tall|unseen|ink)/.test(f.key) || [f.o, f.c].some(i => i && (/^(text|media)$/.test(i.k) ? diff.mark(i.r) : plain.box(i.r) && !(/^(missing|extra)/.test(f.key) && !shows(i === f.o ? A : B, i))))
    // Last resort, for a width at which the pictures differ and nothing above says why.
    if (score.structure < 0.9995 && !early.length && Math.abs(why.tall) <= 60 && !findings.some(f => f.looks)) for (const p of patches(A, B, diff, [...off, ...why.moved]).slice(0, 3)) { const at = l => l.filter(i => inside([p.x + p.w / 2, p.y + p.h / 2, 0, 0], i.r)).sort((a, b) => a.r[2] * a.r[3] - b.r[2] * b.r[3])[0]
      findings.push({ looks: true, key: `patch|${Math.round(p.x / 40)}|${Math.round(p.y / 40)}`, what: `the ${p.w}x${p.h} area at ${p.x},${p.y} is ${p.is} on average, should be ${p.was}`, prop: 'something painted over or under it: gradient, image, mask, opacity, z-index', weight: Math.min(60, p.n), o: at(orig.items), c: at(mine.items) || { k: 'box', tag: 'section', cls: '', r: [p.x, p.y, p.w, p.h] } }) }
    // Small things that are gone barely touch the score, so each is looked for on its own, also in what moves. What is named above is not said twice.
    const told = new Set(findings.filter(f => f.looks && /^(missing|unseen|gone|picture|file|coarse|part|ink|background|border|box-shadow|opacity)\b/.test(f.key)).map(f => f.o || why.all.find(p => p[1] === f.c)?.[0])), beside = a => { const t = orig.items.filter(i => i.k === 'text').map(i => [Math.hypot(Math.max(0, i.r[0] - a.r[0] - a.r[2], a.r[0] - i.r[0] - i.r[2]), Math.max(0, i.r[1] - a.r[1] - a.r[3], a.r[1] - i.r[1] - i.r[3])), i.t]).sort((x, y) => x[0] - y[0])[0]; return t && t[0] < 90 ? clip(t[1], 30) : '' }
    const small = lost(A, files.data ? { ...B, data: files.data } : B, { items: orig.items, pairs: why.all, areas: off, same: draft }), missed = sayLost(small.lost.filter(m => !told.has(m.of)), beside); findings.push(...missed)
    const seen = findings.filter(f => f.looks), other = reworded(orig, mine); let words = inWords(score.structure, score.changed)
    if (words === WORDS[0][2] || missed.length && words === WORDS[1][2]) words = seen.some(f => /^(missing|unseen|lost)/.test(f.key)) ? 'close, but something is missing' : seen.some(f => /^(patch|ink|text-decoration|color|background)/.test(f.key)) ? WORDS[1][2] : early.length || other.length ? WORDS[1][2] : words
    const still = s.stuck.filter(p => !early.includes(p) && expected(known.sticks, w, p)); if (still.length) words += ' at rest'
    if (rest) words = `${words}${split.share > 0.7 && !missed.length ? ' in what stands still, which is little here' : ''}; ${live.length ? `${count(orig.moving)} judged apart: ${split.apart.toFixed(2)}` : `the canvas or video differs: ${split.apart.toFixed(2)}`}`
    if (early.length) words += `; ${stuckWords(early)}`
    if (still.length) words += `; ${still.length > 1 ? `${still.length} sticky parts stick` : '1 sticky part sticks'} as soon as the page is opened, which the shot does not show`
    if (other.length) words += `; ${other.length > 1 ? `${other.length} texts read` : '1 text reads'} otherwise than in the shot`
    if (files.notes.length) words += `; ${files.notes.length > 1 ? `${files.notes.length} pictures` : '1 picture'} from ${files.notes.length > 1 ? 'other files' : 'another file'}, not counted`
    return { pictures: files.notes.map(({ kind, page, mine, sharper }) => ({ width: w, kind, page, mine, ...(sharper && { sharper }) })), width: w, score: score.structure, structure: c.structure, changed: c.changed, distance: c.distance, still: rest ? split.structure : null, apart: rest ? split.apart : null, words, size: mine.size, want: orig.size, tall: why.tall, blocked: s.blocked, found: s.found, findings, reworded: other, elsewhen: small.apart, sticks: still.map(p => ({ ...p, name: named(p) })), shot: shown, ref, heat: c.heat }
  }))
  return { widths: out, findings: gather(out) }
}

/** A rewrite may leave the reference's font files out; without them the comparison would only be about fonts. */
export function withFonts(file, draft) {
  const html = readFileSync(file, 'utf8'); if (/data-ref-fonts/.test(html) || !existsSync(draft)) return undefined
  const block = readFileSync(draft, 'utf8').match(/<style data-ref-fonts>[\s\S]*?<\/style>/)?.[0]
  return block ? (/<\/head>|<body/i.test(html) ? html.replace(/<\/head>|<body/i, m => block + '\n' + m) : block + html) : undefined
}
