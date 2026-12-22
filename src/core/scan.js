// Eyes inside the page. Turns the DOM into a tree of visible boxes with their paint, text and media,
// in page coordinates, so that everything built on top can reason from what is seen, not from tag names.

/** Runs fn(L, arg) in the page with this library as L. Works under strict CSP. fn must be self-contained. */
export const inPage = (page, fn, arg) => page.evaluate(`((${fn})((${lib})(), ${JSON.stringify(arg ?? null)}))`)

function lib() {
  const vw = innerWidth, vh = innerHeight
  const anchor = document.querySelector('[data-mp-scroll]'), how = anchor?.getAttribute('data-mp-scroll') || ''
  // Where page y = 0 currently is, in viewport coordinates.
  const origin = how === 'element' ? { x: -anchor.scrollLeft, y: -anchor.scrollTop } : how.startsWith('virtual') ? { x: 0, y: anchor.getBoundingClientRect().top - +how.split(':')[1] } : { x: -scrollX, y: -scrollY }

  const cv = document.createElement('canvas'); cv.width = cv.height = 1
  const cx = cv.getContext('2d', { willReadFrequently: true }), seen = new Map()
  /** Any CSS colour -> [r,g,b,a] in sRGB. */
  const rgba = s => {
    if (!s) return [0, 0, 0, 0]
    if (seen.has(s)) return seen.get(s)
    const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(s); let v
    if (m) v = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]]
    else {
      const a = /\/ ([\d.]+%?)\)$/.exec(s), alpha = a ? (a[1].endsWith('%') ? parseFloat(a[1]) / 100 : +a[1]) : s === 'transparent' ? 0 : 1
      cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = a ? s.replace(a[0], ')') : s; cx.fillRect(0, 0, 1, 1)
      const d = cx.getImageData(0, 0, 1, 1).data; v = [d[0], d[1], d[2], alpha]
    }
    seen.set(s, v); return v
  }
  const hex = c => { const v = typeof c === 'string' ? rgba(c) : c; return '#' + v.slice(0, 3).map(n => Math.round(n).toString(16).padStart(2, '0')).join('') + (v[3] < 0.995 ? '/' + Math.round(v[3] * 100) + '%' : '') }
  const over = (a, b) => { const k = a[3]; return [0, 1, 2].map(i => a[i] * k + b[i] * (1 - k)).concat(1) }
  const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])

  const box = r => ({ x: r.left - origin.x, y: r.top - origin.y, w: r.width, h: r.height })
  const cut = (b, c) => { if (!c) return b; const x = Math.max(b.x, c.x), y = Math.max(b.y, c.y); return { x, y, w: Math.max(0, Math.min(b.x + b.w, c.x + c.w) - x), h: Math.max(0, Math.min(b.y + b.h, c.y + c.h) - y) } }
  const join = (a, b) => { if (!a) return b; if (!b) return a; const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y } }

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'LINK', 'META', 'BR', 'WBR', 'SOURCE', 'TRACK', 'TITLE', 'DATALIST', 'OPTION', 'PARAM'])
  const MEDIA = new Set(['IMG', 'VIDEO', 'CANVAS', 'SVG', 'IFRAME', 'OBJECT', 'EMBED', 'MODEL-VIEWER', 'LOTTIE-PLAYER', 'DOTLOTTIE-PLAYER', 'SPLINE-VIEWER'])
  const range = document.createRange()

  /**
   * Visible tree under root. Each node:
   *   e, tag, cs, box (clipped to what shows), full (unclipped), own (direct text), lines, media, kids, up
   *   bg [r,g,b,a]|null, bgImage, border, shadow   what it paints itself
   *   mark                                         the part of its ink that is its own: words, picture or surface
   *   and, summed over the subtree: chars, count, area (media px), links, buttons, big (largest text), ink (extent of content)
   */
  const tree = (root = document.body, { text = true } = {}) => {
    const visit = (e, clip, up) => {
      const tag = e.tagName.toUpperCase()
      if (SKIP.has(tag)) return null
      const cs = getComputedStyle(e)
      if (cs.display === 'none' || cs.contentVisibility === 'hidden') return null
      const full = box(e.getBoundingClientRect()), hidden = cs.visibility !== 'visible'
      const chain = e === document.body || e === document.documentElement || e === anchor || (anchor && e.contains(anchor)) || (full.w >= vw * 0.9 && full.h >= vh * 0.9 && (how.startsWith('virtual') || cs.position === 'fixed'))
      if (cs.position === 'fixed') clip = null
      const shown = cut(full, clip), clips = !chain && (cs.overflowX !== 'visible' || cs.overflowY !== 'visible' || (cs.clipPath !== 'none' && full.w <= 2))
      if (clips && (full.w <= 2 || full.h <= 2 || shown.w <= 1 || shown.h <= 1)) return null // collapsed panels, screen-reader text
      const n = { e, tag, cs, box: shown, full, up, kids: [], own: '', lines: 0, chars: 0, count: 1, area: 0, links: 0, buttons: 0, imgs: 0, big: null, ink: null, media: null }
      if (cs.display === 'contents') n.contents = true
      const bg = rgba(cs.backgroundColor)
      n.bg = !hidden && bg[3] > 0.02 ? bg : null
      n.bgImage = !hidden && cs.backgroundImage !== 'none' ? cs.backgroundImage : null
      const sides = ['Top', 'Right', 'Bottom', 'Left'].map(s => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none' && rgba(cs[`border${s}Color`])[3] > 0.02 ? parseFloat(cs[`border${s}Width`]) : 0)
      n.border = !hidden && sides.some(Boolean) ? sides : null
      n.shadow = !hidden && cs.boxShadow !== 'none' ? cs.boxShadow : null
      if (MEDIA.has(tag)) { if (!hidden && shown.w >= 2 && shown.h >= 2) { n.media = tag.toLowerCase(); n.area = shown.w * shown.h; n.imgs = 1; n.ink = n.mark = shown } if (tag !== 'OBJECT') return n.media ? n : null }
      if (n.bgImage && /url\(/.test(n.bgImage) && shown.w >= 40 && shown.h >= 40) { n.media = 'background image'; n.area = shown.w * shown.h }
      if (tag === 'A' || cs.cursor === 'pointer' && e.getAttribute('role') === 'link') n.links = 1
      if (tag === 'BUTTON' || e.getAttribute('role') === 'button') n.buttons = 1
      const inside = clips ? shown : clip
      if (text && !hidden) {
        let t = '', tb = null, lines = 0
        for (const c of e.childNodes) if (c.nodeType === 3 && c.data.trim()) {
          range.selectNodeContents(c); const r = cut(box(range.getBoundingClientRect()), inside)
          if (r.w < 1 || r.h < 1) continue
          t += c.data; tb = join(tb, r); lines = Math.max(lines, Math.round(range.getBoundingClientRect().height / (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2)) || 1)
        }
        if (tb) {
          n.own = t.replace(/\s+/g, ' ').trim(); n.textBox = tb; n.lines = lines; n.chars = n.own.length; n.ink = n.mark = tb
          if (/[\p{L}\p{N}]{2}/u.test(n.own) || (n.own.length === 1 && /[\p{L}\p{N}]/u.test(n.own) && clean(e.closest('h1,h2,h3,h4,h5,h6,p,a,div:not([class*=letter]):not([class*=char])')?.textContent).length > 3)) n.big = { size: parseFloat(cs.fontSize), e, y: tb.y, len: n.own.length }
        }
        if ((tag === 'INPUT' && e.type !== 'hidden') || tag === 'TEXTAREA' || tag === 'SELECT') { n.input = true; n.ink = n.mark = shown }
      }
      let laid = null
      const sr = window.__mp?.shadow ? window.__mp.shadow(e) : e.shadowRoot
      for (const c of sr ? sr.children : tag === 'SLOT' ? (e.assignedElements().length ? e.assignedElements() : e.children) : e.children) {
        const k = visit(c, inside, n); if (!k) continue
        n.kids.push(k)
        n.chars += k.chars; n.count += k.count; n.area += k.area; n.links += k.links; n.buttons += k.buttons; n.imgs += k.imgs
        if (k.big && (!n.big || k.big.size > n.big.size * 1.02)) n.big = k.big
        if (k.ink && backdrop(k, n)) { if (k.big) laid = join(laid, k.ink) } else if (k.ink) n.ink = join(n.ink, k.ink)
      }
      n.ink ||= laid // a layer with words over nothing else is the content itself
      // A visible surface counts as content; side guides and full-bleed bands do not.
      if ((n.shadow || n.bgImage || (n.bg && n.bg[3] > 0.03) || (n.border && n.border.filter(Boolean).length > 2)) && shown.w < vw * 0.92 && shown.h > 3 && shown.w > 3 && !(up && !n.shadow && shown.h > vh * 1.2 && shown.w > vw * 0.8)) { n.ink = join(n.ink, shown); n.mark = join(n.mark, shown) }
      return n
    }
    return visit(root, null, null)
  }
  /** A layer laid behind its siblings rather than beside them. */
  const backdrop = (k, p) => /absolute|fixed/.test(k.cs.position) && k.box.w >= p.box.w * 0.8 && k.box.h >= p.box.h * 0.7 && k.chars < 60

  /** Children that take part in layout, seeing through display:contents and zero-height wrappers. */
  const parts = n => n.kids.flatMap(k => k.contents || (k.box.h < 1 && k.kids.length) ? parts(k) : [k])
  const walk = (n, fn) => { if (fn(n) === false) return; for (const k of n.kids) walk(k, fn) }

  const clean = s => (s || '').replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').replace(/\s+/g, ' ').trim()
  /** The whole phrase an element belongs to, when animation or colour has split it into spans. */
  const phrase = e => {
    const h = e.closest('h1,h2,h3,h4,h5,h6,p,blockquote,button,a,li'); let b = e
    const size = x => getComputedStyle(x).fontSize, s = size(e)
    if (h && clean(h.innerText).length <= 320) b = h
    while (b.parentElement && b !== document.body && !/^H[1-6]$/.test(b.tagName) && /inline/.test(getComputedStyle(b).display) && clean(b.parentElement.innerText).length < 240 && size(b.parentElement) === s) b = b.parentElement
    return b
  }
  /** Text set letter by letter, sometimes twice for a rolling effect, read back as words. */
  const letters = raw => { const l = (raw || '').split('\n'), one = l.filter(x => x.length <= 1).length; if (l.length < 5 || one < l.length * 0.8) return raw; const c = l.map(x => x || ' '); const twice = c.length % 2 === 0 && c.filter((x, i) => i % 2 && x === c[i - 1]).length > c.length * 0.4 || c.filter(x => x !== ' ').every((x, i, a) => a[i ^ 1] === x); if (!twice) return c.join(''); let out = ''; for (let i = 0; i < c.length; i++) { out += c[i]; if (c[i] !== ' ' && c[i + 1] === c[i]) i++ } return out }
  const phraseText = e => { let b = phrase(e); if (clean(e.textContent).length < 3) for (let p = e.parentElement, z = getComputedStyle(e).fontSize; p && p !== document.body && clean(p.textContent).length < 160 && getComputedStyle(p).fontSize === z; p = p.parentElement) b = p; const t = clean(letters(b.innerText)) || clean(b.textContent), l = clean(b.getAttribute('aria-label')); return /^(\S )+\S?$/.test(t) && l ? l : /^(?:(\S)\1 ?){2,}$/.test(t) ? t.replace(/(\S)\1 ?/g, '$1') : t }

  // What stands between the authored colour of a text and the screen, from its ancestors down. An element that is not there yet does not count.
  const ways = new Map()
  const through = e => {
    if (!e || e === document.documentElement) return { o: 1, why: [] }; const known = ways.get(e); if (known) return known
    const up = through(e.parentElement || e.getRootNode().host), c = getComputedStyle(e), why = [...up.why]
    if (c.mixBlendMode !== 'normal') why.push(c.mixBlendMode); const f = c.filter.match(/(brightness|contrast|grayscale|hue-rotate|invert|saturate|sepia|opacity)\([^)]*\)/g); if (f) why.push(f.join(' '))
    const v = { o: up.o * +c.opacity, why }; ways.set(e, v); return v
  }
  let veils = null
  const covering = (e, r) => {
    veils ||= [...document.querySelectorAll('body *')].map(v => {
      const c = getComputedStyle(v), blend = c.mixBlendMode !== 'normal' && c.mixBlendMode, a = rgba(c.backgroundColor)[3]
      if (!blend && !(/absolute/.test(c.position) && (a > 0.03 && a < 0.97 || /gradient/.test(c.backgroundImage) && c.webkitBackgroundClip !== 'text')) || c.visibility !== 'visible' || c.position === 'fixed') return null
      const b = v.getBoundingClientRect(); return b.width * b.height > 100 && through(v).o > 0.03 ? { v, b, why: blend || 'a layer over it', blend } : null
    }).filter(Boolean)
    return veils.filter(({ v, b, blend }) => !v.contains(e) && !e.contains(v) && Math.min(b.right, r.right) - Math.max(b.left, r.left) > r.width * 0.6 && Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top) > r.height * 0.6 && (blend || e.compareDocumentPosition(v) & 4)).map(x => x.why)
  }
  /** {ink, why, on, box} when something may change the colour of the element's own text; seen.js looks at the pixels to find out. Null otherwise. */
  const tint = e => {
    const { o, why } = through(e); if (o < 0.05) return null
    const line = [...e.childNodes].filter(n => n.nodeType === 3 && n.data.trim()).flatMap(n => { range.selectNodeContents(n); return [...range.getClientRects()] }).sort((a, b) => b.width - a.width)[0]; if (!line || line.width < 2) return null
    const all = [...new Set([...(o < 0.985 ? [`opacity ${Math.round(o * 100)}%`] : []), ...why, ...covering(e, line)])]; if (!all.length) return null
    let on = ''; for (let p = e; p && !on; p = p.parentElement) { const b = rgba(getComputedStyle(p).backgroundColor); if (b[3] > 0.5) on = hex(b) }
    return { ink: hex(getComputedStyle(e).color), why: all.slice(0, 2).join(', '), on, box: box(line) }
  }

  /** Main reading size, colour, typeface and page background. When something changes that colour on the way to the screen, `tint` says what. */
  const base = root => {
    const steps = []; walk(root, n => { for (const p of ['paddingTop', 'paddingBottom', 'paddingLeft', 'marginTop', 'marginBottom', 'rowGap', 'columnGap']) { const v = parseFloat(n.cs[p]); if (v >= 4 && v <= 200) steps.push(v) } })
    const fits = u => steps.filter(v => Math.abs(v / u - Math.round(v / u)) * u < 0.3).length / (steps.length || 1)
    const sizes = new Map(), short = new Map(), inks = new Map(), tinted = new Map(), faces = new Map(), feats = new Map(), add = (m, k, v) => m.set(k, (m.get(k) || 0) + v), top = m => [...m].sort((a, b) => b[1] - a[1])[0]?.[0]
    walk(root, n => { if (!n.own) return; const s = parseFloat(n.cs.fontSize), w = n.own.length; if (s >= 13 && s <= 22) add(n.own.length > 24 ? sizes : short, s, w); const t = tint(n.e), k = hex(n.cs.color) + (t ? ' ' + t.why : ''); add(inks, k, w); if (t && !(tinted.get(k)?.box.w > t.box.w)) tinted.set(k, t); add(faces, n.cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), w); add(feats, n.cs.fontFeatureSettings !== 'normal' ? n.cs.fontFeatureSettings : n.cs.fontVariantNumeric !== 'normal' ? n.cs.fontVariantNumeric : '', w) })
    let bg = [255, 255, 255, 1]
    for (const e of [document.documentElement, document.body]) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) bg = over(c, bg) }
    // A full-bleed wrapper usually repaints the body.
    let n = root; for (let i = 0; i < 8 && n; i++) { if (n.bg && n.box.w >= vw * 0.95 && n.box.h >= root.box.h * 0.8) bg = over(n.bg, bg); n = parts(n).find(k => k.box.h >= root.box.h * 0.8 && k.box.w >= vw * 0.95) }
    const k = top(inks); return { body: top(sizes) || top(short) || Math.round(parseFloat(getComputedStyle(document.body).fontSize)) || 16, // a page without running text still has a usual size
       ink: k?.split(' ')[0] || '#000000', ...(tinted.has(k) && { tint: tinted.get(k) }), face: top(faces) || '', bg: hex(bg), features: top(feats) || '', unit: fits(8) >= 0.45 ? 8 : fits(10) >= 0.6 ? 10 : fits(6) > 0.7 && fits(4) < 0.6 ? 6 : 4 }
  }
  /** Colour actually behind a node: nearest painted ancestor or earlier full-size layer. */
  const behind = (n, page = [255, 255, 255, 1]) => {
    let c = [0, 0, 0, 0]
    for (let p = n.up; p && c[3] < 0.98; p = p.up) {
      for (const k of p.kids) if (k !== n && k.bg && !k.e.contains(n.e) && /absolute|fixed/.test(k.cs.position) && k.box.w >= p.box.w * 0.9 && k.box.h >= p.box.h * 0.9 && k.bg[3] > 0.5) return k.bg
      if (p.bg) c = c[3] ? over(c, p.bg) : p.bg
    }
    return c[3] < 0.98 ? over(c, page) : c
  }
  return { vw, vh, origin, anchor, how, rgba, hex, over, far, box, cut, join, tree, parts, walk, backdrop, clean, phrase, phraseText, tint, base, behind }
}
