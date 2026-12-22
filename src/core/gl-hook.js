// Injected before any site script, into the page and into its workers. It records what a WebGL canvas is told to do.
// The last finished frame is kept as a list of calls, so that frame can be drawn again by us with one thing changed:
// time stands still because the calls carry their own numbers, and nothing depends on names or on the library used.
// Everything here runs in the page, so `hook` must not refer to anything outside itself.
export const GL_HOOK = `(${hook})()`

function hook() {
  const W = globalThis, dom = typeof document !== 'undefined'; if (W.__mpGl) return
  let own = 0 // our own drawing is not the site's
  const all = [], byGl = new WeakMap(), byCanvas = new WeakMap(), places = new WeakMap(), ids = new WeakMap(), count = {}, now = () => performance.now()
  const G = W.__mpGl = { all, phase: 'load', mute: false, frame: 0, asked: {}, trouble: [] }
  const id = (o, k) => { if (!o) return null; if (!ids.has(o)) ids.set(o, k + (count[k] = (count[k] || 0) + 1)); return ids.get(o) }
  const quietly = fn => { own++; try { return fn() } finally { own-- } }
  G.quietly = quietly; G.busy = () => own > 0; G.byCanvas = byCanvas; G.id = id

  // A worker has no pause button of its own (see runtime.js for the page's), so give it one.
  // A worker made by a worker has the function, but it throws; sites that know this fall back to a timer, so it must go on throwing.
  const turns = () => { try { W.cancelAnimationFrame(W.requestAnimationFrame(() => {})); return true } catch { return false } }
  if (!dom && W.requestAnimationFrame && turns()) {
    const real = W.requestAnimationFrame.bind(W), clock = performance.now.bind(performance), date = Date.now.bind(Date); let q = new Map(), n = 0, ahead = 0, frozen = false, asked = false
    const turn = t => { const d = q; q = new Map(); for (const cb of d.values()) try { cb(t + ahead) } catch (e) { console.error(e) } }, ask = () => { if (!asked && !frozen) { asked = true; real(t => { asked = false; if (!frozen) turn(t) }) } }
    W.requestAnimationFrame = cb => { q.set(++n, cb); ask(); return n }; W.cancelAnimationFrame = i => { q.delete(i) }; performance.now = () => clock() + ahead; Date.now = () => Math.round(date() + ahead)
    W.__mp = { freeze() { frozen = true }, thaw() { frozen = false; if (q.size) ask() }, skip(ms, cap = 1200) { if (frozen) return 0; const t0 = clock(); let far = 0; while (far < ms && q.size && clock() - t0 < cap) { ahead += 50 / 3; far += 50 / 3; turn(clock()) } return far } }
  }

  // ---------- frames: everything a canvas is told between two turns of the page's clock
  const raf = W.requestAnimationFrame
  if (raf) W.requestAnimationFrame = cb => typeof cb !== 'function' ? raf.call(W, cb) : raf.call(W, t => { if (t !== G.turn) { for (const X of all) close(X); G.turn = t; G.frame++ } return cb(t) })
  const later = new MessageChannel(); later.port1.onmessage = e => { const X = all[e.data]; if (X) close(X) }; later.port1.start?.()
  const open = X => { X.log = []; X.start = X.save(); X.drew = 0; later.port2.postMessage(X.n) }
  const close = X => { if (!X.log) return; const f = { log: X.log, start: X.start, at: now(), turn: G.frame }; X.log = null; if (!X.drew) return; X.frames++; if (!X.held) { X.last = f; while (X.bin?.length && X.bin[0][0] < X.frames - 2) { const [, d, o, a] = X.bin.shift(); d.apply(o, a) } const w = X.waiting.splice(0); if (w.length) X.held = true; for (const go of w) go() } }
  /** Called for every recorded call. The picture has to be taken before the browser hands the canvas to the screen, hence the microtask. */
  G.keep = (X, entry, drew) => {
    if (G.mute) { X.busy = (X.busy || 0) + 1; return }
    if (!X.log) open(X); if (X.log.length < 400000) X.log.push(entry); else X.cut = true
    if (drew) X.drew++
    if (!X.soon) { X.soon = true; queueMicrotask(() => { X.soon = false; if (X.want && X.drew) { const w = X.want; X.want = null; w(quietly(() => G.shrink(X.canvas))) } }) }
  }
  G.add = (canvas, type, ctx, extra) => { const X = { n: all.length, canvas, type, ctx, made: now(), frames: 0, waiting: [], ...extra }; all.push(X); byGl.set(ctx, X); byCanvas.set(canvas, X); for (const e of ['webglcontextlost', 'contextlost']) canvas.addEventListener?.(e, () => { X.lost = true }); return X }
  // When the graphics process dies, or the page makes too many contexts, a canvas goes blank without any error and draws on
  // into nothing. Once lost it stays marked: even if the site recovers, what was recorded belongs to objects that are gone.
  G.gone = n => { const X = all[n]; if (X && !X.lost && X.ctx?.isContextLost?.()) X.lost = true; return !!X?.lost }
  /** One task later, so that news of a lost context has come in. */
  G.tick = () => new Promise(r => { const m = new MessageChannel(); m.port1.onmessage = () => { m.port1.close(); r() }; m.port2.postMessage(0) })

  const contexts = [W.HTMLCanvasElement, W.OffscreenCanvas].filter(Boolean), makers = {}
  for (const C of contexts) { const f = C.prototype.getContext; makers[C.name] = f
    C.prototype.getContext = function (type, o) {
      const c = f.apply(this, arguments)
      if (!own) try { if (c && !byGl.has(c)) { if (/^(experimental-)?webgl2?$/.test(type)) G.add(this, /2$/.test(type) ? 'webgl2' : 'webgl', c, watch(c)); else (G.other?.[type] || G.other?.any)?.(this, type, c) } else if (!c) G.asked[type] = (G.asked[type] || 0) + 1 } catch (e) { G.trouble.push(String(e)) }
      return c } }
  if (W.HTMLCanvasElement?.prototype.transferControlToOffscreen) { const f = HTMLCanvasElement.prototype.transferControlToOffscreen; HTMLCanvasElement.prototype.transferControlToOffscreen = function () { const o = f.call(this); this.__mpGone = true; (G.handed ??= []).push([this, o]); return o } }

  // ---------- workers
  // We ask for new workers to be paused until the recorder is in, but anyone else attached to the browser can let them go
  // first, and Playwright always does. So messages wait too: until a worker gets its first one, it has no canvas of the page's.
  if (W.Worker) {
    const made = new Map(), wait = new Map(), send = W.Worker.prototype.postMessage, key = u => { try { return new URL(String(u), dom ? document.baseURI : W.location.href).href.split('#')[0] } catch { return String(u) } }
    const open = w => { const q = wait.get(w); wait.delete(w); for (const [m, t] of q || []) send.call(w, m, t) }
    const Made = W.Worker = new Proxy(W.Worker, { construct(C, a, N) { const w = Reflect.construct(C, a, N), k = key(a[0]); (made.get(k) || made.set(k, []).get(k)).push(w); wait.set(w, []); AbortSignal.timeout(15000).addEventListener('abort', () => open(w)); return w } })
    Made.prototype.constructor = Made // The limit is for a worker we never hear of. It is no plain timer, because those can be run early (see runtime.js).
    // Copied at once, as a real send would: what the page changes afterwards must not show, and what it gives away is gone.
    Made.prototype.postMessage = function (m, o) {
      const q = wait.get(this); if (!q) return send.apply(this, arguments)
      let c; try { const t = [...((Array.isArray(o) ? o : o?.transfer) || [])]; c = structuredClone([m, t], { transfer: t }) } catch { return send.apply(this, arguments) } q.push(c)
    }
    /** How many workers of this address were made here, and the word that the recorder is in the first `n` of them. */
    G.made = u => made.get(key(u))?.length || 0; G.hooked = (u, n) => (made.get(key(u)) || []).slice(0, n).forEach(open)
  }

  // ---------- the state a frame starts from, kept as the call that last filled each slot
  const slot = { useProgram: 'program', viewport: 'viewport', scissor: 'scissor', blendFunc: 'blendFunc', blendFuncSeparate: 'blendFunc', blendEquation: 'blendEquation', blendEquationSeparate: 'blendEquation', blendColor: 'blendColor', depthFunc: 'depthFunc', depthMask: 'depthMask', depthRange: 'depthRange', colorMask: 'colorMask', cullFace: 'cullFace', frontFace: 'frontFace', clearColor: 'clearColor', clearDepth: 'clearDepth', clearStencil: 'clearStencil', lineWidth: 'lineWidth', polygonOffset: 'polygonOffset', stencilMask: 'stencilMask', stencilFunc: 'stencilFunc', stencilOp: 'stencilOp', bindRenderbuffer: 'renderbuffer', bindTransformFeedback: 'feedback' }
  const DRAW = /^(draw(Arrays|Elements|RangeElements)|multiDraw)/, SKIP = /^(get|is[A-Z]|check|validate|finish|flush|fence|client|wait|delete|create|readPixels|begin?Query|endQuery|loseContext|restoreContext|makeXR|compileShader|detach|constructor)/, TEX = /^(compressed)?tex(Image|Storage|SubImage)[23]D$/
  const bare = k => k.replace(/(ANGLE|OES|WEBGL|EXT|KHR)$/, '')

  function watch(gl) {
    const X = { slots: new Map(), active: 33984, vao: null, vaos: new Map([[null, { attr: {}, elem: null }]]), programs: new Map(), tex: new Map(), buf: new Map(), fbo: new Map(), rb: new Map(), shaders: new Map(), exts: new Set(), queue: [], bin: [], gl }
    // Reads `this`: add() copies the record, and a closure would go on reporting what was bound at the very beginning.
    X.save = function () { const d = this.vaos.get(null); return { uniforms: [], slots: new Map(this.slots), active: this.active, vao: this.vao, base: { attr: { ...d.attr }, elem: d.elem } } }
    return X
  }
  const vaoOf = (X, s) => { let v = X.vaos.get(s.vao); if (!v) X.vaos.set(s.vao, v = { attr: {}, elem: null }); return v }
  /** Applies one call to a state `s` (the live one is X itself). `live` also updates the attribute tables, which are fixed by the time we replay. */
  function step(X, s, k, a, live) {
    const key = slot[k]; if (key) { s.slots.set(key, [k, a]); return }
    switch (k) {
      case 'enable': case 'disable': s.slots.set('cap' + a[0], [k, a]); break
      case 'pixelStorei': s.slots.set('store' + a[0], [k, a]); break
      case 'activeTexture': s.active = a[0]; break
      case 'bindTexture': s.slots.set(`tex${s.active}:${a[0]}`, [k, a, s.active]); if (live && a[1]) texOf(X, a[1]).target = a[0]; break
      case 'bindSampler': s.slots.set('sampler' + a[0], [k, a]); break
      case 'bindFramebuffer': if (a[0] !== 36008) s.slots.set('fbDraw', [k, [X.type === 'webgl2' ? 36009 : 36160, a[1]]]); if (a[0] !== 36009) s.slots.set('fbRead', [k, [X.type === 'webgl2' ? 36008 : 36160, a[1]]]); break
      case 'bindBuffer': if (a[0] === 34963) { if (live) vaoOf(X, s).elem = a[1] } else s.slots.set('buf' + a[0], [k, a]); break
      case 'bindBufferBase': case 'bindBufferRange': s.slots.set(`base${a[0]}:${a[1]}`, [k, a]); s.slots.set('buf' + a[0], ['bindBuffer', [a[0], a[2]]]); break
      case 'bindVertexArray': s.vao = a[0] || null; break
      case 'enableVertexAttribArray': case 'disableVertexAttribArray': if (live) at(X, s, a[0]).on = k[0] === 'e'; break
      case 'vertexAttribPointer': case 'vertexAttribIPointer': if (live) Object.assign(at(X, s, a[0]), { k, a, buf: s.slots.get('buf34962')?.[1][1], size: a[1], type: a[2], stride: (k.includes('I') ? a[3] : a[4]) || 0, off: (k.includes('I') ? a[4] : a[5]) || 0 }); break
      case 'vertexAttribDivisor': if (live) at(X, s, a[0]).div = a[1]; break
    }
  }
  /** Values shared by many programs are written into a uniform buffer as one block. Its contents are kept per frame, so that each member's past can be read from them. */
  function blockWrite(X, src, to, from = 0, n) {
    const b = X.slots.get('buf35345')?.[1][1]; if (!b || !src || typeof src === 'number') return; const i = X.buf.get(b) || X.buf.set(b, { bytes: 0 }).get(b), step = src.BYTES_PER_ELEMENT || 1, d = new Uint8Array(src.buffer || src, (src.byteOffset || 0) + (from || 0) * step, n ? n * step : (src.byteLength || 0) - (from || 0) * step); if (to + d.length > 4096) return
    i.now ??= new Uint8Array(4096); i.now.set(d, to); i.end = Math.max(i.end || 0, to + d.length); const w = ((i.past ??= {})[G.phase] ??= []), last = w.at(-1), e = [+now().toFixed(1), i.now.slice(0, i.end), G.frame]; if (last?.[2] === G.frame) w[w.length - 1] = e; else if (w.length < 90) w.push(e)
  }
  const at = (X, s, i) => { const v = vaoOf(X, s); return (v.attr[i] = { ...v.attr[i] }) }
  function restore(X, s) {
    const gl = X.gl, r = X.raw, v2 = X.type === 'webgl2', bindVao = X.bindVao
    bindVao?.(null)
    for (const [i, p] of Object.entries(s.base.attr)) { if (p.buf) { r.bindBuffer.call(gl, 34962, p.buf); r[p.k].apply(gl, p.a) } r[p.on ? 'enableVertexAttribArray' : 'disableVertexAttribArray'].call(gl, +i); if (p.div !== undefined) (X.divisor || r.vertexAttribDivisor)?.call(X.divisorOn || gl, +i, p.div) }
    r.bindBuffer.call(gl, 34963, s.base.elem)
    for (const [key, [k, a, unit]] of s.slots) { if (unit) r.activeTexture.call(gl, unit); if (k === 'bindFramebuffer' && !v2 && key === 'fbRead') continue; r[k].apply(gl, a) }
    if (!s.slots.has('fbDraw')) r.bindFramebuffer.call(gl, 36160, null)
    r.activeTexture.call(gl, s.active); if (s.vao) bindVao?.(s.vao)
  }

  // ---------- what each object is
  const texOf = (X, t) => { let i = X.tex.get(t); if (!i) X.tex.set(t, i = { id: id(t, 't'), t, uploads: 0 }); return i }
  const bound = (X, target) => X.slots.get(`tex${X.active}:${target >= 34069 && target <= 34074 ? 34067 : target}`)?.[1][1]
  const kindOf = s => s == null ? null : ArrayBuffer.isView(s) ? 'data' : (s.constructor?.name || '').replace(/^HTML|Element$/g, '').toLowerCase()
  function onTexture(X, k, a) {
    const t = bound(X, a[0]); if (!t) return; const i = texOf(X, t), src = a.find(v => v && typeof v === 'object'), sub = k.includes('Sub'), flat = !k.includes('3D')
    if (!sub && (a[1] === 0 || k.includes('Storage'))) { const s = k.includes('Storage'), n = flat ? 2 : 3
      i.format = a[2]; i.type = s ? null : a.at(-2); i.compressed = k.startsWith('compressed'); i.levels = s ? a[1] : 1; i.alloc = [k, a.map(v => v && typeof v === 'object' ? null : v)]
      if (src && !ArrayBuffer.isView(src) && a.length < 8) { i.w = src.naturalWidth || src.videoWidth || src.width; i.h = src.naturalHeight || src.videoHeight || src.height } else [i.w, i.h, i.d] = a.slice(3, 3 + n)
    }
    if (src || a.some(v => typeof v === 'object')) { i.uploads++; if (src) { i.from = kindOf(src); const u = src.currentSrc || src.src; if (u) i.url = String(u).slice(0, 300); if (/canvas/i.test(i.from)) { i.canvas = src; const C = byCanvas.get(src); if (C) (C.feeds ??= new Set()).add(X.n) } } }
  }
  const isArr = v => ArrayBuffer.isView(v) || v instanceof ArrayBuffer, copy = v => v instanceof ArrayBuffer ? v.slice(0) : ArrayBuffer.isView(v) ? (v.slice ? v.slice() : new DataView(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))) : Array.isArray(v) ? v.slice() : v
  const bits = { f: new Float64Array(1) }; bits.i = new Int32Array(bits.f.buffer)
  function onUniform(X, k, a) {
    const p = places.get(a[0]); if (!p) return; const u = p.rec
    if (!G.mute && u.in !== X.log) { u.in = X.log; X.start?.uniforms.push([p.p, a[0], u.last]) } u.last = [k, a.slice(1).map(copy)] // what it held before this frame touched it
    let v = /Matrix/.test(k) ? a[2] : a[1]; v = v?.length !== undefined ? Array.from(v.length > 64 ? Array.prototype.slice.call(v, 0, 64) : v) : a.slice(1).map(Number)
    let h = 7; for (let i = 0; i < v.length; i++) { bits.f[0] = v[i] + 0; h = Math.imul(Math.imul(h ^ bits.i[0], 16777619) ^ bits.i[1], 16777619) }
    if (u.frame !== G.frame) { const w = (u.by[G.phase] ??= { frames: 0, changed: 0, s: [] }); if (u.frame !== undefined && u.hash !== u.before) (u.by[u.phase] ?? w).changed++; w.frames++; u.before = u.hash; u.hash = 0; u.told = new Set(); u.frame = G.frame; u.phase = G.phase; u.list = []; if (w.s.length < 400 && v.length <= 16) w.s.push([+now().toFixed(1), ...v]) }
    // Which values this frame, however often: a page that draws twice in one frame, as happens on a busy machine, has changed nothing.
    if (!u.told.has(h)) { u.told.add(h); u.hash += h }
    u.v = v; u.sets++; if (u.list.length < 40 && !u.list.some(q => q.join() === v.join())) u.list.push(v)
  }
  const progOf = (X, p) => { let i = X.programs.get(p); if (!i) X.programs.set(p, i = { id: id(p, 'p'), p, sh: [], uni: new Map() }); return i }

  function note(X, k, f, o, a, r) {
    switch (k) {
      case 'createShader': if (r) X.shaders.set(r, { type: a[0], src: '' }); return
      case 'shaderSource': { const s = X.shaders.get(a[0]); if (s) s.src = String(a[1]); return }
      case 'attachShader': progOf(X, a[0]).sh.push(X.shaders.get(a[1])); return
      case 'linkProgram': progOf(X, a[0]).info = null; return
      case 'getUniformLocation': { if (!r) return; const P = progOf(X, a[0]), name = String(a[1]).replace(/\[0\]$/, ''); let rec = P.uni.get(name); if (!rec) P.uni.set(name, rec = { name, by: {}, sets: 0, hash: 0 }); places.set(r, { p: a[0], name, rec }); return }
      case 'getExtension': if (r) dress(X, String(a[0]), r); return
      case 'framebufferTexture2D': case 'framebufferTextureLayer': { const fb = X.slots.get(a[0] === 36008 ? 'fbRead' : 'fbDraw')?.[1][1], i = X.fbo.get(fb) || {}, t = k.endsWith('2D') ? a[3] : a[2]; i[a[1]] = t && { tex: t }; if (t) texOf(X, t).target2 = true; X.fbo.set(fb, i); break }
      case 'framebufferRenderbuffer': { const fb = X.slots.get(a[0] === 36008 ? 'fbRead' : 'fbDraw')?.[1][1], i = X.fbo.get(fb) || {}; i[a[1]] = a[3] && { rb: a[3] }; X.fbo.set(fb, i); break }
      case 'renderbufferStorage': X.rb.set(X.slots.get('renderbuffer')?.[1][1], { w: a[2], h: a[3], samples: 0 }); break
      case 'renderbufferStorageMultisample': X.rb.set(X.slots.get('renderbuffer')?.[1][1], { w: a[3], h: a[4], samples: a[1] }); break
      case 'bufferSubData': if (a[0] === 35345) blockWrite(X, a[2], a[1], a[3], a[4]); break
      case 'bufferData': { if (a[0] === 35345) blockWrite(X, a[1], 0, a[3], a[4]); const b = a[0] === 34963 ? vaoOf(X, X).elem : X.slots.get('buf' + a[0])?.[1][1], n = typeof a[1] === 'number' ? a[1] : a[1]?.byteLength || 0; if (b) X.buf.set(b, { bytes: n, usage: a[2], data: X.type === 'webgl' && isArr(a[1]) && n < 6e6 ? copy(a[1]) : null }); break }
    }
    if (SKIP.test(k)) return
    if (TEX.test(k)) onTexture(X, k, a)
    const d = DRAW.test(k) || k === 'blitFramebuffer', screen = (d || k === 'clear') && !X.slots.get('fbDraw')?.[1][1]
    if (/^(bindAttribLocation|attachShader|transformFeedbackVaryings|uniformBlockBinding|texParameter|hint)/.test(k)) return
    G.keep(X, [k, f, o, a.some(v => typeof v === 'object' && v && (isArr(v) || Array.isArray(v))) ? a.map(copy) : a], d && screen)
    if (/^uniform(Matrix)?\d/.test(k)) onUniform(X, k, a)
    step(X, X, k, a, true)
  }
  function wrap(host, k, f, gl) {
    const name = bare(k)
    return function (...a) {
      const X = own ? null : byGl.get(gl || this); if (!X && !own && DRAW.test(name)) G.missed = (G.missed || 0) + 1 // a context made before we were here
      // While a frame is held, what the site asks for (textures still loading, old ones thrown away) waits for its turn.
      if (X?.held && !/^(get|is[A-Z]|check|create|client|validate|compile|link|attach|shaderSource|bindAttrib)/.test(name)) { X.queue.push([name, f, this, a.map(copy)]); return }
      if (X && name.startsWith('delete')) { const i = X.tex.get(a[0]); if (i) i.gone = true; if (a[0]) X.bin.push([X.frames, f, this, a]); return } // may still be needed to draw the last frame again
      const r = f.apply(this, a); if (X) { try { note(X, name, f, this, a, r) } catch (e) { if (G.trouble.length < 20) G.trouble.push(`${name}: ${e}`) } } return r }
  }
  G.release = X => { if (!X.held) return; X.held = false; for (const [name, f, o, a] of X.queue?.splice(0) || []) { if (name.startsWith('delete')) { const i = X.tex.get(a[0]); if (i) i.gone = true; X.bin.push([X.frames, f, o, a]); continue } const r = f.apply(o, a); try { note(X, name, f, o, a, r) } catch {} } }
  function dress(X, name, ext) {
    if (X.exts.has(ext)) return; X.exts.add(ext)
    const seen = new Set(); for (let P = ext; P && P !== Object.prototype; P = Object.getPrototypeOf(P)) for (const k of Object.getOwnPropertyNames(P)) {
      const f = Object.getOwnPropertyDescriptor(P, k)?.value; if (typeof f !== 'function' || k === 'constructor' || seen.has(k)) continue; seen.add(k)
      if (bare(k) === 'bindVertexArray') X.bindVao = v => f.call(ext, v); if (bare(k) === 'vertexAttribDivisor') { X.divisor = f; X.divisorOn = ext }
      try { Object.defineProperty(ext, k, { value: wrap(ext, k, f, X.gl), configurable: true }) } catch {}
    }
  }
  const raws = {}
  for (const C of [W.WebGLRenderingContext, W.WebGL2RenderingContext].filter(Boolean)) { const P = C.prototype, O = raws[C.name] = {}
    for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (typeof d.value !== 'function' || k === 'constructor') continue; O[k] = d.value
      if (!SKIP.test(k) || /^(getUniformLocation|getExtension|createShader|delete)/.test(k)) P[k] = wrap(P, k, d.value) } }
  const ready = X => { X.raw ??= raws[X.type === 'webgl2' ? 'WebGL2RenderingContext' : 'WebGLRenderingContext']; if (X.type === 'webgl2') X.bindVao = v => X.raw.bindVertexArray.call(X.gl, v); return X }
  G.gl = { ready, step, restore, texOf, progOf, DRAW, places, raws }

  // ---------- pictures
  const blank = (w, h) => { const c = dom ? document.createElement('canvas') : new OffscreenCanvas(w, h); c.width = w; c.height = h; return c }
  const two = (c, o) => makers[c.constructor.name].call(c, '2d', o)
  G.blank = blank; G.two = two
  /** The canvas as it is at this moment, no wider than `max`. Has to be called in the same turn as the drawing. */
  G.shrink = (c, max = G.max || 1440) => { const k = Math.min(1, max / c.width, 1400 / c.height), o = blank(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k))); two(o).drawImage(c, 0, 0, o.width, o.height); return o }
  G.png = async c => { const b = c.convertToBlob ? await c.convertToBlob({ type: 'image/png' }) : await new Promise(r => c.toBlob(r, 'image/png')), u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s) }

  /** Lets the site's own loop run for `ms` of its time without drawing or recording calls. Values given to uniforms are still noted. */
  G.run = (ms, cap = 4000) => { G.mute = true; for (const X of all) G.release(X); W.__mp?.thaw(); try { let far = 0; const t0 = Date.now(); while (far < ms && Date.now() - t0 < cap) { const f = W.__mp?.skip(ms - far, 400) || 0; if (!f) break; far += f } return Math.round(far) } finally { G.mute = false; W.__mp?.freeze() } }
  /** Lets the site draw one more frame, keeps it, and stops the clock. Resolves to the picture the site made, or null if it drew nothing.
   *  The watchdog ends with its own call: its timer can sleep through a freeze and would otherwise wake in, and stop, a later one. */
  G.next = (n, limit = 8000) => { const X = all[n]; G.release(X); G.hold(false); return new Promise(done => { let shot = null, over = false; const end = ok => { if (over) return; over = true; W.__mp?.freeze(); X.want = null; done(ok ? shot : null) }; X.want = c => { shot = c }; X.waiting.push(() => end(true)); const t0 = Date.now(), later = new MessageChannel(); later.port1.onmessage = () => { if (over || X.held) return; if (Date.now() - t0 > limit) end(false); else setTimeout(() => later.port2.postMessage(0), 40) }; later.port2.postMessage(0) }) }
  G.hold = on => { if (on) W.__mp?.freeze(); else W.__mp?.thaw() }
}
