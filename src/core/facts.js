// Turns a section into the few numbers a designer would quote: roles, relationships, proportions.
import sharp from 'sharp'
import { ATTR } from './handles.js'
import { inPage } from './scan.js'
import { atRest } from './scroll.js'
import { inkText, look } from './seen.js'
import { clip, round } from './util.js'

/**
 * The design-relevant elements under `sel`, as a tree. Tags each with a handle.
 * Item: {handle, role, text, box:{x,y,w,h} (page coordinates), type?, surface?, layout?, media?, gap?, like?:[handle], unseen?, sticky?, kids:[Item]}
 *   unseen  true when nothing of it shows as the page rests: it has opacity 0 until something happens
 *   sticky  "top 116" when it pins there while the page scrolls past
 */
export async function outline(page, sel, o = {}) {
  const r = await atRest(page, () => inPage(page, readOutline, { sel, ATTR, limit: 34, depth: 0, ...o })), types = [], go = l => { for (const i of l) { if (i.type?.tints) types.push(i.type); go(i.kids) } }; if (!r) return r; go(r.items)
  // Colours are given as they are seen, with the authored one in `as`: {seen: "authored, why"}.
  const tints = types.flatMap(t => t.tints.map(x => ({ t, x }))).sort((a, b) => b.t.size * b.t.w - a.t.size * a.t.w); const main = r.base?.tint; await look(page, [...(main ? [main] : []), ...tints.map(({ x }) => x)], { sel })
  if (main) { delete r.base.tint; if (main.seen) Object.assign(r.base, { ink: main.seen, inkAs: `${main.ink}, ${main.why}` }) }
  for (const { t, x } of tints) if (x.seen) { t.colours[x.at] = x.seen; (t.as ||= {})[x.seen] = `${x.ink}, ${x.why}` } for (const t of types) delete t.tints
  return r
}

function readOutline(L, { sel, also = [], ATTR, base, limit, depth }) {
  const { tree, walk, parts, rgba, hex, over, far } = L, el = document.querySelector(sel); let root = tree(el); if (!root) return null
  // A band spread over siblings gets a stand-in for the wrapper it never had.
  const more = also.map(s => document.querySelector(s)).filter(Boolean).map(e => tree(e)).filter(Boolean)
  if (more.length) {
    const kids = [root, ...more].sort((a, b) => a.box.y - b.box.y), sum = k => kids.reduce((a, n) => a + n[k], 0), all = kids.reduce((a, k) => L.join(a, k.box), null)
    const cs = { display: 'block', position: 'static', columnGap: 'normal', rowGap: 'normal', gridTemplateColumns: 'none', alignItems: 'normal', paddingLeft: '0px', paddingRight: '0px', textAlign: 'start' }
    root = { e: el, tag: 'DIV', cs, box: all, full: all, up: null, kids, own: '', lines: 0, media: null, bg: null, bgImage: null, border: null, shadow: null, ink: kids.reduce((a, k) => L.join(a, k.ink), null), big: kids.map(k => k.big).filter(Boolean).sort((a, b) => b.size - a.size)[0] || null, ...Object.fromEntries(['chars', 'count', 'area', 'links', 'buttons', 'imgs'].map(k => [k, sum(k)])) }
    for (const k of kids) k.up = root
  }
  base ||= L.base(tree(document.body))
  { const own = L.base(root); base = { ...base, ink: own.ink, face: own.face || base.face, features: own.features, page: base.ink, inkAs: undefined, ...(own.tint && { tint: own.tint }) } } // colour and face are judged against the section's own
  // Colours above the target, so contrast with the surroundings can be judged.
  let above = [255, 255, 255, 1]; { const c = []; for (let p = el.parentElement; p; p = p.parentElement) { const b = rgba(getComputedStyle(p).backgroundColor); if (b[3] > 0) c.push(b); if (b[3] > 0.98) break } if (!c.length || c.at(-1)[3] < 0.98) c.push(rgba(base.bg.replace(/\/.*/, ''))); above = c.reduceRight((a, b) => over(b, a), above) }
  const behind = n => L.behind(n, above), px = v => Math.round(parseFloat(v) * 100) / 100 || 0
  const R = root.box, body = base.body
  const paints = n => { const b = n.bg && over(n.bg, behind(n)); return !!((b && far(b, behind(n)) > 5) || n.border || n.shadow || n.bgImage) }
  const inline = n => /inline|contents/.test(n.cs.display)
  const sizesOf = n => { const s = new Map(); walk(n, k => { if (k.own) { const z = px(k.cs.fontSize); s.set(z, (s.get(z) || 0) + k.own.length) } }); return s }
  const bigMedia = n => { let m = 0; walk(n, k => { if (k.media) m = Math.max(m, Math.min(k.box.w, k.box.h)) }); return m }

  /** Is this one phrase, however many spans it was split into? */
  function phrase(n) {
    if (!n.chars || bigMedia(n) > 56) return false
    const blocks = parts(n).filter(k => k.chars && !inline(k))
    if (/^(H[1-6]|P|BLOCKQUOTE|LABEL|FIGCAPTION|SUMMARY)$/.test(n.tag)) return blocks.length < 2 || sizesOf(n).size === 1
    if (n.own) return !blocks.length || n.own.length > 30
    const ks = parts(n).filter(k => k.chars); if (ks.length < 2) return false
    if (/^(A|BUTTON)$/.test(n.tag) && n.chars <= 60 && sizesOf(n).size === 1 && n.box.h < 80) return true
    if (sizesOf(n).size > 1) return false
    if (ks.every(k => inline(k) && phrase(k) || inline(k) && k.own) && n.links < 2) return true
    if (ks.some((k, i) => i && L.clean(k.e.textContent) === L.clean(ks[i - 1].e.textContent) && Math.abs(k.box.y - ks[i - 1].box.y) < 4 && Math.abs(k.box.x - ks[i - 1].box.x) < 4)) return false // one text laid over itself
    const s = px((n.big?.e && getComputedStyle(n.big.e).fontSize) || 0) // a headline split into lines
    return s >= body * 1.4 && n.chars < 220 && n.links === 0 && ks.every((k, i) => k.kids.length < 12 && (!i || Math.abs(k.box.y - ks[i - 1].box.y) < 4 || k.box.y - ks[i - 1].box.y - ks[i - 1].box.h < s * 0.35))
  }
  /** Letters filled by a background, set on the text or on a box around it. */
  const filled = e => { for (let p = e, i = 0; p && i < 6; p = p.parentElement, i++) { const c = getComputedStyle(p); if (/text/.test(c.webkitBackgroundClip || c.backgroundClip || '')) return true; if (rgba(getComputedStyle(e).webkitTextFillColor)[3] > 0.05) return false } return false }
  /** The lines of a text as they sit on the page: what stands within the height of another is on its line. */
  const rowsOf = n => {
    const all = [], range = document.createRange(); walk(n, k => { const b = k.textBox; if (k.own) for (const c of k.e.childNodes) if (c.nodeType === 3 && c.data.trim()) { range.selectNodeContents(c); for (const q of range.getClientRects()) { const r = L.box(q); if (r.w >= 1 && r.y + r.h / 2 >= b.y - 1 && r.y + r.h / 2 <= b.y + b.h + 1) all.push(r) } } })
    const out = []; for (const r of all.sort((a, b) => b.h - a.h)) { const mid = r.y + r.h / 2; if (!out.some(l => mid > l.y && mid < l.y + l.h)) out.push({ y: r.y, h: r.h, mid }) } return out.sort((a, b) => a.mid - b.mid)
  }
  /** How much transforms enlarge the block around an element. */
  const grown = e => { while (!e.offsetHeight && e.parentElement) e = e.parentElement; return e.getBoundingClientRect().height / e.offsetHeight || 1 }
  const typeOf = n => {
    let t = n; walk(n, k => { if (k.own && (!t.own || k.own.length > t.own.length * 1.01)) t = k }); let tb = null; walk(n, k => { tb = L.join(tb, k.textBox) })
    const c = t.cs, size = px(c.fontSize), rows = rowsOf(n), lines = rows.length || 1, lh = c.lineHeight !== 'normal' ? parseFloat(c.lineHeight) / size : lines > 1 ? (rows.at(-1).mid - rows[0].mid) / (lines - 1) / grown(t.e) / size : 0, inks = new Map(); walk(n, k => { if (k.own) { const x = hex(k.cs.color), l = inks.get(x) || { n: 0, most: 0 }; l.n += k.own.length; if (k.own.length > l.most) { l.most = k.own.length; l.e = k.e } inks.set(x, l) } })
    const worn = [...inks].filter(x => x[1].n >= n.chars * 0.12).slice(0, 3), clipText = filled(t.e), tints = clipText ? [] : worn.map(([, l], at) => { const v = L.tint(l.e); return v && { at, ...v } }).filter(Boolean)
    return { size, lh: Math.round(lh * 100) / 100, weight: +c.fontWeight, ls: c.letterSpacing === 'normal' ? 0 : Math.round(parseFloat(c.letterSpacing) / size * 1000) / 1000, face: c.fontFamily.split(',')[0].replace(/["']/g, '').trim(), colours: clipText ? ['gradient text'] : worn.map(x => x[0]), ...(tints.length && { tints }), upper: c.textTransform === 'uppercase', italic: c.fontStyle === 'italic', align: c.textAlign, wrap: /balance|pretty/.test(c.textWrap || c.textWrapStyle || '') ? (c.textWrapStyle || c.textWrap) : '', lines, measure: lines > 2 ? Math.round(n.chars / (lines - 0.4)) : 0, underline: /underline/.test(c.textDecorationLine), mono: /mono|code/i.test(c.fontFamily.split(',')[0]), features: c.fontFeatureSettings !== 'normal' ? c.fontFeatureSettings : c.fontVariantNumeric !== 'normal' ? c.fontVariantNumeric : '', w: tb.w }
  }
  /** Visible shadow layers as "x y blur spread colour", strongest reach first. */
  const shadowOf = v => { const l = (v || '').split(/,(?![^(]*\))/).map(x => { const m = x.match(/(rgba?|color|oklab|oklch|lab|lch)\([^)]*\)|#\w+/), nums = x.replace(m?.[0] || '', '').match(/-?[\d.]+px/g)?.map(parseFloat) || [], c = rgba(m?.[0] || 'black'); return { c, nums, text: `${/inset/.test(x) ? 'inset ' : ''}${nums.slice(0, nums[3] ? 4 : 3).join(' ')} ${hex(c)}` } }).filter(x => x.c[3] > 0.004 && x.nums.some(Boolean)); return l.length ? { layers: l.length, list: l.sort((a, b) => Math.max(...b.nums) - Math.max(...a.nums)).map(x => x.text) } : null }
  const surfaceOf = n => {
    const c = n.cs, b = behind(n), bg = n.bg && over(n.bg, b), r = [c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomRightRadius, c.borderBottomLeftRadius].map(px)
    const sides = n.border && ['Top', 'Right', 'Bottom', 'Left'].map((s, i) => n.border[i] ? { w: n.border[i], c: hex(c[`border${s}Color`]), s } : null).filter(Boolean)
    return { bg: n.bg && far(bg, b) > 3 ? hex(n.bg) : '', gradient: n.bgImage && /gradient/.test(n.bgImage) ? n.bgImage.match(/[a-z-]*gradient/)[0] + ' ' + [...new Set((n.bgImage.match(/(rgba?|color|oklch|oklab|lab|lch|hsla?)\([^()]*\)/g) || []).map(hex))].slice(0, 4).join(' ') : '', image: /url\(/.test(n.bgImage || ''), radius: r.every(x => x === r[0]) ? r[0] : r, pill: r[0] >= n.box.h / 2 - 1 && r[0] > 0, border: sides ? (sides.length === 4 ? { ...sides[0], s: '' } : { ...sides[0], s: sides.map(x => x.s.toLowerCase()).join('+') }) : null,
      shadow: shadowOf(n.shadow), blur: c.backdropFilter && c.backdropFilter !== 'none' ? c.backdropFilter : '', pad: ['Top', 'Right', 'Bottom', 'Left'].map(s => px(c['padding' + s])) }
  }
  /** Two stacked boxes, one a hair smaller, read as a border. */
  const ringed = (n, skin) => {
    const stack = []; walk(n, k => { if (k !== n && k.bg && k.bg[3] > 0.9 && Math.abs(k.box.w - skin.box.w) < 9 && Math.abs(k.box.h - skin.box.h) < 9) stack.push(k); if (stack.length > 3) return false })
    const [a, b] = stack, d = b && (a.box.w - b.box.w) / 2; return d >= 0.5 && d <= 3 && far(a.bg, b.bg) > 6 ? { ...surfaceOf(b), bg: hex(b.bg), border: { w: Math.round(d), c: hex(a.bg), s: '' } } : surfaceOf(skin)
  }
  /** Inner air: distance from a box's edges to its content, which is what the eye reads as padding. */
  const airOf = n => { let k = null; for (const c of parts(n)) if (!L.backdrop(c, n)) k = L.join(k, c.ink); k = L.join(k, n.textBox); return k ? [k.y - n.box.y, n.box.x + n.box.w - k.x - k.w, n.box.y + n.box.h - k.y - k.h, k.x - n.box.x].map(v => Math.round(v)) : null }
  const layoutOf = n => {
    const ks = parts(n).filter(k => (k.ink || k.bg || k.area > 1600) && !/absolute|fixed/.test(k.cs.position) && k.full.w > 8 && k.full.h > 8); if (ks.length < 2) return null
    const rows = []; for (const k of ks.slice().sort((a, b) => a.full.y - b.full.y || a.full.x - b.full.x)) { const r = rows.find(r => k.full.y < r[0].full.y + r[0].full.h * 0.6 && !r.some(q => Math.abs(q.full.x - k.full.x) < 4)); r ? r.push(k) : rows.push([k]) }
    const wide = rows.reduce((a, r) => (r.length > a.length ? r : a)).sort((a, b) => a.full.x - b.full.x), grid = /grid/.test(n.cs.display), flex = /flex/.test(n.cs.display)
    if (wide.length < 2) return null
    const gx = px(n.cs.columnGap) || Math.round(wide[1].full.x - wide[0].full.x - wide[0].full.w), gy = rows.length > 1 ? px(n.cs.rowGap) || Math.round(Math.min(...rows[1].map(k => k.full.y)) - Math.max(...rows[0].map(k => k.full.y + k.full.h))) : 0
    const tracks = grid && !/none|\[/.test(n.cs.gridTemplateColumns) ? n.cs.gridTemplateColumns.split(' ').map(parseFloat) : null, even = tracks && tracks.length > 1 && Math.max(...tracks) - Math.min(...tracks) < 2
    return { n: ks.length, rows: rows.length, cols: wide.length, gx, gy, kind: grid ? 'grid' : flex ? 'flex' : 'blocks', widths: wide.map(k => Math.round(k.full.w)), tracks: even ? tracks.length : 0, cells: even ? ks.map(k => { const g = px(n.cs.columnGap), t = tracks[0] + g, a = Math.round((k.full.x - n.full.x - px(n.cs.paddingLeft)) / t) + 1; return [a, a + Math.max(1, Math.round((k.full.w + g) / t)) - 1] }) : null,
      bands: rows.map(r => r.slice().sort((a, b) => a.full.x - b.full.x).map(k => Math.round(k.full.w))), inner: Math.round(n.full.w - px(n.cs.paddingLeft) - px(n.cs.paddingRight)), align: n.cs.alignItems, off: ks.filter(k => k.full.x > R.x + R.w - 8 || k.full.x + k.full.w < R.x + 8).length, joined: gx <= 1 }
  }

  // Asked about a mock-up itself, or something in one: then its parts are what matters, and what it inherits says nothing.
  const asked = !!el.closest('[aria-hidden=true],[inert],[role=img]') || getComputedStyle(el).pointerEvents === 'none'
  const mockup = n => {
    if (n.count < 14 || n === root || asked) return false
    const quiet = n.e.getAttribute('aria-hidden') === 'true' || n.e.getAttribute('role') === 'img' || n.e.inert || n.cs.pointerEvents === 'none'
    if (n.links > 2 || n.box.w < 60 || n.box.h < 60) return false
    if (quiet) return true
    let small = 0; for (const [s, c] of sizesOf(n)) if (s <= body * 0.88) small += c
    const titled = [...n.e.querySelectorAll('h1,h2,h3,h4')].some(h => px(getComputedStyle(h).fontSize) >= body * 1.15)
    return !titled && n.count >= 40 && n.box.w > 120 && n.box.h > 100 && small > n.chars * 0.6 && n.box.w * n.box.h < R.w * R.h * 0.6
  }
  /** The shapes of a drawing, from the first level that has more than one. */
  function drawn(n) {
    const real = k => k.getBoundingClientRect && !/^(defs|mask|clipPath|style|title|desc|linearGradient|radialGradient|filter|pattern|symbol|metadata)$/i.test(k.tagName), kids = e => [...e.children].filter(k => real(k) && getComputedStyle(k).display !== 'none' && (r => r.width > 2 || r.height > 2)(k.getBoundingClientRect()))
    let level = kids(n.e); for (let d = 0; level.length === 1 && kids(level[0]).length && d < 8; d++) level = kids(level[0])
    const paint = v => { const id = /^url\("?#([^")]+)/.exec(v); if (id) return [...(n.e.querySelector(`[id="${CSS.escape(id[1])}"]`)?.querySelectorAll('stop') || [])].map(s => hex(getComputedStyle(s).stopColor)); const c = v !== 'none' && rgba(v); return c && c[3] > 0.03 ? [hex(c)] : [] }
    return level.map(e => {
      const leaves = [e, ...e.querySelectorAll('*')].filter(k => /^(path|rect|circle|ellipse|line|polyline|polygon|text|use|image)$/i.test(k.tagName) && !k.closest('defs,mask,clipPath')), inks = new Map(); for (const k of leaves) { const c = getComputedStyle(k), r = k.getBoundingClientRect(); for (const h of [...paint(c.fill), ...(parseFloat(c.strokeWidth) > 0 ? paint(c.stroke) : [])]) inks.set(h, (inks.get(h) || 0) + r.width * r.height + 1) }
      return { n: { e, cs: getComputedStyle(e) }, role: 'shape', box: L.box(e.getBoundingClientRect()), kids: [], text: L.clean(e.textContent), drawn: { kind: e.tagName.toLowerCase(), parts: leaves.length, inks: [...inks].sort((a, b) => b[1] - a[1]).slice(0, 4).map(x => x[0]) } }
    })
  }
  // Nothing about these two shows in a picture taken at rest, so they have to be said. What a scroll reveal brought in is in the
  // picture (see wake() in scroll.js), and opacity that follows the scroll cannot be known from here: neither is called invisible.
  const fades = new Map(), opacity = e => { const o = +(window.__mpKnown?.shown.get(e)?.opacity ?? getComputedStyle(e).opacity); return o < 0.05 && e.getAnimations().some(a => a.timeline && a.timeline !== document.timeline) ? 1 : o }
  const fade = e => { if (!e || e === document.documentElement) return 1; if (!fades.has(e)) fades.set(e, fade(e.parentElement || e.getRootNode().host) * opacity(e)); return fades.get(e) }
  const unseen = n => { const shows = []; if (n.kids) walk(n, k => { if (k.own || k.media || paints(k)) shows.push(k.e) }); return (shows.length ? shows : [n.e]).every(e => fade(e) < 0.05) }
  /** "top 116" for the nearest sticky box from e up to `stop`, if it has room to travel in and nothing on the way that clips it. */
  const pins = (e, stop) => {
    for (let k = e; k && k !== stop && k !== document.body; k = k.parentElement || k.getRootNode().host) {
      const c = getComputedStyle(k), side = c.position === 'sticky' && ['top', 'bottom'].find(s => c[s] !== 'auto'), p = k.parentElement; if (!side || !p || p.getBoundingClientRect().height - k.getBoundingClientRect().height < 8) continue
      let held = false; for (let q = p; q && !held && q !== document.body && !q.hasAttribute('data-mp-scroll'); q = q.parentElement) held = /auto|scroll|hidden/.test(getComputedStyle(q).overflowY) && q.scrollHeight <= q.clientHeight + 1
      if (!held) return `${side} ${Math.round(parseFloat(c[side]))}`
    }
    return ''
  }
  const cut = s => s.length > 90 ? s.slice(0, 90) : s
  function itemsOf(n) {
    const b = n.box, item = (role, more = {}) => ({ n, role, box: b, kids: [], ...more })
    if (n.media === 'svg' && n === root) return drawn(n)
    if (n.media && n.kids.length === 0) {
      const natural = n.e.naturalWidth ? n.e.naturalWidth / n.e.naturalHeight : n.e.videoWidth ? n.e.videoWidth / n.e.videoHeight : 0
      if (b.w >= 40 && b.h >= 40 || n.area > 5000) return [item('media', { media: { kind: n.media, natural }, surface: surfaceOf(n) })]
      return b.w >= 14 && b.h >= 14 ? [item(b.w >= 48 && b.w > b.h * 1.5 ? 'logo' : 'icon', { media: { kind: n.media } })] : []
    }
    if (n.input) return [item('field', { text: n.e.placeholder || n.e.value || '', type: typeOfInput(n), surface: surfaceOf(n) })]
    const act = /^(A|BUTTON|SUMMARY)$/.test(n.tag) || n.e.getAttribute('role') === 'button', one = phrase(n)
    if (act && b.h <= 96 && b.w <= Math.max(420, R.w * 0.34) && n.chars <= 60 && (one || !n.chars) && n !== root) {
      let s = null; walk(n, k => { if (!s && paints(k) && k.box.h >= b.h * 0.7 && k.box.w >= b.w * 0.7) s = k })
      const pseudo = ['::before', '::after'].some(p => { const c = getComputedStyle(n.e, p); return c.content !== 'none' && rgba(c.backgroundColor)[3] > 0.05 && parseFloat(c.width) > b.w * 0.7 })
      if (n.chars) return [item(s && b.h >= 22 || pseudo ? 'button' : 'link', { text: L.clean(n.e.innerText), type: typeOf(n), ...(s && { surface: { ...surfaceOf(s), air: airOf(n) } }) })]
      if (n.imgs && b.w <= 96) return s ? [item('button', { text: L.clean(n.e.getAttribute('aria-label') || ''), iconOnly: true, surface: surfaceOf(s) })] : [item(b.w >= 48 && b.w > b.h * 1.5 ? 'logo' : 'icon', { text: L.clean(n.e.getAttribute('aria-label') || ''), media: { kind: 'icon link' } })]
    }
    if (mockup(n)) return [item('mock', { count: n.count, surface: paints(n) ? surfaceOf(n) : null })]
    const line = Math.min(b.w, b.h) >= 0.4 && ((b.h <= 3 && b.w >= 40) || (b.w <= 3 && b.h >= 24))
    if (line && (n.bg || n.border || n.bgImage) && !n.chars) return [item('rule', { surface: surfaceOf(n), upright: b.w <= 3 })]
    if (one && (!n.kids.some(k => !inline(k)) || !(paints(n) && b.h > 60 && n.box.h > (n.textBox?.h || 0) * 2.5))) {
      const t = typeOf(n), head = /^H[1-6]$/.test(n.tag), text = L.clean(n.e.innerText) || L.clean(n.e.textContent)
      if (paints(n) && b.h <= 48 && n.chars <= 40) return [item('badge', { text, type: t, surface: { ...surfaceOf(n), air: airOf(n) } })]
      let tb = null; walk(n, k => { tb = L.join(tb, k.textBox) })
      const it = item(t.size >= body * 1.45 || (head && t.size >= body * 1.05) || (head && t.weight >= 500) ? 'heading' : act ? 'link' : n.chars > 40 || t.lines > 1 ? 'body' : 'label', { text, type: t, box: { ...tb }, centred: t.align === 'center' })
      if (paints(n)) it.surface = { ...surfaceOf(n), air: airOf(n) }
      return [it]
    }
    const per = n.kids.map(k => [k, itemsOf(k)]), kids = per.flatMap(x => x[1])
    if (n === root) return kids
    // Inside a mock-up even a plain bar stands for something.
    if (asked && !kids.length && paints(n) && b.w >= 6 && b.h >= 4) { const s = surfaceOf(n); return [item('shape', { drawn: { kind: 'box', parts: 1, inks: [s.bg || s.gradient || s.border?.c || ''] } })] }
    // A box that gets its looks from a layer stretched over it (an absolute child) is still a card.
    const covers = (k, m) => Math.abs(k.box.w - m.box.w) < m.box.w * 0.04 && Math.abs(k.box.h - m.box.h) < m.box.h * 0.06
    let skin = null; if (!paints(n) && parts(n).length > 1 && b.w >= 80 && b.h >= 40) for (let k = parts(n).find(k => /absolute/.test(k.cs.position) && covers(k, n)), d = 0; k && d < 4 && !skin; d++) { if (paints(k)) skin = k; else k = parts(k).find(c => covers(c, k)) }
    if (skin && kids.length > 1 && !(b.w >= R.w * 0.985 && b.h >= R.h * 0.97)) return [item('card', { surface: { ...ringed(n, skin), air: null }, kids: kids.filter(k => !(k.role === 'backdrop' && !k.kids.length)).flatMap(k => (k.role === 'backdrop' ? k.kids : [k])) })]
    // A plain coloured box with nothing in it: a picture still to come, a tile, a swatch. Fades laid over an edge are not that.
    if (!kids.length && !n.chars && !n.media && b.w >= 40 && b.h >= 40 && (n.bg && far(over(n.bg, behind(n)), behind(n)) > 12 || n.bgImage && !/absolute|fixed/.test(n.cs.position)) && !L.backdrop(n, n.up)) return [item('panel', { surface: surfaceOf(n) })]
    const surface = paints(n) && b.w >= 60 && b.h >= 28 && (kids.length || n.media)
    if (surface && !(b.w >= R.w * 0.985 && b.h >= R.h * 0.97)) {
      const layer = L.backdrop(n, n.up) && !n.chars, S = surfaceOf(n), only = kids.length === 1 && kids[0]
      // Boxes nested to the same size are one box to the eye.
      if (only && /card|frame/.test(only.role) && Math.abs(only.box.w - b.w) < 8 && Math.abs(only.box.h - b.h) < 8) return [{ ...only, also: S }]
      // A small painted box with one short label that can be pressed is a button, whatever it is built from.
      const words = kids.filter(k => k.type); if (words.length === 1 && b.h >= 22 && b.h <= 64 && b.w <= 340 && n.chars <= 40 && kids.every(k => k.type || /icon|logo|media/.test(k.role)) && (n.e.closest('a,button,[role=button]') || n.e.querySelector('a,button,[role=button],input[type=submit]'))) return [item('button', { text: words[0].text, type: words[0].type, surface: { ...S, air: airOf(n) } })]
      const frame = !S.bg && !S.gradient && !S.image && !S.shadow && !S.radius && S.border?.s
      return [item(layer && !n.media ? 'backdrop' : frame ? 'frame' : kids.length ? 'card' : 'media', { surface: { ...S, air: kids.length ? airOf(n) : null }, layout: layoutOf(n), kids, ...(!kids.length && { media: { kind: n.media } }) })]
    }
    const lay = kids.length > 1 && layoutOf(n)
    if (lay && (lay.widths.filter(w => w >= R.w * 0.12).length >= 2) && lay.cols >= 2) {
      // Cells without a box of their own still belong together: picture, name, sentence; picture, name, sentence.
      const cells = per.filter(x => x[1].length > 1).length >= 2 ? per.flatMap(([k, l]) => (l.length > 1 ? [{ n: k, role: 'cell', box: k.box, kids: l }] : l)) : kids
      return [item('grid', { layout: lay, kids: cells })]
    }
    return kids
  }
  const typeOfInput = n => ({ size: px(n.cs.fontSize), lh: null, weight: +n.cs.fontWeight, ls: 0, face: '', colours: [hex(n.cs.color)], lines: 1 })

  let top = itemsOf(root).flat()
  if (top.length === 1 && top[0].n === root) top = top[0].kids.length ? top[0].kids : top
  // A lone grid that is the whole section reads better as the section's own layout.
  let all = []; const each = (list, up) => { for (const it of list) { it.up = up; all.push(it); each(it.kids, it) } }; each(top, null)

  // The same words laid over themselves: a colour or blend trick, or a rolling digit.
  const twins = list => { const out = []; for (const i of list) { const t = i.text && out.find(o => o.text === i.text && Math.abs(o.box.x - i.box.x) < 4 && Math.abs(o.box.y - i.box.y) < i.box.h * 1.5); if (t) { t.twin = i; t.double = i.n.cs.mixBlendMode !== 'normal' ? i.n.cs.mixBlendMode : t.n.cs.mixBlendMode !== 'normal' ? t.n.cs.mixBlendMode : 'copy'; for (let p = i.n; t.double === 'copy' && p; p = p.up) if (p.cs.mixBlendMode !== 'normal') t.double = p.cs.mixBlendMode } else { i.kids = twins(i.kids); out.push(i) } } return out }
  top = twins(top)
  // Small text right above a heading.
  const seq = all.filter(i => i.type && !i.surface)
  { const keep = new Set(); const go = l => l.forEach(i => { keep.add(i); go(i.kids) }); go(top); all = all.filter(i => keep.has(i)) }
  for (const i of seq) if (/label|body|link/.test(i.role) && i.type.size <= body * 1.15 && (i.text || '').length <= 60) {
    const h = seq.find(k => k.role === 'heading' && k.type.size > i.type.size * 1.2 && k.box.y >= i.box.y + i.box.h - 2 && k.box.y - i.box.y - i.box.h < 44 && Math.min(k.box.x + k.box.w, i.box.x + i.box.w) > Math.max(k.box.x, i.box.x)); if (h) i.role = 'eyebrow'
  }
  // Space from the previous item: below it, or beside it.
  const spacing = list => { const s = list.filter(i => i.role !== 'backdrop'); s.forEach((i, k) => { const above = s.slice(0, k).filter(p => p.box.y + p.box.h <= i.box.y + 3 && Math.min(p.box.x + p.box.w, i.box.x + i.box.w) > Math.max(p.box.x, i.box.x)).sort((a, b) => b.box.y + b.box.h - a.box.y - a.box.h)[0], prev = s[k - 1]
    if (above) i.gap = { down: Math.round(i.box.y - above.box.y - above.box.h) }; else if (prev && i.box.x >= prev.box.x + prev.box.w - 3 && Math.abs(i.box.y + i.box.h / 2 - prev.box.y - prev.box.h / 2) < Math.max(i.box.h, prev.box.h)) i.gap = { beside: Math.round(i.box.x - prev.box.x - prev.box.w) } }); for (const i of list) spacing(i.kids) }
  spacing(top)

  const gone = unseen(root), pinned = pins(el, null); for (const i of all) { if (!gone && !i.up?.unseen && unseen(i.n)) i.unseen = true; const s = pins(i.n.e, (i.up?.n || root).e); if (s) i.sticky = s }

  // Say a repeated thing once.
  const roles = i => i.kids.map(k => k.role)
  const alike = (a, b) => {
    if (a.role !== b.role || !a.unseen !== !b.unseen) return false
    if (a.role === 'shape' && (a.drawn.kind !== b.drawn.kind || a.drawn.inks[0] !== b.drawn.inks[0] || Math.abs(a.box.h - b.box.h) > 3 + a.box.h * 0.3)) return false
    if (a.type && b.type && (Math.abs(a.type.size - b.type.size) > 1 || Math.abs(a.type.weight - b.type.weight) > 60)) return false
    if (/heading|body|eyebrow/.test(a.role) && !a.up) return false
    if (/card|cell|media|grid|mock|panel/.test(a.role) && Math.abs(a.box.w - b.box.w) > Math.max(a.box.w, b.box.w) * 0.16 && Math.abs(a.box.h - b.box.h) > Math.max(a.box.h, b.box.h) * 0.08) return false
    const A = roles(a), B = roles(b); if (!A.length && !B.length) return true
    const set = new Set([...A, ...B]); let same = 0; for (const r of set) if (A.includes(r) && B.includes(r)) same++; return same / set.size >= 0.5
  }
  const fold = list => {
    const out = []
    for (const i of list) { const f = out.find(o => alike(o, i)); if (f) (f.like ||= []).push(i); else out.push(i) }
    // The odd one never stands for the others: a tile twice as tall is said on its own, with what sets it apart.
    for (const o of [...out]) if (o.like?.length >= 2 && /card|cell|frame|media|mock/.test(o.role)) {
      const l = [o, ...o.like], w = i => i.n.full?.w ?? i.box.w, h = i => i.n.full?.h ?? i.box.h, mid = f => l.map(f).sort((a, b) => a - b)[l.length >> 1], W = mid(w), H = mid(h), far = (v, m) => Math.abs(v - m) > m * 0.25, odd = l.filter(i => far(w(i), W) || far(h(i), H)); // whole sizes: one cut off by the edge of a strip is no exception
      if (!odd.length || odd.length > l.length / 3) continue
      const rest = l.filter(i => !odd.includes(i)); delete o.like; out.splice(out.indexOf(o), 1, rest[0], ...odd); if (rest.length > 1) rest[0].like = rest.slice(1)
      for (const i of odd) i.odd = [far(h(i), H) && `${Math.round(h(i))} tall`, far(w(i), W) && `${Math.round(w(i))} wide`].filter(Boolean).join(' and ') + ` where the other ${rest.length} are ${[far(h(i), H) && Math.round(H), far(w(i), W) && Math.round(W)].filter(Boolean).join(' and ')}`
    }
    // Nor does one that is cut off at the edge of a strip, when another is whole.
    for (const o of [...out]) if (o.like && o.n.full && o.n.full.w > o.box.w + 8) { const i = o.like.findIndex(k => k.n.full && k.n.full.w <= k.box.w + 8); if (i < 0) continue; const w = o.like[i]; w.like = [o, ...o.like.filter(k => k !== w)]; delete o.like; out[out.indexOf(o)] = w }
    // Two of something is not yet a pattern, unless they are containers.
    const need = r => (/card|cell|frame|grid|media|mock/.test(r) ? 1 : 2), res = []
    for (const o of out) { res.push(o); if (o.like && o.like.length < need(o.role)) { res.push(...o.like); delete o.like } }
    res.sort((a, b) => list.indexOf(a) - list.indexOf(b)); for (const o of res) o.kids = fold(o.kids); return res
  }
  // Columns without a box of their own still repeat: heading, body, link; heading, body, link.
  top = fold(top)

  // Open containers from the outside in until the budget is spent.
  let shown = top.length; const open = new Set(), queue = top.map(i => ({ i, d: 1 }))
  while (queue.length) {
    queue.sort((a, b) => a.d - b.d || b.i.box.w * b.i.box.h - a.i.box.w * a.i.box.h); const { i, d } = queue.shift(); if (!i.kids.length) continue
    if (depth ? d < depth : shown + i.kids.length <= limit || (shown < limit * 0.6 && i.kids.length < limit)) { open.add(i); shown += i.kids.length; queue.push(...i.kids.map(k => ({ i: k, d: d + 1 }))) }
  }
  let next = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${ATTR}^="e"]`)].map(x => +x.getAttribute(ATTR).slice(1) || 0))
  const name = i => { const e = i.n.e; if (!document.contains(e) || e.getRootNode() !== document) return null; if (!e.hasAttribute(ATTR)) e.setAttribute(ATTR, 'e' + ++next); return e.getAttribute(ATTR) }
  const deep = i => i.kids.reduce((a, k) => a + 1 + deep(k), 0)
  const out = i => {
    const h = name(i), like = i.like?.map(k => ({ handle: name(k), box: k.box, ...diff(i, k) })), { n, up, kids, box, text, twin, ...rest } = i
    return { handle: h, ...rest, ...(twin && { copy: name(twin) }), box: { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) }, ...(text && { text: cut(text) }), like, inside: open.has(i) ? 0 : i.role === 'mock' ? i.count - 1 : deep(i), kids: open.has(i) ? kids.map(out) : [] }
  }
  /** What sets one repeat apart from the first. */
  const diff = (a, b) => { const d = []; if (a.surface && b.surface) { if (a.surface.bg !== b.surface.bg) d.push(b.surface.bg || 'no fill') } if (/card|media/.test(a.role) && Math.abs(a.box.w - b.box.w) > a.box.w * 0.16) d.push(`${Math.round(b.box.w)} wide`); if (a.sticky !== b.sticky) d.push(b.sticky ? `sticky ${b.sticky}` : 'not sticky'); return d.length ? { diff: d.join(', ') } : {} }
  const items = top.map(out); window.__mpN = next
  const count = l => l.reduce((a, i) => a + 1 + count(i.kids), 0)
  // The section itself.
  const ink = root.kids.filter(k => !L.backdrop(k, root)).reduce((a, k) => L.join(a, k.ink), root.textBox || null) || R
  let bg = root.bg ? over(root.bg, above) : null, fill = ''
  for (let n = root, d = 0; n && d < 6; d++) { if (n.bgImage && !fill) fill = /gradient/.test(n.bgImage) ? 'gradient' : 'image'; if (n.bg && n.box.w >= R.w * 0.95) bg = over(n.bg, bg || above); for (const k of parts(n)) if (L.backdrop(k, n) && k.box.w >= R.w * 0.95) { if (k.bg) bg = over(k.bg, bg || above); if (k.bgImage && !fill) fill = /gradient/.test(k.bgImage) ? 'gradient' : 'image' } n = parts(n).find(k => k.box.h >= R.h * 0.95 && k.box.w >= R.w * 0.9) }
  const wordy = all.filter(i => i.type), under = m => wordy.some(t => t.box.x >= m.box.x - 2 && t.box.y >= m.box.y - 2 && t.box.x < m.box.x + m.box.w && t.box.y < m.box.y + m.box.h)
  const lead = all.filter(i => !/backdrop|frame|rule|grid/.test(i.role) && !(i.role === 'media' && under(i))).reduce((a, i) => L.join(a, i.box), null) || ink
  return { handle: name({ n: root }), box: { x: Math.round(R.x), y: Math.round(R.y), w: Math.round(R.w), h: Math.round(R.h) }, content: { x: Math.round(lead.x), y: Math.round(lead.y), w: Math.round(lead.w), h: Math.round(lead.h) }, layout: layoutOf(root), bg: hex(bg || above), fill, ...(gone && { unseen: true }), ...(pinned && { sticky: pinned, stuck: getComputedStyle(el).position === 'sticky' }), items, total: all.length, shown: count(items), base }
}

// ---- saying it --------------------------------------------------------------------------------
const n1 = v => String(round(v, 1))
/** A length with its ratio to the base unit, when that ratio is clean enough to mean something. */
export const units = (px, u) => { const k = px / u; return `${round(px, 1)}${px >= u && Math.abs(k * 2 - Math.round(k * 2)) < 0.06 ? ` (${round(k, 1)}u)` : ''}` }
export function typeFacts(t, b, { ratio = true } = {}) {
  const r = t.size / b.body, out = [`${n1(t.size)}/${t.lh === null ? '-' : t.lh || 'normal'} w${t.weight}${t.ls ? ` ${t.ls > 0 ? '+' : ''}${t.ls}em` : ''}`]
  if (ratio && Math.abs(r - 1) > 0.04) out.push(`${round(r, 2)}x body`)
  if (t.upper) out.push('caps'); if (t.italic) out.push('italic')
  if (t.face && t.face !== b.face) out.push(t.face)
  const c = t.colours.filter(Boolean), as = x => inkText(x, t.as?.[x]); if (c.length > 1) out.push(`${as(c[0])} then ${as(c[1])}`); else if (c[0] && c[0] !== b.ink) out.push(as(c[0]))
  if (t.measure) out.push(`${t.lines} lines of ~${t.measure} chars`); else if (t.lines > 1) out.push(`${t.lines} lines`)
  if (t.wrap) out.push(t.wrap)
  if (t.features && t.features !== b.features && /tnum|tabular|ss\d|cv\d|zero/.test(t.features)) out.push(clip(t.features.replace(/"/g, ''), 24))
  return out.join(', ')
}
const radius = s => s.pill ? 'pill' : Array.isArray(s.radius) ? `radius ${s.radius.join('/')}` : s.radius ? `radius ${n1(s.radius)}` : 'square'
function surfaceFacts(s, u, { pad = true } = {}) {
  const out = []
  if (s.bg) out.push(s.bg); if (s.gradient) out.push(clip(s.gradient, 60)); if (s.image) out.push('image fill')
  if (s.border) out.push(`${s.border.w}px ${s.border.s ? s.border.s + ' ' : ''}border ${s.border.c}`)
  out.push(radius(s))
  if (s.shadow) out.push(`shadow ${s.shadow.list.slice(0, 2).join(' & ')}${s.shadow.layers > 2 ? ` & ${s.shadow.layers - 2} more` : ''}`)
  if (s.blur) out.push(s.blur)
  const a = pad && (s.pad?.some(v => v > 1) ? s.pad.map(Math.round) : null)
  if (a) out.push('pad ' + (a[0] === a[2] && a[1] === a[3] ? (a[0] === a[1] ? units(a[0], u) : `${n1(a[0])} ${n1(a[1])}`) : a.map(n1).join(' ')))
  return out
}
export function layoutFacts(l, u) {
  if (!l) return ''
  const gap = l.joined ? 'joined, no gap' : l.gy && Math.abs(l.gy - l.gx) > 1 && l.rows > 1 ? `gap ${units(l.gx, u)} across, ${units(l.gy, u)} down` : `gap ${units(l.gx, u)}`
  const w = l.widths, even = Math.max(...w) - Math.min(...w) < 4, sum = w.reduce((a, b) => a + b, 0)
  let cols, rows = l.rows > 1 ? `, ${l.rows} rows` : ''
  const say = r => (r.length === 1 ? (r[0] > l.inner * 0.96 ? 'full width' : `${r[0]}`) : Math.max(...r) - Math.min(...r) < 4 ? `${r.length} equal` : r.map(v => Math.round(v / r.reduce((a, b) => a + b, 0) * 100)).join(':'))
  const shapes = l.bands.map(say), short = l.bands.at(-1).length < l.cols && Math.abs(l.bands.at(-1)[0] - l.bands[0][0]) < 4 // an unfilled last row is not a different shape
  if (l.rows > 1 && l.rows <= 6 && new Set(short ? shapes.slice(0, -1) : shapes).size > 1) { cols = `rows of ${shapes.join(' / ')}`; rows = '' } else if (l.tracks > l.cols && l.cells) cols = `${l.tracks}-column grid, items on columns ${l.cells.slice(0, 6).map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(', ')}${l.cells.length > 6 ? ' …' : ''}`
  else if (even) cols = `${l.cols} equal columns of ${w[0]}`
  else if (l.cols <= 4) cols = `${l.cols} columns ${w.map(v => Math.round(v / sum * 100)).join(':')}`
  else cols = `${l.n} in a row`
  return `${cols}${rows}, ${gap}${l.off ? `, ${l.off} off screen` : ''}`
}
const RATIOS = [[1, '1:1'], [4 / 3, '4:3'], [3 / 2, '3:2'], [16 / 10, '16:10'], [16 / 9, '16:9'], [2, '2:1'], [21 / 9, '21:9'], [3 / 4, '3:4'], [2 / 3, '2:3'], [9 / 16, '9:16'], [4 / 5, '4:5'], [5 / 4, '5:4']]
const ratioOf = (w, h) => RATIOS.find(([r]) => Math.abs(w / h / r - 1) < 0.015)?.[1] || `${round(w / h, 2)}:1`

/** The handful of facts that matter for an item's role. */
export function factsFor(i, root) {
  const b = root.base, u = b.unit, W = root.box.w, out = []
  if (i.role === 'media' || i.role === 'mock') {
    out.push(i.role === 'mock' ? 'built in HTML' : i.media.kind, `${i.box.w}x${i.box.h}`, ratioOf(i.box.w, i.box.h))
    out.push(i.box.w >= W * 0.985 ? 'full bleed' : `${Math.round(i.box.w / W * 100)}% of ${root.handle}'s width`)
    if (i.surface) out.push(...surfaceFacts(i.surface, u, { pad: false }).filter(x => x !== 'square'))
  } else if (i.role === 'rule') {
    const s = i.surface; out.push(`${i.upright ? i.box.w : i.box.h}px ${s.bg || s.border?.c || clip(s.gradient, 50) || ''}`, i.upright ? `${i.box.h} tall` : i.box.w >= W * 0.985 ? 'full bleed' : `${i.box.w} wide`)
  } else if (/icon|logo/.test(i.role)) out.push(`${i.box.w}x${i.box.h}`, i.media.kind)
  else if (/button|badge|field/.test(i.role)) {
    out.push(`${i.box.h} high`)
    if (i.surface) out.push(...surfaceFacts(i.surface, u, { pad: false })); if (i.surface?.air && i.text && !i.iconOnly) out.push(`${i.surface.air[3]} side padding`)
    if (i.type) out.push(typeFacts(i.type, b)); if (i.iconOnly) out.push('icon only')
  } else if (i.type) { out.push(typeFacts(i.type, b)); if (i.centred && i.role !== 'label') out.push('centred'); if (i.surface) out.push(...surfaceFacts(i.surface, u)) } else if (i.role === 'grid') { out.push(layoutFacts(i.layout, u)); const m = Math.round((W - i.box.w) / 2); if (Math.abs(i.box.x - root.box.x - m) < 6 && m > 8) out.push(`${i.box.w} wide, centred`) } else if (i.role === 'cell') out.push(`${i.box.w}x${i.box.h}`); else if (/card|frame|backdrop|panel/.test(i.role)) {
    out.push(`${i.box.w}x${i.box.h}`, ...surfaceFacts(i.surface, u, { pad: !i.surface.air || i.surface.pad.some(v => v > 1) })); if (i.also) out.push('inside ' + surfaceFacts(i.also, u, { pad: false }).filter(x => x !== 'square').join(' ')); if (i.layout) out.push(layoutFacts(i.layout, u))
  }
  if (i.role === 'shape') out.push(`${i.drawn.kind}${i.drawn.parts > 1 ? ` of ${i.drawn.parts} shapes` : ''}`, `${i.box.w}x${i.box.h}`, i.drawn.inks.join(' '))
  if (i.odd) out.push(i.odd)
  if (i.double) out.push(`set twice, its copy ${i.copy ? `${i.copy} ` : ''}is ${i.double === 'copy' ? 'in the same place' : `blended ${i.double}`}`)
  if (i.sticky) out.unshift(`sticky ${i.sticky}`); if (i.unseen) out.unshift('invisible at rest (opacity 0)')
  return out.filter(Boolean).join(', ')
}

/** What a picture is made of, in one line. */
const madeOf = m => {
  const pc = v => `${Math.max(1, Math.round(v * 100))}%`, sits = m.weight && m.filled < 0.6 ? `, weight ${m.weight === 'centre' ? 'in the centre' : `to the ${m.weight}`}` : ''
  return m.colours.length ? `  ${m.ground ? `on ${m.ground}: ` : ''}${m.colours.map(c => `${c.hex} ${pc(c.share)}`).join(', ')}${m.weight ? `; fills ${pc(m.filled)} of its box${sits}` : ''}${m.cut.length ? `; cut off by the ${m.cut.join(' and ')} edge` : ''}` : '  shows next to nothing'
}

/** Aligned outline text. `opts.max` trims it with an honest count. */
export function outlineText(o, { max = 60 } = {}) {
  const rows = []
  const add = (i, d) => {
    const gap = i.gap ? ('down' in i.gap ? (i.gap.down < -4 ? 'over' : `+${Math.max(0, i.gap.down)}`) : `>${i.gap.beside}`) : ''
    rows.push([`${'  '.repeat(d)}${i.handle || '(shadow)'}`, i.role, i.text ? `"${clip(i.text, 34)}"` : '', gap, factsFor(i, o) + (i.inside ? `  [+${i.inside} inside]` : '')])
    if (i.made) rows.push(['', '', '', '', madeOf(i.made)])
    for (const k of i.kids) add(k, d + 1)
    if (i.like?.length) { const odd = i.like.filter(k => k.diff), hs = i.like.map(k => k.handle).filter(Boolean); rows.push([`${'  '.repeat(d)}`, '', '', '', `${i.like.length} more like ${i.handle}: ${hs.slice(0, 8).join(' ')}${hs.length > 8 ? ' …' : hs.length < i.like.length ? ` and ${i.like.length - hs.length} in shadow DOM` : ''}${odd.length ? ` (${odd.slice(0, 4).map(k => `${k.handle} ${k.diff}`).join('; ')})` : ''}`]) }
  }
  for (const i of o.items) add(i, 0)
  const w = [0, 1, 2, 3].map(c => Math.max(...rows.map(r => r[c].length), 0)), lines = rows.map(r => `  ${r[0].padEnd(w[0])}  ${r[1].padEnd(w[1])}  ${r[2].padEnd(w[2])}  ${r[3].padEnd(w[3])}  ${r[4]}`.trimEnd())
  return lines.length > max ? [...lines.slice(0, max), `  … ${lines.length - max} more lines; look at a smaller part, or use --depth 1`].join('\n') : lines.join('\n')
}
