// A finding needs a concrete alternative. Use the block's own word advances
// or a local consensus of comparable siblings. Keep all raw line silhouettes
// even where there isn't enough evidence to prefer a different composition.
const round = n => Math.round(n * 100) / 100
const sum = a => a.reduce((s, v) => s + v, 0)
const median = a => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)]
const tail = s => s.shape.at(-1) / Math.max(...s.shape)
const clean = s => !s.complex && !s.partial && !s.forced && !s.script
const location = ({ id, selector, role, rect, binding }) => ({ id, selector, role, rect, ...(binding && { binding }) })
const finding = (s, kind, reason, fix, evidence, others = []) =>
  ({ kind, ...location(s), reason, fix, evidence, related: others.map(location) })
const silhouette = s => ({ shape: s.shape, words: s.words, lines: s.lines, tailPercent: Math.round(tail(s) * 100) })

// Test every whole-word break in a short block. Minimise width variance
// at the existing line count. CSS can still differ (kerning and whitespace).
function balance(s, { advances, gap }) {
  const n = advances.length, k = s.lines
  if (n <= k || n > 60 || k > 6 || s.room < Math.max(...s.shape) - 1) return
  const goal = (sum(advances) + (n - k) * gap) / k
  const best = Array.from({ length: k + 1 }, () => [])
  best[0][0] = { cost: 0 }
  for (let i = 1; i <= k; i++) {
    for (let end = i; end <= n - k + i; end++) {
      let width = 0
      for (let start = end - 1; start >= i - 1; start--) {
        width += advances[start] + (start === end - 1 ? 0 : gap)
        if (width > s.room + .2) break
        const prev = best[i - 1][start]
        if (!prev) continue
        const cost = prev.cost + (width - goal) ** 2
        if (!best[i][end] || cost < best[i][end].cost) best[i][end] = { cost, start, width }
      }
    }
  }
  if (!best[k][n]) return
  const shape = [], words = []
  for (let i = k, end = n; i; i--) {
    const b = best[i][end]
    words.unshift(end - b.start)
    shape.unshift(round(b.width))
    end = b.start
  }
  const evenness = a => Math.min(...a) / Math.max(...a)
  if (evenness(shape) < .5 || evenness(shape) - evenness(s.shape) < .22) return
  return { words, shape }
}

function typography(s, findings) {
  const { advances, gap, balanced, hyphen } = s
  if (!clean(s) || s.lines < 2) return
  if (s.collision) {
    const { pair, pixels, pitch, clearance } = s.collision
    const tryPitch = Math.ceil(pitch + clearance + 1)
    findings.push(finding(s, 'line-collision',
      'Lines ' + pair.join(' and ') + ' share about ' + pixels + ' ink pixels at ' + pitch + 'px baseline spacing.',
      'Try ' + tryPitch + 'px line height (' + round(tryPitch / s.size) + '×). Inspect the touching letters.',
      { ...s.collision, tryPitch }))
  }
  if (s.splitWord) {
    if (!hyphen && ['title', 'action'].includes(s.role) && s.splitWord > s.room + 1)
      findings.push(finding(s, 'split-word',
        'A word spans lines. Its fragments total ' + Math.round(s.splitWord) + 'px in ' + Math.round(s.room) + 'px of text space.',
        'Test ' + Math.ceil(s.splitWord - s.room) + 'px more inline space or an editorial break within the word.',
        { ...silhouette(s), wordWidth: s.splitWord, room: s.room }))
    return
  }
  if (s.minor || s.locked) return
  const longest = Math.max(...s.shape)
  const evidence = silhouette(s), end = tail(s)
  const chars = sum(s.chars), copy = s.role === 'body' || s.role === 'text' && s.size <= 24 && chars >= 140
  if (copy && s.lines >= 3 && chars >= 140 && advances.length >= 20) {
    // A short final line can bias chars/lines severely. Sample full lines.
    const count = median(s.chars.slice(0, -1)), typical = median(s.shape.slice(0, -1))
    const n = median(s.words.slice(0, -1))
    const long = count >= 125 || count >= 105 && s.leading && s.leading < 1.55
    const short = s.lines >= 6 && count <= 22 && n <= 4
    if ((long || short) && s.size >= 11 && s.size <= 24) {
      const example = long ? 75 : 36, tryWidth = Math.round(typical * example / count)
      findings.push(finding(s, long ? 'long-measure' : 'short-measure',
        'Full lines run about ' + count + ' characters (' + n + ' words) across ' + Math.round(typical) + 'px.',
        (long ? 'Compare a narrower paragraph around ' : 'Test a wider column or stack this text around ') +
          tryWidth + 'px, roughly ' + example + ' characters in this face.',
        { charsPerFullLine: count, wordsPerFullLine: n, width: typical, tryWidth, lines: s.lines }))
      return
    }
  }
  if (s.role === 'action' && s.control && s.lines <= 3 && advances.length <= 7 && s.room > 0) {
    const need = Math.ceil(sum(advances) + gap * (advances.length - 1) - s.room)
    if (need > 0 && (s.words.at(-1) === 1 && (end < .63 || need <= s.room * .15) || s.lines >= 3 && end < .55)) {
      const target = Math.ceil(s.rect[2] + need)
      findings.push(finding(s, 'action-wrap',
        'The label wraps to ' + s.lines + ' lines. The last is ' + evidence.tailPercent + '% as wide as the longest.',
        'Test about ' + need + 'px more label space (' + target + 'px total with current insets) or shorten the label.',
        { ...evidence, extra: need, tryWidth: target }))
    }
    return
  }
  if (balanced || s.lines > 6 || s.role !== 'title' && !copy) return
  const shortEnd = s.role === 'title' ? end < .39 && (s.words.at(-1) === 1 || end < .26)
    : end < .2 && s.words.at(-1) === 1 && s.lines <= 4 && chars >= 30
  const dip = s.role === 'title' && s.lines >= 3 && Math.min(...s.shape.slice(0, -1)) < .51 * longest
  if (!shortEnd && !dip) return
  const alternative = balance(s, s)
  if (!alternative) return
  const kind = !shortEnd ? 'title-rag' : s.role === 'title' ? 'title-tail' : 'copy-tail'
  const detail = shortEnd ? 'The last line has ' + s.words.at(-1) + (s.words.at(-1) === 1 ? ' word' : ' words') +
    ' at ' + evidence.tailPercent + '% of the longest line.' :
    'One line is only ' + Math.round(Math.min(...s.shape)) + 'px across against a ' + Math.round(longest) + 'px line.'
  findings.push(finding(s, kind, detail,
    'Try text-wrap: balance. A ' + alternative.words.join('/') + ' word split could fit at about ' +
      alternative.shape.map(Math.round).join('/') + 'px without adding a line.',
    { ...evidence, room: s.room, alternative }))
}

function groupBy(list, key) {
  const groups = new Map()
  for (const item of list) {
    const k = key(item)
    if (k === undefined || k === null) continue
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(item)
  }
  return [...groups.values()]
}

// One dissenting measurement among near-identical neighbours is useful.
// A staircase or two equally plausible patterns have no local consensus.
function outlier(items, measure, min, max, tolerance = 1.2) {
  const values = items.map(measure)
  if (items.length < 3 || !values.every(Number.isFinite)) return
  const expected = median(values), deviations = values.map(v => Math.abs(v - expected))
  const index = deviations.findIndex(d => d > tolerance)
  if (index < 0 || deviations[index] < min - .001 || deviations[index] > max || deviations.filter(d => d > tolerance).length !== 1) return
  return { subject: items[index], peers: items.filter((_, i) => i !== index), actual: round(values[index]), expected: round(expected) }
}
const bottom = s => s.rect[1] + s.rect[3]
const between = (a, b) => Math.round((b.rect[1] - bottom(a)) * 10) / 10
const vertical = (a, b) => a && between(a, b) >= -.5 && a.align === b.align &&
  Math.abs(a.edge - b.edge) < Math.min(16, a.size)
const position = s => s.align === 'center' ? 'centre' : s.align + ' edge'

function composition(items, findings) {
  const direct = items.filter(s => s.simple && !s.complex && !s.partial && !s.minor)
  const byId = new Map(direct.map(s => [s.id, s]))
  const previous = s => byId.get(s.prev)
  const edgeSeen = new Set()
  function edge(issue, inset) {
    if (!issue) return
    const { subject: s, peers, actual, expected } = issue
    if (edgeSeen.has(s.id)) return
    edgeSeen.add(s.id)
    const delta = round(actual - expected)
    findings.push(finding(s, inset ? 'peer-edge' : 'stack-edge',
      'The text ' + position(s) + ' sits ' + Math.abs(delta) + 'px ' + (delta > 0 ? 'right' : 'left') +
        ' of ' + peers.length + ' matching ' + (inset ? 'insets.' : 'edges.'),
      'Check the horizontal inset. Test ' + Math.abs(delta) + 'px ' + (delta > 0 ? 'left' : 'right') + '.',
      { delta, actual, expected, matches: peers.length, alignment: s.align }, peers.slice(0, 3)))
  }
  // Require comparable components, an identical child slot, and similar
  // panel widths. An asymmetric feature card needn't follow its neighbours.
  for (const group of groupBy(direct, s => s.peer)) {
    if (group.length < 3 || Math.max(...group.map(s => s.panel[2])) - Math.min(...group.map(s => s.panel[2])) > 2) continue
    const inset = s => s.edge - s.panel[0]
    if (group[0].role !== 'action') edge(outlier(group, inset, 3, 12), true)
    const after = group.filter(s => vertical(previous(s), s))
    for (const set of groupBy(after, s => [previous(s).face, previous(s).size, s.size].join('/'))) {
      const issue = outlier(set, s => between(previous(s), s), 5, 64)
      if (!issue) continue
      const { subject: s, peers, actual, expected } = issue
      // A row of captions intentionally aligned below variable-height titles.
      if (peers.every(p => Math.abs(p.rect[1] - s.rect[1]) < 1.5)) continue
      const delta = round(actual - expected)
      findings.push(finding(s, 'peer-gap',
        'The gap above is ' + actual + 'px. The same pair in ' + peers.length + ' other panels uses ' + expected + 'px.',
        'Test a ' + expected + 'px gap here (' + Math.abs(delta) + 'px ' + (delta > 0 ? 'less' : 'more') + ').',
        { actual, expected, delta, matches: peers.length }, [previous(s), ...peers.slice(0, 2)]))
    }
    for (const [metric, label, min, max] of [['size', 'type size', 1, 3], ['leading', 'line height ratio', .1, .35]]) {
      if (metric === 'leading' && !group.some(s => s.lines > 1)) continue
      const issue = outlier(group, s => s[metric], min, max, metric === 'size' ? .25 : .02)
      if (!issue) continue
      const { subject: s, peers, actual, expected } = issue
      const unit = metric === 'size' ? 'px' : '×'
      findings.push(finding(s, 'peer-type',
        'This ' + label + ' is ' + actual + unit + ' against ' + expected + unit + ' in ' + peers.length + ' matching panels.',
        'Compare the same ' + expected + unit + ' setting on this item.',
        { metric, actual, expected, matches: peers.length }, peers.slice(0, 3)))
      break
    }
  }
  for (const stack of groupBy(direct, s => s.parent)) {
    const sorted = stack.slice().sort((a, b) => a.rect[1] - b.rect[1])
    for (const [i, s] of sorted.entries()) {
      if (s.role !== 'title' || !s.level) continue
      const a = sorted[i - 1], b = sorted[i + 1]
      if (a?.role !== 'body' || b?.role !== 'body' || previous(s) !== a || previous(b) !== s ||
          sum(a.chars) < 55 || sum(b.chars) < 24 || !vertical(a, s) || !vertical(s, b)) continue
      // Skip kickers, dividers and standfirsts introducing the next section.
      const prior = previous(a)
      if (a.lines < 2 && (!prior || prior.level !== s.level)) continue
      const above = between(a, s), below = between(s, b)
      if (above < 0 || below < Math.max(above * 2, above + b.size * .8)) continue
      findings.push(finding(s, 'grouping-inversion',
        'This heading is ' + above + 'px from the paragraph above but ' + below + 'px from the one it introduces.',
        'If the heading opens the next section, try swapping those gaps. Keep the combined ' + round(above + below) + 'px.',
        { above, below }, [a, b]))
    }
    const copy = sorted.filter(s => s.role !== 'action')
    // Check consecutive runs only. Do not line up unrelated grid columns.
    let run = []
    function flush() {
      if (run.some(s => s.role === 'title' || s.role === 'body'))
        edge(outlier(run, s => s.edge, 3, 9), false)
      run = []
    }
    for (const s of copy) {
      if (!vertical(run.at(-1), s) || previous(s) !== run.at(-1) || between(run.at(-1), s) > 60) flush()
      run.push(s)
    }
    flush()
    // A repeated list can have one doubled or collapsed gap even if the
    // line counts in its rows vary. Compare actual whitespace between rows.
    for (const list of groupBy(sorted, s => s.face)) {
      if (list.length < 4 || list.slice(1).some((s, i) => previous(s) !== list[i] || !vertical(list[i], s))) continue
      const issue = outlier(list.slice(1), s => between(previous(s), s), 5, 40)
      if (!issue) continue
      const { subject: s, peers, actual, expected } = issue
      findings.push(finding(s, 'row-gap', 'This row starts ' + actual + 'px below the last. The other gaps are about ' + expected + 'px.',
        'Test ' + expected + 'px here and check for a deliberate section break.',
        { actual, expected, matches: peers.length }, [previous(s), ...peers.slice(0, 2)]))
    }
  }
}

export function analyseRhythm({ width, height, signals, peers, warnings }) {
  const findings = []
  const items = signals.map((s, i) => ({ ...s, ...peers[i] }))
  for (const item of items) typography(item, findings)
  composition(items, findings)
  return { width, height, signals, findings, warnings }
}

// Use the same structural path and comparable visible copy. This is a
// geometry comparison, never proof that two DOM nodes are identical.
export function rhythmChanges(before, after) {
  const previous = new Map(before.signals.map(s => [s.id, s]))
  const changes = []
  for (const s of after.signals) {
    const a = previous.get(s.id)
    if (!a || !clean(s) || !clean(a) || a.role !== s.role || a.selector !== s.selector ||
        !['title', 'action'].includes(s.role) || a.splitWord || s.splitWord ||
        sum(a.words) !== sum(s.words) || sum(a.chars) + a.lines !== sum(s.chars) + s.lines ||
        s.lines < 2 || s.lines > 6 || tail(a) - tail(s) < .32 || tail(s) > .45 || s.words.at(-1) > 2) continue
    const from = silhouette(a), to = silhouette(s)
    const message = before.width === after.width ? 'The change takes' : 'Going from ' + before.width + 'px to ' + after.width + 'px takes'
    const hint = after.findings.find(f => f.id === s.id && ['title-tail', 'action-wrap'].includes(f.kind))
    changes.push(finding(s, 'reflow-tail',
      message + ' the last line from ' + from.tailPercent + '% to ' + to.tailPercent + '% of the longest.',
      hint?.fix || 'Inspect both widths together. Test a different break or adjust the available ' + s.room + 'px of text space.',
      { before: { width: before.width, ...from }, after: { width: after.width, ...to } }))
  }
  return changes
}
