// Runs in the page once a frame has been recorded (see gl-hook.js): says what that frame does, and draws it again with
// one thing changed. `tools` must not refer to anything outside itself.
export const GL_TOOLS = `(${tools})()`

function tools() {
  const W = globalThis, G = W.__mpGl; if (!G || G.describe) return
  const { ready, step, restore, DRAW, places } = G.gl, dom = typeof document !== 'undefined'
  const held = n => { const X = ready(G.all[n]); if (!X.last) throw new Error('nothing drawn'); return X }
  const clone = s => ({ slots: new Map(s.slots), active: s.active, vao: s.vao, base: s.base })
  const val = (s, k) => s.slots.get(k)?.[1], fb = s => val(s, 'fbDraw')?.[1] || null

  // ---------- programs
  const NUM = { 5126: ['float', 1, '1fv'], 35664: ['vec2', 2, '2fv'], 35665: ['vec3', 3, '3fv'], 35666: ['vec4', 4, '4fv'], 5124: ['int', 1, '1iv'], 35667: ['ivec2', 2, '2iv'], 35668: ['ivec3', 3, '3iv'], 35669: ['ivec4', 4, '4iv'], 35670: ['bool', 1, '1iv'], 35671: ['bvec2', 2, '2iv'], 35672: ['bvec3', 3, '3iv'], 35673: ['bvec4', 4, '4iv'], 5125: ['uint', 1, '1uiv'], 36294: ['uvec2', 2, '2uiv'], 36295: ['uvec3', 3, '3uiv'], 36296: ['uvec4', 4, '4uiv'], 35674: ['mat2', 4, 'Matrix2fv'], 35675: ['mat3', 9, 'Matrix3fv'], 35676: ['mat4', 16, 'Matrix4fv'] }
  const SAMPLER = { 35678: ['sampler2D', 3553], 35680: ['samplerCube', 34067], 35679: ['sampler3D', 32879], 35682: ['sampler2DShadow', 3553], 36289: ['sampler2DArray', 35866], 36292: ['sampler2DArrayShadow', 35866] }
  function info(X, P) {
    if (P.info) return P.info
    const gl = X.gl, r = X.raw, p = P.p, out = { uniforms: [], attributes: [], blocks: [] }, many = q => r.getProgramParameter.call(gl, p, q) || 0
    for (let i = 0, n = many(35718); i < n; i++) { const u = r.getActiveUniform.call(gl, p, i); if (!u) continue; const name = u.name.replace(/\[0\]$/, ''), loc = r.getUniformLocation.call(gl, p, u.name), T = NUM[u.type], S = SAMPLER[u.type]
      const locs = loc && u.size > 1 && T ? Array.from({ length: Math.min(u.size, 32) }, (_, k) => r.getUniformLocation.call(gl, p, `${name}[${k}]`)) : [loc]
      out.uniforms.push({ name, size: u.size, type: T?.[0] || S?.[0] || 'other', fn: T?.[2], n: T?.[1], target: S?.[1], loc, locs, block: !loc, i }) }
    if (X.type === 'webgl2') { const inside = out.uniforms.filter(u => u.block); if (inside.length) { const ix = inside.map(u => u.i), ask = q => [...r.getActiveUniforms.call(gl, p, ix, q)], [bl, off, st] = [35386, 35387, 35388].map(ask); inside.forEach((u, k) => { u.at = { block: bl[k], off: off[k], stride: st[k], base: r.getActiveUniformBlockParameter.call(gl, p, bl[k], 35391) } }) } }
    for (let i = 0, n = many(35721); i < n; i++) { const a = r.getActiveAttrib.call(gl, p, i); if (a && !a.name.startsWith('gl_')) out.attributes.push({ name: a.name, type: a.type, loc: r.getAttribLocation.call(gl, p, a.name) }) }
    return (P.info = out)
  }
  const bytes = (X, b, off, len) => { if (!b) return null; const kept = X.buf.get(b); if (X.type === 'webgl2') { const o = new Uint8Array(len), was = val(X, 'buf36662')?.[1] || null; X.raw.bindBuffer.call(X.gl, 36662, b); X.raw.getBufferSubData.call(X.gl, 36662, off, o); X.raw.bindBuffer.call(X.gl, 36662, was); return o.buffer } const d = kept?.data; return d ? (d.buffer || d).slice((d.byteOffset || 0) + off, (d.byteOffset || 0) + off + len) : null }
  function now(X, P, u) {
    const gl = X.gl, r = X.raw; r.useProgram.call(gl, P.p)
    if (u.block) { const s = X.now || X.last.end || X, B = val(s, `base35345:${u.at.base}`), b = B?.[2], off = (B?.[3] || 0) + u.at.off; if (!b || !u.n || u.type.startsWith('mat')) return null; const n = u.n, step = u.size > 1 ? u.at.stride : 0, d = bytes(X, b, off, Math.max(n * 4, step * Math.min(u.size, 32))); if (!d) return null; const A = /^(i|b)/.test(u.type) ? Int32Array : /^u/.test(u.type) ? Uint32Array : Float32Array, out = []; for (let k = 0; k < Math.min(u.size, 32); k++) out.push(...new A(d, k * step, n)); return out.map(x => whole(u, x)) }
    const out = []; for (const l of u.locs) { if (!l) continue; const v = r.getUniform.call(gl, P.p, l); if (v?.length !== undefined) out.push(...v); else out.push(+v) } return out
  }
  /** What a member of a shared block was in earlier frames, in the form the recorder keeps for single values. */
  // Some libraries store a whole number, or a yes, in a block as the bits of a float: 1065353216 is 1.
  const cast = new DataView(new ArrayBuffer(4)), whole = (u, x) => { if (/^b/.test(u.type)) return +!!x; if (!/^[iu]/.test(u.type) || Math.abs(x) < 1e6) return x; cast.setUint32(0, x); const f = cast.getFloat32(0); return Number.isInteger(f) && f && Math.abs(f) <= 65536 ? f : x }
  function past(X, u) {
    const B = val(X.now || X.last.end || X, `base35345:${u.at.base}`), all = X.buf.get(B?.[2])?.past, off = (B?.[3] || 0) + u.at.off; if (!all || !u.n || u.size > 1 || u.type.startsWith('mat')) return undefined
    return Object.fromEntries(Object.entries(all).map(([k, w]) => { const s = w.filter(e => e[1].length >= off + u.n * 4).map(e => [e[0], ...new (/^(i|b)/.test(u.type) ? Int32Array : /^u/.test(u.type) ? Uint32Array : Float32Array)(e[1].slice(off, off + u.n * 4).buffer)].map((x, i) => (i ? whole(u, x) : x))); return [k, { frames: s.length, changed: s.filter((e, i) => i && e.slice(1).some((v, j) => v !== s[i - 1][j + 1])).length, s }] }))
  }
  function put(X, P, u, v) {
    const gl = X.gl, r = X.raw
    if (u.block) { const B = val(X.now || X, `base35345:${u.at.base}`), b = B?.[2]; if (!b) return; const A = /^(i|b)/.test(u.type) ? Int32Array : /^u/.test(u.type) ? Uint32Array : Float32Array, was = val(X.now || X, 'buf35345')?.[1] || b; r.bindBuffer.call(gl, 35345, b); for (let k = 0; k * u.n < v.length; k++) r.bufferSubData.call(gl, 35345, (B[3] || 0) + u.at.off + k * u.at.stride, new A(v.slice(k * u.n, (k + 1) * u.n))); r.bindBuffer.call(gl, 35345, was); return }
    const A = /i|b/.test(u.type[0]) ? Int32Array : u.type[0] === 'u' ? Uint32Array : Float32Array
    u.locs.forEach((l, k) => { if (!l) return; const part = new A(v.slice(k * u.n, (k + 1) * u.n)); if (u.type.startsWith('mat')) r['uniform' + u.fn].call(gl, l, false, part); else r['uniform' + u.fn].call(gl, l, part) })
  }

  // ---------- geometry
  const WIDTH = { 5126: [4, 'getFloat32'], 5123: [2, 'getUint16'], 5122: [2, 'getInt16'], 5121: [1, 'getUint8'], 5120: [1, 'getInt8'], 5125: [4, 'getUint32'], 5124: [4, 'getInt32'], 5131: [2, null] }, shapes = new Map()
  /** What an attribute holds: range and number of distinct values for each axis, which is enough to tell a sheet from a model. */
  function look(X, at) {
    const b = at.buf, T = WIDTH[at.type]; if (!b || !T?.[1]) return null
    const key = `${G.id(b, 'b')}:${at.off}:${at.stride}:${at.size}`; if (shapes.has(key)) return shapes.get(key)
    const total = X.buf.get(b)?.bytes || 0, stride = at.stride || T[0] * at.size, n = Math.floor((total - at.off) / stride) + ((total - at.off) % stride >= T[0] * at.size ? 1 : 0); let out = { count: n }
    if (n > 0 && n <= 400000) { const d = bytes(X, b, at.off, Math.min(total - at.off, n * stride)); if (d) { const v = new DataView(d), axes = Array.from({ length: Math.min(4, at.size) }, () => ({ min: Infinity, max: -Infinity, set: new Set() })), pts = new Set()
      for (let i = 0; i < n; i++) { let k = ''; for (let c = 0; c < axes.length; c++) { const p = i * stride + c * T[0]; if (p + T[0] > d.byteLength) break; const x = v[T[1]](p, true), A = axes[c]; if (x < A.min) A.min = x; if (x > A.max) A.max = x; if (A.set.size < 20000) A.set.add(Math.round(x * 1e4)); k += Math.round(x * 1e3) + ',' } if (pts.size < 100000) pts.add(k) }
      let near = Infinity, far = 0; if (axes.length >= 3) { const c = axes.map(a => (a.min + a.max) / 2); for (let i = 0; i < n; i += Math.ceil(n / 4000)) { let q = 0; for (let j = 0; j < 3; j++) q += (v[T[1]](i * stride + j * T[0], true) - c[j]) ** 2; q = Math.sqrt(q); near = Math.min(near, q); far = Math.max(far, q) } }
      out = { count: n, points: pts.size, axes: axes.map(a => ({ min: +a.min.toFixed(4), max: +a.max.toFixed(4), distinct: a.set.size })), near: +near.toFixed(4), far: +far.toFixed(4) } } }
    shapes.set(key, out); return out
  }

  // ---------- textures
  const own = X => X.own ??= {}
  function program(X, fs, key) {
    const o = own(X), gl = X.gl, r = X.raw; if (o[key]) return o[key]
    const sh = (t, s) => { const h = r.createShader.call(gl, t); r.shaderSource.call(gl, h, s); r.compileShader.call(gl, h); return h }, p = r.createProgram.call(gl)
    r.attachShader.call(gl, p, sh(35633, 'attribute vec2 a;varying vec2 v;void main(){v=a*.5+.5;gl_Position=vec4(a,0.,1.);}')); r.attachShader.call(gl, p, sh(35632, 'precision highp float;varying vec2 v;' + fs)); r.bindAttribLocation.call(gl, p, 0, 'a'); r.linkProgram.call(gl, p)
    if (!o.quad) { const was = val(X, 'buf34962')?.[1] || null; o.quad = r.createBuffer.call(gl); r.bindBuffer.call(gl, 34962, o.quad); r.bufferData.call(gl, 34962, new Float32Array([-1, -1, 3, -1, -1, 3]), 35044); r.bindBuffer.call(gl, 34962, was) }
    return (o[key] = p)
  }
  /** Fills the bound target with our own full-screen triangle. Leaves the state wrong: call restore() afterwards. */
  function fill(X, p, w, h) {
    const gl = X.gl, r = X.raw; X.bindVao?.(null); r.useProgram.call(gl, p); r.bindBuffer.call(gl, 34962, X.own.quad); r.enableVertexAttribArray.call(gl, 0); r.vertexAttribPointer.call(gl, 0, 2, 5126, false, 0, 0); for (const c of [3042, 2929, 2884, 3089, 2960]) r.disable.call(gl, c); r.colorMask.call(gl, true, true, true, true); if (w) r.viewport.call(gl, 0, 0, w, h); r.drawArrays.call(gl, 4, 0, 3)
  }
  const copyFs = 'uniform sampler2D s;void main(){gl_FragColor=texture2D(s,v);}', cubeFs = 'uniform samplerCube s;void main(){vec2 p=v*vec2(3.,2.);vec2 f=fract(p)*2.-1.;float i=floor(p.x)+3.*floor(p.y);vec3 d=i<1.?vec3(1.,f):i<2.?vec3(-1.,f):i<3.?vec3(f.x,1.,f.y):i<4.?vec3(f.x,-1.,f.y):i<5.?vec3(f,1.):vec3(f,-1.);gl_FragColor=textureCube(s,d);}'
  /** Reads a texture as RGBA bytes at the size asked for, whatever its format, by drawing it. */
  function peek(X, t, w, h, end) {
    const gl = X.gl, r = X.raw, o = own(X), i = X.tex.get(t), cube = i.target === 34067; if (i.target && i.target !== 3553 && !cube) return null
    const p = program(X, cube ? cubeFs : copyFs, cube ? 'cube' : 'copy'), ft = r.createTexture.call(gl), f = r.createFramebuffer.call(gl); r.activeTexture.call(gl, 33984)
    r.bindBuffer.call(gl, 35052, null); if (X.type === 'webgl2') r.bindBuffer.call(gl, 35051, null)
    r.pixelStorei.call(gl, 37440, 0); r.pixelStorei.call(gl, 37441, 0); r.pixelStorei.call(gl, 3333, 4)
    r.bindTexture.call(gl, 3553, ft); r.texImage2D.call(gl, 3553, 0, 6408, w, h, 0, 6408, 5121, null); r.bindFramebuffer.call(gl, 36160, f); r.framebufferTexture2D.call(gl, 36160, 36064, 3553, ft, 0); r.bindTexture.call(gl, 3553, null)
    r.bindTexture.call(gl, i.target || 3553, t); if (r.bindSampler) r.bindSampler.call(gl, 0, null); fill(X, p, w, h)
    const px = new Uint8Array(w * h * 4); r.readPixels.call(gl, 0, 0, w, h, 6408, 5121, px); r.getError.call(gl)
    r.deleteFramebuffer.call(gl, f); r.deleteTexture.call(gl, ft); restore(X, end); if (r.bindSampler && !end.slots.has('sampler0')) r.bindSampler.call(gl, 0, null); return px
  }
  const mean = (X, t, end) => { const i = X.tex.get(t); if (i.mean) return i.mean; const px = peek(X, t, 64, 64, end); if (!px) return null; const m = [0, 0, 0, 0]; let lo = 255, hi = 0; for (let k = 0; k < px.length; k++) { m[k & 3] += px[k]; if ((k & 3) < 3) { lo = Math.min(lo, px[k]); hi = Math.max(hi, px[k]) } } i.spread = hi - lo; return (i.mean = m.map(v => v / (px.length / 4) / 255)) }
  function flat(X, c, target) {
    const gl = X.gl, r = X.raw, o = own(X), key = `flat${target}${c.map(v => Math.round(v * 255)).join()}`; if (o[key]) return o[key]
    const t = r.createTexture.call(gl), px = new Uint8Array(c.map(v => Math.round(v * 255))); r.bindTexture.call(gl, target, t); for (const [q, v] of [[10240, 9728], [10241, 9728], [10242, 33071], [10243, 33071]]) r.texParameteri.call(gl, target, q, v)
    const store = [3317, 37440, 37441].concat(X.type === 'webgl2' ? [3314, 3315, 3316] : []), was = store.map(q => X.raw.getParameter.call(gl, q)); store.forEach((q, k) => r.pixelStorei.call(gl, q, k ? 0 : 4)); const ub = X.type === 'webgl2' ? r.getParameter.call(gl, 35055) : null; if (ub) r.bindBuffer.call(gl, 35052, null)
    for (const f of target === 34067 ? [0, 1, 2, 3, 4, 5].map(k => 34069 + k) : [3553]) r.texImage2D.call(gl, f, 0, 6408, 1, 1, 0, 6408, 5121, px)
    store.forEach((q, k) => r.pixelStorei.call(gl, q, was[k])); if (ub) r.bindBuffer.call(gl, 35052, ub); return (o[key] = t)
  }

  // ---------- textures that carry over from one frame to the next, as in fluid and trail effects
  function carry(X, list) {
    const gl = X.gl, r = X.raw, end = X.last.end, out = []
    for (const t of list) { const i = X.tex.get(t), A = i?.alloc; if (!A || !i.w) continue; const c = r.createTexture.call(gl), f = [r.createFramebuffer.call(gl), r.createFramebuffer.call(gl)], [k, a] = A; r.activeTexture.call(gl, 33984); r.bindTexture.call(gl, 3553, c)
      if (X.type === 'webgl2') r.bindBuffer.call(gl, 35052, null); r[k].apply(gl, k.includes('Storage') ? [3553, 1, ...a.slice(2)] : [3553, 0, a[2], i.w, i.h, 0, ...a.slice(-3, -1), null])
      ;[t, c].forEach((q, n) => { r.bindFramebuffer.call(gl, 36160, f[n]); r.framebufferTexture2D.call(gl, 36160, 36064, 3553, q, 0) }); out.push({ from: c, to: t, w: i.w, h: i.h, f }) }
    const move = (f, t, w, h) => { r.bindFramebuffer.call(gl, 36160, f); r.activeTexture.call(gl, 33984); r.bindTexture.call(gl, 3553, t); r.copyTexSubImage2D.call(gl, 3553, 0, 0, 0, 0, 0, w, h) }
    for (const c of out) move(c.f[0], c.from, c.w, c.h); r.getError.call(gl); restore(X, end); return () => { for (const c of out) move(c.f[1], c.to, c.w, c.h) }
  }

  // ---------- what a frame does
  const size = (X, f) => { if (!f) return { w: X.canvas.width, h: X.canvas.height }; const a = X.fbo.get(f) || {}, c = a[36064] || a[36096] || Object.values(a)[0]; if (c?.tex) { const t = X.tex.get(c.tex); return { w: t.w, h: t.h, format: t.format, tex: t.id, targets: Object.keys(a).filter(k => k >= 36064 && k < 36096 && a[k]).length } } const b = c?.rb && X.rb.get(c.rb); return b ? { w: b.w, h: b.h, samples: b.samples } : {} }
  const total = (list, from, n) => { let t = 0; for (let i = 0; i < n; i++) t += list[from + i] || 0; return t } // many meshes in one call
  G.describe = n => G.quietly(() => {
    const X = held(n), F = X.last, s = { ...clone(F.start) }, draws = [], texs = new Map(), progs = new Map(), units = new Map(), Y = { ...X, vaos: new Map([...X.vaos].map(([k, v]) => [k, { attr: { ...v.attr }, elem: v.elem }])) }; Y.vaos.set(null, { attr: { ...F.start.base.attr }, elem: F.start.base.elem })
    const written = new Map(), early = new Set(), cleared = new Set(), clears = []; let i = 0
    for (const [k, , , a] of F.log) {
      step(Y, s, k, a, true)
      if (/^uniform1iv?$/.test(k)) { const p = places.get(a[0]); if (p) { const v = a[1]?.length ? a[1][0] : a[1]; units.set(X.programs.get(p.p).id + p.name, v) } }
      const f = fb(s), here = f || 'screen'
      if (k === 'clear') { if (a[0] & 16384) { cleared.add(here); clears.push({ before: i, target: size(X, f), colour: val(s, 'clearColor') || [0, 0, 0, 0] }) } continue }
      if (k === 'blitFramebuffer') { const from = size(X, val(s, 'fbRead')?.[1]); draws.push({ i, k: 'blit', target: size(X, f), from, screen: !f }); for (const c of Object.values(X.fbo.get(f) || {})) if (c?.tex) written.set(c.tex, i); i++; continue }
      if (!DRAW.test(k)) continue
      const p = val(s, 'program')?.[0], P = X.programs.get(p); if (!P) { i++; continue } progs.set(P.id, P)
      const I = info(X, P), on = c => s.slots.get('cap' + c)?.[0] === 'enable', el = /Elements/.test(k), used = []
      for (const u of I.uniforms) if (u.target) { let unit = units.get(P.id + u.name); if (unit === undefined && u.loc) units.set(P.id + u.name, unit = X.raw.getUniform.call(X.gl, p, u.loc)); if (unit?.length) unit = unit[0]; const t = s.slots.get(`tex${33984 + unit}:${u.target}`)?.[1][1]; if (t) { const o = X.tex.get(t); if (o) { texs.set(o.id, o); used.push({ name: u.name, tex: o.id }); if (!written.has(t)) early.add(t) } } }
      const v = Y.vaos.get(s.vao) || { attr: {} }, geo = I.attributes.map(q => { const at = v.attr[q.loc]; return at?.on && at.buf ? { name: q.name, size: at.size, div: at.div || 0, ...look(X, at) } : { name: q.name, fixed: true } })
      const [mode, second, third] = a, cnt = el ? (k === 'drawRangeElements' ? a[3] : second) : third, inst = /Instanced/.test(k) ? a.at(-1) : 1, bf = val(s, 'blendFunc'), eq = val(s, 'blendEquation')
      draws.push({ i, k, program: P.id, screen: !f, target: size(X, f), mode, count: k.startsWith('multi') ? total(el ? a[1] : a[3], el ? a[2] : a[4], a.at(-1)) : cnt, indexed: el, instances: k.startsWith('multi') ? 1 : inst, geo, textures: used, view: val(s, 'viewport'), scissor: on(3089) ? val(s, 'scissor') : null, blend: on(3042) ? { f: bf || [1, 0], eq: eq?.[0] || 32774 } : null, depth: on(2929), cull: on(2884) })
      for (const c of Object.values(X.fbo.get(f) || {})) if (c?.tex) { written.set(c.tex, i); if (!f) continue; if (on(3042) && !cleared.has(f)) early.add(c.tex) }
      i++
    }
    F.end = clone(s); F.end.base = { attr: Y.vaos.get(null).attr, elem: Y.vaos.get(null).elem }
    const loops = [...early].filter(t => written.has(t)); F.undo?.(); F.undo = loops.length ? carry(X, loops) : null
    const attrs = X.raw.getContextAttributes.call(X.gl) || {}; F.keeps = attrs.preserveDrawingBuffer
    const programs = [...progs.values()].map(P => ({ id: P.id, vs: P.sh.find(h => h?.type === 35633)?.src || '', fs: P.sh.find(h => h?.type === 35632)?.src || '', attributes: P.info.attributes.map(a => a.name), uniforms: P.info.uniforms.map(u => { const rec = P.uni.get(u.name); return { name: u.name, type: u.type, size: u.size, block: u.block, value: u.target ? undefined : now(X, P, u), list: rec?.list?.length > 1 ? rec.list : undefined, sets: rec?.sets || 0, by: u.block ? past(X, u) : rec && Object.fromEntries(Object.entries(rec.by).map(([k, v]) => [k, { frames: v.frames, changed: v.changed, s: v.s }])) } }) }))
    restore(X, F.end)
    return { n, type: X.type, w: X.canvas.width, h: X.canvas.height, attrs, draws, clears, accumulates: !cleared.has('screen') && !!attrs.preserveDrawingBuffer, loops: loops.map(t => X.tex.get(t).id), programs, textures: [...texs.values()].map(({ id, w, h, d, format, type, target, from, url, uploads, compressed, target2 }) => ({ id, w, h, d, format, type, target, from, url, uploads, compressed, rendered: !!target2 })), calls: F.log.length, cut: X.cut, frames: X.frames, trouble: G.trouble }
  })

  // ---------- drawing the frame again
  const grey = (v, n) => { const o = v.slice(); for (let k = 0; k + 2 < v.length; k += n) { const y = v[k] * 0.2126 + v[k + 1] * 0.7152 + v[k + 2] * 0.0722; o[k] = o[k + 1] = o[k + 2] = y } return o }
  /**
   * spec: {set: [{p, name, v} or {p, name, grey: true}], flat: [{p, name}], drop: [draw…], through: [[draw, texture]]}. Nothing given draws the frame as the site did.
   * Leaves the canvas showing the result until the next replay.
   */
  function replay(X, { set = [], flat: flats = [], drop = [], through = [] } = {}) {
    const F = X.last, gl = X.gl, r = X.raw, sets = new Map(), fl = new Map(), dropped = new Set(drop), thru = new Map(through), byId = new Map([...X.programs.values()].map(P => [P.id, P])), byTex = new Map([...X.tex].map(([t, i]) => [i.id, t]))
    for (const q of set) { const P = byId.get(q.p), u = info(X, P).uniforms.find(x => x.name === q.name); if (u?.fn) (sets.get(q.p) || sets.set(q.p, []).get(q.p)).push([u, q]) }
    for (const q of flats) { const P = byId.get(q.p), u = info(X, P).uniforms.find(x => x.name === q.name); if (u?.target) (fl.get(q.p) || fl.set(q.p, []).get(q.p)).push([u, q.v]) }
    F.undo?.(); for (const [p, loc, was] of F.start.uniforms) { r.useProgram.call(gl, p); if (was) r[was[0]].call(gl, loc, ...was[1]) } restore(X, F.start); const s = clone(F.start); X.now = s; let i = 0; const touched = new Set()
    if (!F.keeps || G.fresh) { r.bindFramebuffer.call(gl, 36160, null); r.disable.call(gl, 3089); r.colorMask.call(gl, true, true, true, true); r.depthMask.call(gl, true); r.clearColor.call(gl, 0, 0, 0, 0); r.clear.call(gl, 16384 | 256 | 1024); restore(X, F.start) }
    const units = new Map()
    for (const [k, f, o, a] of F.log) {
      step(X, s, k, a, false)
      if (fl.size && /^uniform1iv?$/.test(k)) { const p = places.get(a[0]); if (p) units.set(X.programs.get(p.p).id + p.name, a[1]?.length ? a[1][0] : a[1]) }
      const draw = DRAW.test(k) || k === 'blitFramebuffer', target = fb(s) || 'screen'
      if (k === 'clear') touched.add(target)
      if (/^(compressed)?tex(Storage|Image|SubImage)/.test(k) && (k.startsWith('texS') && k.includes('Storage') || a.some(v => v && typeof v === 'object' && !ArrayBuffer.isView(v)))) continue // the texture still holds that picture; a video would have moved on
      if (!draw) { f.apply(o, a); if (G.debug) { const e = r.getError.call(gl); if (e) (G.errs ??= []).push([i, k, e, a.map(v => v?.constructor?.name + ':' + String(v?.length ?? v).slice(0, 20)).join(' ')]) } continue }
      const n = i++, P = X.programs.get(val(s, 'program')?.[0]), first = !touched.has(target); touched.add(target)
      if (dropped.has(n)) { if (first && target !== 'screen') { r.disable.call(gl, 3089); r.clearColor.call(gl, 0, 0, 0, 0); r.clear.call(gl, 16384); for (const key of ['cap3089', 'clearColor']) { const c = s.slots.get(key); if (c) r[c[0]].apply(gl, c[1]) } } continue }
      if (thru.has(n)) { const t = byTex.get(thru.get(n)), v = val(s, 'viewport'), p = program(X, copyFs, 'copy'); r.activeTexture.call(gl, 33984); r.bindTexture.call(gl, 3553, t); if (r.bindSampler) r.bindSampler.call(gl, 0, null); r.useProgram.call(gl, p); fill(X, p); if (v) r.viewport.apply(gl, v); const live = { ...s, base: F.end.base }; restore(X, live); if (r.bindSampler && s.slots.has('sampler0')) r.bindSampler.apply(gl, s.slots.get('sampler0')[1]); continue }
      const undo = [], back = [] // each draw may carry its own value, so it is put back straight after
      for (const [u, q] of sets.get(P?.id) || []) { const was = now(X, P, u); if (!was) continue; back.push([u, was]); put(X, P, u, q.grey ? grey(was, u.n) : was.map((_, k) => q.v[k % q.v.length])) }
      for (const [u, c] of fl.get(P?.id) || []) { let unit = units.get(P.id + u.name) ?? r.getUniform.call(gl, P.p, u.loc); if (unit?.length) unit = unit[0]; const key = `tex${33984 + unit}:${u.target}`, t = s.slots.get(key)?.[1][1]; if (!t) continue; const m = c || X.tex.get(t)?.mean; if (!m) continue; r.activeTexture.call(gl, 33984 + unit); r.bindTexture.call(gl, u.target, flat(X, m, u.target)); r.activeTexture.call(gl, 33984 + unit); r.bindTexture.call(gl, u.target, own(X)[`flat${u.target}${m.map(v => Math.round(v * 255)).join()}`]); undo.push([unit, u.target, t]) }
      if (undo.length) r.activeTexture.call(gl, s.active)
      f.apply(o, a); if (G.debug) { const e = r.getError.call(gl); if (e) (G.errs ??= []).push([n, k, e]) }
      for (const [unit, target, t] of undo) { r.activeTexture.call(gl, 33984 + unit); r.bindTexture.call(gl, target, t) } if (undo.length) r.activeTexture.call(gl, s.active)
      for (const [u, v] of back) put(X, P, u, v)
    }
    X.now = null; restore(X, F.end)
  }
  G.means = (n, list) => G.quietly(() => { const X = held(n), want = new Set(list), out = {}; for (const [t, i] of X.tex) if (want.has(i.id)) { try { const m = mean(X, t, X.last.end); out[i.id] = m && { mean: m, spread: i.spread } } catch (e) { out[i.id] = null } } return out })
  /** A canvas that shows pictures from another site cannot be read back by any script, ours included. */
  G.locked = n => { try { const o = G.blank(1, 1), x = G.two(o); x.drawImage(G.all[n].canvas, 0, 0, 1, 1); x.getImageData(0, 0, 1, 1); return false } catch { return true } }
  const small = (c, bg) => { const o = G.shrink(c, 320), x = G.two(o, { willReadFrequently: true }); x.globalCompositeOperation = 'destination-over'; const a = x.getImageData(0, 0, o.width, o.height).data; let alpha = 0; for (let i = 3; i < a.length; i += 4) alpha += a[i]; x.fillStyle = bg || '#fff'; x.fillRect(0, 0, o.width, o.height); return { d: x.getImageData(0, 0, o.width, o.height).data, w: o.width, h: o.height, alpha: alpha / (a.length / 4) / 255 } }
  /** Share of the picture that is not simply its commonest colour: what is left when an effect is taken away. */
  const stuff = d => { const h = new Map(); let top = 0, n = 0; for (let i = 0; i < d.length; i += 4) { const k = (d[i] >> 4 << 8) | (d[i + 1] >> 4 << 4) | (d[i + 2] >> 4), c = (h.get(k) || 0) + 1; h.set(k, c); if (c > n) { n = c; top = i } } let m = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[top]) + Math.abs(d[i + 1] - d[top + 1]) + Math.abs(d[i + 2] - d[top + 2]) > 30) m++; return m / (d.length / 4) }
  const spread = d => { let s = 0, q = 0; const n = d.length / 4; for (let i = 0; i < d.length; i += 4) { const l = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; s += l; q += l * l } return Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) / 255 }
  /** Of the places where picture `a` has detail, the share where `b` has nothing like it. Darker or lighter does not count, only gone. */
  const missing = (a, b) => {
    const B = 8, luma = (p, x, y) => { const i = (y * p.w + x) * 4; return p.d[i] * 0.3 + p.d[i + 1] * 0.59 + p.d[i + 2] * 0.11 }; let n = 0, gone = 0
    for (let y = 0; y + B <= a.h; y += B) for (let x = 0; x + B <= a.w; x += B) {
      let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0; for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const p = luma(a, x + i, y + j), q = luma(b, x + i, y + j); sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q }
      const N = B * B, va = aa / N - (sa / N) ** 2, vb = bb / N - (sb / N) ** 2; if (va < 2.25) continue; n++; if (vb < 0.16 || (ab / N - (sa / N) * (sb / N)) / Math.sqrt(va * vb) < 0.25) gone++
    } return n ? gone / n : 0
  }
  /** How `b` is `a` mirrored, if that is all it is: 'upside down', 'left to right', 'turned round'. Colour by colour, since some passes mirror only one. */
  const mirrored = (a, b) => {
    const far = (at, q) => { const s = [0, 0, 0]; for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) { const i = (y * a.w + x) * 4, j = at(x, y) * 4; for (let c = 0; c < 3; c++) s[c] += Math.abs(a.d[j + c] - q.d[i + c]) } return s }, X = x => a.w - 1 - x, Y = y => (a.h - 1 - y) * a.w, plain = far((x, y) => y * a.w + x, b), all = plain[0] + plain[1] + plain[2]
    for (const [name, at] of [['upside down', (x, y) => Y(y) + x], ['left to right', (x, y) => y * a.w + X(x)], ['turned round', (x, y) => Y(y) + X(x)]]) {
      const f = far(at, b); if (f.reduce((s, v, c) => s + Math.min(v, plain[c]), 0) >= all * 0.45) continue
      // A colour that looks the same mirrored cannot tell. One that would show it and did not turn means that only the others did.
      const shows = far(at, a), most = Math.max(...shows), turned = [0, 1, 2].filter(c => f[c] < plain[c] * 0.6), stayed = [0, 1, 2].some(c => !turned.includes(c) && shows[c] > most * 0.1)
      return stayed && turned.length ? `only the ${turned.map(c => ['red', 'green', 'blue'][c]).join(' and ')}, ${name}` : name
    }
  }
  /** Measures a small copy against the untouched one, and with `like` against the copy before it. */
  G.judge = (X, q, { base = false, like = false } = {}) => {
    if (base) X.plain = q; const o = X.plain || q, far = (a, b) => { let s = 0, ch = 0; for (let i = 0; i < a.d.length; i += 4) { const e = (Math.abs(a.d[i] - b.d[i]) + Math.abs(a.d[i + 1] - b.d[i + 1]) + Math.abs(a.d[i + 2] - b.d[i + 2])) / 765; s += e; if (e > 0.03) ch++ } return [s / (a.d.length / 4), ch / (a.d.length / 4)] }
    const [diff, changed] = far(q, o), r = { diff, changed, spread: spread(q.d), stuff: stuff(q.d), alpha: q.alpha }, was = X.before; X.before = q
    if (like && was) r.like = far(q, was)[0]; if (diff > 0.004 && q.w === o.w && q.h === o.h) { r.missing = missing(o, q); r.flip = mirrored(o, q) } return r
  }
  /**
   * Draws the frame with `spec` and measures it against the frame as it was: {diff, changed, spread, alpha, missing?, flip?, png?}.
   * diff is the mean difference on a 320px copy (0..1), spread how much light and dark is left in the picture.
   */
  G.draw = async (n, spec, { png = false, bg, ...o } = {}) => {
    const X = held(n); if (!X.last.end) G.describe(n) // works out the state the frame leaves behind
    const got = G.quietly(() => { replay(X, spec); const q = small(X.canvas, bg), big = png ? G.shrink(X.canvas) : null; return { big, r: G.judge(X, q, o) } })
    return { ...got.r, png: got.big && await G.png(G.on(got.big, bg)) }
  }
  /** Puts the page's own background behind a canvas that lets it through. */
  G.on = (c, bg) => { const x = G.two(c); x.globalCompositeOperation = 'destination-over'; x.fillStyle = bg || '#fff'; x.fillRect(0, 0, c.width, c.height); return c }
  /** A texture as a picture, for the ones small enough to be worth reading. */
  G.texture = async (n, tid, max = 512) => { const X = held(n), hit = [...X.tex].find(([, i]) => i.id === tid); if (!hit) return null; const [t, i] = hit, k = Math.min(1, max / Math.max(i.w || 1, i.h || 1)), w = Math.max(1, Math.round((i.w || 1) * k)), h = Math.max(1, Math.round((i.h || 1) * k)); return G.quietly(() => { const px = peek(X, t, w, h, X.last.end); if (!px) return null; const c = G.blank(w, h), d = new ImageData(w, h); for (let y = 0; y < h; y++) d.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4); for (let q = 3; q < d.data.length; q += 4) d.data[q] = 255; G.two(c).putImageData(d, 0, 0); return G.png(c) }) }

  G.sum = (c, bg) => { const q = small(c, bg); return { ...q, spread: spread(q.d), stuff: stuff(q.d) } }
  /** For a canvas that is no longer being drawn: use the last frame it did draw. */
  G.stay = n => { G.all[n].held = !!G.all[n].last; G.hold(true) }
  G.list = () => G.all.map(X => {
    const c = X.canvas, o = { n: X.n, type: X.type, w: c.width, h: c.height, frames: X.frames, drawn: !!X.last, offscreen: !(dom && c instanceof HTMLCanvasElement), feeds: X.feeds ? [...X.feeds] : undefined, programs: X.programs?.size, ops: X.ops, note: X.note }; if (!dom) return o
    const el = o.offscreen ? (G.handed || []).find(([, q]) => q === c)?.[0] : c; return { ...o, ...(el && G.where(el)) } })
  if (!dom) return
  const pathOf = e => { const out = []; for (let n = e; n && n.nodeType === 1; n = n.parentNode instanceof ShadowRoot ? n.parentNode.host : n.parentNode) { const same = n.parentNode ? [...n.parentNode.children].filter(q => q.localName === n.localName) : [n]; out.unshift(n.localName + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : '')); if (n.parentNode instanceof ShadowRoot) out.unshift('>>>') } return out.join('>').replace(/>>>>>/g, ' >>> ') }
  /** The part of an element a visitor can see, as shares of its size: what the window's width and clipping parents leave of it. */
  G.seen = e => {
    const r = e.getBoundingClientRect(); let l = r.left, t = r.top, R = r.right, b = r.bottom, how = getComputedStyle(e).position; const cut = (x0, y0, x1, y1) => { l = Math.max(l, x0); t = Math.max(t, y0); R = Math.min(R, x1); b = Math.min(b, y1) }, holds = s => s.transform !== 'none' || s.filter !== 'none' || /paint|layout|strict|content/.test(s.contain), top = how === 'fixed' ? 0 : -1e9, end = how === 'fixed' ? innerHeight : 1e9
    for (let n = e.parentElement || e.getRootNode?.().host; n && n !== document.body && n !== document.documentElement; n = n.parentElement || n.getRootNode?.().host) {
      const s = getComputedStyle(n); if ((how === 'fixed' && !holds(s)) || (how === 'absolute' && s.position === 'static' && !holds(s))) continue // not its containing block, so it does not clip it
      const q = n.getBoundingClientRect(); if (s.overflowX !== 'visible' || /paint|strict|content/.test(s.contain)) cut(q.left, -1e9, q.right, 1e9); if (s.overflowY !== 'visible' || /paint|strict|content/.test(s.contain)) cut(-1e9, q.top, 1e9, q.bottom); how = s.position
    }
    cut(0, top, document.documentElement.clientWidth, end); const share = (v, o, d) => +Math.max(0, Math.min(1, (v - o) / (d || 1))).toFixed(4), x = share(l, r.left, r.width), y = share(t, r.top, r.height); return { x, y, w: Math.max(0, share(R, r.left, r.width) - x), h: Math.max(0, share(b, r.top, r.height) - y) }
  }
  G.where = e => { const r = e.getBoundingClientRect(), s = e.isConnected ? getComputedStyle(e) : null, root = e.getRootNode(); let bg = null, seen = 1, fixed = false; for (let n = e; n; n = n.parentElement || n.getRootNode?.().host) { const q = getComputedStyle(n); if (!bg && !/^rgba\(.*, 0\)$|\/ 0\)$|transparent/.test(q.backgroundColor)) bg = q.backgroundColor; seen *= +q.opacity; if (/fixed|sticky/.test(q.position)) fixed = true; if (q.display === 'none' || q.visibility === 'hidden') seen = 0 }
    return { inPage: e.isConnected, shadow: root instanceof ShadowRoot ? root.mode : undefined, path: e.isConnected ? pathOf(e) : null, tag: e.localName + (e.id ? '#' + e.id : typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/)[0] : ''), x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), top: Math.round(r.top), cw: Math.round(r.width), ch: Math.round(r.height), see: e.isConnected ? G.seen(e) : undefined, bg, opacity: +seen.toFixed(2), fixed, blend: s?.mixBlendMode === 'normal' ? undefined : s?.mixBlendMode, mask: s && s.maskImage !== 'none' ? true : undefined, handle: e.getAttribute('data-mp') || undefined, data: Object.keys(e.dataset).slice(0, 6), engine: e.dataset.engine } }
}
