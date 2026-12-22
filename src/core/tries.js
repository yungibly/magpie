// The agent's own ideas about why a design works, as decisions ablate can test: `quiet cards: .card { box-shadow: none }`.
//   parseTries(text)            [{name, source, rules: [{selector, css: [[prop, value]], helpers: [[name, value]]}]}]; pure
//   compile(page, root, tries)  (F) => {list}: decisions for the engine, each knowing what was odd about it
// Besides plain CSS, a rule may use a few words for things that CSS alone makes awkward; see HELPERS.
import sharp from 'sharp'
import { ATTR, sel, tagAll } from './handles.js'
import { evenGrid } from './bland.js'
import { UserError, clip } from './util.js'

export const HELPERS = {
  hide: 'takes it away but keeps its place',
  recolour: 'a > b turns one colour and its near shades into another, in styles, drawings and picture files',
  fit: 'shrinks what is cut by an edge until all of it shows, 16px clear (fit: 40px for more room)',
  uncrop: 'lets it run past the edge that cuts it',
  even: 'one container: equal cards in equal columns; several things: all of the middle size',
}
const LAYOUT = /^(display|position|inset|top|left|right|bottom|float|width|height|min-|max-|margin|padding|gap|row-gap|column-gap|grid|flex|order|align|justify|place|text-align|transform|translate|scale|rotate|columns?$|aspect)/
const FACET = [['type', /^(font|letter|line-height|text-transform|word)/], ['colour', /color|^background|^fill$|^stroke$|^filter$|blend|^opacity$/], ['space', /^(margin|padding|gap|row-gap|column-gap)/], ['surface', /^(border|box-shadow|outline|backdrop|mask)/], ['composition', LAYOUT]]
const EXAMPLE = `'quiet cards: .card { box-shadow: none }'`

/** Splits at a character, but not inside brackets, quotes or url(). */
function parts(text, at) {
  const out = ['']; let depth = 0, quote = null
  for (const c of text) {
    if (quote) { if (c === quote) quote = null } else if (/["']/.test(c)) quote = c; else if (/[([]/.test(c)) depth++; else if (/[)\]]/.test(c)) depth--
    if (c === at && !depth && !quote) out.push(''); else out[out.length - 1] += c
  }
  return out.map(s => s.trim()).filter(Boolean)
}
export function parseTries(text) {
  const out = [], bad = why => { throw new UserError(`${why}\nWrite it as: --try ${EXAMPLE}`) }
  if (/^\s*\[/.test(text)) { let j; try { j = JSON.parse(text) } catch (e) { throw new UserError(`The ideas are not valid JSON: ${e.message}`) } return j.flatMap(x => parseTries(typeof x === 'string' ? x : `${x.name}: ${x.css}`)) }
  let rest = text.replace(/\/\*[\s\S]*?\*\//g, '').trim(); if (!rest) bad('There is no idea to try.')
  while (rest) {
    const open = rest.indexOf('{'), close = rest.indexOf('}', open); if (open < 0 || close < 0) bad(`"${clip(rest, 60)}" has no { css }.`)
    let head = rest.slice(0, open).trim(); const body = rest.slice(open + 1, close); rest = rest.slice(close + 1).trim()
    if (/^@/.test(head)) bad('Rules such as @media do not work here. Ablate at another width with --width instead.')
    if (body.includes('{')) bad(`Nested rules do not work here: "${clip(body, 50)}".`)
    const named = head.match(/^([^:{}]+):\s+([\s\S]+)$/); if (named) { out.push({ name: named[1].trim(), rules: [] }); head = named[2].trim() }
    if (!head) bad(`"${clip(body, 40)}" has no selector in front of it.`)
    if (!out.length) out.push({ name: clip(`${head} { ${body.trim()} }`, 60), rules: [] })
    const css = [], helpers = []
    for (const d of parts(body, ';')) { const i = d.indexOf(':'), p = (i < 0 ? d : d.slice(0, i)).trim().toLowerCase().replace(/^recolor$/, 'recolour'), v = i < 0 ? '' : d.slice(i + 1).replace(/\s*!important\s*$/, '').trim()
      if (p in HELPERS) helpers.push([p, v]); else if (!v) bad(`"${clip(d, 40)}" is neither a declaration nor one of: ${Object.keys(HELPERS).join(', ')}.`); else css.push([p, v]) }
    if (!css.length && !helpers.length) bad(`The rule for "${clip(head, 40)}" is empty.`)
    out.at(-1).rules.push({ selector: head, css, helpers })
  }
  const text1 = r => `${r.selector} { ${[...r.css, ...r.helpers].map(([p, v]) => (v ? `${p}: ${v}` : p)).join('; ')} }`
  return out.map(t => ({ ...t, source: `${t.name}: ${t.rules.map(text1).join(' ')}` }))
}

/** Finds what the rules speak of, on the page. Runs once per idea. */
const look = ([rootSel, A, rules]) => {
  const root = document.querySelector(rootSel), rr = root.getBoundingClientRect(), out = { rules: [], classes: {} }
  for (const e of root.querySelectorAll('[class]')) for (const c of e.classList) out.classes[c] = (out.classes[c] || 0) + 1
  for (const r of rules) {
    const got = { hits: [], bad: [], from: {} }; out.rules.push(got)
    for (let s of r.parts) {
      const pseudo = s.match(/::?(before|after)$/)?.[1]; if (pseudo) s = s.replace(/::?(before|after)$/, '') || '*'
      const css = s.replace(/(^|[\s>+~,(])([se]\d+)(?![\w-])/g, (_, a, h) => `${a}[${A}="${h}"]`).replace(/:scope|&/g, rootSel)
      let found; try { found = [...document.querySelectorAll(css)].filter(e => root.contains(e)) } catch { got.bad.push(`"${s}" is not a valid selector`); continue }
      for (const e of found) { if (!e.hasAttribute(A)) continue; const b = e.getBoundingClientRect(); got.hits.push({ h: e.getAttribute(A), pseudo, tag: e.localName, r: [b.left - rr.left, b.top - rr.top, b.width, b.height] }) }
    }
    for (const [p, v] of r.css) if (!CSS.supports(p, v) && !p.startsWith('--')) got.bad.push(`"${p}: ${v}" is not valid CSS`)
  }
  window.__mpAb?.rest(false) // what is held still for the pictures is sticky all the same
  for (const [i, got] of out.rules.entries()) { const first = got.hits[0] && document.querySelector(`[${A}="${got.hits[0].h}"]`); if (first) { const cs = getComputedStyle(first, got.hits[0].pseudo ? '::' + got.hits[0].pseudo : null); for (const [p] of rules[i].css) got.from[p] = cs.getPropertyValue(p) } }
  window.__mpAb?.rest(true)
  return out
}

/** Every use of a colour near `from`, below the targets. Answers with overrides, the picture files to look into, and the colours that are there. */
const paints = ([A, handles, pairs]) => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 1; const g = cv.getContext('2d', { willReadFrequently: true }), memo = new Map()
  const rgba = c => { if (memo.has(c)) return memo.get(c); g.clearRect(0, 0, 1, 1); g.fillStyle = '#000'; g.fillStyle = c; g.fillRect(0, 0, 1, 1); const d = [...g.getImageData(0, 0, 1, 1).data]; memo.set(c, d); return d }
  const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  const lab = ([r, y, b]) => { [r, y, b] = [lin(r), lin(y), lin(b)]; const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * y + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * y + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * y + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s] }
  const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), P = pairs.map(([a, b]) => ({ a: rgba(a), b: rgba(b), la: lab(rgba(a)), lb: lab(rgba(b)) }))
  const turn = c => { const v = rgba(c); if (v[3] < 5) return null; const l = lab(v), p = P.map(p => ({ p, d: Math.hypot(l[0] - p.la[0], l[1] - p.la[1], l[2] - p.la[2]) })).filter(x => x.d < 0.03).sort((x, y) => x.d - y.d)[0]; if (!p) return null
    const [L, a, b] = l.map((x, i) => x - p.p.la[i] + p.p.lb[i]); return `oklab(${Math.max(0, Math.min(1, L)).toFixed(4)} ${a.toFixed(4)} ${b.toFixed(4)} / ${(v[3] / 255).toFixed(3)})` }
  const ONE = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'fill', 'stroke', 'stop-color', '-webkit-text-fill-color'], MANY = ['background-image', 'box-shadow']
  const css = [], files = [], tally = new Map(), seen = new Set(), todo = handles.map(h => document.querySelector(`[${A}="${h}"]`)).filter(Boolean)
  while (todo.length) {
    const e = todo.pop(); if (seen.has(e)) continue; seen.add(e); todo.push(...e.children)
    if (e.localName === 'use') { const q = e.href?.baseVal?.startsWith('#') && document.getElementById(e.href.baseVal.slice(1)); if (q) todo.push(q) } // a drawing kept elsewhere in the document
    for (const pseudo of [null, 'before', 'after']) {
      const cs = getComputedStyle(e, pseudo && '::' + pseudo), put = {}; if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue
      const box = pseudo ? null : e.getBoundingClientRect(), shape = e instanceof SVGElement
      for (const p of ONE) { if (/^(fill|stroke|stop)/.test(p) && !shape || p === 'color' && shape || /^border/.test(p) && !parseFloat(cs.getPropertyValue(p.replace('color', 'width')))) continue
        const v = cs.getPropertyValue(p); if (!v || v === 'none' || /^url/.test(v)) continue; const t = turn(v); if (t) put[p] = t
        if (box?.width && rgba(v)[3] > 20 && (p !== 'color' || [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim())) && !(shape && !/^(path|rect|circle|ellipse|polygon|polyline|line|text|tspan)$/.test(e.localName))) { const k = hex(rgba(v)); tally.set(k, (tally.get(k) || 0) + box.width * box.height) } }
      for (const p of MANY) { const v = cs.getPropertyValue(p); if (v === 'none') continue; let hit = false; const w = v.replace(/(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi, c => { const t = turn(c); if (t) hit = true; return t || c }); if (hit) put[p] = w
        const u = p === 'background-image' && v.match(/^url\("?([^")]+)"?\)$/)?.[1]; if (u) files.push({ url: u, prop: p, w: box?.width || 200, h: e, pseudo }) }
      if (Object.keys(put).length) css.push({ e, pseudo, css: put })
    }
    if (e.localName === 'img' && e.currentSrc && e.getBoundingClientRect().width) files.push({ url: e.currentSrc, prop: 'content', w: e.getBoundingClientRect().width, h: e })
  }
  let n = Math.max(window.__mpN || 0, 0); const handle = e => { if (!e.hasAttribute(A)) { n++; e.setAttribute(A, 'e' + n); window.__mpN = n } return e.getAttribute(A) }
  return { css: css.map(c => ({ h: handle(c.e), ...(c.pseudo && { pseudo: c.pseudo }), css: c.css })), files: files.map(f => ({ ...f, h: handle(f.h), pseudo: f.pseudo || undefined })), pairs: P.map(p => ({ a: p.a, la: p.la, lb: p.lb, ok: true })), tally: [...tally].sort((a, b) => b[1] - a[1]).slice(0, 8).map(t => t[0]) }
}

/** The bytes of a picture the page has already loaded, without asking the site again where that can be avoided. */
async function bytes(page, url) {
  if (url.startsWith('data:')) { const i = url.indexOf(','); return { type: url.slice(5, i), buf: /;base64/.test(url.slice(0, i)) ? Buffer.from(url.slice(i + 1), 'base64') : Buffer.from(decodeURIComponent(url.slice(i + 1))) } }
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Page.enable'); const { frameTree } = await cdp.send('Page.getResourceTree'), known = frameTree.resources.find(r => r.url === url)
    const { content, base64Encoded } = await cdp.send('Page.getResourceContent', { frameId: frameTree.frame.id, url }); return { type: known?.mimeType || '', buf: Buffer.from(content, base64Encoded ? 'base64' : 'utf8') }
  } catch { const s = await page.evaluate(async u => { try { const r = await fetch(u, { cache: 'force-cache' }), b = new Uint8Array(await r.arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode(...b.subarray(i, i + 8192)); return { type: r.headers.get('content-type') || '', b: btoa(t) } } catch { return null } }, url); return s && { type: s.type, buf: Buffer.from(s.b, 'base64') } } finally { await cdp.detach().catch(() => {}) }
}
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', blue: '#0000ff', green: '#008000', yellow: '#ffff00', orange: '#ffa500', grey: '#808080', gray: '#808080', pink: '#ffc0cb', purple: '#800080' }
/** The same picture with one colour turned into another, as a data: address. Null when it has none of that colour. */
async function repaint(file, got, pairs, { lab, unlab }) {
  const flat = /svg/.test(got.type) || /^\s*<(\?xml|svg|!)/.test(got.buf.subarray(0, 60).toString()), near = c => { const l = lab(c); let best = null, far = flat ? 0.03 : 0.045; // soft edges in a photograph need more leeway
    for (const p of pairs) { const d = Math.hypot(l[0] - p.la[0], l[1] - p.la[1], l[2] - p.la[2]); if (d < far) { far = d; best = p } } return best && unlab(l.map((v, i) => v - best.la[i] + best.lb[i])) }
  if (flat) {
    let hits = 0; const to = c => { const v = near(c); if (!v) return null; hits++; return '#' + v.map(x => Math.round(x).toString(16).padStart(2, '0')).join('') }, six = h => (h.length < 7 ? '#' + [...h.slice(1, 4)].map(x => x + x).join('') : h.slice(0, 7)), rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
    const text = got.buf.toString('utf8').replace(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi, h => to(rgb(six(h))) || h).replace(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)([^)]*)\)/gi, (m, r, g, b, a) => { const v = near([+r, +g, +b]); if (!v) return m; hits++; return `rgb(${v.map(Math.round).join(',')}${a})` })
      .replace(/color\(display-p3\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)([^)]*)\)/gi, (m, r, g, b) => to([r, g, b].map(v => v * 255)) || m).replace(/((?:fill|stroke|stop-color)\s*[=:]\s*["']?)([a-z]+)\b/gi, (m, p, n) => (NAMED[n.toLowerCase()] ? p + (to(rgb(NAMED[n.toLowerCase()])) || n) : m))
    return hits ? `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}` : null
  }
  const { data, info } = await sharp(got.buf).resize({ width: Math.min(2000, Math.ceil(file.w * 1.5)), withoutEnlargement: true }).ensureAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }), memo = new Map(); let hits = 0
  for (let i = 0; i < data.length; i += 4) { if (data[i + 3] < 8) continue; const k = data[i] << 16 | data[i + 1] << 8 | data[i + 2]; let v = memo.get(k); if (v === undefined) memo.set(k, v = near([data[i], data[i + 1], data[i + 2]])); if (v) { hits++; data[i] = v[0]; data[i + 1] = v[1]; data[i + 2] = v[2] } }
  return hits > info.width * info.height * 0.0005 ? `data:image/png;base64,${(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer()).toString('base64')}` : null
}

/** What cuts a thing off: the nearest box around it that hides overflow, the section's edge or the window's. */
const cutters = ([rootSel, A, handles]) => {
  const root = document.querySelector(rootSel), rr = root.getBoundingClientRect(), get = h => document.querySelector(`[${A}="${h}"]`), rel = b => [b.left - rr.left, b.top - rr.top, b.right - b.left, b.bottom - b.top]
  const full = e => { let b = e.getBoundingClientRect(); b = { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; if (e instanceof SVGElement || /hidden|clip/.test(getComputedStyle(e).overflowX)) return b; for (const k of e.children) { const q = k.getBoundingClientRect(); if (!q.width || !q.height) continue; const f = full(k); b = { left: Math.min(b.left, f.left), top: Math.min(b.top, f.top), right: Math.max(b.right, f.right), bottom: Math.max(b.bottom, f.bottom) } } return b }
  const hides = e => /hidden|clip|auto|scroll/.test(getComputedStyle(e).overflowX + getComputedStyle(e).overflowY) || getComputedStyle(e).clipPath !== 'none' || /paint|strict|content/.test(getComputedStyle(e).contain)
  return handles.map(h => {
    const e = get(h), up = []; for (let q = e.parentElement; q && root.contains(q); q = q.parentElement) if (hides(q)) up.push(q)
    const over = (b, c) => Math.max(c.left - b.left, c.top - b.top, b.right - c.right, b.bottom - c.bottom) > 4, view = { left: Math.max(rr.left, 0), top: rr.top, right: Math.min(rr.right, innerWidth), bottom: rr.bottom }, b = full(e)
    let by = up.find(q => over(b, q.getBoundingClientRect())), what = [e]; if (!by && over(b, view)) by = root
    if (!by && hides(e) && e.children.length) { const k = [...e.children].filter(k => k.getBoundingClientRect().width && getComputedStyle(k).visibility === 'visible'), kids = k.map(full), c = e.getBoundingClientRect(); if (kids.some(q => over(q, c))) { by = e; what = k.filter((_, i) => over(kids[i], c)) } } // the box itself does the cutting
    const c = by === root ? view : by?.getBoundingClientRect(); return { h, by: by?.getAttribute(A), root: by === root, box: c && rel(c), what: what.map(w => ({ h: w.getAttribute(A), full: rel(full(w)), own: rel(w.getBoundingClientRect()), scale: parseFloat(getComputedStyle(w).scale) || 1 })), up: up.map(q => q.getAttribute(A)) }
  })
}
const cap = s => s[0].toUpperCase() + s.slice(1), middle = a => [...a].sort((p, q) => p - q)[a.length >> 1]

/** Returns tries(F) for the engine. What does not match or is not CSS is said in `notes` and left out; only if nothing is left does it throw, unless some came from an earlier run (`stored`). */
export function compile(page, root, tries, { lab, unlab }) {
  const notes = [], run = async F => {
    const list = []
    for (const t of tries) {
      const say = s => notes.push(`"${t.name}": ${s}`), found = await page.evaluate(look, [root, ATTR, t.rules.map(r => ({ parts: parts(r.selector, ','), css: r.css }))])
      const names = Object.entries(found.classes).filter(([c]) => /^[a-zA-Z][\w-]*$/.test(c)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c]) => '.' + c), targets = [], props = [], places = [], crops = [], scope = new Set(), of = new Set(); let ok = true, layout = false, strong = null
      for (const [i, r] of t.rules.entries()) {
        const f = found.rules[i], hits = [...new Map(f.hits.map(h => [h.h + (h.pseudo || ''), h])).values()]
        if (f.bad.length) { say(`${f.bad.join('; ')}. Not tried.`); ok = false; break }
        if (!hits.length) { say(`"${r.selector}" matches nothing in this section, so it was not tried.${names.length ? ` Classes here: ${names.join(' ')}.` : ' Nothing here has a class; use tags or handles.'}`); ok = false; break }
        const hs = [...new Set(hits.map(h => h.h))]; for (const h of hs) { of.add(h); scope.add(h) }
        if (r.css.length) { for (const h of hits) targets.push({ h: h.h, ...(h.pseudo && { pseudo: h.pseudo }), css: Object.fromEntries(r.css) }); for (const [p, v] of r.css) { props.push({ prop: p, from: clip(f.from[p] || '', 80), to: v }); if (LAYOUT.test(p)) layout = true } }
        for (const [name, arg] of r.helpers) {
          if (name === 'hide') { for (const h of hits) targets.push({ h: h.h, ...(h.pseudo && { pseudo: h.pseudo }), css: { visibility: 'hidden' } }); for (const h of hs) for (const k of F.under(F.els.find(e => e.h === h) || { kids: [] })) if (k.get('visibility') !== 'hidden') targets.push({ h: k.h, css: { visibility: 'hidden' } }); props.push({ prop: 'visibility', from: 'visible', to: 'hidden' }) }
          if (name === 'recolour') {
            const pairs = arg.split(/,(?![^(]*\))/).map(p => p.split(/\s*(?:>|->|→)\s*/).map(s => s.trim())); if (!arg || pairs.some(p => p.length !== 2 || !p[0] || !p[1])) { say(`recolour needs two colours, such as recolour: #f4ecdf > #ffd23f. Not tried.`); ok = false; break }
            const wrong = await page.evaluate(cs => cs.filter(c => !CSS.supports('color', c)), pairs.flat()); if (wrong.length) { say(`${wrong.join(', ')} ${wrong.length > 1 ? 'are' : 'is'} not a colour. Not tried.`); ok = false; break }
            const p = await page.evaluate(paints, [ATTR, hs, pairs]); let lost = 0, n = p.css.length; targets.push(...p.css)
            for (const file of [...new Map(p.files.map(x => [x.h + x.prop + (x.pseudo || ''), x])).values()].slice(0, 24)) { const got = await bytes(page, file.url); if (!got) { lost++; continue } let url; try { url = await repaint(file, got, p.pairs, { lab, unlab }) } catch { lost++; continue } if (url) { n++; targets.push({ h: file.h, ...(file.pseudo && { pseudo: file.pseudo }), css: { [file.prop]: `url("${url}")` } }) } }
            if (!n) { say(`nothing in "${r.selector}" has a colour near ${pairs.map(p => p[0]).join(' or ')}, so it was not tried.${p.tally.length ? ` Its largest colours: ${p.tally.join(' ')}.` : p.files.length ? ' Its colours are inside picture files.' : ''}`); ok = false; break }
            if (lost) say(`${lost} picture file${lost > 1 ? 's' : ''} could not be read and kept ${lost > 1 ? 'their' : 'its'} colours.`)
            for (const [a, b] of pairs) props.push({ prop: 'colour', from: a, to: b })
          }
          if (name === 'fit' || name === 'uncrop') {
            const pad = parseFloat(arg) >= 0 ? parseFloat(arg) : 16, cuts = await page.evaluate(cutters, [root, ATTR, hs]), cut = cuts.filter(c => c.by); layout = true
            if (!cut.length) { say(`nothing cuts "${r.selector}" off, so there is nothing to ${name}. Not tried.`); ok = false; break }
            if (cut.length < cuts.length) say(`${cut.length} of the ${cuts.length} things matched are cut by an edge; the others stay as they are (a picture can also be cropped inside its own file).`)
            for (const c of cut) {
              for (const w of c.what) scope.add(w.h)
              if (name === 'uncrop') { for (const h of new Set([c.by, ...c.up])) targets.push({ h, css: { overflow: 'visible', 'clip-path': 'none', contain: 'none', 'mask-image': 'none' } }); if (c.root) say('the section\'s own edge cuts it, and the picture ends there, so little will show.'); continue }
              const x = Math.min(...c.what.map(w => w.full[0])), y = Math.min(...c.what.map(w => w.full[1])), X = Math.max(...c.what.map(w => w.full[0] + w.full[2])), Y = Math.max(...c.what.map(w => w.full[1] + w.full[3])), [bx, by, bw, bh] = c.box
              const l = Math.max(x, bx + (x < bx ? pad : 0)), tp = Math.max(y, by + (y < by ? pad : 0)), rt = Math.min(X, bx + bw - (X > bx + bw ? pad : 0)), bt = Math.min(Y, by + bh - (Y > by + bh ? pad : 0)) // stays in the part of its box that it already had
              places.push({ els: c.what.map(w => ({ h: w.h, scale: w.scale, past: [w.own[0] - w.full[0], w.own[1] - w.full[1], w.full[0] + w.full[2] - w.own[0] - w.own[2], w.full[1] + w.full[3] - w.own[1] - w.own[3]] })), into: R => { const q = R(c.by); return { x: l + (q ? q.x - (c.root ? 0 : bx) : 0), y: tp + (q ? q.y - (c.root ? 0 : by) : 0), w: Math.max(8, rt - l), h: Math.max(8, bt - tp) } } })
              targets.push(...c.what.map(w => ({ h: w.h, css: { 'max-width': 'none' } })))
            }
            props.push({ prop: 'overflow', from: 'cut by the edge', to: name === 'fit' ? `whole, ${pad}px clear` : 'visible' })
          }
          if (name === 'even') {
            layout = true; const one = hs.length === 1 && F.els.find(e => e.h === hs[0]), items = one ? one.kids.filter(F.flow).filter(k => k.r[2] > 24 && k.r[3] > 16) : []
            if (one && items.length < 2) { say(`"${r.selector}" is one thing without parts to even out. Point at the container of the items, or at all of them. Not tried.`); ok = false; break }
            if (one) { const e = evenGrid(F, { el: one, items }); targets.push(...e.targets.map(x => ({ h: x.el.h, css: x.css }))); crops.push(...e.crops); for (const k of items) scope.add(k.h); props.push({ prop: 'grid-template', from: 'mixed', to: `${e.columns} equal columns` }) } else {
              const size = h => Math.sqrt(h.r[2] * h.r[3]), mid = middle(hits.map(size)); for (const h of hits) if (size(h) > 1) targets.push({ h: h.h, css: { scale: String(+(mid / size(h)).toFixed(3)), 'transform-box': 'fill-box', 'transform-origin': 'center' } }); props.push({ prop: 'scale', from: `${Math.round(Math.min(...hits.map(size)))} to ${Math.round(Math.max(...hits.map(size)))}px`, to: `all ${Math.round(mid)}px` }) }
          }
        }
        if (!ok) break
      }
      if (!ok) continue
      const vote = props.map(p => (p.prop === 'colour' ? 'colour' : FACET.find(([, re]) => re.test(p.prop))?.[0] || (/visib|overflow/.test(p.prop) ? 'composition' : 'detail')))
      list.push({ key: `try:${t.name}`, own: true, origin: 'agent', facet: FACET.map(f => f[0]).concat('detail').sort((a, b) => vote.filter(v => v === b).length - vote.filter(v => v === a).length)[0], title: cap(t.name), why: 'Your own idea.', source: t.source, count: of.size, selector: clip(t.rules.map(r => r.selector).join(', '), 90), of: [...of], probe: [...of], props, targets, places, crops, scope: [...scope], about: layout && scope.size <= 12 ? [...scope] : [], strong: true, ...(layout && { hold: 'parent' }) })
    }
    if (!list.length && !tries.some(t => t.stored)) throw new UserError(notes.join('\n'))
    return { list }
  }
  run.notes = notes; return run
}
