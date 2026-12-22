// Finds the bands a designer would name, from geometry: rows of content, what heads them, the space
// and background changes between them. Tag names are only a hint, because real sites nest and split freely.
import { ATTR } from './handles.js'
import { inPage } from './scan.js'
import { seenBase } from './seen.js'
import { clip } from './util.js'

/**
 * Call with the page scrolled to the top. Tags each section s1..sn in visual order.
 * Returns {sections: [{handle, label, y, height, note, kind, x?, also?, moments?}], axis, base, canvas}
 *   also     handles of sibling elements that belong to the same band but have no common wrapper
 *   moments  the section is scroll-driven: how many screens of scrolling it lasts
 */
export async function findSections(page) {
  const r = await inPage(page, detect, { ATTR })
  return { ...r, base: await seenBase(page, r.base), sections: r.sections.map(s => ({ ...s, label: label(s), note: note(s) })).map(({ facts, ...s }) => s) }
}

const NAMES = { nav: 'nav', banner: 'announcement', hero: 'hero', logos: 'logos', footer: 'footer', faq: 'faq', quotes: 'quotes', stats: 'stats', pricing: 'pricing', cta: 'call to action', cards: 'cards', carousel: 'carousel', media: 'media', form: 'form', text: 'text', intro: 'intro', canvas: 'canvas', panel: 'panel', band: 'band' }
const label = s => NAMES[s.kind] + (s.facts.title && !/nav|banner|footer/.test(s.kind) ? ` "${clip(s.facts.title, 44)}"` : '')
function note({ kind, facts: f, moments, also }) {
  const out = []
  if (f.titleSize && !/nav|banner|logos|footer/.test(kind)) out.push(`${f.align ? f.align + ' ' : ''}${f.titleSize}px heading`)
  if (f.repeat) out.push(f.repeat)
  else if (f.columns) out.push(f.columns)
  if (f.media) out.push(f.media)
  if (/nav|footer/.test(kind) && f.links) out.push(`${f.links} links${f.position ? ', ' + f.position : ''}`)
  if (f.bg) out.push(`on ${f.bg}`)
  if (moments) out.push(`scroll-driven over ${moments} screens`)
  else if (f.pins) out.push('parts of it pin while the page scrolls')
  if (also?.length) out.push(`split across ${also.length + 1} siblings`)
  return out.join(', ') || 'text only'
}

function detect(L, { ATTR }) {
  const { vw, vh, tree, parts, walk, backdrop, far, rgba, hex, over } = L
  for (const e of document.querySelectorAll(`[${ATTR}^="s"]`)) e.removeAttribute(ATTR)
  const root = tree(document.body); if (!root) return { sections: [], axis: 'y', base: null, canvas: null }
  const base = L.base(root), pageBg = rgba(base.bg.replace(/\/.*/, '')), TITLE = Math.max(24, base.body * 1.5)
  const abs = n => /absolute|fixed/.test(n.cs.position)
  const span = n => { const b = n.ink && n.box.h < n.ink.h * 0.5 ? L.join(n.box, n.ink) : n.box; return { y: b.y, h: b.h, b: b.y + b.h } }

  // Fixed layers: menus, overlays and canvases sit outside the flow, unless the page lives inside one.
  const out = new Set(); let canvasLayer = null
  const total = root.chars + root.area / 400
  walk(root, n => {
    if (n.cs.position !== 'fixed') return
    if (n.chars > 0 && n.chars >= root.chars * 0.4 && (n.chars > 200 || (n.chars + n.area / 400) > total * 0.4)) return
    let c = null; walk(n, k => { if (/canvas|video/.test(k.media || '') && k.box.w >= vw * 0.8 && k.box.h >= vh * 0.8) c = k })
    if (c && !(canvasLayer && canvasLayer.area > c.area)) canvasLayer = c
    out.add(n); return false
  })

  // The menu often floats over the hero, so take it out before cutting the page into bands.
  // A fixed one stays where the window is, wherever the page has been scrolled to.
  const pinned = n => { for (let p = n; p; p = p.up) if (p.cs.position === 'fixed') return true; return false }, topOf = n => n.box.y + (pinned(n) ? L.origin.y : 0)
  const menus = []
  walk(root, n => {
    if (menus.length) return false
    if (topOf(n) > 160) return
    const small = n.box.h >= 24 && n.box.h <= 200 && n.box.w >= vw * 0.3
    const said = /^(HEADER|NAV)$/.test(n.tag) || /navigation|banner/.test(n.e.getAttribute('role') || '') || !!n.e.querySelector('nav')
    if (small && n.links + n.buttons >= 2 && (said || /fixed|sticky|absolute/.test(n.cs.position)) && (n.big?.size || 0) < TITLE * 1.4) { menus.push(n); out.add(n); return false }
  })
  const solid = n => n.bg && n.bg[3] > 0.5
  const kidsOf = n => parts(n).filter(k => !out.has(k) && span(k).h >= 4 && (k.ink || solid(k) || k.bgImage))

  /** Background of a band: its own, or that of the wrappers and layers that fill it. */
  const bgOf = (n, d = 0) => {
    if (d > 5) return null
    if (n.box.w >= vw * 0.9) { if (solid(n)) return n.bg; for (const k of parts(n)) if (backdrop(k, n) && solid(k) && k.box.w >= vw * 0.9) return k.bg }
    const k = parts(n).filter(k => !abs(k) && k.box.h >= n.box.h * 0.8 && k.box.w >= vw * 0.9)
    return k.length === 1 ? bgOf(k[0], d + 1) : null
  }
  const isLogos = n => n.imgs >= 4 && n.box.h <= 280 && (n.big?.size || 0) < TITLE && n.chars < 260 && n.buttons < 5 && !/FOOTER/.test(n.tag) && n.area / n.imgs < 30000
  /** Opens with a short line of its own above something bigger, so it does not hang from the heading before it. */
  const labelled = (n, d = 0) => {
    // What waits for a scroll reveal has no ink yet, but it has its place.
    const at = k => k.ink || k.box, ks = parts(n).filter(k => !out.has(k) && !abs(k) && (k.ink || (k.box.h >= 120 && k.kids.length))).sort((a, b) => at(a).y - at(b).y); if (ks.length === 1 && d < 8) return labelled(ks[0], d + 1)
    const [a, b] = ks; return !!(b && a.ink && a.chars > 2 && a.chars < 40 && !a.area && a.ink.h < 60 && a.ink.y + a.ink.h <= at(b).y + 1 && at(b).h > a.ink.h * 4)
  }
  const inset = n => (n.bg || n.border || n.shadow) && n.box.w < vw * 0.94 && parseFloat(n.cs.borderRadius) > 0

  /** Lines, and marks on the edge of a row: they frame it, so the space between two rows is measured without them. */
  const framing = (n, y, b) => {
    const m = n.mark; if (n.chars || n.links || n.buttons || n.input || /img|video|canvas|frame/.test(n.media || '')) return false
    const edge = Math.min(Math.abs(m.y + m.h / 2 - y), Math.abs(m.y + m.h / 2 - b)) <= 12
    return Math.min(m.w, m.h) <= 3 || edge && m.h <= 24 || m.h >= (b - y) * 0.9 && m.w <= vw * 0.12
  }
  const content = (n, y, b) => { let i = n.mark && !framing(n, y, b) ? n.mark : null; for (const k of n.kids) if (k.ink && !backdrop(k, n)) i = L.join(i, content(k, y, b)); return i }

  function rowsOf(n) {
    const ks = kidsOf(n), layers = ks.filter(k => ks.length > 1 && backdrop(k, n)), rest = ks.filter(k => !layers.includes(k))
    let flow = rest.filter(k => !abs(k)), free = rest.filter(abs); if (!flow.length) { flow = free; free = [] }
    const rows = []
    for (const k of flow.sort((a, b) => span(a).y - span(b).y)) {
      const s = span(k), r = rows.at(-1)
      if (r && r.b - s.y > 0.3 * Math.min(r.b - r.y, s.h)) { r.kids.push(k); r.b = Math.max(r.b, s.b) } else rows.push({ kids: [k], y: s.y, b: s.b })
    }
    for (const k of free) {
      const s = span(k); let best = null, most = 0
      for (const r of rows) { const o = Math.min(r.b, s.b) - Math.max(r.y, s.y); if (o > most) { most = o; best = r } }
      if (best && most > s.h * 0.3) best.kids.push(k); else if (k.chars > 20 || k.area > vw * 80) rows.push({ kids: [k], y: s.y, b: s.b })
    }
    rows.sort((a, b) => a.y - b.y)
    // A line across the whole window, in an element of its own.
    const lines = parts(n).filter(k => { let wide = false; if (!k.chars && k.box.h <= 40) walk(k, m => { if (m.box.w >= vw * 0.98 && (m.media || m.bg || m.bgImage || m.border)) wide = true }); return wide })
    for (const [i, r] of rows.entries()) {
      r.lined = i > 0 && lines.some(l => l.box.y >= rows[i - 1].b - 2 && l.box.y + l.box.h <= r.y + 2)
      r.h = r.b - r.y; r.main = r.kids.reduce((a, b) => (b.box.w * b.box.h > a.box.w * a.box.h ? b : a))
      r.ink = r.kids.reduce((a, k) => L.join(a, k.ink), null) || { x: 0, y: r.y, w: vw, h: r.h }
      r.core = r.kids.reduce((a, k) => L.join(a, content(k, r.y, r.b)), null) || r.ink
      r.size = Math.max(0, ...r.kids.map(k => k.big?.size || 0)); r.title = r.size >= TITLE ? r.size : 0
      r.bg = bgOf(r.main); r.chars = r.kids.reduce((a, k) => a + k.chars, 0); r.area = r.kids.reduce((a, k) => a + k.area, 0)
      r.logos = r.kids.length === 1 && isLogos(r.main); r.sem = r.kids.length === 1 && /^(SECTION|FOOTER|HEADER|ARTICLE|ASIDE)$/.test(r.main.tag)
      r.divider = !r.chars && r.h < 200 && r.ink.h < 28 && r.main.imgs < 2
      r.footer = r.main.tag === 'FOOTER' || r.main.e.getAttribute('role') === 'contentinfo'; r.card = r.kids.every(inset)
    }
    return rows
  }

  function group(rows, d) {
    const gs = []
    let ruled = false
    for (const [i, r] of rows.entries()) {
      if (r.divider) { ruled = r.h >= 40; continue }
      const g = gs.at(-1), p = g?.rows.at(-1)
      let start = !g
      if (g) {
        const gap = r.core.y - (p.core.y + p.core.h), bgNew = far(r.bg || pageBg, p.bg || pageBg) > 14
        r.gap = gap
        const headingOnly = g.rows.length === 1 && g.title && g.rows[0].area < vw * 60 && g.h < vh * 0.45 && g.chars < 420 && !/^["“„«]/.test(L.clean(p.main.e.innerText)) && !(gap >= 96 && r.h >= vh * 0.4 && labelled(r.main))
        // Two neighbours that each fill a screen are two scenes, however closely their contents meet.
        const scenes = [r, p].every(q => q.kids.length === 1 && q.main.full.h >= vh * 0.85 && q.main.full.w >= vw * 0.9 && q.main.full.y % 1 < 0.6) && r.title && Math.abs(r.main.full.y - p.main.full.y - p.main.full.h) < 4
        if (scenes) start = true
        else if (r.footer || r.logos || g.logos) start = !(r.logos && headingOnly && gap < 90)
        else if (r.kids.length > 1 && r.kids.length === p.kids.length && Math.abs(r.h - p.h) < r.h * 0.12 && Math.abs(r.main.box.w - p.main.box.w) < 8) start = false // the next row of the same grid
        else if (r.card && p.card && Math.abs(r.h - p.h) < r.h * 0.25) start = false
        else if (bgNew && r.h >= 120) start = !headingOnly || !!r.title
        else if (r.sem && p.sem && !r.title && gap >= 96 && r.h >= vh * 0.4 && r.size >= base.body * 1.3 && r.size >= g.title * 0.8) start = true // a small heading, but as large as the one before it
        else if (r.title && !g.title) start = g.h >= vh * 0.3 || gap >= 72
        else if (r.title >= g.title * 0.7 && r.title) start = gap >= 88 || (r.sem && gap >= 40) || (!headingOnly && gap >= 56 && r.h >= vh * 0.4)
        else if (r.title) start = !headingOnly && gap >= 88 && (r.sem || r.h >= vh * 0.35)
        else if (headingOnly && r.sem && p.sem && gap >= 160 && r.h >= vh * 0.6) start = true
        else start = !headingOnly && r.h >= vh * 0.2 && (gap >= 128 || (r.sem && gap >= 64))
      }
      if (ruled && g && !start) start = r.h >= vh * 0.35 && !(g.rows.length === 1 && g.h < vh * 0.25)
      if (r.lined && g && r.sem && p.sem && r.title && g.title && r.h >= vh * 0.2) start = true
      ruled = false
      if (start) gs.push({ rows: [r], title: r.title, y: r.y, b: r.b, h: r.h, chars: r.chars, logos: r.logos })
      else { g.rows.push(r); g.title = Math.max(g.title, r.title); g.b = Math.max(g.b, r.b); g.h = g.b - g.y; g.chars += r.chars }
    }
    return gs
  }

  const whole = n => { const s = span(n); return [{ main: n, els: [n], y: s.y, b: s.b }] }
  function split(n, top, d = 0) {
    if (d > 40) return whole(n)
    const rows = rowsOf(n), s = span(n); if (!rows.some(r => !r.divider)) return whole(n)
    if (rows.length === 1) {
      const big = rows[0].kids.filter(k => span(k).h >= s.h * 0.6 && k.box.w >= vw * 0.5)
      if (big.length !== 1) return whole(n)
      const sub = split(big[0], top, d + 1)
      return sub.length > 1 || (top && s.h > vh * 1.3 && n === root) ? sub : whole(n)
    }
    const gs = group(rows, d)
    const introOnly = gs.length === 2 && gs[0].title && gs[0].h < vh * 0.3 && gs[0].rows.every(r => r.area < vw * 30)
    const apart = s.h > vh * 0.9 && gs.every((g, i) => g.h >= vh * 0.2 && (!i || g.rows[0].gap >= 96))
    if (gs.length > 1 && !introOnly && (top || s.h > vh * 1.35 || apart)) return gs.flatMap(g => g.rows.length === 1 && g.rows[0].kids.length === 1 ? split(g.rows[0].kids[0], false, d + 1)
      : g.rows.length === 1 ? sidebar(g.rows[0], d) : [{ main: g.rows.reduce((a, r) => (r.main.box.w * r.h > a.box.w * a.box.h ? r.main : a), g.rows[0].main), els: g.rows.flatMap(r => r.kids), y: g.y, b: g.b }])
    // One long block under a short intro: look inside the block.
    const tall = rows.reduce((a, b) => (b.h > a.h ? b : a))
    if (s.h > vh * 2 && tall.h > s.h * 0.6 && tall.kids.length === 1) {
      const sub = split(tall.main, false, d + 1)
      if (sub.length > 1) {
        const i = rows.indexOf(tall), rest = rs => rs.filter(r => r.h >= 60 && (r.chars || r.area)).flatMap(r => r.kids.map(k => ({ main: k, els: [k], y: span(k).y, b: span(k).b })))
        return [...rest(rows.slice(0, i)), ...sub, ...rest(rows.slice(i + 1))]
      }
    }
    return whole(n)
  }
  const sidebar = (r, d) => {
    const big = r.kids.filter(k => k.box.w >= vw * 0.5)
    if (big.length === 1 && r.h > vh * 1.8) return split(big[0], false, d + 1)
    return [{ main: r.main, els: r.kids, y: r.y, b: r.b }]
  }

  // Pages that travel sideways: large panels laid out in one line past the right edge.
  let axis = 'y', bands = null
  walk(root, n => {
    if (bands) return false
    const ps = parts(n).filter(k => k.full.w >= vw * 0.4 && k.full.h >= vh * 0.5 && k.full.h <= vh * 1.3 && !out.has(k)).sort((a, b) => a.full.x - b.full.x)
    if (ps.length < 3 || n.box.w * n.box.h < vw * vh * 0.4) return
    if (!ps.every((k, i) => !i || k.full.x >= ps[i - 1].full.x + ps[i - 1].full.w * 0.9)) return
    let below = 0; walk(root, k => { if (k === n) return false; if (k.own && k.box.y > vh * 1.2) below += k.chars })
    if (below < root.chars * 0.2) { axis = 'x'; bands = ps.map(k => ({ main: k, els: [k], y: k.full.y, b: k.full.y + k.full.h, x: k.full.x })) }
  })
  bands ||= split(root, true)

  // What fills a hole in the page: often a fixed canvas seen through it.
  if (canvasLayer && axis === 'y') {
    const first = Math.min(...bands.map(b => b.y), Infinity)
    if (first > vh * 0.4 || !bands.length) bands.unshift({ main: canvasLayer, els: [canvasLayer], y: 0, b: Math.min(first, vh * 2) || vh, canvas: true })
  }
  // Long stretches with nothing in the DOM, over a fixed canvas, are scenes the canvas draws.
  if (canvasLayer && axis === 'y') for (const [i, b] of [...bands].entries()) {
    const y = b.b, end = bands[bands.indexOf(b) + 1]?.y; if (end === undefined || end - y < vh * 1.5) continue
    let main = null; walk(root, n => { if (main || out.has(n)) return false; if (n.box.y >= y - vh * 0.6 && n.box.y + n.box.h <= end + vh * 0.6 && n.box.h >= (end - y) * 0.7) { main = n; return false } })
    if (main) bands.splice(bands.indexOf(b) + 1, 0, { main, els: [main], y, b: end, canvas: true, drawn: true })
  }
  // Nothing in the DOM at all: the page is one drawing.
  if (!bands.some(b => b.els.some(n => n.ink))) { let c = null; walk(root, n => { if (/canvas|video/.test(n.media || '') && !(c && c.area >= n.area)) c = n }); if (c && c.area > vw * vh * 0.4) bands = [{ main: c, els: [c], y: c.box.y, b: c.box.y + c.box.h, canvas: true, drawn: true }] }
  for (const m of menus) bands.unshift({ main: m, els: [m], y: topOf(m), b: topOf(m) + m.box.h, nav: true })
  bands = bands.filter(b => b.drawn || b.nav || b.b - b.y >= 20 && b.els.some(n => n.ink || solid(n) && far(n.bg, pageBg) > 14) && b.els.some(n => n.chars > 1 || n.area > 2000 || n.input))
  if (axis === 'y') bands.sort((a, b) => a.y - b.y || !!b.nav - !!a.nav)
  // A thin leftover belongs to the band above it.
  bands = bands.filter((b, i) => { const p = bands[i - 1]; const thin = b.b - b.y < 90 && !b.nav && i > 1 && p && !p.nav && !b.els.some(n => n.tag === 'FOOTER' || isLogos(n)) && b.els.reduce((a, n) => a + n.chars, 0) < 80; if (thin) { p.els.push(...b.els); p.b = Math.max(p.b, b.b) } return !thin })
  // The columns of links above the small print are part of the footer.
  if (axis === 'y' && bands.length > 3) {
    const z = bands.at(-1), p = bands.at(-2), sum = (b, k) => b.els.reduce((a, n) => a + n[k], 0)
    const same = far(z.els.map(n => bgOf(n)).find(Boolean) || pageBg, p.els.map(n => bgOf(n)).find(Boolean) || pageBg) < 14
    if (same && sum(p, 'links') >= 10 && sum(p, 'chars') / sum(p, 'links') < 30 && Math.max(...p.els.map(n => n.big?.size || 0)) < TITLE && sum(p, 'area') < vw * 60) { z.els.unshift(...p.els); z.y = p.y; z.foot = true; bands.splice(-2, 1) }
  }

  // ---- describing -------------------------------------------------------------------------------
  const visual = n => n.w * n.h, painted = k => !!(k.bg || k.border || k.shadow)
  const picture = n => { let a = 0; walk(n, k => { if (k.media) a = Math.max(a, k.area) }); return a }, classes = n => new Set((n.e.getAttribute('class') || '').split(/\s+/).filter(Boolean))
  /** The same kind of thing in another size: a row that also holds the heading, or a tile twice as wide, still counts. */
  const kin = (a, like, card) => { if (card && painted(a)) return true; const b = like[like.length >> 1], p = picture(b); if (p > 5000 && Math.abs(picture(a) - p) < p * 0.15) return true; const own = classes(a), shared = [...classes(b)].filter(c => like.every(k => classes(k).has(c))); return a.tag === b.tag && shared.length > 0 && shared.every(c => own.has(c)) }
  function repeats(els) {
    let best = null
    for (const e of els) walk(e, n => {
      if (/svg/i.test(n.tag)) return false
      const ks = parts(n).filter(k => k.ink && k.full.w >= 40 && k.full.h >= 24 && !abs(k)); if (ks.length < 2) return
      const m = ks[Math.floor(ks.length / 2)], like = ks.filter(k => Math.abs(k.full.w - m.full.w) <= m.full.w * 0.12 && Math.abs(k.full.h - m.full.h) <= m.full.h * 0.3)
      if (like.length < ks.length * 0.6 || like.length < 2) return
      const across = like.filter(k => Math.abs(k.full.y - like[0].full.y) < 6).length, area = like.reduce((a, k) => a + visual(k.full), 0)
      const rich = like.filter(k => k.count > 2 || k.area > 0).length
      if (rich < 2 || (like.length === 2 && across < 2)) return
      const card = like.filter(painted).length >= like.length / 2, all = ks.filter(k => like.includes(k) || kin(k, like, card))
      if (!best || area > best.area * 1.15) best = { n: like.length, all: all.length, row: Math.max(...all.map(a => all.filter(k => Math.abs(k.full.y - a.full.y) < 6).length)), mixed: all.some(k => Math.abs(k.full.w - m.full.w) > m.full.w * 0.12), across, area, w: m.full.w, h: m.full.h, card, off: like.filter(k => k.full.x + k.full.w * 0.5 > vw || k.full.x + k.full.w * 0.5 < 0).length, media: m.area > visual(m.full) * 0.5 }
    })
    return best
  }
  const nextSize = i => Math.max(0, ...(bands[i + 1]?.els || []).map(n => n.big?.size || 0)) * 0.9
  /** Prices side by side, set alike. */
  const plans = l => { const p = l.filter(n => /^[$€£]\s?\d[\d.,]*/.test(L.clean(n.e.innerText)) && n.big.size >= TITLE * 0.9); return p.some((a, i) => p.some((b, j) => j > i && a.big.size === b.big.size && Math.abs(a.textBox.y - b.textBox.y) < 10 && Math.abs(a.textBox.x - b.textBox.x) > 120)) }
  const titles = window.__mpTitles = new Map() // the overview checks that they can be seen in it
  const describe = (b, i) => {
    const els = b.els, text = els.map(n => n.e.innerText || '').join(' '), chars = els.reduce((a, n) => a + n.chars, 0), h = b.b - b.y
    const links = els.reduce((a, n) => a + n.links, 0), buttons = els.reduce((a, n) => a + n.buttons, 0)
    // The heading is the first text close to the largest size, so a giant decoration lower down does not win.
    const cand = []; for (const e of els) walk(e, n => { if (n.big && n.big.e === n.e && n.big.size >= base.body * 1.15) cand.push(n) })
    const words = cand.filter(n => !/^[\d\s$€£%.,+kKmMbBxX–-]+$/.test(n.own)), max = Math.max(0, ...cand.map(n => n.big.size)), top = Math.max(0, ...words.map(n => n.big.size))
    const first = words.filter(n => n.big.size >= top * 0.62).sort((a, z) => a.textBox.y - z.textBox.y || a.textBox.x - z.textBox.x)[0]
    if (first && !b.nav) titles.set('s' + (i + 1), first.e)
    const title = first ? L.phraseText(first.e) : axis === 'x' ? L.clean(els[0].e.getAttribute('aria-label') || (chars < 80 ? text : '')) : ''
    let align = ''
    if (first && axis === 'y') { const p = L.phrase(first.e), r = L.box(p.getBoundingClientRect()), t = first.cs.textAlign; const c = Math.abs(first.textBox.x + first.textBox.w / 2 - vw / 2); align = t === 'center' || (c < 12 && r.w < vw * 0.7) ? 'centred' : first.textBox.x > vw * 0.45 ? 'right-hand' : '' }
    const rep = repeats(els)
    let sticky = 0, pins = false, canvas = 0, video = 0, pics = 0, mediaBox = 0
    const lines = []
    for (const e of els) walk(e, n => {
      if (n.cs.position === 'sticky' && n.cs.top !== 'auto' && n.box.h > 20 && n.up && n.up.box.h > n.box.h * 1.2 && n.up.box.h > vh * 0.5) pins = true // it has room to stay behind in
      if (n.cs.position === 'sticky' && n.box.h >= vh * 0.6 && n.up && n.up.box.h >= n.box.h * 1.6) sticky = Math.max(sticky, n.up.box.h)
      if (n.media === 'canvas' && n.area > 20000) canvas += n.area; if (n.media === 'video') video += n.area
      if (/img|image/.test(n.media || '') && n.area > 6000) { pics++; mediaBox += n.area }
      const panel = n.bg && n.bg[3] > 0.5 && n.box.w > 40 && n.box.w < vw * 0.92 && n.box.h < vh && far(n.bg, L.behind(n)) > 12 // a plain coloured tile fills its place like a picture does
      if ((n.own && n.textBox) || n.media || panel) { const q = n.textBox || n.box; lines.push([q.y, q.y + q.h]) }
    })
    lines.sort((a, z) => a[0] - z[0]); let covered = 0, end = -Infinity; for (const [a, z] of lines) { if (z > end) { covered += z - Math.max(a, end); end = z } }
    const sparse = h > vh * 1.8 && covered < h * 0.4 && !(canvasLayer && rep && rep.n > 3)
    const moments = sticky && h > vh * 1.6 && !(rep && rep.n > 1 && covered > h * 0.75) ? Math.round(sticky / vh * 10) / 10 : sparse ? Math.round(h / vh * 10) / 10 : 0
    const q = s => els.reduce((a, n) => a + n.e.querySelectorAll(s).length + (n.e.matches(s) ? 1 : 0), 0)
    let fields = 0; for (const e of els) walk(e, n => { if (n.input && n.box.w >= 40 && !n.e.closest('[inert],[aria-hidden=true]')) fields++ }) // not those of a drawn app window
    const numbers = cand.filter(n => /^[<>~+$€£]?\s?[\d][\d.,]*\s?([%+xX]|[kKmMbBTt]\w{0,7})?\+?$/.test(L.clean(n.e.innerText)) && n.big.size >= TITLE * 0.9).length
    const lead = bands.findIndex(z => !z.nav && !(z.b - z.y < 90)), last = i === bands.length - 1
    const share = a => a / Math.max(1, vw * Math.min(h, vh * 3))
    const footerish = i > bands.length * 0.6 && !bands.some(z => z.els.some(n => n.tag === 'FOOTER')) && els.some(n => /(^|[-_ ])(?<!pre[-_ ]?)footer/i.test(`${n.e.id} ${n.e.getAttribute('class') || ''}`))
    const kind = b.nav ? 'nav' : axis === 'x' ? (canvas && share(canvas) > 0.5 && chars < 60 ? 'canvas' : 'panel')
      : b.foot || footerish || els.some(n => n.tag === 'FOOTER') || (last && links >= 8 && h < vh * 1.6 && bands.length > 2) || els.length === 1 && els[0].kids.some(k => k.tag === 'FOOTER' && k.box.h > h * 0.7) ? 'footer'
      : b.canvas ? (i <= lead && bands.length > 1 ? 'hero' : 'canvas')
      : h < 90 && i < lead ? 'banner'
      : i === lead && (max >= base.body * 1.8 || canvas + video + mediaBox > vw * vh * 0.4) ? 'hero'
      : els.some(isLogos) && !title ? 'logos'
      : /\bfaqs?\b|frequently asked/i.test(title) || q('details') >= 3 || (q('[aria-expanded]') >= 3 && (text.match(/\?/g) || []).length >= 3) ? 'faq'
      : /^(pricing|plans)\b/i.test(title) || plans(cand) && /(\/|\bper )\s?(mo|month|yr|year|annum|user|seat|member|editor)\b|billed (monthly|annually|yearly)/i.test(text) ? 'pricing'
      : numbers >= 3 ? 'stats'
      : q('blockquote') || (text.match(/[“”]/g) || []).length >= 4 || (text.match(/(^|\s)@\w{3,}/g) || []).length >= 4 || /testimonial/i.test(els.map(n => n.e.id + n.e.className).join()) ? 'quotes'
      : /^(trusted|used|chosen|backed|powering)\b.{0,30}\bby\b|\b(our|selected) (clients|customers|partners)\b/i.test(title) && chars < 260 && h < vh * 1.2 ? 'logos'
      : fields >= 3 ? 'form'
      : rep && rep.off >= 1 && rep.n >= 3 && rep.across > 2 ? 'carousel'
      : title && h < 200 && links + buttons < 3 && Math.round(max) >= nextSize(i) && mediaBox + canvas + video < 5000 && i < bands.length - 1 ? 'intro'
      : title && title.length <= 90 && chars < 420 && h < vh * 0.8 && mediaBox + canvas + video < vw * h * 0.5 && !(rep && rep.card) && links + buttons >= 1 && links + buttons <= 4 && !(rep && rep.n > 2) && i > bands.length * 0.55 ? 'cta'
      : rep && rep.n >= 3 && rep.area > vw * h * 0.12 ? 'cards'
      : canvas && share(canvas) > 0.4 ? 'canvas' : share(canvas + video + mediaBox) > 0.45 ? 'media' : title ? 'band' : chars > 200 ? 'text' : 'band'
    const bg = b.canvas ? null : bgOf(els.length === 1 ? els[0] : b.main), solidBg = bg && over(bg, pageBg)
    const cols = !rep && (() => { let r = null; for (const e of els) walk(e, n => { if (r) return false; const ks = parts(n).filter(k => k.ink && !abs(k) && k.box.w >= vw * 0.15 && k.box.h >= 80); if (ks.length === 2 && Math.abs(ks[0].box.y - ks[1].box.y) < ks[0].box.h * 0.5 && ks[0].box.x + ks[0].box.w <= ks[1].box.x + 4) r = `two columns ${Math.round(ks[0].box.w / (ks[0].box.w + ks[1].box.w) * 100)}:${Math.round(ks[1].box.w / (ks[0].box.w + ks[1].box.w) * 100)}` }); return r })()
    const logos = els.reduce((a, n) => a + n.imgs, 0)
    const media = kind === 'logos' ? (logos ? `${logos} marks` : '') : [canvas && `${b.canvas && b.main === canvasLayer ? 'fixed ' : ''}canvas`, video && 'video', pics && pics <= 3 && !rep?.media && `${pics} image${pics > 1 ? 's' : ''}`].filter(Boolean).join(' + ')
    return { kind, facts: { title, titleSize: first ? Math.round(first.big.size) : 0, align, links, position: b.nav && /fixed|sticky/.test(b.main.cs.position) ? b.main.cs.position : '',
      repeat: rep && !/nav|footer|banner/.test(kind) ? `${rep.all} ${rep.card ? 'cards' : rep.media ? 'images' : 'items'}${rep.mixed ? ' of mixed widths' : ''}${rep.row === rep.all ? ' in a row' : rep.row === 1 ? ' stacked' : `, ${rep.mixed ? 'up to ' : ''}${rep.row} across`}${rep.off ? ' (runs off screen)' : ''}` : '',
      pins: pins && !b.nav, columns: cols, media, bg: solidBg && far(solidBg, pageBg) > 6 ? hex(solidBg) : '' }, moments }
  }
  // Handles must be reachable from the document: for something inside a shadow root, its host, or the first box around it with a size.
  const host = e => { while (e.getRootNode() !== document) { e = e.getRootNode().host; while (e.getBoundingClientRect().height < 20 && e.parentElement && e.parentElement !== document.body) e = e.parentElement } return e }
  const sections = bands.slice(0, 60).map((b, i) => {
    const handle = 's' + (i + 1); host(b.main.e).setAttribute(ATTR, handle)
    const d = describe(b, i)
    return { handle, y: Math.round(b.y), height: Math.round(b.b - b.y), ...(b.x !== undefined && { x: Math.round(b.x), width: Math.round(b.main.full.w) }), kind: d.kind, facts: d.facts, ...(d.moments && { moments: d.moments }), alsoEls: b.els.filter(n => n !== b.main) }
  })
  let n = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${ATTR}^="e"]`)].map(x => +x.getAttribute(ATTR).slice(1) || 0))
  for (const s of sections) { s.also = s.alsoEls.filter(k => k.box.h >= s.height * 0.12 || k.big?.size >= TITLE).map(k => { const e = host(k.e); if (!e.hasAttribute(ATTR)) e.setAttribute(ATTR, 'e' + ++n); return e.getAttribute(ATTR) }); delete s.alsoEls; if (!s.also.length) delete s.also }
  window.__mpN = n; window.__mpS = sections.length // how many were given out on this load of the page, see resolve()

  // How much of what is seen has no CSS behind it.
  let drawn = 0; walk(root, k => { if (k.media === 'canvas') { const b = k.box; drawn = Math.max(drawn, Math.max(0, Math.min(vh, b.y + b.h) - Math.max(0, b.y)) * Math.max(0, Math.min(vw, b.x + b.w) - Math.max(0, b.x))) } })
  return { sections, axis, base, canvas: { share: Math.round(drawn / (vw * vh) * 100) / 100, fixed: !!canvasLayer?.media?.includes('canvas'), chars: root.chars }, dropped: Math.max(0, bands.length - 60) }
}
