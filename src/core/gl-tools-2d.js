// The 2D counterpart of gl-tools.js: says what a frame of canvas drawing consists of, and draws it again with a change.
export const GL_TOOLS_2D = `(${tools2d})()`

function tools2d() {
  const G = globalThis.__mpGl; if (!G || G.describe2d) return
  const DRAWS = /^(fill|stroke|fillRect|strokeRect|fillText|strokeText|drawImage|putImageData)$/, tally = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n), top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)
  G.describe2d = n => {
    const X = G.all[n], F = X.last; if (!F) return null; const ops = new Map(), colours = new Map(), widths = new Map(), alphas = new Map(), modes = new Map(), fonts = new Map(), glow = new Map(), text = [], cur = Object.fromEntries(F.start.set); let wiped = false, first = true, box = null
    for (const [k, , , a] of F.log) {
      if (k[0] === '=') { cur[k.slice(1)] = a[0]; continue } if (k === 'reset') { wiped = first; continue }
      if (k === 'clearRect' || (k === 'fillRect' && first)) { if (first && a[2] >= X.canvas.width * 0.45) wiped = true }
      if (!DRAWS.test(k)) { if (/^(arc|ellipse|rect|roundRect|bezierCurveTo|quadraticCurveTo|lineTo|clip)$/.test(k)) tally(ops, k); continue } first = false; tally(ops, k)
      if (k !== 'drawImage' && k !== 'putImageData') { const c = /^stroke/.test(k) ? cur.strokeStyle : cur.fillStyle; tally(colours, typeof c === 'string' ? c : c?.constructor?.name.replace('Canvas', '').toLowerCase() || '?') } if (/^stroke/.test(k)) tally(widths, +(+cur.lineWidth).toFixed(2)); tally(alphas, +(+cur.globalAlpha).toFixed(2)); tally(modes, cur.globalCompositeOperation); if (/Text$/.test(k)) { tally(fonts, cur.font); if (text.length < 6) text.push(String(a[0]).slice(0, 24)) } if (cur.shadowBlur > 0) tally(glow, cur.shadowBlur); if (cur.filter && cur.filter !== 'none') tally(glow, cur.filter)
    }
    const pics = [...X.pics.values()], same = new Map(); for (const p of pics) if (p.url && p.kind === 'image') tally(same, `${p.w}x${p.h}`); const seq = top(same, 1)[0]
    return { n, type: '2d', w: X.canvas.width, h: X.canvas.height, calls: F.log.length, frames: X.frames, wiped, ops: Object.fromEntries(top(ops, 20)), colours: top(colours, 10), colourCount: colours.size, widths: top(widths, 5), alphas: top(alphas, 5), alphaCount: alphas.size, modes: top(modes, 5), fonts: top(fonts, 3), glow: top(glow, 3), text, pictures: pics.sort((a, b) => b.n - a.n).slice(0, 8), pictureCount: pics.length, sequence: seq && seq[1] >= 12 ? { frames: seq[1], size: seq[0] } : null }
  }
  const greyOf = (() => { const memo = new Map(); return c => { if (typeof c !== 'string') return c; if (!memo.has(c)) { const x = G.two(G.blank(1, 1)); x.fillStyle = c; x.fillRect(0, 0, 1, 1); const [r, g, b, a] = x.getImageData(0, 0, 1, 1).data, y = Math.round(r * 0.2126 + g * 0.7152 + b * 0.0722); memo.set(c, `rgba(${y},${y},${y},${a / 255})`) } return memo.get(c) } })()
  /** spec: {fix: {lineWidth: 1, …}, grey: true, drop: ['fill', …]} */
  function replay(X, { fix = {}, grey = false, drop = [] } = {}) {
    const c = X.ctx, F = X.last, gone = new Set(drop), val = (k, v) => (k in fix ? fix[k] : grey && /Style$|shadowColor/.test(k) ? greyOf(v) : v)
    c.reset?.(); if (!c.reset) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, X.canvas.width, X.canvas.height) } for (const [k, v] of F.start.set) c[k] = val(k, v); if (F.start.at) c.setTransform(F.start.at)
    for (const [k, f, o, a] of F.log) { if (gone.has(k)) continue; if (k[0] === '=') f.call(o, val(k.slice(1), a[0])); else { f.apply(o, a); if (k === 'reset') for (const q in fix) c[q] = fix[q] } }
  }
  const gl = G.draw
  G.draw = async (n, spec, o = {}) => { const X = G.all[n]; if (X.type !== '2d') return gl(n, spec, o); const got = G.quietly(() => { replay(X, spec); const q = G.sum(X.canvas, o.bg); if (o.base) X.plain = q; const p = X.plain || q; let s = 0, ch = 0; for (let i = 0; i < q.d.length; i += 4) { const e = (Math.abs(q.d[i] - p.d[i]) + Math.abs(q.d[i + 1] - p.d[i + 1]) + Math.abs(q.d[i + 2] - p.d[i + 2])) / 765; s += e; if (e > 0.03) ch++ } return { big: o.png ? G.shrink(X.canvas) : null, r: { diff: s / (q.d.length / 4), changed: ch / (q.d.length / 4), spread: q.spread, stuff: q.stuff, alpha: q.alpha } } }); return { ...got.r, png: got.big && await G.png(G.on(got.big, o.bg)) } }
}
