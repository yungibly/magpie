// What a section looks like in facts rather than pixels: every visible text, box and picture with its place and style.
// Taken once from the live page; `explain` compares a rewrite with them and says what is off and which property to look at.
import { PROPS } from './distil-page.js'
import { clip } from './util.js'

const AT = Object.fromEntries(PROPS.map((p, i) => [p, i])), r1 = n => Math.round(n * 10) / 10
const rgba = c => { const m = c?.match(/^rgba?\(([^)]+)\)$/); if (!m) return c === 'transparent' ? [0, 0, 0, 0] : null; const v = m[1].split(/[\s,/]+/).map(Number); return [v[0], v[1], v[2], v[3] ?? 1] }
const hex = c => { const w = !rgba(c) && channels(c), v = rgba(c) || (w && [...w.slice(0, 3), w[3] / 100]); if (!v) return c; const h = '#' + v.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, '0')).join(''); return v[3] < 0.995 ? `${h} at ${Math.round(v[3] * 100)}%` : h }
const px = v => parseFloat(v) || 0
const MEDIA = /^(IMG|VIDEO|CANVAS|IFRAME|svg|INPUT|TEXTAREA|SELECT|OBJECT|EMBED)$/

/**
 * Facts of one width, from a snapshot made by the page library. frozen: ids of things only a running page can draw.
 * raw: sizes as the styles say them, not as painted. References from before that was measured hold only those.
 */
export function facts(snap, { frozen = [], blank = [], raw = false } = {}) {
  const P = (cs, p) => snap.pool[cs[AT[p]]], by = new Map(snap.nodes.map(n => [n.id, n])), items = [], [W, H] = snap.size, soft = new Set(frozen.map(Number))
  const inside = r => r[2] > 0.4 && r[3] > 0.4 && r[0] < W + 1 && r[0] + r[2] > -1 && r[1] < H + 1 && r[1] + r[3] > -1
  // Sizes are given as they are painted: something around the element may draw it larger or smaller than its own styles say.
  const scaled = (v, k) => k === 1 ? v : v.replace(/(-?[\d.]+)px/g, (_, n) => `${r1(n * k)}px`)
  const skin = (cs, size = 1) => {
    const s = {}, bg = P(cs, 'background-color'), img = P(cs, 'background-image'), side = ['top', 'right', 'bottom', 'left'].map(k => px(P(cs, `border-${k}-width`)) && !/none|hidden/.test(P(cs, `border-${k}-style`)) && rgba(P(cs, `border-${k}-color`))?.[3] !== 0 ? `${r1(px(P(cs, `border-${k}-width`)) * size)}px ${hex(P(cs, `border-${k}-color`))}` : '')
    if (rgba(bg)?.[3] !== 0 && !/^text\b/.test(P(cs, 'background-clip'))) s.background = hex(bg)
    if (img !== 'none' && !/^text\b/.test(P(cs, 'background-clip'))) s.image = /gradient/.test(img) ? 'a gradient' : 'an image'
    if (side.some(Boolean)) { s.border = new Set(side).size === 1 ? side[0] : ['top', 'right', 'bottom', 'left'].map((k, i) => side[i] && `${k} ${side[i]}`).filter(Boolean).join(', ') }
    if (P(cs, 'box-shadow') !== 'none') s.shadow = scaled(P(cs, 'box-shadow'), size)
    if (Object.keys(s).length || P(cs, 'overflow-x') !== 'visible') { const r = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(k => P(cs, `border-${k}-radius`)); if (r.some(x => px(x))) s.radius = scaled(new Set(r).size === 1 ? r[0] : r.join(' '), size) }
    return s
  }
  // Where a picture ends up counts, not which box holds the space around it.
  const content = (cs, r, size = 1) => { const e = k => (px(P(cs, `padding-${k}`)) + px(P(cs, `border-${k}-width`))) * size, [t, x, b, l] = ['top', 'right', 'bottom', 'left'].map(e); return r[2] > l + x && r[3] > t + b ? [r[0] + l, r[1] + t, r[2] - l - x, r[3] - t - b] : r }
  const wide = (...l) => l.find(c => /^color\((?!srgb)/.test(c)), turning = new Set((snap.moving || []).filter(m => !m.inSvg).map(m => m.id))
  const what = n => n.attrs?.alt || n.attrs?.['aria-label'] || (n.attrs?.src || '').split(/[?#]/)[0].split('/').pop().slice(0, 40)
  // adrift: placed by position, not by what stands above it in its box. turns: it, or something around it, moves by itself.
  const go = (id, dim, clips, adrift = false, line = '', turns = false) => {
    const n = by.get(id); if (!n) return
    const cs = n.cs, o = dim * parseFloat(P(cs, 'opacity')); if (P(cs, 'display') === 'none' || o < 0.02) return
    const k1 = raw ? 1 : n.scale ?? 1, seen = P(cs, 'visibility') === 'visible', cls = (n.attrs?.class || '').trim(), was = items.length; turns ||= turning.has(id); adrift ||= id !== snap.root && /absolute|fixed/.test(P(cs, 'position'))
    const put = x => items.push({ ...x, ...(adrift && { adrift }), ...(turns && { moving: true }), id, tag: n.tag.toLowerCase(), cls: clip(cls, 90), ...(o < 0.98 && { opacity: r1(o * 10) / 10 }), ...(k1 !== 1 && { scale: k1 }) })
    // Underlines are not inherited: they are drawn through everything inside, but not through what is laid out on its own.
    const own = P(cs, 'text-decoration-line'), box0 = /^inline-/.test(P(cs, 'display')) || /absolute|fixed/.test(P(cs, 'position')); if (box0) line = ''
    if (own !== 'none' && rgba(P(cs, 'text-decoration-color'))?.[3] !== 0) line = own
    // Whatever hides its overflow cuts off only what it is the containing block of: clips holds the box for plain, absolute and fixed children.
    const at = P(cs, 'position'), clipBox = clips[at === 'absolute' ? 1 : at === 'fixed' ? 2 : 0]
    const cut = r => { const x0 = Math.max(r[0], clipBox[0]), y0 = Math.max(r[1], clipBox[1]), x1 = Math.min(r[0] + r[2], clipBox[2]), y1 = Math.min(r[1] + r[3], clipBox[3]); return x1 - x0 > 0.4 && y1 - y0 > 0.4 }
    if (seen && inside(n.rect) && cut(n.rect)) {
      if (MEDIA.test(n.tag)) blank.includes(id) || put({ k: 'media', r: content(cs, n.rect, k1).map(r1), s: skin(cs, k1), ...(what(n) && { of: what(n) }), ...(soft.has(id) && { soft: true }), ...(n.tag === 'IMG' && snap.file?.(n) && { file: snap.file(n) }) })
      else { const s = skin(cs, k1); if (Object.keys(s).length && (Object.keys(s).length > 1 || !s.radius)) { const p3 = s.background && wide(P(cs, 'background-color')); put({ k: 'box', r: n.rect.map(r1), s, ...(p3 && { p3 }) }) } }
    }
    for (const [p, c] of Object.entries(n.pseudo || {})) { const s = skin(c, k1), own = n.drawn?.[p]; if (Object.keys(s).length > (s.radius ? 1 : 0)) items.push({ k: 'pseudo', p, r: (own || n.rect).map(r1), ...(own && { host: n.rect.map(r1) }), s, tag: n.tag.toLowerCase(), cls: clip(cls, 90) }) }
    const hide = P(cs, 'overflow-x') !== 'visible' || P(cs, 'overflow-y') !== 'visible', box = hide ? [Math.max(clipBox[0], n.rect[0]), Math.max(clipBox[1], n.rect[1]), Math.min(clipBox[2], n.rect[0] + n.rect[2]), Math.min(clipBox[3], n.rect[1] + n.rect[3])] : clipBox
    const turned = ['transform', 'translate', 'rotate', 'scale', 'filter', 'backdrop-filter', 'perspective'].some(p => AT[p] !== undefined && P(cs, p) !== 'none'), within = [box, turned || at !== 'static' ? box : clips[1], turned ? box : clips[2]]
    const boxed = items.slice(was).some(i => i.k === 'box')
    for (const k of n.kids || []) {
      if (typeof k !== 'object') { go(k, o, within, adrift && !boxed, line, turns); continue }
      if (!k.r || !seen || !inside(k.r) || !cut(k.r)) continue
      const t = k.text.replace(/\s+/g, ' ').trim(); if (!t) continue
      const fill = P(cs, '-webkit-text-fill-color') || P(cs, 'color'), size = px(P(cs, 'font-size')) * k1, track = P(cs, 'letter-spacing')
      const p3 = wide(fill); put({ k: 'text', t, ...(p3 && { p3 }), r: k.r.slice(0, 4).map(r1), lines: k.r[4] || 1, font: { family: P(cs, 'font-family').split(',')[0].replace(/["']/g, '').trim(), size: r1(size), weight: P(cs, 'font-weight'), style: P(cs, 'font-style'), leading: P(cs, 'line-height') === 'normal' ? 'normal' : r1(px(P(cs, 'line-height')) * k1),
        tracking: track === 'normal' ? 0 : Math.round(px(track) * k1 * 100) / 100, colour: /^text\b/.test(P(cs, 'background-clip')) && rgba(fill)?.[3] === 0 ? 'a gradient' : hex(fill), case: P(cs, 'text-transform'), ...(line && { line }) } })
    }
  }
  go(snap.root, 1, [0, 0, 0].map(() => [-1e5, -1e5, 1e5, 1e5]))
  return { width: snap.width, size: snap.size.map(r1), items, ...(snap.moving?.length && { moving: regions(snap.moving, W, H) }) }
}

/** What moves by itself, as areas of the section: parts of one drawing or one card belong together. */
function regions(parts, W, H) {
  const by = new Map(), out = [], cut = (r, b) => [Math.max(r[0], b[0]), Math.max(r[1], b[1]), Math.min(r[2], b[2]), Math.min(r[3], b[3])], size = r => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1])
  for (const m of parts) { const r = cut(cut(m.reach, m.boxRect), [0, 0, W, H]); if (size(r) < 16) continue; const e = by.get(m.box) ?? by.set(m.box, { r, box: cut(m.boxRect, [0, 0, W, H]), props: new Set(), parts: 0, name: m.name }).get(m.box); e.r = [Math.min(e.r[0], r[0]), Math.min(e.r[1], r[1]), Math.max(e.r[2], r[2]), Math.max(e.r[3], r[3])]; e.parts++; for (const p of m.props) e.props.add(p) }
  for (const e of [...by.values()].map(e => size(e.r) > size(e.box) * 0.7 ? { ...e, r: e.box } : e).sort((a, b) => size(b.r) - size(a.r))) { const into = out.find(o => size(cut(o.r, e.r)) > size(e.r) * 0.6); if (into) { into.parts += e.parts; for (const p of e.props) into.props.add(p) } else out.push(e) }
  return out.map(e => ({ r: [e.r[0], e.r[1], e.r[2] - e.r[0], e.r[3] - e.r[1]].map(r1), parts: e.parts, props: [...e.props].slice(0, 8), name: clip(e.name, 60) }))
}

/** Facts for every width of a capture, keyed by width. Texts that read differently from width to width (tickers, clocks) are marked as live. */
export function allFacts(m) {
  const blank = Object.keys(m.svgs).filter(i => !/<(path|rect|circle|ellipse|line|poly|text|image|use|foreignObject)/i.test(m.svgs[i].html.replace(/<defs[\s\S]*?<\/defs>/g, ''))).map(Number)
  const out = Object.fromEntries(m.snaps.map(s => [s.width, { top: s.top || 0, ...(s.turn && { left: s.from }), ...facts(s, { frozen: Object.keys(m.frozen[s.width] || {}), blank }) }])), said = new Map()
  for (const f of Object.values(out)) { const n = new Map(); for (const i of f.items) if (i.k === 'text') { const k = `${i.id}.${n.get(i.id) || 0}`; n.set(i.id, (n.get(i.id) || 0) + 1); i.key = k; (said.get(k) ?? said.set(k, new Set()).get(k)).add(i.t) } }
  for (const f of Object.values(out)) for (const i of f.items) { if (i.key && said.get(i.key).size > 1) i.live = true; delete i.key; delete i.id }
  for (const f of Object.values(out)) rolling(f.items)
  return out
}

/** In a rolling counter some digits happen to stand still while we watch; they belong to it all the same. Marks them like the digits beside them. */
export function rolling(items) {
  const short = items.filter(i => i.k === 'text' && i.t.length < 4), beside = (i, l) => l !== i && Math.abs(l.r[0] + l.r[2] / 2 - i.r[0] - i.r[2] / 2) < 1.2 * (l.r[3] + i.r[3]) / 2 && Math.abs(l.r[1] - i.r[1]) < 1.6 * l.r[3]
  for (const [mark, by] of [['live', items], ['moving', short]]) for (let again = true; again;) { again = false; for (const i of short) if (!i.live && !i[mark] && by.some(l => l[mark] && beside(i, l))) i[mark] = again = true }
}

/** The colours and type styles of a section, most used first. */
export function summary(f) {
  const p3 = {}, ink = new Map(), fill = new Map(), type = new Map(), add = (m, k, n) => k && !/gradient/.test(k) && m.set(k, (m.get(k) || 0) + n)
  for (const i of f.items) {
    if (i.p3) p3[i.k === 'text' ? i.font.colour : i.s.background] = i.p3
    if (i.k === 'text') { add(ink, i.font.colour, i.t.length); const { family, size, weight, leading, tracking } = i.font, k = [family, size, weight, leading, tracking].join('|'), e = type.get(k) ?? type.set(k, { family, size, weight: +weight, leading: leading === 'normal' ? 'normal' : Math.round(leading / size * 100) / 100, tracking: Math.round(tracking / size * 1000) / 1000, chars: 0, sample: clip(i.t, 40) }).get(k); e.chars += i.t.length }
    else add(fill, i.s?.background, Math.max(0, i.r[2] * i.r[3]))
  }
  const top = (m, role, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([colour]) => ({ colour, role, ...(p3[colour] && { p3: p3[colour] }) }))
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
  for (const a of left) { const k = key(a.t), part = (x, y) => x && y.includes(x) && (x.length > 2 || x.length > y.length * 0.4), hit = k && (restB.find(([b]) => part(k, key(b.t))) || restB.find(([b]) => part(key(b.t), k))); if (hit) { pairs.push([a, hit[0], 'part']); used.add(hit[1]) } else if (k) missing.push(a) }
  const extra = restB.filter(([, i]) => !used.has(i)).map(([b]) => b)
  // Boxes and pictures have probably moved along with the words next to them in the document.
  const place = new Map(A.map((a, i) => [a, i])), words = pairs.filter(p => p[2] !== 'part').map(([a, b]) => [place.get(a), b.r[0] - a.r[0], b.r[1] - a.r[1], a]).sort((x, y) => x[0] - y[0])
  const shift = new Map(), drift = a => { if (!shift.has(a)) { const i = place.get(a), w = words.length ? words.reduce((x, y) => Math.abs(y[0] - i) + Math.hypot(y[3].r[0] - a.r[0], y[3].r[1] - a.r[1]) / 40 < Math.abs(x[0] - i) + Math.hypot(x[3].r[0] - a.r[0], x[3].r[1] - a.r[1]) / 40 ? y : x) : [0, 0, 0]; shift.set(a, [w[1], w[2]]) } return shift.get(a) }
  const sides = i => (i.s.border || '').replace(/[\d.]+px [^,]*/g, 'x')
  // References taken before this was measured say of a ::before only which element it belongs to; then the same is asked of the other side.
  const as = (a, b) => a.k === 'pseudo' && !a.host && b.host ? { ...b, r: b.host } : b
  const close = (a, c) => { const b = as(a, c), [sx, sy] = drift(a), dw = Math.abs(a.r[2] - b.r[2]) / Math.max(a.r[2], b.r[2], 1), dh = Math.abs(a.r[3] - b.r[3]) / Math.max(a.r[3], b.r[3], 1), far0 = Math.hypot(a.r[0] + a.r[2] / 2 - b.r[0] - b.r[2] / 2, a.r[1] + a.r[3] / 2 - b.r[1] - b.r[3] / 2), d = Math.min(far0, 4 + Math.hypot(a.r[0] + sx + a.r[2] / 2 - b.r[0] - b.r[2] / 2, a.r[1] + sy + a.r[3] / 2 - b.r[1] - b.r[3] / 2))
    return dw + dh + d / 160 + (a.s.background !== b.s.background ? 0.25 : 0) + (!!a.s.image !== !!b.s.image ? 0.25 : 0) + (a.s.radius !== b.s.radius ? 0.1 : 0) + (sides(a) !== sides(b) ? 0.3 : 0) }
  // A shape is the same shape whether it is an element of its own or a ::before.
  for (const kinds of [['media'], ['box'], ['pseudo', 'box', 'pseudo'], ['box', 'pseudo']]) {
    const late = kinds[1] === 'pseudo', mine = A.filter(a => kinds[0] === a.k && !pairs.some(p => p[0] === a)), bs = B.filter(b => (late ? b.k === 'pseudo' && b.host : kinds.includes(b.k)) && !usedB.has(B.indexOf(b))), cand = []
    for (const a of mine) for (const b of bs) { const c = close(a, b); if (c < (kinds[0] === 'media' ? 1.6 : 1.1)) cand.push([c, a, b]) }
    const da = new Set(), db = new Set(); for (const [, a, b] of cand.sort((x, y) => x[0] - y[0])) if (!da.has(a) && !db.has(b)) { da.add(a); db.add(b); usedB.add(B.indexOf(b)); pairs.push([a, b]) }
    if (kinds[0] !== 'pseudo' && !(kinds[0] === 'box' && !late)) missing.push(...mine.filter(a => !da.has(a)))
  }
  extra.push(...B.filter((b, i) => b.k !== 'text' && b.k !== 'pseudo' && !usedB.has(i)))
  return { pairs, missing, extra }
}

/**
 * Words the page changes or moves by itself, and which the other side does not show: [{ page, mine }], mine being what stands there instead, if anything.
 * One text cannot say two things, so a draft keeps those of its widest shot. That is nobody's fault, but it is a difference one sees.
 */
export function reworded(orig, cand) {
  const key = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), text = i => i.k === 'text' && key(i.t), left = new Set(cand.items.filter(text)), all = [...left].map(i => key(i.t)), run = all.join(''), out = []
  const gap = (a, b) => Math.hypot(a.r[0] - b.r[0], a.r[1] - b.r[1]), nearest = (a, l) => l.reduce((x, y) => (!x || gap(a, y) < gap(a, x) ? y : x), null)
  const own = orig.items.filter(text), lost = []
  for (const a of [...own.filter(i => !i.live), ...own.filter(i => i.live)]) {
    const k = key(a.t), hit = nearest(a, [...left].filter(b => key(b.t) === k)); if (hit) { left.delete(hit); continue }
    if (a.live ? k.length < 8 || !run.includes(k) : a.moving && !all.includes(k) && !run.includes(k)) lost.push(a)
  }
  for (const a of lost) { const b = nearest(a, [...left].filter(b => Math.abs(b.r[1] + b.r[3] / 2 - a.r[1] - a.r[3] / 2) < a.r[3] && Math.abs(b.r[0] - a.r[0]) < Math.max(a.r[2], b.r[2]) + 40)); if (b) left.delete(b); out.push({ page: a.t, mine: b?.t ?? null }) }
  return out
}
/** One line for each width at which such words differ. widths: from review(). */
export const rewording = widths => widths.filter(w => w.reworded.length).map(w => { const some = l => l.slice(0, 3).map(t => `"${clip(t, 28)}"`).join(', ') + (l.length > 3 ? ` and ${l.length - 3} more` : ''), mine = w.reworded.map(p => p.mine).filter(Boolean)
  return `at ${w.width} the shot says ${some(w.reworded.map(p => p.page))}, yours ${mine.length ? some(mine) : 'does not'}. The page changes or moves these words by itself, so they are not counted` })

const over = (a, b, i) => Math.min(a[i] + a[i + 2], b[i] + b[i + 2]) - Math.max(a[i], b[i]) // shared length along x (0) or y (1)
const holds = (a, b) => a !== b && a[0] <= b[0] + 1 && a[1] <= b[1] + 1 && a[0] + a[2] >= b[0] + b[2] - 1 && a[1] + a[3] >= b[1] + b[3] - 1 && a[2] * a[3] > b[2] * b[3] * 1.02
const n1 = v => String(r1(v))
/** lab(), lch(), oklab() and oklch() as a browser gives them back, as [r, g, b, alpha%]. */
function perceived(c) {
  const [, ok, kind, l, a0, b0, alpha] = c.match(/(?:^|\s)(ok)?l(ab|ch)\(([\d.e-]+)%? ([\d.e-]+) ([\d.e-]+|none)(?: ?\/ ?([\d.]+))?\)/) || []; if (!l) return null
  const L = +l, turn = (parseFloat(b0) || 0) * Math.PI / 180, [a, b] = kind === 'ch' ? [a0 * Math.cos(turn), a0 * Math.sin(turn)] : [+a0, +b0], mul = (m, v) => m.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]); let rgb
  if (ok) rgb = mul([[4.0767417, -3.3077116, 0.2309699], [-1.268438, 2.6097574, -0.3413194], [-0.0041961, -0.7034186, 1.7076147]], [L + 0.3963378 * a + 0.2158038 * b, L - 0.1055613 * a - 0.0638542 * b, L - 0.0894842 * a - 1.2914855 * b].map(v => v ** 3))
  else { const y = (L + 16) / 116, back = v => v ** 3 > 0.008856 ? v ** 3 : (116 * v - 16) / 903.3; rgb = mul([[3.1338561, -1.6168667, -0.4906146], [-0.9787684, 1.9161415, 0.033454], [0.0719453, -0.2289914, 1.4052427]], [0.96422 * back(y + a / 500), back(y), 0.82521 * back(y - b / 200)]) }
  return rgb.map(x => Math.round(Math.max(0, Math.min(1, x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)) * 255)).concat(Math.round((alpha ?? 1) * 100))
}
/** Any computed colour as [r, g, b, alpha%] in sRGB. Browsers leave wide-gamut and mixed colours as color(<space> r g b). */
export function channels(c) {
  let m = String(c).match(/#(..)(..)(..)(?: at (\d+)%)?/); if (m) return [1, 2, 3].map(i => parseInt(m[i], 16)).concat(+(m[4] ?? 100))
  if (/(^|\s)(ok)?l(ab|ch)\(/.test(c)) return perceived(c)
  m = String(c).match(/color\((srgb|display-p3) ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: ?\/ ?([\d.]+))?\)/); if (!m) return null
  let v = m.slice(2, 5).map(Number); const line = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4, curve = x => x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055
  if (m[1] === 'display-p3') { const [r, g, b] = v.map(line); v = [1.2249 * r - 0.2249 * g, -0.0421 * r + 1.0421 * g, -0.0196 * r - 0.0786 * g + 1.0983 * b].map(x => curve(Math.max(0, x))) }
  return v.map(x => Math.round(Math.min(1, x) * 255)).concat(Math.round((m[5] ?? 1) * 100))
}
const far = (a, b) => { if (a === b) return 0; const x = channels(a), y = channels(b); return x && y ? Math.max(...x.map((v, i) => Math.abs(v - y[i]))) : 99 }

/** One border told two ways: the same sides, the same width give or take `room`, the same colour. */
const alike = (s, t, room) => { if (!s || !t) return false; const w = v => (v.match(/[\d.]+(?=px )/g) || []).map(Number), bare = v => v.replace(/[\d.]+px [^,]*/g, 'x'), x = w(s), y = w(t); return bare(s) === bare(t) && x.length === y.length && x.every((v, i) => Math.abs(v - y[i]) < room) && s.split(', ').every((l, i) => far(l, t.split(', ')[i]) <= 5) }
/** A corner in px, also where it is given as a share of the box. */
const bend = (v, r) => /^[\d.]+%/.test(v || '') ? parseFloat(v) / 100 * Math.min(r[2], r[3]) : px(v)
/** What to write in a file that is itself drawn larger or smaller, where the painted size is not the one in the styles. */
const painted = (i, size) => i.scale ? ` as painted, so ${r1(parseFloat(size) / i.scale)}px in the styles, which are drawn at ${Math.round(i.scale * 1000) / 1000} of their size here` : ''

/** Findings for one width: [{what, fix, weight, items:[candidate or original item]}], causes rather than consequences. */
export function explain(orig, cand, { raw = false, calls = f => f.toLowerCase() } = {}) {
  // Numbers that count up by themselves cannot be held against anyone, on either side.
  const live = orig.items.filter(i => i.live), areas = (orig.moving || []).map(m => m.r), going = i => i.moving || areas.some(r => i.r[0] + i.r[2] / 2 > r[0] - 2 && i.r[0] + i.r[2] / 2 < r[0] + r[2] + 2 && i.r[1] + i.r[3] / 2 > r[1] - 2 && i.r[1] + i.r[3] / 2 < r[1] + r[3] + 2 && i.r[2] * i.r[3] < r[2] * r[3] * 1.5), near = i => live.some(l => Math.abs(l.r[1] + l.r[3] / 2 - i.r[1] - i.r[3] / 2) < l.r[3] && Math.abs(l.r[0] + l.r[2] / 2 - i.r[0] - i.r[2] / 2) < l.r[2] + 40) || live.some(l => l.t === i.t)
  const { pairs: every, missing, extra: more } = pair(orig.items.filter(i => !i.live && !(i.moving && i.k === 'text')), cand.items), pairs = every.filter(p => !p[0].moving), extra = more.filter(i => !going(i) && !(i.k === 'text' && i.t.length < 13 && near(i))), out = [], say = (key, what, prop, weight, o, c) => out.push({ key, what, prop, weight, o, c })
  const area = i => Math.sqrt(Math.max(1, i.r[2] * i.r[3])), whole = pairs.filter(p => p[2] !== 'part')
  const size = r => `${Math.round(r[2])}x${Math.round(r[3])} at ${Math.round(r[0])},${Math.round(r[1])}`, beside = a => orig.items.filter(i => i.k === 'text' && !i.live).map(i => [Math.hypot(Math.max(0, i.r[0] - a.r[0] - a.r[2], a.r[0] - i.r[0] - i.r[2]), Math.max(0, i.r[1] - a.r[1] - a.r[3], a.r[1] - i.r[1] - i.r[3])), i.t]).sort((x, y) => x[0] - y[0])[0]
  const pic = a => { const b = beside(a); return `the picture ${a.of ? `${a.of} ` : ''}(${size(a.r)}${b && b[0] < 90 ? `, by "${clip(b[1], 26)}"` : ''})` }
  let lost = 0; for (const a of missing) if (!(a.moving && more.some(going))) say(`missing|${a.k}${a.k === 'media' ? a.of || ++lost : ''}`, a.k === 'text' ? 'this text is not in your version' : a.k === 'media' ? `${pic(a)} is not in your version` : `this box is not in your version (${size(a.r)}; ${Object.values(a.s).join(', ')})`, '', 40 + area(a), a, null)
  for (const b of extra) say(`extra|${b.k}`, b.k === 'text' ? 'this text is not in the original' : b.k === 'media' ? 'this picture is not in the original' : `this box is not in the original (${Object.values(b.s).join(', ')})`, '', 25 + area(b) / 2, null, b)

  // Type and skin: like for like
  for (const [a, b] of pairs) if (a.k === 'text') {
    const f = a.font, g = b.font, w = 6 + Math.min(40, area(a) / 8), d = (p, x, y, m) => say(`${p}|${x}|${y}`, `${p} ${x}, should be ${y}${/px/.test(y) ? painted(b, y) : ''}`, p, w * m, a, b)
    // Without painted sizes, words as wide and as high as on the page are told to be of the right size by that.
    const fits = raw && calls(f.family) === calls(g.family) && a.lines === b.lines && [2, 3].every(i => Math.abs(a.r[i] - b.r[i]) < Math.max(0.6, a.r[i] * 0.02))
    if (!fits && Math.abs(f.size - g.size) > 0.26) d('font-size', `${g.size}px`, `${f.size}px`, 2.5)
    if (f.weight !== g.weight) d('font-weight', g.weight, f.weight, 1.4)
    if (calls(f.family) !== calls(g.family)) d('font-family', g.family, f.family, 1.2)
    if (f.style !== g.style) d('font-style', g.style, f.style, 1)
    const still = a.r.every((v, i) => Math.abs(v - b.r[i]) < 1) // a line-height that moves nothing is not worth a remark
    if (!fits && !still && a.lines + b.lines > 2 && f.leading !== g.leading && !(Math.abs(f.leading - g.leading) <= 0.5) && !(Math.abs(f.size - g.size) > 0.26 && Math.abs(f.leading / f.size - g.leading / g.size) < 0.01)) d('line-height', g.leading === 'normal' ? 'normal' : `${g.leading}px`, f.leading === 'normal' ? 'normal' : `${f.leading}px (${Math.round(f.leading / f.size * 100) / 100})`, 1.6)
    if (!fits && Math.abs(f.tracking - g.tracking) > 0.05 && !(Math.abs(f.size - g.size) > 0.26 && Math.abs(f.tracking / f.size - g.tracking / g.size) < 0.002)) d('letter-spacing', `${g.tracking}px`, `${f.tracking}px (${Math.round(f.tracking / f.size * 1000) / 1000}em)`, 1.1)
    if (far(f.colour, g.colour) > 7) d('color', g.colour, f.colour, 0.6 + Math.min(1.4, far(f.colour, g.colour) / 90))
    if (f.case !== g.case) d('text-transform', g.case, f.case, 1.5)
    if ((f.line || '') !== (g.line || '')) d('text-decoration', g.line || 'none', f.line || 'none', 1.5)
  } else {
    const s = a.s, t = b.s, w = 5 + Math.min(45, area(a) / 10), d = (p, x, y, m, prop = p) => say(`${p}|${x}|${y}`, `${p} ${x || 'none'}, should be ${y || 'none'}${/^border-radius/.test(p) ? painted(b, y || '') : ''}`, prop, w * m, a, b)
    if (a.k === 'media' && a.soft) continue
    if ((s.background || t.background) && far(s.background, t.background) > 5 && !(s.image && t.image)) d('background', t.background, s.background, 1.5)
    if (s.image !== t.image) d('background-image', t.image, s.image, 1.3)
    if (s.border !== t.border && !alike(s.border, t.border, a.scale || b.scale ? 1 : 0.26)) // borders come in whole pixels, unless they are drawn at another size
      d('border', t.border, s.border, 0.8)
    if (s.radius !== t.radius && Math.abs(bend(s.radius, a.r) - bend(t.radius, b.r)) > 0.5 && !(bend(s.radius, a.r) * 2.004 >= Math.min(a.r[2], a.r[3]) && bend(t.radius, b.r) * 2.004 >= Math.min(b.r[2], b.r[3]))) d('border-radius', t.radius, s.radius, 0.7)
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
  return { findings: out, moved, pairs: whole, all: every, matched: pairs.length, total: orig.items.length, tall: r1(tall) }
}

/** Joins the findings of all widths: the same remark about several things, or at several widths, becomes one line. */
export function gather(perWidth) {
  const all = new Map()
  for (const { width, findings } of perWidth) for (const f of findings) {
    const it = f.c || f.o, id = f.key + '|' + (f.key.startsWith('missing') || f.key.startsWith('extra') || !it ? it?.t || it?.cls || '' : ''), e = all.get(id) ?? all.set(id, { ...f, widths: new Map(), who: new Map(), weight: 0 }).get(id)
    if (f.looks && !e.looks) { e.looks = true; e.widths.clear() } // where it cannot be seen, it is not named
    if (f.looks || !e.looks) e.widths.set(width, (e.widths.get(width) || 0) + 1); e.weight += f.weight; if (it) { const k = (it.cls || it.tag) + '|' + (it.t || ''); e.who.set(k, it) }
  }
  return [...all.values()].map(e => ({ ...e, widths: [...e.widths.keys()], who: [...e.who.values()] })).sort((a, b) => b.weight - a.weight)
}
export const nameOf = i => { const c = (i.cls || '').split(/\s+/).filter(t => t && !t.endsWith('…')); return (c.length ? '.' + c.at(-1) : i.tag) + (i.p || '') + (i.t ? ` "${clip(i.t, 34)}"` : '') }
