// Passed by value to the browser. The same inference runs on a
// stored sample without a DOM, so picking a region never needs to revisit the site.
export function extract(options = {}) {
  const round = (n, by = 100) => Math.round(n * by) / by
  const hex = rgb => '#' + rgb.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
  const rgb = value => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16))
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t)
  const distance = (a, b) => {
    const other = rgb(b)
    return Math.hypot(...rgb(a).map((v, i) => v - other[i]))
  }
  const area = b => b.w * b.h
  const control = b => ['link', 'button', 'input'].includes(b.role)
  const sample = options.sample || read()
  const { boxes, width, height } = sample
  const selected = options.sample && boxes.find(b => b.id === options.boxId)
  if (options.sample && !selected) throw Error('No such box in this sample.')

  // Parents precede their children. Geometric containment alone would also
  // select text from behind a floating menu.
  const inside = new Set([selected?.id])
  const scope = selected ? boxes.filter(b => {
    if (b === selected || (b.parent && inside.has(b.parent))) {
      inside.add(b.id)
      return true
    }
    return false
  }) : boxes
  const root = selected || scope[0]
  const base = sample.facets || {}
  const scoped = selected && selected.role !== 'page'
  const children = new Map(), auxiliary = new Set(), words = new Map()
  for (const b of scope) {
    if (!children.has(b.parent)) children.set(b.parent, [])
    children.get(b.parent).push(b)
    if (!scoped && (auxiliary.has(b.parent) || control(b) || b.role === 'navigation' ||
      b.role === 'header' && b.h <= 120)) auxiliary.add(b.id)
  }
  for (let i = scope.length - 1; i >= 0; i--) {
    const b = scope[i]
    const n = auxiliary.has(b.id) ? 0 : b.style.chars + (words.get(b.id) || 0)
    words.set(b.id, n)
    words.set(b.parent, n + (words.get(b.parent) || 0))
  }
  const best = (items, score) => {
    let winner, high = -Infinity
    for (const b of items) {
      const value = score(b)
      if (value > high) { high = value; winner = b }
    }
    return winner
  }
  const evidence = {}
  const note = (facet, box, detail, fields) => {
    const observed = Object.keys(fields).filter(key => fields[key])
    evidence[facet] = { boxId: box?.id || root.id, detail, observed }
  }

  const text = scope.filter(b => b.style.chars && b.style.size > 0 && !auxiliary.has(b.id))
  const ordinary = text.filter(b => !control(b) && b.role !== 'heading')
  // A lead set at the heading size is often marked up as a paragraph. A
  // small caption or a scaled mockup should not dictate reading size either.
  const reading = best(ordinary.filter(b => {
    const { size, leading } = b.style
    return scoped || size >= 13 && size <= 24 && (size <= 20 || leading >= 1.3) &&
      (b.role === 'paragraph' || leading >= 1.25 || b.style.chars >= 36)
  }), b => Math.min(240, b.style.chars) * (b.role === 'paragraph' ? 3 : 1) *
    (b.style.leading >= 1.25 ? 2 : 1))
  const body = reading || (scoped ? text.find(control) : undefined)
  const display = best(text.filter(b => b.role === 'heading' ||
    (!control(b) && b.style.chars > 1 && b.style.size > (body?.style.size || 16) * 1.3)),
    b => b.style.size * (b.role === 'heading' ? 1.2 : 1))
  const font = ({ family, size, weight, tracking, leading }) => ({ family, size, weight, tracking, leading })
  const type = {
    display: display ? font(display.style) : base.type?.display || font(root.style),
    body: body ? font(body.style) : base.type?.body || font(root.style)
  }
  note('type', display || body, `${type.display.size}px display · ${type.body.size}px body`, { display, body })
  evidence.type.faces = { display: display?.style.face || '', body: body?.style.face || '' }

  // Count only painted surfaces. A transparent wrapper can inherit its text
  // colour, but it cannot claim its parent's background as an accent.
  const fills = scope.filter(b => b.style.fill)
  const mainText = display || reading || body || root
  const ground = scoped ? selected : best(fills.filter(b => b.w >= width * .86 && b.h >= Math.min(360, height * .6)),
    b => area(b) / (1 + b.y / height) * (b.style.background === mainText.style.background ? 1.5 : 1)) || root
  const localAction = selected && control(selected)
  const background = localAction ? base.colour.background : ground.style.background
  const contrast = value => {
    const luminance = colour => rgb(colour).reduce((sum, channel, i) => {
      const v = channel / 255
      return sum + [.2126, .7152, .0722][i] * (v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    }, .05)
    const ratio = luminance(value) / luminance(background)
    return Math.max(ratio, 1 / ratio)
  }
  const onGround = b => distance(b.style.background, background) <= 40
  const inkBox = [mainText, reading, root, ...text].find(b => b && onGround(b) && contrast(b.style.ink) >= 1.5)
  const ink = localAction ? base.colour.ink : inkBox?.style.ink ||
    (contrast('#000000') > contrast('#ffffff') ? '#000000' : '#ffffff')
  const accents = scope.filter(b => control(b) || b.style.fill && area(b) < width * height * .25)
  const paint = b => b.style.fill ? b.style.background : b.style.ink
  const action = best(accents.filter(b => distance(paint(b), background) > 25 && (paint(b) !== ink || b === selected)),
    b => (control(b) ? 400 : 0) + (b.style.fill ? 240 : 0) + distance(paint(b), background))
  const accent = action ? paint(action) : base.colour?.accent || ink
  const panel = best(fills.filter(b => !control(b) && b.style.background !== background &&
    b.style.background !== accent && distance(b.style.background, background) < 180), area)
  const soft = best(ordinary.filter(b => {
    const c = rgb(b.style.ink)
    return onGround(b) && b.style.ink !== ink && b.style.ink !== accent &&
      contrast(b.style.ink) >= 2 && contrast(b.style.ink) < contrast(ink) && Math.max(...c) - Math.min(...c) < 80
  }), b => b.style.chars)
  const colour = {
    background, ink, accent,
    surface: panel?.style.background || base.colour?.surface || hex(mix(rgb(background), rgb(ink), .06)),
    muted: soft?.style.ink || base.colour?.muted || hex(mix(rgb(background), rgb(ink), .68))
  }
  note('colour', action || mainText, `${ink} on ${background} · ${accent} accent`,
    { background: !localAction, ink: !localAction && inkBox, accent: action, surface: panel, muted: soft })

  const structural = scope.filter(b => !auxiliary.has(b.id) && ['grid', 'page', 'section', 'card', 'main', 'form'].includes(b.role))
  // Separate actual columns from overlays in the same grid cell, runs of
  // inline text, toolbars and shallow logo rails.
  function columns(b) {
    if (b.style.columns < 2) return 1
    const items = (children.get(b.id) || []).filter(c => !auxiliary.has(c.id) && !control(c) &&
      (c.role === 'card' || c.h >= 88 || words.get(c.id) && c.h >= 32))
    let n = 1
    for (const first of items) {
      const row = items.filter(c => Math.min(c.y + c.h, first.y + first.h) - Math.max(c.y, first.y) >= .4 * Math.min(first.h, c.h))
      let end = -Infinity, count = 0
      for (const child of row.sort((a, b) => a.x + a.w - b.x - b.w)) {
        if (child.x < end - 2) continue
        end = child.x + child.w
        count++
      }
      n = Math.max(n, count)
    }
    return n
  }
  const tracks = new Map(structural.map(b => [b, columns(b)]))
  const layout = best(structural.filter(b => tracks.get(b) > 1), area)
  const gap = best(structural.filter(b => b.style.gap > 0), b =>
    (b.style.explicitGap ? width * height * 2 : 0) + area(b) * (b === layout ? 2 : 1))
  const pad = best(scope.filter(b => b.style.pad > 0), area)
  const space = { gap: gap?.style.gap ?? base.space?.gap ?? 16, pad: pad?.style.pad ?? base.space?.pad ?? 24 }
  note('space', gap || pad, `${space.gap}px gap · ${space.pad}px padding`, { gap, pad })
  const composition = {
    align: (display || body)?.style.align || base.composition?.align || root.style.align,
    columns: tracks.get(layout) || (scope.some(b => b.style.flow) ? 1 : base.composition?.columns || 1)
  }
  note('composition', layout || mainText, `${composition.columns} column${composition.columns === 1 ? '' : 's'} · ${composition.align}`,
    { align: display || body, columns: layout || scope.some(b => b.style.flow) })

  const skin = best(scope.filter(b => b.style.radius || b.style.border || b.style.shadow ||
    (b.style.fill && (control(b) || b !== ground && b.role === 'card'))), area)
  const surface = skin ? { radius: skin.style.radius, border: skin.style.border, shadow: skin.style.shadow } :
    base.surface || { radius: 0, border: 0, shadow: false }
  note('surface', skin, `${surface.radius}px radius · ${surface.border}px border${surface.shadow ? ' · shadow' : ''}`,
    { radius: skin, border: skin, shadow: skin })
  const moving = best(scope.filter(b => b.style.duration), b => control(b) ? 2 : 1)
  const motion = moving ? { duration: moving.style.duration, easing: moving.style.easing } :
    base.motion || { duration: 0, easing: 'linear' }
  note('motion', moving, moving ? `CSS ${moving.style.timing} · ${motion.duration}ms ${motion.easing}` :
    selected ? 'No local timing. Uses page timing.' : 'No CSS timing observed.', { duration: moving, easing: moving })
  return { ...sample, ...(selected && { boxId: selected.id }), evidence,
    facets: { colour, type, space, surface, composition, motion } }

  function read() {
    const width = options.maxWidth || innerWidth
    const pageHeight = Math.max(innerHeight, document.scrollingElement?.scrollHeight || 0)
    const height = Math.min(pageHeight, options.maxHeight || innerHeight)
    const clip = { left: 0, top: options.minY || 0, right: width, bottom: height }
    const warnings = new Set(), candidates = [], colours = new Map()
    let target = document.body || document.documentElement
    if (options.selector) {
      try { target = document.querySelector(options.selector) }
      catch { throw Error('Invalid CSS selector.') }
      if (!target) throw Error('No element matches that selector.')
    }
    const px = s => round(parseFloat(s) || 0)
    const url = (value, link = false) => {
      try {
        const u = new URL(value, document.baseURI)
        if (!/^https?:$/.test(u.protocol) && (link || u.protocol !== 'file:')) return ''
        u.username = u.password = ''
        return u.href.length <= 2048 ? u.href : ''
      } catch { return '' }
    }

    // Most values already use rgb(). Ask the browser to convert wide gamut
    // and perceptual colour spaces once per distinct computed value.
    let canvas
    function rgba(value) {
      if (colours.has(value)) return colours.get(value)
      let c
      if (value.startsWith('rgb')) {
        c = value.match(/[\d.]+/g).map(Number)
        c[3] ??= 1
      } else {
        if (!canvas) {
          const tile = document.createElement('canvas')
          tile.width = tile.height = 1
          canvas = tile.getContext('2d', { willReadFrequently: true })
        }
        canvas.clearRect(0, 0, 1, 1)
        canvas.fillStyle = value
        canvas.fillRect(0, 0, 1, 1)
        c = Array.from(canvas.getImageData(0, 0, 1, 1).data)
        c[3] /= 255
      }
      colours.set(value, c)
      return c
    }
    const over = (ground, colour, opacity) => mix(ground, colour, colour[3] * opacity)
    const family = name => /mono|courier|consolas|menlo|code\b/i.test(name) ? 'mono' :
      /round/i.test(name) ? 'rounded' :
      /^(?:ui-)?serif$|times|baskerville|garamond|georgia|palatino|minion|cambria|bodoni|\sserif/i.test(name) ? 'serif' : 'sans'
    const timing = c => {
      for (const kind of ['transition', 'animation']) {
        if (kind === 'animation' && c.animationName === 'none' || kind === 'transition' && c.transitionProperty === 'none') continue
        const times = c[kind + 'Duration'].split(',').map(t => Math.round(parseFloat(t) * (t.endsWith('ms') ? 1 : 1000)))
        const i = times.findIndex(t => t > 0)
        if (i < 0) continue
        const eases = c[kind + 'TimingFunction'].split(/,\s*(?![^()]*\))/)
        const easing = eases[i % eases.length]
        if (/^(?:linear|ease(?:-in|-out|-in-out)?|cubic-bezier\([\d. ,+-]+\))$/.test(easing))
          return { duration: times[i], easing, timing: kind }
      }
      return { duration: 0, easing: 'linear' }
    }
    const names = { h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
      p: 'paragraph', a: 'link', button: 'button', input: 'input', select: 'input', textarea: 'input',
      nav: 'navigation', header: 'header', footer: 'footer', section: 'section', article: 'card', main: 'main',
      form: 'form', picture: 'image', img: 'image', svg: 'image', video: 'video', canvas: 'canvas', iframe: 'frame' }
    const roles = new Set(Object.values(names))
    const MAX_NODES = 5000, MAX_BOXES = 240, retained = new Set()
    let visited = 0
    function visit(el, parent, bounds, ground, opacity, depth) {
      if (++visited > MAX_NODES || depth > 100) { warnings.add('DOM scan limit reached.'); return }
      const tag = el.localName
      if (/^(script|style|template|noscript|head|link|meta|source|option|br|wbr)$/.test(tag)) return
      const c = getComputedStyle(el)
      opacity *= +c.opacity
      if (opacity < .02 || c.display === 'none' || c.contentVisibility === 'hidden') return
      const r = el.getBoundingClientRect()
      if (c.position === 'fixed') bounds = clip
      const x = Math.max(bounds.left, r.left + scrollX), y = Math.max(bounds.top, r.top + scrollY)
      const right = Math.min(bounds.right, r.right + scrollX), bottom = Math.min(bounds.bottom, r.bottom + scrollY)
      const w = right - x, h = bottom - y
      const page = el === document.body || el === document.documentElement
      const visible = c.visibility === 'visible' && (w >= 2 && h >= 2 || page)
      const bg = rgba(c.backgroundColor), fill = visible && bg[3] > .02
      const backdrop = fill ? over(ground, bg, opacity) : ground
      const positioned = /absolute|fixed/.test(c.position)
      let box
      if (visible) {
        let chars = 0
        if (!el.isContentEditable && !/^(input|textarea|select)$/.test(tag)) {
          for (let n = el.firstChild; n && chars < 240; n = n.nextSibling)
            if (n.nodeType === 3) chars += n.data.slice(0, 240).trim().length
        }
        const role = el.getAttribute('role')
        const inlineRole = chars && ['heading', 'button', 'link', 'paragraph'].includes(parent?.role) ? parent.role : null
        const explicit = roles.has(role) ? role : Object.hasOwn(names, tag) ? names[tag] : inlineRole
        const layout = /grid|flex/.test(c.display)
        const border = Math.max(...['Top', 'Right', 'Bottom', 'Left'].map(side => px(c['border' + side + 'Width'])))
        const shadow = c.boxShadow !== 'none'
        const image = c.backgroundImage !== 'none'
        const pad = px(c.paddingLeft) || px(c.paddingRight) || px(c.paddingTop) || px(c.paddingBottom)
        const pinned = options.retain?.has(el)
        if (el === target || pinned || explicit || chars || layout || fill || pad || border || shadow || image || parent?.layout) {
          const face = c.fontFamily.split(',')[0].replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 48)
          const size = px(c.fontSize)
          const radius = c.borderTopLeftRadius.split(' ')[0]
          const align = c.textAlign.replace('-webkit-', '')
          const rightAligned = align === 'right' || align === (c.direction === 'rtl' ? 'start' : 'end')
          const style = {
            ink: hex(over(backdrop, rgba(c.color), opacity)), background: hex(backdrop), fill,
            chars: Math.min(chars, 240), family: family(face), face, size, weight: px(c.fontWeight),
            tracking: round(px(c.letterSpacing) / (size || 1), 1000), leading: round(px(c.lineHeight) / (size || 1)) || 1.2,
            gap: layout ? px(c.columnGap) || px(c.rowGap) : 0, pad, border, shadow,
            radius: round(Math.min(r.width / 2, r.height / 2,
              radius.endsWith('%') ? Math.min(r.width, r.height) * px(radius) / 100 : px(radius))),
            align: align === 'center' ? 'center' : rightAligned ? 'right' : 'left',
            columns: 1, ...timing(c)
          }
          if (style.gap) style.explicitGap = true
          const href = tag === 'a' && el.hasAttribute('href') ? url(el.getAttribute('href'), true) : ''
          const kind = page ? 'page' : explicit || (chars ? 'text' : layout ? 'grid' : border || shadow || style.radius ? 'card' : 'section')
          box = { id: 'e' + visited, role: kind, style,
            x: page ? 0 : round(x), y: page ? clip.top : round(y),
            w: page ? width : round(w), h: page ? height - clip.top : round(h),
            ...(href && { href }), parent, layout, positioned }
          candidates.push(box)
          if (pinned) retained.add(box)
          if (options.onBox) options.onBox(el, box.id)
          if (kind === 'frame') warnings.add('Embedded frames are measured only as boxes.')
          if (image || kind === 'canvas') warnings.add('Background images, gradients and canvas pixels are excluded from colour measurements.')
        }
      }
      if (/^(svg|iframe|canvas|video|select|textarea|input)$/.test(tag)) return box
      if (!page && c.display !== 'contents' && (c.overflowX !== 'visible' || c.overflowY !== 'visible')) {
        bounds = { ...bounds }
        if (c.overflowX !== 'visible') { bounds.left = x; bounds.right = right }
        if (c.overflowY !== 'visible') { bounds.top = y; bounds.bottom = bottom }
      }
      const children = el.shadowRoot?.children || (tag === 'slot' && el.assignedElements().length ? el.assignedElements() : el.children)
      let previous, first, columns = 0
      for (let i = 0; i < children.length && visited <= MAX_NODES; i++) {
        const child = visit(children[i], box || parent, bounds, backdrop, opacity, depth + 1)
        if (!box || !child || child.positioned) continue
        first ||= child
        const sameRow = child.y < first.y + first.h * .6 && child.y + child.h > first.y
        if (sameRow) columns++
        if (previous) {
          box.style.flow = true
          const distance = sameRow ? child.x - previous.x - previous.w : child.y - previous.y - previous.h
          if (!box.style.gap && distance >= 2 && distance <= 160) box.style.gap = round(distance)
        }
        previous = child
      }
      if (box) box.style.columns = Math.max(1, columns)
      return box
    }
    let ground = [255, 255, 255], opacity = 1
    const ancestors = []
    for (let p = target.parentElement; p; p = p.parentElement) ancestors.unshift(p)
    for (const p of ancestors) {
      const c = getComputedStyle(p)
      opacity *= +c.opacity
      ground = over(ground, rgba(c.backgroundColor), opacity)
    }
    visit(target, null, clip, ground, opacity, 0)
    if (!candidates.length) throw Error('Selected element is outside the captured area or hidden.')
    const priority = b => (b === candidates[0] ? 14 : retained.has(b) ? 10 : retained.has(b.parent) && b.style.chars ? 7 :
      control(b) || b.role === 'heading' ? 3 : b.style.chars ? 1 : 0)
      + Math.min(3, Math.sqrt(area(b)) / 200) - b.y / height
    const keep = new Set(candidates.length > MAX_BOXES ?
      candidates.slice().sort((a, b) => priority(b) - priority(a)).slice(0, MAX_BOXES) : candidates)
    if (keep.size < candidates.length) warnings.add(`Kept ${keep.size} of ${candidates.length} visible regions.`)
    const boxes = candidates.filter(b => keep.has(b)).map(b => {
      let p = b.parent
      while (p && !keep.has(p)) p = p.parent
      const { parent, positioned, layout, ...box } = b
      if (p) box.parent = p.id
      return box
    })
    return { url: url(location.href), title: document.title.trim().slice(0, 160), width, height, pageHeight, boxes, warnings: [...warnings] }
  }
}

export function sampleAt(sample, boxId) {
  return extract({ sample, boxId })
}
