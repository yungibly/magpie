// Exact edge-to-edge distance between two sets of unit pixel squares.
// O(width * height) time. Save vertical neighbours only on rows that need them.
export function nearestInk(a, b, width, height, threshold) {
  const Row = height <= 32768 ? Int16Array : Int32Array
  const rows = new Array(height), last = new Row(width).fill(-1)
  let overlap = 0, shared, hasA = false, hasB = false
  for (let y = height - 1; y >= 0; y--) {
    let needed = false
    for (let x = 0, i = y * width; x < width; x++, i++) {
      if (a[i] >= threshold) {
        last[x] = y
        hasA = true
      }
      if (b[i] >= threshold) {
        needed = true
        if (last[x] === y) {
          overlap++
          shared = i
        }
      }
    }
    if (needed && !overlap) {
      rows[y] = last.slice()
      hasB = true
    }
  }
  if (overlap) {
    const from = [shared % width, Math.floor(shared / width)]
    return {gap: 0, from, to: [...from], overlap}
  }
  if (!hasA || !hasB) return null

  const sites = new Int32Array(width), starts = new Float64Array(width), cost = new Float64Array(width)
  let best = Infinity, from, to
  last.fill(-1)
  for (let y = 0; y < height; y++) {
    const nearest = rows[y]
    let count = 0
    for (let x = 0, i = y * width; x < width; x++, i++) {
      if (a[i] >= threshold) last[x] = y
      if (!nearest) continue
      // Choose the nearer source above or below, retaining its row for the witness.
      if (last[x] >= 0 && (nearest[x] < 0 || y - last[x] < nearest[x] - y)) nearest[x] = last[x]
      if (nearest[x] < 0) continue
      cost[x] = Math.max(0, Math.abs(nearest[x] - y) - 1) ** 2

      // Lower envelope of (u - x)^2 + cost[x]. Each column enters and
      // leaves the stack at most once. starts holds the crossing points.
      let start = -Infinity
      while (count) {
        const p = sites[count - 1]
        start = (x*x + cost[x] - p*p - cost[p]) / (2 * (x - p))
        if (start > starts[count - 1]) break
        count--
      }
      sites[count] = x
      starts[count++] = start
    }
    if (!nearest) continue

    // A unit square reduces horizontal separation by one. Equivalently,
    // query the envelope at each target column and its two neighbours.
    let k = 0
    for (let u = 0, i = y * width; u < width; u++, i++) {
      let x = u
      if (b[i] < threshold) {
        if (u > 0 && b[i-1] >= threshold) x--
        else if (u+1 < width && b[i+1] >= threshold) x++
        else continue
      }
      while (k + 1 < count && starts[k+1] <= u) k++
      const p = sites[k], d2 = (u - p) ** 2 + cost[p]
      if (d2 < best) {
        best = d2
        from = [p, nearest[p]]
        to = [x, y]
        if (!best) return {gap: 0, from, to, overlap}
      }
    }
  }
  const dx = Math.max(0, Math.abs(from[0] - to[0]) - 1)
  const dy = Math.max(0, Math.abs(from[1] - to[1]) - 1)
  return {gap: Math.hypot(dx, dy), from, to, overlap}
}
