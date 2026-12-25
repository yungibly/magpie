// Everything between readRhythm's braces runs in Chromium. A CSS Range sees
// shaping, fallback fonts and actual line breaks. No cloning or style writes.
// Only measurements and structural paths cross the page boundary.
import { analyseRhythm, rhythmChanges } from './model/rhythm.js'
export { analyseRhythm, rhythmChanges }

export function readRhythm({ scope = 'body', bindings = {}, viewport = false, only } = {}) {
  const roots = document.querySelectorAll(scope)
  if (roots.length !== 1) throw Error('Rhythm requires one scope. Found ' + roots.length + '.')
  const root = roots[0], pins = new Map(), bound = new Map(), warnings = new Set()
  for (const [name, selector] of Object.entries(bindings)) {
    const found = Array.from(root.querySelectorAll(selector))
    if (root.matches(selector)) found.unshift(root)
    if (found.length !== 1) throw Error(name + ' matched ' + found.length + ' elements in scope. Choose one.')
    if (bound.has(found[0])) throw Error('Use a different element for each role.')
    bound.set(found[0], name)
    if (['title', 'body', 'action'].includes(name)) pins.set(found[0], name)
  }

  const width = innerWidth, height = innerHeight
  const dx = viewport ? 0 : scrollX, dy = viewport ? 0 : scrollY
  const round = n => Math.round(n * 100) / 100
  const px = value => parseFloat(value) || 0
  const rect = r => [r.left + dx, r.top + dy, r.width, r.height].map(round)
  const median = a => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]
  const range = document.createRange(), styles = new Map(), paths = new Map()
  const style = el => {
    if (!styles.has(el)) styles.set(el, getComputedStyle(el))
    return styles.get(el)
  }
  // Paths are local to this scope. No ID, class, href, custom tag or text.
  function anchor(el) {
    if (paths.has(el)) return paths.get(el)
    let id = 'r', selector = ':scope'
    if (el !== root) {
      const parent = anchor(el.parentElement)
      let n = 1
      for (let p = el.previousElementSibling; p; p = p.previousElementSibling) n++
      const tag = /^(?:main|section|article|header|footer|nav|a|button|p|h[1-6]|ol|ul|li|div|span|aside|label|form|summary|strong|em|dl|dt|dd)$/.test(el.localName) ? el.localName : '*'
      id = parent.id + '.' + n
      const single = tag !== '*' && Array.prototype.every.call(el.parentElement.children, e => e === el || e.localName !== tag)
      selector = parent.selector + ' > ' + tag + (single ? '' : ':nth-child(' + n + ')')
    }
    const item = { id, selector }
    paths.set(el, item)
    return item
  }
  const heading = 'h1,h2,h3,h4,h5,h6,[role="heading"]'
  const button = 'button,[role="button"]'
  const groups = new Map()
  function group(el, role) {
    if (!groups.has(el)) groups.set(el, { el, role, nodes: [] })
    return groups.get(el)
  }
  let visited = 0
  function visit(el, block, semantic, depth) {
    if (++visited > 6000 || depth > 64) {
      warnings.add('Text scan reached its DOM limit.')
      return
    }
    if (/^(script|style|template|noscript|svg|canvas|video|iframe|select|input|textarea|pre|code|kbd|samp|rt|rp|option)$/.test(el.localName) ||
        el.isContentEditable) return
    const c = style(el)
    if (c.display === 'none' || c.contentVisibility === 'hidden' || +c.opacity < .04) return
    if (el.localName === 'br') {
      if (semantic || block) (semantic || block).forced = true
      return
    }
    const inline = /^(inline|contents|ruby)$/.test(c.display)
    if (pins.has(el)) semantic = group(el, pins.get(el))
    else if (el.matches(heading)) semantic = group(el, 'title')
    else if (el.matches(button)) semantic = group(el, 'action')
    else if (el.localName === 'p' && !pins.has(semantic?.el)) semantic = group(el, 'body')
    else if (el.matches('a[href],[role="link"]') && !semantic && (!inline || el.parentElement?.closest('nav')))
      semantic = group(el, 'action')
    else if (bound.has(el) && inline && !semantic) semantic = group(el, 'text')
    else if (semantic && !inline && c.display !== 'inline-block') {
      // A heading built from stacked spans already has an art-directed break.
      // One flex child wrapping all the text of a button is a regular label.
      if (semantic.role === 'action' && !pins.has(semantic.el) && !semantic.el.matches(button)) semantic = null
      else semantic.structured = true
    }
    if (!inline || !block) block = group(el, 'text')
    for (let node = el.firstChild; node && visited <= 6000; node = node.nextSibling) {
      if (node.nodeType === 1) visit(node, block, semantic, depth + 1)
      else if (node.nodeType === 3 && node.length && c.visibility === 'visible') {
        const g = semantic || block
        if (++visited > 6000) warnings.add('Text scan reached its DOM limit.')
        if (/\S/u.test(node.data)) {
          if (g.trailingSpace) (g.separated ||= new Set()).add(node)
          g.nodes.push(node)
          g.trailingSpace = false
        } else if (g.nodes.length) g.trailingSpace = true
      }
    }
  }
  // A line-break trial needs only the paragraph it changed. Keep the
  // original scope for structural paths, clipping and explicit bindings.
  const start = only && only !== ':scope' ? root.querySelector(only) : root
  if (start) visit(start, null, null, 0)

  // Include material above the fold and below it. Clip out hidden overflow
  // ancestors, including the small rectangles used by screen reader labels.
  const limits = new Map()
  function bounds(el) {
    if (limits.has(el)) return limits.get(el)
    const base = { left: -dx, top: -dy, right: width - dx, bottom: viewport ? height : 12000 - dy }
    const c = style(el)
    const b = el.parentElement && c.position !== 'fixed' ? { ...bounds(el.parentElement) } : base
    if (c.position === 'fixed') b.bottom = height
    if (c.display !== 'contents' && (c.overflowX !== 'visible' || c.overflowY !== 'visible')) {
      const r = el.getBoundingClientRect()
      if (c.overflowX !== 'visible') {
        b.left = Math.max(b.left, r.left)
        b.right = Math.min(b.right, r.right)
      }
      if (c.overflowY !== 'visible') {
        b.top = Math.max(b.top, r.top)
        b.bottom = Math.min(b.bottom, r.bottom)
      }
    }
    if (c.clip !== 'auto' || c.clipPath !== 'none' || c.maskImage !== 'none' || c.writingMode !== 'horizontal-tb' ||
        c.rotate !== 'none' || c.scale !== 'none' || c.columnWidth !== 'auto' || +c.columnCount > 1 ||
        c.transform !== 'none' && !/^matrix\(1, 0, 0, 1, /.test(c.transform)) b.complex = true
    limits.set(el, b)
    return b
  }

  // Only pay the cost of checking ink when two adjoining lines sit close
  // together. A Range includes whitespace above and below the glyphs. Test
  // coincident painted pixels in a detached canvas before raising a concern.
  let tile, ink, budget = 64
  function collision(rows, size) {
    if (rows.length < 2 || rows.length > 48 || size < 10 || size > 180) return
    let worst
    for (let i = 1; i < rows.length && budget > 0; i++) {
      const a = rows[i - 1], b = rows[i]
      if (b.cy - a.cy > size * 1.08) continue
      const left = Math.floor(Math.max(a.left, b.left)), right = Math.ceil(Math.min(a.right, b.right))
      const top = Math.floor(b.top - size * .15), bottom = Math.ceil(a.bottom + size * .15)
      const w = right - left, h = bottom - top
      if (h <= 0 || w < 4 || w > 2600 || w * h > 180000) continue
      budget--
      tile ||= document.createElement('canvas')
      ink ||= tile.getContext('2d', { willReadFrequently: true })
      tile.width = w
      tile.height = h
      function draw(row) {
        ink.clearRect(0, 0, w, h)
        for (const { r, node, word } of row.fragments) {
          const s = style(node.parentElement)
          if (s.textTransform !== 'none' || s.direction !== 'ltr' || s.fontVariationSettings !== 'normal' ||
              s.fontFeatureSettings !== 'normal' || s.fontVariantCaps !== 'normal' || s.textShadow !== 'none') return
          ink.font = [s.fontStyle, s.fontWeight, s.fontSize, s.fontFamily].join(' ')
          ink.letterSpacing = s.letterSpacing === 'normal' ? '0px' : s.letterSpacing
          ink.fontKerning = s.fontKerning
          const m = ink.measureText(word)
          if (Math.abs(m.width - r.width) > Math.max(1, r.width * .012) ||
              Math.abs(m.fontBoundingBoxAscent + m.fontBoundingBoxDescent - r.height) > 1.1) return
          ink.fillText(word, r.left - left, r.top - top + m.fontBoundingBoxAscent)
        }
        return ink.getImageData(0, 0, w, h).data
      }
      const upper = draw(a), lower = upper && draw(b)
      if (!lower) continue
      let count = 0, clearance = 0
      for (let x = 0; x < w; x++) {
        let low = -1, high = h
        for (let y = 0, p = 4 * x + 3; y < h; y++, p += 4 * w) {
          if (upper[p] > 160) low = y
          if (lower[p] > 160) high = Math.min(high, y)
          if (upper[p] > 160 && lower[p] > 160) count++
        }
        clearance = Math.max(clearance, low - high + 1)
      }
      if (count >= Math.max(4, size * .2) && clearance >= 2 && clearance > (worst?.clearance || 0))
        worst = { pair: [i, i + 1], pixels: count, clearance, pitch: round(b.cy - a.cy) }
    }
    return worst
  }

  const wideScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Khmer}\p{Script=Lao}\p{Script=Myanmar}]/u
  let glyphs
  const segments = s => (glyphs ||= new Intl.Segmenter(undefined, { granularity: 'grapheme' })).segment(s)
  const length = s => /^[\x00-\x7f]+$/.test(s) ? s.length : Array.from(segments(s)).length
  let tokens = 0
  const signals = [], peers = [], families = new Map()
  const family = key => {
    if (!families.has(key)) families.set(key, families.size + 1)
    return families.get(key)
  }
  // Keep the previous element and comparable siblings for rhythm tests.
  function context(el, c) {
    if (el === root) return {}
    const parent = el.parentElement, prev = el.previousElementSibling
    const plain = p => {
      const s = style(p)
      return !/absolute|fixed|sticky/.test(s.position) && s.transform === 'none' && s.translate === 'none' &&
        s.float === 'none' && !px(s.textIndent) && s.display !== 'contents'
    }
    const result = { parent: anchor(parent).id, prev: prev && anchor(prev).id,
      level: el.matches(heading) ? el.localName.match(/^h[1-6]$/)?.[0] || 'heading' : null,
      simple: plain(el) && plain(parent) && !c.display.startsWith('inline') }
    if (!result.simple) return result
    const key = [el.localName, c.fontFamily, c.fontWeight, c.fontStyle, c.direction, c.textAlign,
      c.color, c.backgroundColor, c.borderLeftWidth, c.borderTopWidth, c.display]
    result.face = family(JSON.stringify(key))
    if (parent !== root && parent.parentElement.childElementCount >= 3 && parent.childElementCount <= 12) {
      const s = style(parent), box = parent.getBoundingClientRect()
      const pos = Array.prototype.indexOf.call(parent.children, el)
      const group = [anchor(parent.parentElement).id, parent.localName, s.display, s.backgroundColor,
        s.borderTopWidth, s.borderLeftWidth, Array.from(parent.children, e => e.localName), pos, result.face]
      result.peer = family(JSON.stringify(group))
      result.panel = rect(box)
    }
    return result
  }
  // Most words have exactly one fragment. If a long word splits, count its
  // graphemes on each physical row using actual character positions.
  function parts(node, match) {
    range.setStart(node, match.index)
    range.setEnd(node, match.index + match[0].length)
    const rs = Array.from(range.getClientRects()).filter(r => r.width > .1 && r.height > 1)
    if (rs.length <= 1) return rs.map(r => ({ r, chars: length(match[0]) }))
    const pieces = rs.map(r => ({ r, chars: 0 }))
    for (const { index, segment } of segments(match[0])) {
      range.setStart(node, match.index + index)
      range.setEnd(node, match.index + index + segment.length)
      const r = range.getBoundingClientRect()
      const part = pieces.find(p => Math.abs(p.r.top - r.top) < 1 && r.left >= p.r.left - 1 && r.left <= p.r.right + 1)
      if (part) part.chars++
    }
    return pieces.filter(p => p.chars)
  }

  function read(g) {
    const { el, nodes } = g
    const c = style(el), r = el.getBoundingClientRect()
    if (nodes.length > 200 || nodes.some(n => n.length > 6000)) {
      warnings.add('Some long text exceeded the per-block measurement limit.')
      return
    }
    if (viewport && r.height && (r.top >= height || r.bottom <= 0)) return
    const fragments = [], rows = []
    let index = 0, forced = !!g.forced, complex = false, partial = false, script = false, previous
    let locked = false
    for (const node of nodes) {
      const p = node.parentElement, s = style(p)
      if (/rgba\(.*?, 0\)$/.test(s.webkitTextFillColor) && s.backgroundClip !== 'text') continue
      if (!p.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && s.display !== 'contents') continue
      const clip = bounds(p)
      if (clip.complex) complex = true
      if (clip.right - clip.left < 3 || clip.bottom - clip.top < 3) continue
      if (wideScript.test(node.data)) script = true
      if (/\u00a0/.test(node.data) || s.textWrapMode === 'nowrap') locked = true
      if (/pre|break-spaces/.test(s.whiteSpace) && /[\r\n]/.test(node.data)) forced = true
      for (const match of node.data.matchAll(/\S+/gu)) {
        if (++tokens > 9000 || fragments.length > 900 || match[0].length > 512) {
          warnings.add('Text exceeded the word or fragment limit.')
          return
        }
        const attached = previous && !match.index && !/\s$/u.test(previous.data) && !g.separated?.has(node)
        if (!attached) index++
        const pieces = parts(node, match)
        for (const { r, chars } of pieces) {
          const visibleX = Math.min(r.right, clip.right) - Math.max(r.left, clip.left)
          const visibleY = Math.min(r.bottom, clip.bottom) - Math.max(r.top, clip.top)
          if (visibleX < r.width - 2 || visibleY < r.height * .68) partial = true
          if (visibleX <= 0 || visibleY <= 0) continue
          fragments.push({ r, cy: r.top + r.height / 2, chars, index, node, word: match[0] })
        }
        previous = node
      }
    }
    if (!fragments.length) return
    const largest = fragments.reduce((a, b) => a.r.height > b.r.height ? a : b)
    const inkStyle = style(largest.node.parentElement)
    const size = px(inkStyle.fontSize)
    if (size < 1) return
    // A common baseline may carry an italic phrase, a smaller inline or a
    // superscript. Group on vertical centres relative to the larger run.
    for (const f of fragments.slice().sort((a, b) => a.cy - b.cy)) {
      const { r, cy } = f
      let row = rows.at(-1)
      if (!row || cy - row.cy > .41 * Math.max(row.height, r.height)) {
        row = { cy, height: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom,
          fragments: [], words: new Set(), chars: 0 }
        rows.push(row)
      }
      if (r.height > row.height) Object.assign(row, { cy, height: r.height })
      row.left = Math.min(row.left, r.left)
      row.right = Math.max(row.right, r.right)
      row.top = Math.min(row.top, r.top)
      row.bottom = Math.max(row.bottom, r.bottom)
      row.fragments.push(f)
      row.words.add(f.index)
      row.chars += f.chars
    }
    if (rows.length > 100) {
      warnings.add('Some text exceeded the line limit.')
      return
    }
    if (g.structured && new Set(nodes.map(n => n.parentElement)).size > 1 && rows.length > 1) forced = true
    const wordWidths = new Map(), spaces = [], split = new Set()
    for (const [i, row] of rows.entries()) {
      let last
      for (const f of row.fragments.slice().sort((a, b) => a.r.left - b.r.left)) {
        if (last && last.index !== f.index) {
          const space = f.r.left - last.r.right
          if (space > size * 1.2 || space < -2) complex = true
          if (space > 0) spaces.push(space)
        }
        wordWidths.set(f.index, (wordWidths.get(f.index) || 0) + f.r.width)
        if (i && rows[i - 1].words.has(f.index)) split.add(f.index)
        last = f
      }
    }
    // Treat direct glyph runs as one word when a styling span bisects it.
    const advances = [...wordWidths.entries()].sort((a, b) => a[0] - b[0]).map(([, w]) => round(w))
    const gap = round(median(spaces) || size * .28)
    const shape = rows.map(row => round(row.right - row.left))
    const words = rows.map(row => row.words.size)
    const chars = rows.map(row => row.chars + Math.max(0, row.words.size - 1))
    const role = g.role === 'text' && size >= 28 && advances.length <= 28 ? 'title' : g.role
    const leading = px(inkStyle.lineHeight) || (rows.length > 1 ? median(rows.slice(1).map((row, i) => row.cy - rows[i].cy)) : 0)
    const align = c.textAlign === 'center' ? 'center' : c.textAlign === 'right' || c.textAlign === (c.direction === 'rtl' ? 'start' : 'end') ? 'right' : 'left'
    const start = align === 'center' ? median(rows.map(row => (row.right + row.left) / 2))
      : align === 'right' ? Math.max(...rows.map(row => row.right)) : Math.min(...rows.map(row => row.left))
    const inset = px(c.paddingLeft) + px(c.paddingRight) + px(c.borderLeftWidth) + px(c.borderRightWidth)
    let room = r.width - inset
    if (role === 'action' && c.display.includes('flex') && c.flexDirection.startsWith('row'))
      for (const child of el.children) if (child.matches('svg,img') && child.getBoundingClientRect().width)
        room -= child.getBoundingClientRect().width + px(c.columnGap)
    if (c.display === 'contents' || c.display === 'inline') room = Math.max(...shape)
    const signal = { ...anchor(el), role, rect: rect(r), size: round(size), leading: leading ? round(leading / size) : null,
      lines: rows.length, shape, words, chars, align, edge: round(start + dx), room: round(room),
      ...(bound.has(el) && { bound: true, binding: bound.get(el) }), ...(forced && { forced }), ...(complex && { complex }),
      ...(script && { script }), ...(partial && { partial }),
      ...(split.size && { splitWord: round(Math.max(...Array.from(split, n => wordWidths.get(n)))) }) }
    if (!forced && !partial && !complex && !split.size) {
      const hit = collision(rows, size)
      if (hit) signal.collision = hit
    }
    peers.push({ id: signal.id, ...context(el, c), gap, advances, locked,
      minor: !signal.bound && root !== el && root.contains(el.closest('footer,nav')) && !root.matches('footer,nav'),
      control: signal.bound || el.matches(button) || px(c.borderTopWidth) > 0 || c.backgroundColor !== 'rgba(0, 0, 0, 0)',
      balanced: c.textWrapStyle === 'balance', hyphen: nodes.some(n => /[-\u00ad\u2010\u2011/\u00a0]/.test(n.data)) })
    signals.push(signal)
  }
  const candidates = Array.from(groups.values()).filter(g => g.nodes.length)
  candidates.sort((a, b) => Number(bound.has(b.el)) - Number(bound.has(a.el)))
  for (const g of candidates) {
    if (signals.length >= 240 || tokens >= 9000) {
      warnings.add('Text sample reached its limit. Narrow the scope to inspect more.')
      break
    }
    read(g)
  }
  for (const [el, role] of pins) if (!only && !signals.some(s => s.bound && s.id === anchor(el).id))
    warnings.add('No visible text measured for ' + role + '.')
  return { width, height, signals, peers, warnings: [...warnings] }
}

export async function rhythm(page, { scope, bindings, cdp, viewport } = {}) {
  const options = { scope, bindings, viewport }
  if (!cdp) return analyseRhythm(await page.evaluate(readRhythm, options))
  const { frameTree } = await cdp.send('Page.getFrameTree')
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id })
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    contextId: executionContextId, expression: '(' + readRhythm + ')(' + JSON.stringify(options) + ')',
    returnByValue: true,
  })
  if (exceptionDetails) throw Error('Could not measure text in this scope.')
  return analyseRhythm(result.value)
}
