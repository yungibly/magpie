// Join an independently computed paint field to a bounded extractor sample.
// A cell can have one owner or none. DOM roles never contribute extra signal.
export function describeAttention(field, raster, {width, height, boxes, targets, unstable, truncated}) {
  const {w,h,detail,quiet,contrast,energy,patch,radius} = field, n = w*h
  const round = v => Math.round(v * 1000) / 1000
  const point = i => [Math.floor((i%w+.5)*width/w), Math.floor((Math.floor(i/w)+.5)*height/h)]
  const media = role => ['image','video','canvas','frame'].includes(role)
  const action = role => ['button','link','input'].includes(role)
  const requests = Object.entries(targets)
  const wanted = new Set(Object.values(targets))
  const groups = [], byId = new Map(), byRect = new Map()
  const picture = new Uint8Array(n)
  for (const box of boxes) {
    const {id,parent,x,y,w:bw,h:bh,role,style} = box
    const ancestor = byId.get(parent)
    const rect = [x,y,bw,bh]
    const key = [media(role) ? 'media' : role,...rect].join('/')
    // Inline spans, picture/img pairs and duplicate text layers must not
    // appear to be competitors. Distinct stacked boxes remain uncertain.
    const inline = ancestor && (ancestor.role === role && (media(role) ||
      ['heading','paragraph','button','link'].includes(role)) ||
      ancestor.control && !wanted.has(id) && (role === 'text' || media(role)))
    let g = inline ? ancestor : byRect.get(key)
    if (!g) {
      const l = Math.max(0,Math.round(x*w/width)), t = Math.max(0,Math.round(y*h/height))
      const r = Math.min(w,Math.round((x+bw)*w/width)), b = Math.min(h,Math.round((y+bh)*h/height))
      const cells = Math.max(0,r-l)*Math.max(0,b-t)
      const control = action(role) && cells < .16*n
      g = {id,role,rect,l,t,r,b,cells,control,inks:[],index:groups.length,weight:0,peak:0,owned:0,
        scope:ancestor?.scope}
      groups.push(g)
      byRect.set(key,g)
      if (media(role)) for (let j = t; j < b; j++) picture.fill(1,j*w+l,j*w+r)
    } else if (!inline && (media(role) || role === 'heading' || style.chars)) g.stacked = true
    byId.set(id,g)
    if (wanted.has(id)) {
      if (g.scope !== g) g.id = id
      g.scope = g
    }
    if (style.chars && /^#[0-9a-f]{6}$/i.test(style.ink) && g.inks.length < 8) {
      const rgb = [1,3,5].map(k => parseInt(style.ink.slice(k,k+2),16))
      if (!g.inks.some(c => c.every((v,i) => rgb[i] === v))) g.inks.push(rgb)
    }
    g.text ||= !!style.chars
    g.art ||= media(role)
    g.fill ||= !!style.fill
    g.frame ||= !!(style.shadow || style.border)
  }

  // A photograph can have a great deal of contrast inside an invisible
  // heading's bounds. Look for actual ink, allowing rasterisation/compression.
  // Similar colours in the adjacent margin make that cue inconclusive.
  const {data,width:stride} = raster
  function inkCount(i, inks) {
    let count = 0
    const at = (Math.floor(i/w)*stride + i%w)*16
    for (let row = at; row < at+16*stride; row += 4*stride) {
      pixels: for (let k = row; k < row+16; k += 4) {
        for (const rgb of inks) {
          if ((data[k]-rgb[0])**2 + (data[k+1]-rgb[1])**2 + (data[k+2]-rgb[2])**2 < 54**2) {
            count++
            continue pixels
          }
        }
      }
    }
    return count
  }
  const owner = new Int16Array(n).fill(-1), hits = new Uint8Array(n)
  const candidates = groups.filter(g => g.cells && (g.text || g.control || media(g.role) ||
    (g.fill || g.frame) && g.role !== 'page' && g.cells < .78*n || g.scope === g))
  candidates.sort((a,b) => a.cells-b.cells || Number(media(b.role))-Number(media(a.role)))
  for (const g of candidates) {
    const {l,t,r,b,cells} = g, group = g.scope || g
    let overlap = 0, busy = 0, ink = 0, outer = 0, adjacent = 0, rest = 0
    for (let row = Math.max(0,t-6); row < Math.min(h,b+6); row++) {
      for (let col = Math.max(0,l-6); col < Math.min(w,r+6); col++) {
        const i = row*w+col
        if (row >= t && row < b && col >= l && col < r) {
          overlap += picture[i]
          busy += detail[i]
        } else {
          adjacent += +(detail[i] === 0 && contrast[i] < .16)
          outer += detail[i]
          rest++
        }
      }
    }
    g.detail = busy/cells
    g.quiet = rest ? adjacent/rest : null
    const mixed = g.text && !g.fill && g.inks.length && (overlap > .08*cells || outer > .25*rest)
    let distinct = false
    if (mixed) {
      let surround = 0
      for (let row = Math.max(0,t-6); row < Math.min(h,b+6); row++) {
        for (let col = Math.max(0,l-6); col < Math.min(w,r+6); col++) {
          const i = row*w+col
          const count = inkCount(i,g.inks)
          if (row >= t && row < b && col >= l && col < r) ink += hits[i] = count
          else surround += count
        }
      }
      g.unresolved = ink/cells <= 1.03*surround/Math.max(1,rest) + .03
      // Blends and gradients can change part of a label's colour. Once
      // ink is supported, a clear excess of edges is corroborating evidence.
      distinct = busy/cells > outer/Math.max(1,rest) + .18
      g.overlay = true
      if (g.unresolved) continue
    }
    for (let row = t; row < b; row++) {
      for (let i = row*w+l; i < row*w+r; i++) {
        if (owner[i] !== -1 || mixed && !hits[i] && !(distinct && detail[i])) continue
        if (!g.text && !g.control && !g.art && g.scope !== g) {
          if (picture[i]) continue
          if (!g.fill && row > t && row < b-1 && i%w > l && i%w < r-1) continue
        }
        owner[i] = group.index
        group.owned++
      }
    }
  }
  let weight = 0, cx = 0, cy = 0, left = 0, top = 0, loose = 0, vacant = 0, textured = 0, hot = 0
  for (let i = 0; i < n; i++) {
    const x = i%w, y = Math.floor(i/w), power = energy[i]
    vacant += quiet[i]; textured += detail[i]
    weight += power
    cx += power*(x+.5); cy += power*(y+.5)
    if (x+.5 < w/2) left += power
    else if (x+.5 === w/2) left += power/2
    if (y+.5 < h/2) top += power
    else if (y+.5 === h/2) top += power/2
    if (patch[i] > patch[hot]) hot = i
    const g = groups[owner[i]]
    if (!g) { loose += power; continue }
    g.weight += power
    g.variation = (g.variation || 0) + contrast[i]**2
    // Peak is a fixed-size patch, restricted to this owner's cells. A
    // neighbour's strong edge must not raise the peak of an empty label.
    if (patch[i] <= g.peak) continue
    let sum = 0
    for (let row = Math.max(0,y-radius); row < Math.min(h,y+radius+1); row++) {
      for (let j = row*w+Math.max(0,x-radius); j < row*w+Math.min(w,x+radius+1); j++) {
        if (owner[j] === g.index) sum += energy[j]
      }
    }
    const powerInPatch = sum/(2*radius+1)**2
    if (powerInPatch > g.peak) { g.peak = powerInPatch; g.at = i }
  }
  const signal = weight > .01 && patch[hot] > .0001
  // Largest all-quiet rectangle, found with a histogram per row. This
  // locates negative space even when the total quiet fraction is unchanged.
  let clear = null, best = 0
  const heights = new Uint16Array(w+1)
  for (let row = 0; row < h; row++) {
    const stack = []
    for (let col = 0; col <= w; col++) {
      heights[col] = col < w && quiet[row*w+col] ? heights[col]+1 : 0
      while (stack.length && heights[stack.at(-1)] > heights[col]) {
        const y = heights[stack.pop()], l = (stack.at(-1) ?? -1)+1, x = col-l
        if (x*y <= best || Math.min(x,y) < 6) continue
        best = x*y
        clear = [l*width/w,(row+1-y)*height/h,x*width/w,y*height/h].map(Math.round)
      }
      stack.push(col)
    }
  }
  const composition = {
    quiet:round(vacant/n), detail:round(textured/n),
    left:signal ? round(left/weight) : null, top:signal ? round(top/weight) : null,
    center:signal ? [Math.round(cx*width/w/weight),Math.round(cy*height/h/weight)] : null,
    hotspot:signal ? point(hot) : null, clear, unassigned:signal ? round(loose/weight) : null
  }
  const ranked = signal ? groups.filter(g => g.peak > .0001 && g.weight > .001)
    .sort((a,b) => b.weight-a.weight) : []
  function measure(g, id = g?.id, shared = false) {
    const unknown = !g?.cells || g.unresolved || shared
    const rank = ranked.indexOf(g)+1
    return {id, ...(g && {role:g.role,rect:g.rect}),
      rank:unknown || !rank ? null : rank, share:unknown || !signal ? null : round(g.weight/weight),
      contrast:unknown || !g.owned ? null : round(Math.sqrt(g.variation/g.owned)),
      peak:unknown ? null : round(Math.sqrt(g.peak)),
      ...(g?.peak && !unknown ? {at:point(g.at)} : {}),
      detail:g?.detail != null ? round(g.detail) : null, quiet:g?.quiet != null ? round(g.quiet) : null,
      ...(shared ? {uncertain:'shared'} : g?.unresolved ? {uncertain:'ink'} :
        g?.stacked ? {uncertain:'stacked'} : g?.overlay ? {uncertain:'overlay'} : {})}
  }
  const findings = [], seen = new Set()
  const measured = Object.fromEntries(requests.map(([target,id]) => {
    const g = byId.get(id), shared = g && seen.has(g)
    const value = measure(g,id,shared)
    if (!g?.cells) findings.push({code:'missing-target',target,
      why:'No sampled cells for this box.', try:'Check the crop and pin a visible element at this width.'})
    else if (shared || g.unresolved) findings.push({code:'shared-paint',target,
      why:shared ? 'Two targets resolve to the same visible region.' : 'The crop does not separate the expected ink from surrounding detail.',
      try:shared ? 'Choose distinct visible regions.' : 'Inspect the crop and try the label over a plain backing.'})
    else if (value.peak < .024) findings.push({code:'weak-paint',target,
      why:'Little distinct contrast in this region.',
      try:g.text ? 'Check for occlusion and try stronger ink against the actual backdrop.' :
        'Check whether the asset loaded and compare with a contrasting surround.'})
    seen.add(g)
    return [target,value]
  }))
  if (requests.length) {
    const [target,id] = requests[0], primary = byId.get(id)
    const other = ranked.find(g => g !== primary && g.weight >= .82*primary?.weight && g.peak >= .7*primary?.peak)
    if (primary && other && !primary.unresolved && measured[target].peak >= .024) {
      const pct = g => Math.round(100*g.weight/weight)+'%'
      findings.unshift({code:'competing-emphasis',target,competitor:other.id,
        why:other.role+' '+other.id+' carries '+pct(other)+' of the contrast signal versus '+pct(primary)+' here, with a comparable or stronger local peak.',
        try:other.art && !other.text ? 'To lead with '+target+', try a quieter crop near '+point(other.at).join(',')+' or reduce the media footprint.' :
          action(other.role) && other.fill ? 'To lead with '+target+', test an outline on '+other.id+' while retaining label contrast.' :
          'To lead with '+target+', give it more clear space or reduce the scale of '+other.id+'.'})
    }
  }
  const limits = ['Single-frame contrast proxy. Reading order, meaning and gaze are unknown.']
  if (!signal) limits.push('Too little contrast to rank regions.')
  if (composition.unassigned > .2) limits.push('Substantial signal falls outside identified paint. Check the hotspot.')
  if (groups.some(g => g.overlay || g.stacked)) limits.push('Overlapping layers make attribution approximate.')
  if (unstable) limits.push('Content may still be moving or loading.')
  if (truncated) limits.push('The capture retained only part of the DOM.')
  return {method:'paint-contrast-v1', composition, leaders:ranked.slice(0,4).map(g => measure(g)),
    targets:measured, findings:findings.slice(0,4), limits}
}
