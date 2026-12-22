// The rest of what a canvas can be: 2D drawing (recorded and redrawn like WebGL), pictures handed over from a worker,
// and WebGPU (shaders and passes are read, nothing is redrawn). Runs in the page after gl-hook.js.
export const GL_OTHER = `(${other})()`

function other() {
  const W = globalThis, G = W.__mpGl; if (!G || G.other) return
  const by = new WeakMap(), STATE = ['fillStyle', 'strokeStyle', 'lineWidth', 'globalAlpha', 'globalCompositeOperation', 'shadowBlur', 'shadowColor', 'shadowOffsetX', 'shadowOffsetY', 'filter', 'font', 'lineCap', 'lineJoin', 'textAlign', 'textBaseline', 'imageSmoothingEnabled', 'letterSpacing']
  const DRAWS = /^(fill|stroke|fillRect|strokeRect|fillText|strokeText|drawImage|putImageData)$/, LOOK = /^(get|is|measure|create|to)/
  G.other = {
    '2d'(canvas, type, ctx) {
      const X = G.add(canvas, '2d', ctx, { ops: 0, pics: new Map() }); by.set(ctx, X)
      X.save = () => ({ set: G.quietly(() => STATE.filter(k => k in ctx).map(k => [k, ctx[k]])), at: ctx.getTransform?.() })
    },
    bitmaprenderer(canvas, type, ctx) { const X = G.add(canvas, 'bitmaprenderer', ctx, { note: 'shows pictures that are drawn on another canvas and handed over' }); by.set(ctx, X); X.save = () => null },
    any(canvas, type, ctx) { const X = G.add(canvas, type, ctx, {}); by.set(ctx, X); X.save = () => null },
  }
  const pic = (X, s) => { if (!s || typeof s !== 'object') return; const kind = s.constructor?.name.replace(/^HTML|Element$/g, '').toLowerCase(), w = s.naturalWidth || s.videoWidth || s.width, h = s.naturalHeight || s.videoHeight || s.height, key = (s.currentSrc || s.src || kind + G.id(s, 'i')).slice(0, 300); const e = X.pics.get(key) || { kind, w, h, url: s.currentSrc || s.src || undefined, n: 0 }; e.n++; X.pics.set(key, e); if (/canvas/.test(kind)) { const C = G.byCanvas.get(s); if (C) (C.feeds ??= new Set()).add(X.n) } }
  for (const C of [W.CanvasRenderingContext2D, W.OffscreenCanvasRenderingContext2D].filter(Boolean)) { const P = C.prototype
    for (const k of Object.getOwnPropertyNames(P)) { const d = Object.getOwnPropertyDescriptor(P, k); if (k === 'constructor' || !d.configurable) continue
      if (typeof d.value === 'function' && !LOOK.test(k)) { const f = d.value; P[k] = function (...a) { const X = G.busy() ? null : by.get(this); if (X?.held) return; const r = f.apply(this, a); if (X) { X.ops++; if (k === 'drawImage') pic(X, a[0]); G.keep(X, [k, f, this, a], DRAWS.test(k)) } return r } }
      else if (d.set && d.get && k !== 'canvas') { const f = d.set; Object.defineProperty(P, k, { ...d, set(v) { const X = G.busy() ? null : by.get(this); if (X?.held) return; f.call(this, v); if (X) G.keep(X, ['=' + k, f, this, [v]], false) } }) } } }
  // Setting a canvas's width is a common way to wipe it.
  for (const C of [W.HTMLCanvasElement, W.OffscreenCanvas].filter(Boolean)) for (const k of ['width', 'height']) { const d = Object.getOwnPropertyDescriptor(C.prototype, k); if (!d?.set) continue; Object.defineProperty(C.prototype, k, { ...d, set(v) { d.set.call(this, v); const X = !G.busy() && G.byCanvas.get(this); if (X && X.type === '2d') G.keep(X, ['reset', function () { this.reset?.() }, X.ctx, []], false) } }) }
  if (W.ImageBitmapRenderingContext) { const P = ImageBitmapRenderingContext.prototype, f = P.transferFromImageBitmap; P.transferFromImageBitmap = function (b) { const X = by.get(this); f.call(this, b); if (X) G.keep(X, ['transfer', f, this, []], true) } }

  // ---------- WebGPU: enough to read the shaders and the order of passes
  if (!W.GPUDevice) return
  const gpu = G.gpu = { modules: [], pipelines: new WeakMap(), frame: [], last: null, uploads: new Map(), asked: 0, given: 0 }, wrap = (C, k, fn) => { const P = C?.prototype, f = P?.[k]; if (f) P[k] = function (...a) { const r = f.apply(this, a); try { fn.call(this, a, r) } catch {} return r } }
  wrap(W.GPU, 'requestAdapter', (a, r) => { gpu.asked++; r.then(x => { if (x) gpu.given++ }) }); wrap(W.GPUAdapter, 'requestDevice', (a, r) => { r.then(d => d.lost).then(i => { if (i.reason !== 'destroyed') gpu.lost = true }).catch(() => {}) })
  const mods = new WeakMap(), code = m => mods.get(m)
  wrap(W.GPUDevice, 'createShaderModule', ([d], r) => { const m = { id: 'w' + (gpu.modules.length + 1), label: d.label || '', code: String(d.code || '') }; gpu.modules.push(m); mods.set(r, m) })
  const pipe = ([d], r) => { const p = { label: d.label || '', vertex: code(d.vertex?.module)?.id, vs: d.vertex?.entryPoint, fragment: code(d.fragment?.module)?.id, fs: d.fragment?.entryPoint, compute: code(d.compute?.module)?.id, cs: d.compute?.entryPoint, shape: d.primitive?.topology || 'triangle-list', blend: !!d.fragment?.targets?.some(t => t?.blend) }; if (r?.then) r.then(q => gpu.pipelines.set(q, p)); else gpu.pipelines.set(r, p) }
  for (const k of ['createRenderPipeline', 'createRenderPipelineAsync', 'createComputePipeline', 'createComputePipelineAsync']) wrap(W.GPUDevice, k, pipe)
  const passOf = new WeakMap(), textures = new WeakMap(), views = new WeakMap()
  wrap(W.GPUCanvasContext, 'getCurrentTexture', function (a, r) { textures.set(r, { screen: true, w: r.width, h: r.height }) }); wrap(W.GPUDevice, 'createTexture', ([d], r) => textures.set(r, { w: r.width, h: r.height, format: r.format })); wrap(W.GPUTexture, 'createView', function (a, r) { views.set(r, textures.get(this)) })
  wrap(W.GPUCommandEncoder, 'beginRenderPass', ([d], r) => { const p = { kind: 'draw', to: views.get(d.colorAttachments?.[0]?.view) || {}, draws: [] }; gpu.frame.push(p); passOf.set(r, p) }); wrap(W.GPUCommandEncoder, 'beginComputePass', (a, r) => { const p = { kind: 'compute', draws: [] }; gpu.frame.push(p); passOf.set(r, p) })
  for (const C of [W.GPURenderPassEncoder, W.GPUComputePassEncoder]) { wrap(C, 'setPipeline', function ([p]) { const q = passOf.get(this); if (q) q.now = gpu.pipelines.get(p) }); for (const k of ['draw', 'drawIndexed', 'dispatchWorkgroups']) wrap(C, k, function (a) { const q = passOf.get(this); if (q) q.draws.push({ k, a: a.slice(0, 3), pipeline: q.now }) }) }
  wrap(W.GPUQueue, 'writeBuffer', ([b, off, data]) => { const n = data.byteLength; if (n <= 4096) gpu.uploads.set(b.label || G.id(b, 'u'), { bytes: n, n: (gpu.uploads.get(b.label || G.id(b, 'u'))?.n || 0) + 1 }) })
  wrap(W.GPUQueue, 'submit', () => { if (gpu.frame.some(p => p.to?.screen)) { gpu.last = gpu.frame; gpu.frames = (gpu.frames || 0) + 1 } gpu.frame = [] })
}
