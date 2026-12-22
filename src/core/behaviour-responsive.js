// How a section answers to width: reading the conditions someone wrote, measuring what really
// happens, and turning rows of numbers back into the rule that made them.
import { ATTR } from './handles.js'
import { round } from './util.js'

/** Width conditions in rules that touch the section. Text comes back as written; `edges` are added in widthEdges. */
export async function readConditions(page, selector) {
  // Stylesheets from other origins can't be read from inside the page, so their text is fetched over DevTools.
  const closed = await page.evaluate(() => [...document.styleSheets].filter(s => { try { return !s.cssRules } catch { return true } }).map(s => s.href)), texts = []
  if (closed.length) {
    const cdp = await page.context().newCDPSession(page), sheets = []
    cdp.on('CSS.styleSheetAdded', e => sheets.push(e.header)); await cdp.send('DOM.enable'); await cdp.send('CSS.enable')
    for (const h of sheets) if (closed.includes(h.sourceURL)) texts.push((await cdp.send('CSS.getStyleSheetText', { styleSheetId: h.styleSheetId }).catch(() => ({ text: '' }))).text)
    await cdp.detach().catch(() => {})
  }
  const found = await page.evaluate(([sel, texts, A]) => {
    const root = document.querySelector(sel), up = []; for (let e = root.parentElement; e; e = e.parentElement) up.push(e)
    const media = new Map(), container = new Map(), memo = new Map()
    // States and pseudo-elements can't be matched here, so each is swapped for something that is always true.
    const bare = s => s.replace(/(?<!\\)::[\w-]+(\([^)]*\))?/g, ':not(mp-x)').replace(/(?<!\\):(hover|focus|focus-visible|focus-within|active|visited|before|after|checked|disabled|open|target)(?![\w-])/g, ':not(mp-x)')
    const hit = s => { if (memo.has(s)) return memo.get(s); let r = null; try { const q = bare(s); if (root.matches(q)) r = root; else r = root.querySelector(q); if (!r && up.some(u => u.matches(q))) r = 'outer' } catch {} ; memo.set(s, r); return r }
    const note = (map, text, rule, e) => { let m = map.get(text); if (!m) map.set(text, m = { text, rules: 0, outer: 0, on: [] }); m.rules++; if (e === 'outer') m.outer++; else if (m.on.length < 4) m.on.push(e) }
    const walk = (rules, ctx) => {
      for (const r of rules) {
        if (r instanceof CSSMediaRule) walk(r.cssRules, { ...ctx, m: [...ctx.m, r.conditionText || r.media.mediaText] })
        else if (window.CSSContainerRule && r instanceof CSSContainerRule) walk(r.cssRules, { ...ctx, c: [...ctx.c, { name: r.containerName, q: r.containerQuery || r.conditionText }] })
        else if (r.selectorText !== undefined) {
          const s = ctx.s ? (r.selectorText.includes('&') ? r.selectorText.replace(/&/g, `:is(${ctx.s})`) : `:is(${ctx.s}) ${r.selectorText}`) : r.selectorText
          if ((ctx.m.length || ctx.c.length) && r.style.length) { const e = hit(s); if (e) { for (const m of ctx.m) note(media, m, r, e); for (const c of ctx.c) note(container, (c.name ? c.name + ' ' : '') + c.q, r, e) } }
          if (r.cssRules?.length) walk(r.cssRules, { ...ctx, s })
        } else if (r.style && ctx.s && (ctx.m.length || ctx.c.length)) { const e = hit(ctx.s); if (e) { for (const m of ctx.m) note(media, m, r, e); for (const c of ctx.c) note(container, (c.name ? c.name + ' ' : '') + c.q, r, e) } }
        else if (r.cssRules) walk(r.cssRules, ctx)
        else if (r.styleSheet) try { walk(r.styleSheet.cssRules, r.media?.mediaText ? { ...ctx, m: [...ctx.m, r.media.mediaText] } : ctx) } catch {}
      }
    }
    let unread = 0; const top = { m: [], c: [], s: '' }
    for (const s of [...document.styleSheets, ...document.adoptedStyleSheets]) try { walk(s.cssRules, s.media?.mediaText ? { ...top, m: [s.media.mediaText] } : top) } catch { unread++ }
    for (const t of texts) try { const s = new CSSStyleSheet(); s.replaceSync(t); walk(s.cssRules, top); unread-- } catch {}
    const holder = (e, name) => { for (let x = e.parentElement; x; x = x.parentElement) { const c = getComputedStyle(x); if (c.containerType !== 'normal' && (!name || c.containerName.split(' ').includes(name))) return x } return null }
    const tag = e => e?.getAttribute(A) || null
    return { unread: Math.max(0, unread), media: [...media.values()].map(({ on, ...m }) => ({ ...m, on: on.map(tag) })), container: [...container.values()].map(({ on, ...m }) => ({ ...m, on: on.map(tag), holders: [...new Set(on.map(e => tag(e === 'outer' ? null : holder(e, /^(?!not\b)[\w-]+(?=\s)/.exec(m.text)?.[0]))))].filter(Boolean) })) }
  }, [selector, texts, ATTR])
  return found
}

const px = (n, u) => n * (u === 'px' ? 1 : u === 'em' || u === 'rem' ? 16 : u === 'cm' ? 37.8 : NaN)
/** Widths at which a condition flips, as the smallest whole width on the upper side. */
export function widthEdges(text) {
  // calc() in conditions is rare and always plain arithmetic on lengths.
  const t = text.replace(/calc\(([^()]+)\)/g, (_, b) => { let sum = 0, sign = 1; for (const p of b.split(/\s+/)) { if (p === '+' || p === '-') sign = p === '-' ? -1 : 1; else { const m = p.match(/^(-?[\d.]+)([a-z]+)$/); if (m) sum += sign * px(+m[1], m[2]) } } return sum + 'px' })
  const out = [], L = String.raw`(-?[\d.]+)(px|em|rem|cm)`, W = '(?:inline-size|width)'
  const add = (n, u, op) => { const v = px(n, u); if (!isFinite(v)) return; out.push(op === '>=' || op === '<' ? Math.ceil(v - 1e-6) : Math.floor(v + 1e-6) + 1) }
  for (const m of t.matchAll(new RegExp(`(min|max)-(?:device-)?${W}\\s*:\\s*${L}`, 'g'))) add(+m[2], m[3], m[1] === 'min' ? '>=' : '<=')
  for (const m of t.matchAll(new RegExp(`(?<![-\\w])${W}\\s*(>=|<=|>|<)\\s*${L}`, 'g'))) add(+m[2], m[3], m[1])
  for (const m of t.matchAll(new RegExp(`${L}\\s*(>=|<=|>|<)\\s*${W}`, 'g'))) add(+m[1], m[2], { '<=': '>=', '<': '>', '>=': '<=', '>': '<' }[m[3]])
  return [...new Set(out)]
}

/** Everything about the section's layout at the current size. Runs in the page. */
export const measure = (page, selector, cap = 900) => page.evaluate(([sel, A, cap]) => {
  const root = document.querySelector(sel); if (!root) return null
  for (const a of document.getAnimations()) if (window.CSSTransition && a instanceof CSSTransition) try { a.finish() } catch {} // a resize can start them; we want where they end
  let n = Math.max(window.__mpN || 0, 0, ...[...document.querySelectorAll(`[${A}^="e"]`)].map(x => +x.getAttribute(A).slice(1) || 0))
  const R = root.getBoundingClientRect(), els = {}, f = parseFloat, r1 = v => Math.round(v * 10) / 10, list = [root, ...root.querySelectorAll('*')].filter(e => !e.ownerSVGElement && !/^(br|script|style|source|wbr|option)$/.test(e.localName))
  // Component sites throw elements away and make them again. One that returns to the same place under the same name is the same part.
  const was = (window.__mpWas ??= new Map()), place = new Map([[root, '']]), here = new Set(list.map(e => e.getAttribute(A)).filter(Boolean))
  for (const e of list.slice(0, cap)) {
    if (e !== root) place.set(e, `${place.get(e.parentElement) ?? '?'}>${[...e.parentElement.children].indexOf(e)}${e.localName}.${typeof e.className === 'string' ? e.className : ''}`)
    const spot = sel + place.get(e); if (!e.hasAttribute(A)) { const h = was.get(spot); if (h && !here.has(h)) { e.setAttribute(A, h); here.add(h) } else e.setAttribute(A, 'e' + ++n) }
    was.set(spot, e.getAttribute(A))
    const c = getComputedStyle(e), k = e.getAttribute(A), P = e.parentElement?.getAttribute(A)
    if (c.display === 'none' || (!e.getClientRects().length && c.display !== 'contents')) { els[k] = { v: 0, up: P, own: c.display === 'none' ? 1 : 0 }; continue }
    const b = e.getBoundingClientRect(), o = { v: 1, up: P, d: c.display, p: c.position, x: r1(b.left - R.left), y: r1(b.top - R.top), w: r1(b.width), h: r1(b.height), fs: r1(f(c.fontSize) * 10) / 10, ta: c.textAlign.replace('-webkit-', ''), pt: r1(f(c.paddingTop)), pr: r1(f(c.paddingRight)), pb: r1(f(c.paddingBottom)), pl: r1(f(c.paddingLeft)), mt: r1(f(c.marginTop)) || 0, mb: r1(f(c.marginBottom)) || 0, br: r1(f(c.borderTopLeftRadius)) || 0, hid: c.visibility === 'hidden' ? 1 : 0 }
    const own = [...e.childNodes].some(q => q.nodeType === 3 && q.data.trim()); if (own) { o.t = 1; o.lh = c.lineHeight === 'normal' ? 0 : r1(f(c.lineHeight)); o.ls = f(c.letterSpacing) || 0 }
    if (/flex|grid/.test(c.display)) { o.rg = r1(f(c.rowGap)) || 0; o.cg = r1(f(c.columnGap)) || 0; if (/flex/.test(c.display)) { o.fd = c.flexDirection; o.fw = c.flexWrap } }
    if (/auto|scroll/.test(c.overflowX) && e.scrollWidth > e.clientWidth + 8) o.sx = 1
    const kids = [...e.children].map((q, i) => ({ q, i })).filter(({ q }) => !q.ownerSVGElement && q.localName !== 'br').map(({ q, i }) => { const s = getComputedStyle(q), z = q.getBoundingClientRect(); return { i, d: s.display, p: s.position, l: z.left, t: z.top, w: z.width, h: z.height } }).filter(q => q.d !== 'none' && q.d !== 'inline' && !/absolute|fixed/.test(q.p) && q.w > 2 && q.h > 2)
    if (kids.length > 1 && (/flex|grid/.test(c.display) || kids.every(q => q.w < b.width * 0.95))) {
      const rows = []; for (const q of [...kids].sort((a, b) => a.t - b.t)) { const row = rows.find(r => Math.min(r.b, q.t + q.h) - Math.max(r.t, q.t) > Math.min(r.b - r.t, q.h) * 0.5); if (row) { row.k.push(q); row.t = Math.min(row.t, q.t); row.b = Math.max(row.b, q.t + q.h) } else rows.push({ t: q.t, b: q.t + q.h, k: [q] }) }
      o.c = Math.max(...rows.map(r => r.k.length)); o.n = kids.length; o.o = rows.flatMap(r => r.k.sort((a, b) => a.l - b.l).map(q => q.i)).join(); o.minh = r1(Math.min(...rows.map(r => r.b - r.t)))
    }
    // A picture's shape is that of the box it is drawn in: padding and borders around it are not part of it.
    if (/^(img|svg|video|canvas)$/.test(e.localName)) {
      o.iw = b.width - f(c.paddingLeft) - f(c.paddingRight) - f(c.borderLeftWidth) - f(c.borderRightWidth); o.ih = b.height - f(c.paddingTop) - f(c.paddingBottom) - f(c.borderTopWidth) - f(c.borderBottomWidth)
      const par = e.getAttribute('preserveAspectRatio') || ''; o.fit = e.localName === 'canvas' || (e.localName === 'svg' && !e.hasAttribute('viewBox')) ? 'drawn' : e.localName === 'svg' ? /none/.test(par) ? 'fill' : /slice/.test(par) ? 'cover' : 'contain' : c.objectFit
    }
    els[k] = o
  }
  // Containers around the section decide its container queries, though they are not part of it.
  const outer = {}; for (let e = root.parentElement; e; e = e.parentElement) { const c = getComputedStyle(e); if (c.containerType === 'normal') continue; if (!e.hasAttribute(A)) e.setAttribute(A, 'e' + ++n); outer[e.getAttribute(A)] = { w: r1(e.getBoundingClientRect().width), pl: r1(f(c.paddingLeft)), pr: r1(f(c.paddingRight)) } }
  window.__mpN = n
  return { outer, w: innerWidth, h: innerHeight, rem: r1(f(getComputedStyle(document.documentElement).fontSize) * 100) / 100, els, skipped: Math.max(0, list.length - cap) }
}, [selector, ATTR, cap])

export const names = (page, handles) => page.evaluate(([list, A]) => Object.fromEntries(list.map(h => {
  const e = document.querySelector(`[${A}="${h}"]`); if (!e) return [h, { name: '(gone)', kin: h, text: '' }]
  const c = String(e.className?.baseVal ?? e.className ?? '').trim().split(/\s+/).filter(x => x && !/[:[\]()/@!]/.test(x)), p = e.parentElement
  return [h, { name: e.localName + (e.id && !/\d{3}|:/.test(e.id) ? '#' + e.id : '') + c.slice(0, 2).map(x => '.' + x).join(''), kin: `${e.localName}.${c.sort().join('.')}|${p?.localName}.${String(p?.className?.baseVal ?? p?.className ?? '')}`, text: (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40), img: /^(img|video|picture|canvas|svg)$/.test(e.localName) }]
})), [handles, ATTR])

const DISCRETE = { v: 1, d: 1, fd: 1, c: 1, o: 1, p: 1, ta: 1, sx: 1 }
const NUM = { fs: 'font-size', pt: 'padding-top', pr: 'padding-right', pb: 'padding-bottom', pl: 'padding-left', rg: 'row-gap', cg: 'column-gap', br: 'border-radius', mt: 'margin-top', mb: 'margin-bottom' }
export const PROP = NUM
/** What differs between the section at two widths, beyond ordinary flowing. `a` is the narrower. */
export function jumps(a, b, { discreteOnly = false } = {}) {
  const out = [], gap = Math.abs(b.w - a.w), scale = a.rem && b.rem ? b.rem / a.rem : 1
  for (const h of new Set([...Object.keys(a.els), ...Object.keys(b.els)])) {
    const x = a.els[h], y = b.els[h], X = x?.v, Y = y?.v
    if (!X && !Y) continue
    if (!X || !Y) { const s = x || y, P = s.up; const pa = a.els[P]?.v ?? 1, pb = b.els[P]?.v ?? 1; if (pa && pb) out.push({ h, k: 'v', from: X ? 1 : 0, to: Y ? 1 : 0, box: (X ? x : y) }); continue }
    for (const k of ['c', 'fd', 'o', 'p', 'ta', 'sx', 'd', 'hid']) {
      if ((x[k] ?? null) === (y[k] ?? null)) continue
      if (k === 'c' && (!x.c || !y.c) && x.n !== y.n) continue
      if (k === 'o') { const p = (x.o || '').split(','), q = (y.o || '').split(','), keep = p.filter(v => q.includes(v)).join(), keep2 = q.filter(v => p.includes(v)).join(); if (!x.o || !y.o || keep === keep2) continue }
      if (k === 'ta' && ((a.els[x.up]?.ta === x.ta && b.els[y.up]?.ta === y.ta) || !(x.t || y.t || x.n))) continue
      if (k === 'd' && (/inline/.test(x.d + y.d) || (x.c && x.c === y.c))) continue
      if (k === 'p' && [x.p, y.p].every(v => /static|relative/.test(v))) continue
      if (k === 'fd' && (x.n || y.n || 0) < 2) continue
      out.push({ h, k, from: x[k] ?? null, to: y[k] ?? null, box: y })
    }
    if (discreteOnly) continue
    for (const k in NUM) {
      const p = x[k], q = y[k]; if (p === undefined || q === undefined) continue
      if (k === 'fs' && !x.t && !y.t) continue
      if ((k === 'rg' || k === 'cg') && !(x.n > 1 || y.n > 1)) continue
      if ((k === 'mt' || k === 'mb') && (p < 0 || q < 0 || x.p === 'absolute')) continue
      const move = Math.abs(q - p * scale), tol = k === 'fs' ? 0.45 + gap * 0.09 : 1.6 + gap * 0.55
      if (move > tol) out.push({ h, k, from: p, to: q, box: y })
    }
  }
  return out
}

/** Numbers that hold still, step, and hold still again between samples i-1 and i: a change with no fluid part. */
export function steps(m, i) {
  const a = m[i - 1], b = m[i], p = m[i - 2] || a, n = m[i + 1] || b, out = []
  for (const h in b.els) {
    const x = a.els[h], y = b.els[h], P = p.els[h], Q = n.els[h]; if (!x?.v || !y?.v || !P?.v || !Q?.v) continue
    for (const k in NUM) if (x[k] !== undefined && y[k] !== undefined && Math.abs(x[k] - y[k]) > 0.9 && Math.abs((P[k] ?? 1e9) - x[k]) < 0.2 && Math.abs((Q[k] ?? 1e9) - y[k]) < 0.2 && !(k === 'fs' && !y.t) && !((k === 'rg' || k === 'cg') && !(y.n > 1)) && !/^m/.test(k)) out.push({ h, k, from: x[k], to: y[k], box: y })
  }
  return out
}

/** Straight pieces through (w, v) samples: [{from, to, a, b}] meaning v = a + b*w between those widths. */
export function pieces(samples, tol = 0.35) {
  const s = [...samples].sort((p, q) => p.w - q.w), out = []; let cur = []
  const line = q => { const n = q.length, mx = q.reduce((t, p) => t + p.w, 0) / n, my = q.reduce((t, p) => t + p.v, 0) / n, d = q.reduce((t, p) => t + (p.w - mx) ** 2, 0); const b = d ? q.reduce((t, p) => t + (p.w - mx) * (p.v - my), 0) / d : 0; return { a: my - b * mx, b } }
  const good = q => { const l = line(q); return q.every(p => Math.abs(l.a + l.b * p.w - p.v) <= tol + Math.abs(p.v) * 0.0006) }
  for (const p of s) { if (cur.length < 2 || good([...cur, p])) cur.push(p); else { out.push(cur); cur = [cur.at(-1), p] } }
  if (cur.length) out.push(cur)
  // Samples on either side of a corner can look like a short piece of their own; the neighbours explain them.
  const near = (l, p) => Math.abs(l.a + l.b * p.w - p.v) <= tol + Math.abs(p.v) * 0.0006
  for (let i = 1; i < out.length - 1; i++) { const l = line(out[i - 1]), r = line(out[i + 1]); if (out[i - 1].length > 2 && out[i + 1].length > 2 && out[i].every(p => near(l, p) || near(r, p))) out.splice(i--, 1) }
  const fits = out.map(q => ({ ...line(q), n: q.length, from: q[0].w, to: q.at(-1).w }))
  for (let i = 1; i < fits.length; i++) { const p = fits[i - 1], q = fits[i], x = Math.abs(p.b - q.b) > 1e-6 ? (q.a - p.a) / (p.b - q.b) : (p.to + q.from) / 2, k = Math.min(q.to, Math.max(p.from, x)); p.to = q.from = round(k, 0) }
  return fits.map(q => ({ ...q, b: Math.abs(q.b) < 0.0008 ? 0 : q.b, a: Math.abs(q.b) < 0.0008 ? round(q.a + q.b * (q.from + q.to) / 2, 1) : q.a }))
}
/** "3vw + 16", "100vw - 48", "32" */
export function formula({ a, b }) {
  if (!b) return `${round(a, 1)}`
  const v = round(b * 100, Math.abs(b) < 0.1 ? 2 : 1), c = round(a, Math.abs(a) < 10 ? 1 : 0)
  return `${v}vw${Math.abs(c) < 0.6 ? '' : c > 0 ? ` + ${c}` : ` - ${-c}`}`
}
/** Room inside a container, which is what its queries ask about. */
export const room = (m, h) => { const x = m.els[h]?.v ? m.els[h] : m.outer[h]; return x ? x.w - x.pl - x.pr : null }
