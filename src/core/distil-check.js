// Holds a draft or a rewrite against the reference: pixels for the score, facts for the explanation.
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import * as csstree from 'css-tree'
import sharp from 'sharp'
import { compare } from './image.js'
import { render } from './render.js'
import { facts, explain, gather } from './distil-facts.js'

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

/** Where the pictures differ although the facts agree: [{x, y, w, h, was, is}], largest first. */
async function patches(a, b, skip) {
  const [A, B] = await Promise.all([a, b].map(x => sharp(x).removeAlpha().raw().toBuffer({ resolveWithObject: true }))), W = Math.min(A.info.width, B.info.width), H = Math.min(A.info.height, B.info.height), S = 16, cw = Math.ceil(W / S), ch = Math.ceil(H / S), hot = new Uint16Array(cw * ch)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * A.info.width + x) * 3, j = (y * B.info.width + x) * 3; if (Math.max(Math.abs(A.data[i] - B.data[j]), Math.abs(A.data[i + 1] - B.data[j + 1]), Math.abs(A.data[i + 2] - B.data[j + 2])) > 22) hot[((y / S) | 0) * cw + ((x / S) | 0)]++ }
  const covered = (x, y) => skip.some(r => x + S > r[0] - 6 && x < r[0] + r[2] + 6 && y + S > r[1] - 6 && y < r[1] + r[3] + 6), done = new Uint8Array(cw * ch), out = []
  for (let s = 0; s < hot.length; s++) { if (done[s] || hot[s] < 24) continue
    const stack = [s], cells = []; done[s] = 1
    while (stack.length) { const c = stack.pop(), x = c % cw, y = (c / cw) | 0; cells.push([x, y]); for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const X = x + u, Y = y + v, k = Y * cw + X; if (X >= 0 && Y >= 0 && X < cw && Y < ch && !done[k] && hot[k] >= 24) { done[k] = 1; stack.push(k) } } }
    const free = cells.filter(([x, y]) => !covered(x * S, y * S)); if (free.length < 3 || free.length < cells.length * 0.4) continue
    const xs = free.map(c => c[0]), ys = free.map(c => c[1]), x = Math.min(...xs) * S, y = Math.min(...ys) * S, mean = I => { const t = [0, 0, 0]; let n = 0; for (const [u, v] of free) for (let q = 0; q < S && v * S + q < H; q += 2) for (let p = 0; p < S && u * S + p < W; p += 2) { const k = ((v * S + q) * I.info.width + u * S + p) * 3; t[0] += I.data[k]; t[1] += I.data[k + 1]; t[2] += I.data[k + 2]; n++ } return '#' + t.map(c => Math.round(c / n).toString(16).padStart(2, '0')).join('') }
    out.push({ x, y, w: Math.min(W, (Math.max(...xs) + 1) * S) - x, h: Math.min(H, (Math.max(...ys) + 1) * S) - y, n: free.length, was: mean(A), is: mean(B) })
  }
  return out.sort((p, q) => q.n - p.n)
}

/** Greys out `rects`, but not the words lying on top of them (`keep`). */
const blank = async (img, rects, keep = []) => { const m = await sharp(img).metadata(), l = rects.map(r => ({ left: Math.max(0, Math.floor(r[0])), top: Math.max(0, Math.floor(r[1])), r })).map(({ left, top, r }) => ({ left, top, w: Math.min(m.width, Math.ceil(r[0] + r[2])) - left, h: Math.min(m.height, Math.ceil(r[1] + r[3])) - top })).filter(b => b.w > 0 && b.h > 0)
  return sharp(img).composite(l.map(b => ({ input: { create: { width: b.w, height: b.h, channels: 3, background: '#888' } }, left: b.left, top: b.top })).concat(await Promise.all(keep.map(r => ({ left: Math.max(0, Math.floor(r[0])), top: Math.max(0, Math.floor(r[1])), r })).map(({ left, top, r }) => ({ left, top, width: Math.min(m.width, Math.ceil(r[0] + r[2])) - left, height: Math.min(m.height, Math.ceil(r[1] + r[3])) - top })).filter(b => b.width > 0 && b.height > 0).map(async b => ({ input: await sharp(img).extract(b).png().toBuffer(), left: b.left, top: b.top }))))).png().toBuffer() }

/**
 * Renders `file` at every width and compares it with the shots in the ref folder.
 * known: {top, widths:{1440:{size, items}}} written by take. Returns {widths:[…], findings:[…]}
 */
export async function review(browser, { dir, file, widths, known, html }) {
  const shots = await render(browser, file, widths, { html, tops: Object.fromEntries(widths.map(w => [w, known.widths[w]?.top || 0])) })
  const out = await Promise.all(shots.map(async s => {
    const w = s.width, ref = readFileSync(path.join(dir, 'shots', `${w}.png`)), c = await compare(ref, s.shot, { heat: true }), orig = known.widths[w], mine = facts(s.snap), why = explain(orig, mine)
    const soft = orig.items.filter(i => i.soft).map(i => i.r), over = orig.items.filter(i => i.k === 'text' && !i.live).map(i => i.r), calm = soft.length && c.structure < 0.9995 ? await Promise.all([blank(ref, soft, over), blank(s.shot, soft, over)]) : null, rest = calm && c.structure < 0.98 && await compare(...calm), still = rest && rest.structure > c.structure + 0.005 ? rest.structure : null
    const skip = [...(calm ? [] : soft), ...why.moved, ...why.findings.flatMap(f => [f.o?.r, f.c?.r].filter(Boolean))], odd = c.structure > 0.9995 || Math.abs(why.tall) > 60 ? [] : (await patches(...(calm || [ref, s.shot]), skip)).slice(0, 3)
    for (const p of odd) { const at = (l) => l.filter(i => i.r[0] <= p.x + p.w / 2 && i.r[0] + i.r[2] >= p.x + p.w / 2 && i.r[1] <= p.y + p.h / 2 && i.r[1] + i.r[3] >= p.y + p.h / 2).sort((a, b) => a.r[2] * a.r[3] - b.r[2] * b.r[3])[0]
      why.findings.push({ key: `patch|${Math.round(p.x / 40)}|${Math.round(p.y / 40)}`, what: `the ${p.w}x${p.h} area at ${p.x},${p.y} looks different: ${p.is} on average, should be ${p.was}`, prop: 'something painted over or under it: gradient, image, mask, opacity, z-index', weight: Math.min(60, p.n), o: at(orig.items), c: at(mine.items) || { k: 'box', tag: 'section', cls: '', r: [p.x, p.y, p.w, p.h] } }) }
    return { width: w, structure: c.structure, changed: c.changed, distance: c.distance, still, words: still === null ? (w => w !== WORDS[0][2] ? w : why.findings.some(f => /^missing/.test(f.key)) ? 'close, but something is missing' : why.findings.some(f => /^patch/.test(f.key)) ? WORDS[1][2] : w)(inWords(c.structure, c.changed)) : `the canvas or video differs; the rest: ${inWords(rest.structure, rest.changed)} (${rest.structure.toFixed(3)})`, size: mine.size, want: orig.size, tall: why.tall, blocked: s.blocked, found: s.found, findings: why.findings, shot: s.shot, ref, heat: c.heat }
  }))
  return { widths: out, findings: gather(out) }
}

/** A rewrite may leave the reference's font files out; without them the comparison would only be about fonts. */
export function withFonts(file, draft) {
  const html = readFileSync(file, 'utf8'); if (/data-ref-fonts/.test(html) || !existsSync(draft)) return undefined
  const block = readFileSync(draft, 'utf8').match(/<style data-ref-fonts>[\s\S]*?<\/style>/)?.[0]
  return block ? (/<\/head>|<body/i.test(html) ? html.replace(/<\/head>|<body/i, m => block + '\n' + m) : block + html) : undefined
}
