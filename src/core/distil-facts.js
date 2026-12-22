// What a section looks like in facts rather than pixels: every visible text, box and picture with its place and style.
// Taken once from the live page; `explain` compares a rewrite with them and says what is off and which property to look at.
import { PROPS } from './distil-page.js'
import { clip } from './util.js'

const AT = Object.fromEntries(PROPS.map((p, i) => [p, i])), r1 = n => Math.round(n * 10) / 10
const rgba = c => { const m = c?.match(/^rgba?\(([^)]+)\)$/); if (!m) return c === 'transparent' ? [0, 0, 0, 0] : null; const v = m[1].split(/[\s,/]+/).map(Number); return [v[0], v[1], v[2], v[3] ?? 1] }
const hex = c => { const v = rgba(c); if (!v) return c; const h = '#' + v.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, '0')).join(''); return v[3] < 0.995 ? `${h} at ${Math.round(v[3] * 100)}%` : h }
const px = v => parseFloat(v) || 0
const MEDIA = /^(IMG|VIDEO|CANVAS|IFRAME|svg|INPUT|TEXTAREA|SELECT|OBJECT|EMBED)$/

/** Facts of one width, from a snapshot made by the page library. frozen: ids of things only a running page can draw. */
export function facts(snap, { frozen = [], blank = [] } = {}) {
  const P = (cs, p) => snap.pool[cs[AT[p]]], by = new Map(snap.nodes.map(n => [n.id, n])), items = [], [W, H] = snap.size, soft = new Set(frozen.map(Number))
  const inside = r => r[2] > 0.4 && r[3] > 0.4 && r[0] < W + 1 && r[0] + r[2] > -1 && r[1] < H + 1 && r[1] + r[3] > -1
  const skin = cs => {
    const s = {}, bg = P(cs, 'background-color'), img = P(cs, 'background-image'), side = ['top', 'right', 'bottom', 'left'].map(k => px(P(cs, `border-${k}-width`)) && !/none|hidden/.test(P(cs, `border-${k}-style`)) && rgba(P(cs, `border-${k}-color`))?.[3] !== 0 ? `${px(P(cs, `border-${k}-width`))}px ${hex(P(cs, `border-${k}-color`))}` : '')
    if (rgba(bg)?.[3] !== 0 && P(cs, 'background-clip') !== 'text') s.background = hex(bg)
    if (img !== 'none' && P(cs, 'background-clip') !== 'text') s.image = /gradient/.test(img) ? 'a gradient' : 'an image'
    if (side.some(Boolean)) { s.border = new Set(side).size === 1 ? side[0] : ['top', 'right', 'bottom', 'left'].map((k, i) => side[i] && `${k} ${side[i]}`).filter(Boolean).join(', ') }
    if (P(cs, 'box-shadow') !== 'none') s.shadow = P(cs, 'box-shadow')
    if (Object.keys(s).length || P(cs, 'overflow-x') !== 'visible') { const r = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(k => P(cs, `border-${k}-radius`)); if (r.some(x => px(x))) s.radius = new Set(r).size === 1 ? r[0] : r.join(' ') }
    return s
  }
  const go = (id, dim, clipBox, adrift = false) => { // adrift: placed by position, not by what stands above it in its box
    const n = by.get(id); if (!n) return
    const cs = n.cs, o = dim * parseFloat(P(cs, 'opacity')); if (P(cs, 'display') === 'none' || o < 0.02) return
    const seen = P(cs, 'visibility') === 'visible', cls = (n.attrs?.class || '').trim(), was = items.length; adrift ||= id !== snap.root && /absolute|fixed/.test(P(cs, 'position'))
    const put = x => items.push({ ...x, ...(adrift && { adrift }), id, tag: n.tag.toLowerCase(), cls: clip(cls, 90), ...(o < 0.98 && { opacity: r1(o * 10) / 10 }) })
    const cut = r => { const x0 = Math.max(r[0], clipBox[0]), y0 = Math.max(r[1], clipBox[1]), x1 = Math.min(r[0] + r[2], clipBox[2]), y1 = Math.min(r[1] + r[3], clipBox[3]); return x1 - x0 > 0.4 && y1 - y0 > 0.4 }
    if (seen && inside(n.rect) && cut(n.rect)) {
      if (MEDIA.test(n.tag)) blank.includes(id) || put({ k: 'media', r: n.rect.map(r1), s: skin(cs), ...(soft.has(id) && { soft: true }) })
      else { const s = skin(cs); if (Object.keys(s).length && (Object.keys(s).length > 1 || !s.radius)) put({ k: 'box', r: n.rect.map(r1), s }) }
    }
    for (const [p, c] of Object.entries(n.pseudo || {})) { const s = skin(c); if (Object.keys(s).length > (s.radius ? 1 : 0)) items.push({ k: 'pseudo', p, r: n.rect.map(r1), s, tag: n.tag.toLowerCase(), cls: clip(cls, 90) }) }
    const hide = P(cs, 'overflow-x') !== 'visible' || P(cs, 'overflow-y') !== 'visible', box = hide ? [Math.max(clipBox[0], n.rect[0]), Math.max(clipBox[1], n.rect[1]), Math.min(clipBox[2], n.rect[0] + n.rect[2]), Math.min(clipBox[3], n.rect[1] + n.rect[3])] : clipBox
    const boxed = items.slice(was).some(i => i.k === 'box')
    for (const k of n.kids || []) {
      if (typeof k !== 'object') { go(k, o, box, adrift && !boxed); continue }
      if (!k.r || !seen || !inside(k.r) || !cut(k.r)) continue
      const t = k.text.replace(/\s+/g, ' ').trim(); if (!t) continue
      const fill = P(cs, '-webkit-text-fill-color') || P(cs, 'color'), size = px(P(cs, 'font-size')), track = P(cs, 'letter-spacing')
      put({ k: 'text', t, r: k.r.slice(0, 4).map(r1), lines: k.r[4] || 1, font: { family: P(cs, 'font-family').split(',')[0].replace(/["']/g, '').trim(), size: r1(size), weight: P(cs, 'font-weight'), style: P(cs, 'font-style'), leading: P(cs, 'line-height') === 'normal' ? 'normal' : r1(px(P(cs, 'line-height'))),
        tracking: track === 'normal' ? 0 : Math.round(px(track) * 100) / 100, colour: P(cs, 'background-clip') === 'text' && rgba(fill)?.[3] === 0 ? 'a gradient' : hex(fill), case: P(cs, 'text-transform') } })
    }
  }
  go(snap.root, 1, [-1e5, -1e5, 1e5, 1e5])
  return { width: snap.width, size: snap.size.map(r1), items }
}

/** Facts for every width of a capture, keyed by width. Texts that read differently from width to width (tickers, clocks) are marked as live. */
export function allFacts(m) {
  const blank = Object.keys(m.svgs).filter(i => !/<(path|rect|circle|ellipse|line|poly|text|image|use|foreignObject)/i.test(m.svgs[i].html.replace(/<defs[\s\S]*?<\/defs>/g, ''))).map(Number)
  const out = Object.fromEntries(m.snaps.map(s => [s.width, { top: s.top || 0, ...facts(s, { frozen: Object.keys(m.frozen[s.width] || {}), blank }) }])), said = new Map()
  for (const f of Object.values(out)) { const n = new Map(); for (const i of f.items) if (i.k === 'text') { const k = `${i.id}.${n.get(i.id) || 0}`; n.set(i.id, (n.get(i.id) || 0) + 1); i.key = k; (said.get(k) ?? said.set(k, new Set()).get(k)).add(i.t) } }
  for (const f of Object.values(out)) for (const i of f.items) { if (i.key && said.get(i.key).size > 1) i.live = true; delete i.key; delete i.id }
  // In a rolling counter some digits happen to stand still; they belong to it all the same.
  for (const f of Object.values(out)) for (let again = true; again;) { again = false
    for (const i of f.items) if (i.k === 'text' && !i.live && i.t.length < 4 && f.items.some(l => l.live && Math.abs(l.r[0] + l.r[2] / 2 - i.r[0] - i.r[2] / 2) < 1.2 * (l.r[3] + i.r[3]) / 2 && Math.abs(l.r[1] - i.r[1]) < 1.6 * l.r[3])) i.live = again = true }
  return out
}

/** The colours and type styles of a section, most used first. */
export function summary(f) {
  const ink = new Map(), fill = new Map(), type = new Map(), add = (m, k, n) => k && !/gradient/.test(k) && m.set(k, (m.get(k) || 0) + n)
  for (const i of f.items) {
    if (i.k === 'text') { add(ink, i.font.colour, i.t.length); const { family, size, weight, leading, tracking } = i.font, k = [family, size, weight, leading, tracking].join('|'), e = type.get(k) ?? type.set(k, { family, size, weight: +weight, leading: leading === 'normal' ? 'normal' : Math.round(leading / size * 100) / 100, tracking: Math.round(tracking / size * 1000) / 1000, chars: 0, sample: clip(i.t, 40) }).get(k); e.chars += i.t.length }
    else add(fill, i.s?.background, Math.max(0, i.r[2] * i.r[3]))
  }
  const top = (m, role, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([colour]) => ({ colour, role }))
  return { palette: [...top(fill, 'fill', 6), ...top(ink, 'text', 6)], type: [...type.values()].sort((a, b) => b.size - a.size).slice(0, 12) }
}

// ---- comparing

/** Pairs up what is the same thing on both sides: texts by their words, boxes and pictures by kind, look and place. */
function pair(A, B) {
  const pairs = [], usedB = new Set(), left = [], key = t => t.toLowerCase().replace(/[^\p{L}\p{N}%$€£.]+/gu, '')
  const byText = new Map(); B.forEach((b, i) => { if (b.k === 'text') { const k = key(b.t); (byText.get(k) ?? byText.set(k, []).get(k)).push(i) } })
  // The same words several times on both sides (code, table cells): first with first, second with second, however far things have moved.
  const mine = new Map(); for (const a of A) if (a.k === 'text') { const k = key(a.t); (mine.get(k) ?? mine.set(k, []).get(k)).push(a) }
  for (const [k, l] of mine) { const m = byText.get(k); if (l.length > 1 && m?.length === l.length) l.forEach((a, i) => { usedB.add(m[i]); pairs.push([a, B[m[i]]]) }); else l.once = true }
  for (const a of A) if (a.k === 'text' && mine.get(key(a.t)).once) { const l = (byText.get(key(a.t)) || []).filter(i => !usedB.has(i)); if (!l.length) { left.push(a); continue }
    const i = l.reduce((x, y) => Math.abs(B[y].r[1] - a.r[1]) + Math.abs(B[y].r[0] - a.r[0]) < Math.abs(B[x].r[1] - a.r[1]) + Math.abs(B[x].r[0] - a.r[0]) ? y : x); usedB.add(i); pairs.push([a, B[i]]) }
  // Text split differently ("Get" + "started" against "Get started") is still there; only its style can be compared.
  const missing = [], restB = B.map((b, i) => [b, i]).filter(([b, i]) => b.k === 'text' && !usedB.has(i)), used = new Set()
  for (const a of left) { const k = key(a.t), hit = k && (restB.find(([b]) => key(b.t).includes(k)) || restB.find(([b]) => key(b.t) && k.includes(key(b.t)))); if (hit) { pairs.push([a, hit[0], 'part']); used.add(hit[1]) } else if (k) missing.push(a) }
  const extra = restB.filter(([, i]) => !used.has(i)).map(([b]) => b)
  // Boxes and pictures have probably moved along with the words next to them in the document.
  const place = new Map(A.map((a, i) => [a, i])), words = pairs.filter(p => p[2] !== 'part').map(([a, b]) => [place.get(a), b.r[0] - a.r[0], b.r[1] - a.r[1], a]).sort((x, y) => x[0] - y[0])
  const shift = new Map(), drift = a => { if (!shift.has(a)) { const i = place.get(a), w = words.length ? words.reduce((x, y) => Math.abs(y[0] - i) + Math.hypot(y[3].r[0] - a.r[0], y[3].r[1] - a.r[1]) / 40 < Math.abs(x[0] - i) + Math.hypot(x[3].r[0] - a.r[0], x[3].r[1] - a.r[1]) / 40 ? y : x) : [0, 0, 0]; shift.set(a, [w[1], w[2]]) } return shift.get(a) }
  const close = (a, b) => { const [sx, sy] = drift(a), dw = Math.abs(a.r[2] - b.r[2]) / Math.max(a.r[2], b.r[2], 1), dh = Math.abs(a.r[3] - b.r[3]) / Math.max(a.r[3], b.r[3], 1), far0 = Math.hypot(a.r[0] + a.r[2] / 2 - b.r[0] - b.r[2] / 2, a.r[1] + a.r[3] / 2 - b.r[1] - b.r[3] / 2), d = Math.min(far0, 4 + Math.hypot(a.r[0] + sx + a.r[2] / 2 - b.r[0] - b.r[2] / 2, a.r[1] + sy + a.r[3] / 2 - b.r[1] - b.r[3] / 2))
    return dw + dh + d / 160 + (a.s.background !== b.s.background ? 0.25 : 0) + (!!a.s.image !== !!b.s.image ? 0.25 : 0) + (a.s.radius !== b.s.radius ? 0.1 : 0) }
  for (const kinds of [['media'], ['box'], ['pseudo', 'box']]) {
    const as = A.filter(a => kinds[0] === a.k && !pairs.some(p => p[0] === a)), bs = B.filter(b => kinds.includes(b.k) && !usedB.has(B.indexOf(b))), cand = []
    for (const a of as) for (const b of bs) { const c = close(a, b); if (c < 1.6) cand.push([c, a, b]) }
    const da = new Set(), db = new Set(); for (const [, a, b] of cand.sort((x, y) => x[0] - y[0])) if (!da.has(a) && !db.has(b)) { da.add(a); db.add(b); usedB.add(B.indexOf(b)); pairs.push([a, b]) }
    missing.push(...as.filter(a => !da.has(a) && a.k !== 'pseudo'))
  }
  extra.push(...B.filter((b, i) => b.k !== 'text' && b.k !== 'pseudo' && !usedB.has(i)))
  return { pairs, missing, extra }
}

const over = (a, b, i) => Math.min(a[i] + a[i + 2], b[i] + b[i + 2]) - Math.max(a[i], b[i]) // shared length along x (0) or y (1)
const holds = (a, b) => a !== b && a[0] <= b[0] + 1 && a[1] <= b[1] + 1 && a[0] + a[2] >= b[0] + b[2] - 1 && a[1] + a[3] >= b[1] + b[3] - 1 && a[2] * a[3] > b[2] * b[3] * 1.02
const n1 = v => String(r1(v))
/** Any computed colour as [r, g, b, alpha%] in sRGB. Browsers leave wide-gamut and mixed colours as color(<space> r g b). */
export function channels(c) {
  let m = String(c).match(/#(..)(..)(..)(?: at (\d+)%)?/); if (m) return [1, 2, 3].map(i => parseInt(m[i], 16)).concat(+(m[4] ?? 100))
  m = String(c).match(/color\((srgb|display-p3) ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: ?\/ ?([\d.]+))?\)/); if (!m) return null
  let v = m.slice(2, 5).map(Number); const line = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4, curve = x => x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055
  if (m[1] === 'display-p3') { const [r, g, b] = v.map(line); v = [1.2249 * r - 0.2249 * g, -0.0421 * r + 1.0421 * g, -0.0196 * r - 0.0786 * g + 1.0983 * b].map(x => curve(Math.max(0, x))) }
  return v.map(x => Math.round(Math.min(1, x) * 255)).concat(Math.round((m[5] ?? 1) * 100))
}
const far = (a, b) => { if (a === b) return 0; const x = channels(a), y = channels(b); return x && y ? Math.max(...x.map((v, i) => Math.abs(v - y[i]))) : 99 }

/** Findings for one width: [{what, fix, weight, items:[candidate or original item]}], causes rather than consequences. */
export function explain(orig, cand) {
  // Numbers that count up by themselves cannot be held against anyone, on either side.
  const live = orig.items.filter(i => i.live), near = i => live.some(l => Math.abs(l.r[1] + l.r[3] / 2 - i.r[1] - i.r[3] / 2) < l.r[3] && Math.abs(l.r[0] + l.r[2] / 2 - i.r[0] - i.r[2] / 2) < l.r[2] + 40) || live.some(l => l.t === i.t)
  const { pairs, missing, extra: more } = pair(orig.items.filter(i => !i.live), cand.items), extra = more.filter(i => !(i.k === 'text' && i.t.length < 13 && near(i))), out = [], say = (key, what, prop, weight, o, c) => out.push({ key, what, prop, weight, o, c })
  const area = i => Math.sqrt(Math.max(1, i.r[2] * i.r[3])), whole = pairs.filter(p => p[2] !== 'part')
  for (const a of missing) say(`missing|${a.k}`, a.k === 'text' ? 'this text is not in your version' : a.k === 'media' ? 'this picture or icon is not in your version' : `this box is not in your version (${Object.values(a.s).join(', ')})`, '', 40 + area(a), a, null)
  for (const b of extra) say(`extra|${b.k}`, b.k === 'text' ? 'this text is not in the original' : b.k === 'media' ? 'this picture is not in the original' : `this box is not in the original (${Object.values(b.s).join(', ')})`, '', 25 + area(b) / 2, null, b)

  // Type and skin: like for like
  for (const [a, b] of pairs) if (a.k === 'text') {
    const f = a.font, g = b.font, w = 6 + Math.min(40, area(a) / 8), d = (p, x, y, m) => say(`${p}|${x}|${y}`, `${p} ${x}, should be ${y}`, p, w * m, a, b)
    if (Math.abs(f.size - g.size) > 0.26) d('font-size', `${g.size}px`, `${f.size}px`, 2.5)
    if (f.weight !== g.weight) d('font-weight', g.weight, f.weight, 1.4)
    if (f.family.toLowerCase() !== g.family.toLowerCase()) d('font-family', g.family, f.family, 1.2)
    if (f.style !== g.style) d('font-style', g.style, f.style, 1)
    const still = a.r.every((v, i) => Math.abs(v - b.r[i]) < 1) // a line-height that moves nothing is not worth a remark
    if (!still && a.lines + b.lines > 2 && f.leading !== g.leading && !(Math.abs(f.leading - g.leading) <= 0.5) && !(Math.abs(f.size - g.size) > 0.26 && Math.abs(f.leading / f.size - g.leading / g.size) < 0.01)) d('line-height', g.leading === 'normal' ? 'normal' : `${g.leading}px`, f.leading === 'normal' ? 'normal' : `${f.leading}px (${Math.round(f.leading / f.size * 100) / 100})`, 1.6)
    if (Math.abs(f.tracking - g.tracking) > 0.05 && !(Math.abs(f.size - g.size) > 0.26 && Math.abs(f.tracking / f.size - g.tracking / g.size) < 0.002)) d('letter-spacing', `${g.tracking}px`, `${f.tracking}px (${Math.round(f.tracking / f.size * 1000) / 1000}em)`, 1.1)
    if (far(f.colour, g.colour) > 7) d('color', g.colour, f.colour, 0.6 + Math.min(1.4, far(f.colour, g.colour) / 90))
    if (f.case !== g.case) d('text-transform', g.case, f.case, 1.5)
  } else {
    const s = a.s, t = b.s, w = 5 + Math.min(45, area(a) / 10), d = (p, x, y, m, prop = p) => say(`${p}|${x}|${y}`, `${p} ${x || 'none'}, should be ${y || 'none'}`, prop, w * m, a, b)
    if (a.k === 'media' && a.soft) continue
    if ((s.background || t.background) && far(s.background, t.background) > 5 && !(s.image && t.image)) d('background', t.background, s.background, 1.5)
    if (s.image !== t.image) d('background-image', t.image, s.image, 1.3)
    if (s.border !== t.border && !(s.border && t.border && s.border.replace(/#.*/, '') === t.border.replace(/#.*/, '') && far(s.border, t.border) <= 5)) d('border', t.border, s.border, 0.8)
    if (s.radius !== t.radius && Math.abs(px(s.radius) - px(t.radius)) > 0.5 && !(px(s.radius) * 2 >= Math.min(a.r[2], a.r[3]) && px(t.radius) * 2 >= Math.min(b.r[2], b.r[3]))) d('border-radius', t.radius, s.radius, 0.7)
    if (s.shadow !== t.shadow && !(s.shadow && t.shadow && s.shadow.replace(/[\d.]+/g, '') === t.shadow.replace(/[\d.]+/g, '') && s.shadow.match(/[\d.]+/g).every((v, i) => Math.abs(v - t.shadow.match(/[\d.]+/g)[i]) < 1))) d('box-shadow', t.shadow ? 'different' : 'none', s.shadow || 'none', 0.7)
  }
  for (const [a, b] of whole) if (Math.abs((a.opacity ?? 1) - (b.opacity ?? 1)) > 0.03) say(`opacity|${b.opacity ?? 1}|${a.opacity ?? 1}`, `opacity ${b.opacity ?? 1}, should be ${a.opacity ?? 1}`, 'opacity', 10, a, b)

  // Place. Each thing is judged against its neighbours, so one wrong margin is reported once and not for everything below it.
  const at = new Map(whole), R = [0, 0, ...orig.size], Q = [0, 0, ...cand.size], name = i => i.k === 'text' ? `"${clip(i.t, 28)}"` : i.k === 'media' ? 'the picture' : 'the box'
  const solid = whole.filter(([a]) => a.k !== 'pseudo')
  const slack = (a, b) => { const l = solid.filter(([c]) => holds(a.r, c.r) && !c.adrift); return l.length ? (b.r[1] + b.r[3] - Math.max(...l.map(p => p[1].r[1] + p[1].r[3]))) - (a.r[1] + a.r[3] - Math.max(...l.map(p => p[0].r[1] + p[0].r[3]))) : 1e3 }
  for (const [a, b] of solid) {
    let box = null; for (const [c] of solid) if (c.k !== 'text' && holds(c.r, a.r) && holds(at.get(c).r, b.r) && (!box || c.r[2] * c.r[3] < box.r[2] * box.r[3])) box = c
    const A = box ? box.r : R, B = box ? at.get(box).r : Q, where = box ? 'its box' : 'the section'
    // Down the page
    let up = null; for (const [c] of solid) if (c !== a && c.r[1] + c.r[3] <= a.r[1] + 1.5 && over(c.r, a.r, 0) > 0 && (!box || holds(box.r, c.r)) && (!up || c.r[1] + c.r[3] > up.r[1] + up.r[3])) up = c
    const g0 = a.r[1] - (up ? up.r[1] + up.r[3] : A[1]), g1 = b.r[1] - (up ? at.get(up).r[1] + at.get(up).r[3] : B[1]), dy = g1 - g0
    const side = solid.some(([c, d]) => c !== a && over(c.r, a.r, 1) > Math.min(c.r[3], a.r[3]) * 0.5 && Math.abs((c.r[1] - a.r[1]) - (d.r[1] - b.r[1])) < 1.1 && (c.r[1] < a.r[1] || c.r[1] === a.r[1] && c.r[0] < a.r[0]))
    const midY = Math.abs((a.r[1] + a.r[3] / 2 - A[1] - A[3] / 2) - (b.r[1] + b.r[3] / 2 - B[1] - B[3] / 2)) < 1, footY = Math.abs((A[1] + A[3] - a.r[1] - a.r[3]) - (B[1] + B[3] - b.r[1] - b.r[3])) < 1
    if (Math.abs(dy) > 1.1 && !side && !(box && (midY || footY && b.adrift)) && !(up && midY && box)) say(`gapY|${r1(g1)}|${r1(g0)}|${up ? 'u' : where}`, `${n1(Math.max(g1, 0))}px below ${up ? name(up) : `the top of ${where}`}, should be ${n1(g0)}px`, up ? `margin, gap or padding${[a, up].some(i => i.k === 'text' && at.get(i)?.font && i.font.leading !== at.get(i).font.leading) ? ', or the line-height' : ''}` : 'padding-top', 8 + Math.min(80, Math.abs(dy)), a, b)
    // Across
    const l0 = a.r[0] - A[0], l1 = b.r[0] - B[0], dx = l1 - l0, mid = Math.abs((l0 + a.r[2] / 2 - A[2] / 2) - (l1 + b.r[2] / 2 - B[2] / 2)), rr = Math.abs((A[2] - l0 - a.r[2]) - (B[2] - l1 - b.r[2]))
    let pre = null; for (const [c] of solid) if (c !== a && c.r[0] + c.r[2] <= a.r[0] + 1.5 && over(c.r, a.r, 1) > 0 && (!box || holds(box.r, c.r)) && (!pre || c.r[0] + c.r[2] > pre.r[0] + pre.r[2])) pre = c
    const h0 = pre && a.r[0] - pre.r[0] - pre.r[2], h1 = pre && b.r[0] - at.get(pre).r[0] - at.get(pre).r[2]
    if (Math.abs(dx) > 1.1 && mid > 1.1 && rr > 1.1 && !(pre && Math.abs(h1 - h0) < 1.1)) pre && h0 < 80 ? say(`gapX|${r1(h1)}|${r1(h0)}`, `${n1(h1)}px to the right of ${name(pre)}, should be ${n1(h0)}px`, 'gap or margin', 6 + Math.min(60, Math.abs(h1 - h0)), a, b)
      : say(`left|${r1(dx)}`, `starts ${n1(Math.abs(dx))}px too far ${dx > 0 ? 'right' : 'left'} (${n1(l1)}px into ${where}, should be ${n1(l0)}px)`, 'padding, margin or the grid column', 6 + Math.min(60, Math.abs(dx)), a, b)
    // Size
    const dw = b.r[2] - a.r[2], dh = b.r[3] - a.r[3]
    if (a.k === 'text') { if (a.lines !== b.lines) say(`lines|${b.lines}|${a.lines}`, `wraps onto ${b.lines} line${b.lines > 1 ? 's' : ''}, should be ${a.lines} (longest line ${n1(b.r[2])}px, was ${n1(a.r[2])}px)`, 'max-width, text-wrap or the type size', 30 + area(a) / 10, a, b) }
    else {
      const inner = solid.filter(([c]) => holds(a.r, c.r)), low = inner.length && Math.max(...inner.map(([c]) => c.r[1] + c.r[3])), lowB = inner.length && Math.max(...inner.map(([c]) => at.get(c).r[1] + at.get(c).r[3])), end = inner.length ? (b.r[1] + b.r[3] - lowB) - (a.r[1] + a.r[3] - low) : 0
      if (Math.abs(dw) > 1.1) say(`width|${r1(b.r[2])}|${r1(a.r[2])}`, `${n1(b.r[2])}px wide, should be ${n1(a.r[2])}px`, 'width, max-width or the grid column', 8 + Math.min(70, Math.abs(dw) / 2), a, b)
      // Cards of one row stretch with the tallest; that one is to blame, not the others.
      const mate = solid.some(([c, d]) => c !== a && c.k === 'box' && Math.abs(c.r[1] - a.r[1]) < 1 && Math.abs(c.r[3] - a.r[3]) < 1 && Math.abs(d.r[1] - b.r[1]) < 1 && Math.abs(d.r[3] - b.r[3]) < 1 && over(c.r, a.r, 0) <= 0 && Math.abs(slack(c, d)) < 1.1)
      if (Math.abs(dh) > 1.1 && (!inner.length || Math.abs(end) > 1.1 && !mate)) say(`height|${r1(dh)}`, inner.length ? `${n1(b.r[1] + b.r[3] - lowB)}px between its content and its bottom edge, should be ${n1(a.r[1] + a.r[3] - low)}px` : `${n1(b.r[3])}px tall, should be ${n1(a.r[3])}px`, inner.length ? 'padding-bottom or height' : 'height or aspect-ratio', 8 + Math.min(60, Math.abs(dh) / 2), a, b)
    }
  }
  // Whatever is still too tall or too short without a reason inside it is a reason itself. Smallest first: a wrong part explains the whole.
  const within = (a, b) => out.some(f => /^(gapY|height|lines|font-size|line-height|missing|extra)/.test(f.key) && (f.o && (f.o === a || holds(a.r, f.o.r)) || f.c && (f.c === b || holds(b.r, f.c.r))))
  for (const [a, b] of solid.filter(([a, b]) => a.k !== 'text' && Math.abs(b.r[3] - a.r[3]) > 1.1).sort((x, y) => x[0].r[2] * x[0].r[3] - y[0].r[2] * y[0].r[3])) {
    const row = solid.some(([c, d]) => c !== a && c.k === 'box' && Math.abs(c.r[1] - a.r[1]) < 1 && Math.abs(c.r[3] - a.r[3]) < 1 && Math.abs(d.r[3] - b.r[3]) < 1 && within(c, d))
    if (!row && !within(a, b)) say(`height|${r1(b.r[3] - a.r[3])}`, `${n1(b.r[3])}px tall, should be ${n1(a.r[3])}px`, 'height, aspect-ratio or what fills it', 8 + Math.min(60, Math.abs(b.r[3] - a.r[3]) / 2), a, b) }
  const tall = cand.size[1] - orig.size[1], last = (f) => Math.max(0, ...f.map(i => i.r[1] + i.r[3])), foot = (cand.size[1] - last(solid.map(p => p[1]))) - (orig.size[1] - last(solid.map(p => p[0])))
  if (Math.abs(tall) > 1.1 && Math.abs(foot) > 1.1 && solid.length) say(`foot|${r1(foot)}`, `the section ends ${n1(cand.size[1] - last(solid.map(p => p[1])))}px after its last content, should be ${n1(orig.size[1] - last(solid.map(p => p[0])))}px`, 'padding-bottom', 20 + Math.min(60, Math.abs(foot)), null, null)
  if (Math.abs(tall) > 1.1 && !out.some(f => /^(gapY|height|lines|font-size|line-height|missing|extra|foot)/.test(f.key))) { const p = solid.filter(([a, b]) => Math.abs(b.r[1] - a.r[1]) > 1.1).sort((x, y) => x[0].r[1] - y[0].r[1])[0]
    say(`tall|${r1(tall)}`, `the section is ${n1(cand.size[1])}px tall, should be ${n1(orig.size[1])}px${p ? `; ${name(p[0])} is the first thing out of place` : ''}`, 'margin, padding or gap above it', 20 + Math.min(60, Math.abs(tall)), ...(p || [null, null])) }
  const moved = whole.filter(([a, b]) => a.r.some((v, i) => Math.abs(v - b.r[i]) > 1.5)).flatMap(([a, b]) => [a.r, b.r])
  return { findings: out, moved, matched: pairs.length, total: orig.items.length, tall: r1(tall) }
}

/** Joins the findings of all widths: the same remark about several things, or at several widths, becomes one line. */
export function gather(perWidth) {
  const all = new Map()
  for (const { width, findings } of perWidth) for (const f of findings) {
    const it = f.c || f.o, id = f.key + '|' + (f.key.startsWith('missing') || f.key.startsWith('extra') || !it ? it?.t || it?.cls || '' : ''), e = all.get(id) ?? all.set(id, { ...f, widths: new Map(), who: new Map(), weight: 0 }).get(id)
    e.widths.set(width, (e.widths.get(width) || 0) + 1); e.weight += f.weight; if (it) { const k = (it.cls || it.tag) + '|' + (it.t || ''); e.who.set(k, it) }
  }
  return [...all.values()].map(e => ({ ...e, widths: [...e.widths.keys()], who: [...e.who.values()] })).sort((a, b) => b.weight - a.weight)
}
export const nameOf = i => { const c = (i.cls || '').split(/\s+/).filter(Boolean); return (c.length ? '.' + c.at(-1) : i.tag) + (i.p || '') + (i.t ? ` "${clip(i.t, 34)}"` : '') }
