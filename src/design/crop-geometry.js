// Runs in the page via toString(). The box is the untransformed content box.
// Only account for clipping by the image itself, before any ancestor clips.
export function sourceRect(input) {
  const {width, height, naturalWidth, naturalHeight, fit, position} = input ?? {}
  const positive = n => Number.isFinite(n) && n > 0
  if (![width,height,naturalWidth,naturalHeight].every(positive) || typeof position !== 'string') return null

  const sx = width/naturalWidth, sy = height/naturalHeight
  let scale
  switch (fit) {
    case 'cover': scale = Math.max(sx,sy); break
    case 'contain': scale = Math.min(sx,sy); break
    case 'scale-down': scale = Math.min(1,sx,sy); break
    case 'none': scale = 1; break
    case 'fill': break
    default: return null
  }
  const w = fit === 'fill' ? width : naturalWidth*scale
  const h = fit === 'fill' ? height : naturalHeight*scale
  if (!positive(w) || !positive(h)) return null

  // Percentages apply to the remaining space, which can be negative for cover.
  function length(value, space) {
    const match = /^([+-]?(?:\d*\.)?\d+(?:e[+-]?\d+)?)(px|%)?$/.exec(value)
    if (!match) return NaN
    const n = Number(match[1])
    if (match[2] === '%') return (n/100)*space
    return match[2] === 'px' || n === 0 ? n : NaN
  }
  function offset(value, space) {
    // Computed edge offsets can be a sum of a percentage and a px length.
    const pair = /^calc\(\s*(\S+)\s+([+-])\s+(\S+)\s*\)$/.exec(value)
    if (!pair) return length(value,space)
    return length(pair[1],space) + (pair[2] === '+' ? 1 : -1)*length(pair[3],space)
  }

  const words = position.toLowerCase().match(/calc\([^()]*\)(?=\s|$)|\S+/g)
  if (!words || ![1,2,4].includes(words.length)) return null
  const vertical = s => s === 'top' || s === 'bottom'
  const horizontal = s => s === 'left' || s === 'right'
  let [x, y = 'center'] = words, dx, dy
  if (words.length === 4) {
    // Four values are edge/offset pairs, in either axis order.
    ;[x,dx,y,dy] = words
    if (vertical(x)) [x,dx,y,dy] = [y,dy,x,dx]
    if (!horizontal(x) || !vertical(y)) return null
  } else if ((vertical(x) || x === 'center') && (horizontal(y) || y === 'center')) {
    [x,y] = [y,x]
  }

  function visible(box, size, anchor, inset, start, end) {
    const space = box - size
    let origin
    if (anchor === 'center') origin = space/2
    else if (anchor === start) origin = offset(inset ?? '0',space)
    else if (anchor === end) origin = space - offset(inset ?? '0',space)
    else origin = offset(anchor,space)
    if (!Number.isFinite(origin)) return null
    const first = Math.max(0,-origin), last = Math.min(size,box-origin)
    const from = Math.round(first/size*1000)
    const span = Math.min(1000-from, Math.round((last-first)/size*1000))
    return span > 0 ? [from/10,span/10] : null
  }
  const across = visible(width,w,x,dx,'left','right')
  const down = visible(height,h,y,dy,'top','bottom')
  return across && down ? [across[0],down[0],across[1],down[1]] : null
}
