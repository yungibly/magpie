import { existsSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { study, closeUp } from '../core/gl.js'
import { bare, shapeOf, sizeText } from '../core/gl-read.js'
import { sig, join } from '../core/gl-ablate.js'
import { pairSheet } from '../core/pairs.js'
import { sheet } from '../core/image.js'
import { cropOf, cropText } from '../core/crop.js'
import { resolve, sel } from '../core/handles.js'
import { atRest } from '../core/scroll.js'
import { UserError, clip, slug, table } from '../core/util.js'

export default {
  name: 'canvas', group: 'study', summary: 'Read what a canvas is made of (WebGL, 2D) and undo it one control at a time',
  usage: `magpie canvas <url | handle | session> [--on <selector or c2>] [--as name] [--max 10] [--quick] [--film time,pointer,scroll] [--limit 105]

Opens the page afresh with a recorder in place, keeps one frame, and draws that same frame again with one thing changed.
  <handle>   the canvas in or behind that section of the open session
  --on       which canvas, when there are several: c2 from the list this prints, or a CSS selector at or around it
  --quick    read only: what it draws, its shaders and its controls, without undoing anything or filming
  --film     which strips to take. The default is all that apply; --film none takes none
  --max      how many controls to photograph as pairs
  --limit    seconds before it stops trying more things. A heavy scene can need 240; it always says what it left out

reach    how far the picture moves when only this control is made neutral. It is not a measure of quality.
Shader source stays in the private reference. It is its author's code: learn the technique, write your own.`,
  flags: { bool: ['quick'] },
  async run(ctx) {
    const { flags, store } = ctx, t0 = Date.now(), max = +(flags.max || 10); if (!(max >= 1 && max <= 40)) throw new UserError('--max takes 1 to 40.'); const limit = +(flags.limit || 105); if (!(limit >= 20 && limit <= 900)) throw new UserError('--limit takes 20 to 900 seconds.')
    const films = flags.film === 'none' ? [] : flags.film ? flags.film.split(',').map(s => s.trim()) : ['time', 'pointer', 'scroll']; if (films.some(f => !/^(time|pointer|scroll)$/.test(f))) throw new UserError('--film takes any of time, pointer, scroll, or none.')
    const { url, name, at, view } = await target(ctx), tick = w => process.env.MAGPIE_TIME && ctx.note(`${((Date.now() - t0) / 1000).toFixed(1)}s ${w}`)
    const s = await study(await ctx.browser(), url, { ...view, on: flags.on, at, max, quick: flags.quick, films, limit: limit * 1000, tick })
    if (!s.shown.length) return none(ctx, s, url)
    const had = (s.lost || s.busy) && ctx.store.read('refs', name, 'ref.json')?.canvas; if (had?.decisions?.length) { const why = reason(s); return ctx.print(`${why}\nThe earlier reading saved as ${name} is kept.`, { why, name, lost: s.lost, busy: s.busy, kept: true }) }
    return report(ctx, s, name, { quick: flags.quick, limit, seconds: (Date.now() - t0) / 1000 })
  },
}

/** What to open, and where on it to look. A handle belongs to the page that is already open, so its place is read there. */
async function target(ctx) {
  const { args: [t], flags, store } = ctx, named = n => slug(flags.as || n)
  if (t && /^[se]\d+$/.test(t)) {
    const s = store.session(flags.session), page = await (await ctx.browser()).page(s), also = s.sections?.find(q => q.handle === t)?.also || []
    const at = await atRest(page, async () => { await resolve(page, t); return page.evaluate(([list]) => {
      const els = list.map(q => document.querySelector(q)).filter(Boolean)
      const pathOf = e => { const out = []; for (let n = e; n && n.nodeType === 1; n = n.parentNode) { const same = n.parentNode ? [...n.parentNode.children].filter(q => q.localName === n.localName) : [n]; out.unshift(n.localName + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : '')) } return out.join('>') }
      const r = els.map(e => e.getBoundingClientRect()), top = Math.min(...r.map(q => q.top)); return { y: top + scrollY, h: Math.max(...r.map(q => q.bottom)) - top, paths: els.map(pathOf) }
    }, [[sel(t), ...also]]) }).finally(async () => (await ctx.browser()).free(s.name)) // the artwork is read on a page of its own, which can take minutes
    const sec = s.sections?.find(q => q.handle === t); if (sec?.y !== undefined && s.axis !== 'x') Object.assign(at, { y: sec.y, h: sec.height })
    return { url: s.url, name: named(`${s.name}-${t}`), at: { ...at, name: `${s.name} ${t}` }, view: s.viewport }
  }
  if (!t || store.list('sessions').includes(t)) { const s = store.session(t || flags.session); return { url: s.url, name: named(`${s.name}-canvas`), view: s.viewport } }
  const u = /^(https?|file|data|about):/i.test(t) ? t : /^(localhost|127\.|\[::1\])/.test(t) ? 'http://' + t : existsSync(t) && statSync(t).isFile() ? 'file://' + path.resolve(t) : 'https://' + t
  let url; try { url = new URL(u) } catch { throw new UserError(`"${t}" is not an address I can open. Try: magpie canvas https://example.com`) }
  return { url: url.href, name: named((url.protocol === 'file:' ? path.basename(url.pathname).replace(/\.\w+$/, '') : url.hostname.replace(/^www\./, '').replace(/\.\w+$/, '') + url.pathname.replace(/\/$/, '')) + '-canvas'), view: {} }
}

function none(ctx, s, url) {
  const why = [], gpu = s.asked?.webgpu; if (gpu?.asked && !gpu.given) why.push('It asked for WebGPU, which this browser does not have, and drew nothing instead.')
  for (const [k, n] of Object.entries(s.asked?.failed || {})) why.push(`${n} request${n > 1 ? 's' : ''} for a ${k} context failed.`)
  const away = s.hidden.filter(c => c.frames); if (away.length) why.push(`${away.length} canvas${away.length > 1 ? 'es are' : ' is'} drawn out of sight (helpers for text or textures).`)
  if (s.files.get('video')?.size) why.push(`It does load ${s.files.get('video').size} video file${s.files.get('video').size > 1 ? 's' : ''}; what moves may simply be film.`)
  if (s.searched?.to) why.push(`I looked as far as ${s.searched.to}px down and then ran out of time.`)
  ctx.print([`${url}: no visible canvas. ${why.join(' ')}`.trim(), 'What you see is HTML, CSS, SVG or film. Try: magpie why <handle>, or magpie motion <handle>.', ...s.notes].join('\n'), { url, canvases: [], why })
}

// ---------- the report
const pct = x => x > 0 && x < 0.0005 ? '<0.1%' : `${x >= 0.0995 ? Math.round(x * 100) : +(x * 100).toFixed(1)}%`, reach = m => (m.distance * 100).toFixed(1), many = (n, w) => `${n.toLocaleString('en')} ${w}${n === 1 ? '' : 's'}`
const shareOf = m => m.share?.changed ?? 0

function nature(s) {
  const { U } = s, mats = U.passes.flatMap(p => [...p.materials.values()].filter(m => m.program && !p.full)), models = mats.filter(m => m.draws.some(d => shapeOf(d).kind === 'model')), tris = models.flatMap(m => m.draws).reduce((n, d) => n + (shapeOf(d).tris || 0) * (d.instances || 1), 0), sum = l => l.reduce((n, m) => n + shareOf(m), 0), total = sum(mats) || 1, unsure = models.filter(m => !m.share).length > models.length / 2, files = s.files, nf = k => files.get(k)?.size || 0
  const kinds = [...U.textures.values()].reduce((m, t) => ({ ...m, [t.kind]: (m[t.kind] || 0) + 1 }), {}), flat = s.r && [...s.r.shown, ...s.r.more].find(t => t.key === 'textures' || (t.kind === 'texture' && kinds.picture + (kinds.video || 0) === 1 && /^(picture|video)/.test(t.title))), left = flat ? pct(flat.m?.changed ?? flat.part) : null, out = []
  const made = [...new Set(mats.filter(m => !models.includes(m)).sort((a, b) => shareOf(b) - shareOf(a)).slice(0, 3).map(m => `${m.shape.text}${m.draws.length > 1 ? ` x${m.draws.length}` : ''}`))]
  if (unsure && models.length) out.push(`${many(models.reduce((n, m) => n + m.draws.length, 0), 'loaded model')} (${tris.toLocaleString('en')} triangles) among ${many(U.draws.length, 'draw')}. Too slow here to weigh every pass, so how much of the picture they make is not settled.`)
  else if (models.length && sum(models) / total > 0.35) {
    out.push(`A scene of loaded models: ${many(models.reduce((n, m) => n + m.draws.length, 0), 'object')}, ${tris.toLocaleString('en')} triangles${nf('model') ? ` from ${many(nf('model'), 'model file')}` : ''}. Their shape was made in a 3D program; there is no formula for it to learn.`)
    if (flat && (flat.m?.changed ?? flat.part) > 0.15) out.push(`Their surfaces ${kinds.video ? 'are pictures and film' : 'are pictures'} too (flattening ${kinds.picture > 1 ? `all ${kinds.picture}` : 'it'} changes ${left} of the frame), so light and texture were baked beforehand. What can be learnt is how the finished picture is treated: see the passes over the whole picture and the controls.`)
    else if (flat) out.push(`Their surfaces do not lean on pictures (flattening them changes ${left}): colour and light are worked out in the shader, and that can be learnt.`)
  } else if (kinds.video && !mats.some(m => m.shape.kind !== 'quad')) out.push('It shows film on flat panels. What moves in it is video, not maths.')
  else if (kinds.picture && flat && (flat.m?.changed ?? flat.part) > 0.3 && mats.every(m => m.shape.kind === 'quad')) out.push(`It treats ${many(kinds.picture, 'picture')} on flat panels: flattening ${kinds.picture > 1 ? 'them' : 'it'} changes ${left} of the frame. The image is the author's material; the treatment is the part to learn.`)
  else out.push(`Formula: ${made.length ? made.join(', ') : 'full-screen passes'} shaped and coloured by the shader${nf('model') && models.length ? ', with a few loaded models' : ', no loaded models'}.`)
  const pal = [...U.textures.values()].filter(t => t.kind === 'palette'); if (pal.length) out.push(`Colour comes from ${pal.length > 1 ? `${pal.length} palettes` : 'a palette'} kept as a picture (${pal.slice(0, 2).map(t => `${t.w}x${t.h}`).join(', ')}).`)
  if (kinds.volume) out.push(`${many(kinds.volume, '3D texture')}: precomputed volume, not maths.`); return out
}

/** main's calls in the order they are made, each with what it was recognised as and the uniforms it takes. */
function tree(rows) {
  const by = new Map(rows.map(r => [r.fn, r])), main = by.get('main'); if (!main) return 'could not be parsed; read the file'
  const say = (r, n, d) => { const inner = d < 2 ? r.calls.filter(q => q !== r.fn).map(q => say(by.get(q) || { fn: q, calls: [], does: [], uniforms: [], count: {} }, r.count?.[q], d + 1)) : []; return `${r.fn}${n > 1 ? ` x${n}` : ''}${r.does.length ? ` [${r.does.join(', ')}]` : ''}${inner.length ? ` (${inner.slice(0, 7).join(', ')}${inner.length > 7 ? `, +${inner.length - 7}` : ''})` : ''}` }
  const t = say(main, 1, 0); return main.calls.length || main.does.length ? t : 'main, with no helpers'
}

function inputs(U) {
  const by = new Map(); for (const p of U.programs.values()) for (const u of p.uniforms) if (u.input) { const k = u.input.kind === 'matrix' ? (u.input.moves.length ? `placement:${u.input.moves}` : 'placement') : u.input.kind; (by.get(k) || by.set(k, new Map()).get(k)).set(u.name, u) }
  const out = [], rate = [...U.programs.values()].flatMap(p => p.uniforms).filter(u => !u.input && u.roles?.some(r => r.role === 'rate') && u.value?.length === 1 && u.value[0]), names = m => { const l = [...m.keys()]; return l.slice(0, 5).join(', ') + (l.length > 5 ? `, +${l.length - 5}` : '') }
  for (const [k, m] of by) {
    if (k === 'time') for (const u of [...m.values()].slice(0, 3)) { const p = u.input.perSecond, unit = Math.abs(p - 1) < 0.1 ? 'seconds' : Math.abs(p - 1000) < 60 ? 'milliseconds' : null; const r = rate.filter(q => q.roles.some(z => z.role === 'rate' && z.with?.includes(u.name))); out.push(['time', `${u.name}, ${unit ? `in ${unit}` : `${sig(p)} a second`}${[...new Map(r.map(q => [q.name, q])).values()].map(q => `, times ${q.name} ${sig(q.value[0])} = ${sig(q.value[0] * p)} a second`).join('')}`]) }
    else if (k.startsWith('placement')) { const by2 = k.split(':')[1]; if (by2) out.push(['camera', `${names(m)} move${m.size > 1 ? '' : 's'} with ${by2.replace('rest', 'time').replace(',', ' and ')}`]) } else out.push([{ animated: 'moved by script', size: 'size' }[k] || k, names(m)])
  }
  return out
}

const TYPES = { webgl: 'WebGL 1', webgl2: 'WebGL 2', '2d': '2D canvas', webgpu: 'WebGPU', bitmaprenderer: 'bitmap', worker: 'a worker' }
async function report(ctx, s, name, { quick, limit, seconds }) {
  const { store } = ctx, { c, U, D2, r } = s, dir = store.dir('refs', name, 'canvas'), file = f => path.join(dir, f), out = [], host = new URL(s.url).hostname || path.basename(new URL(s.url).pathname); rmSync(dir, { recursive: true, force: true }); store.dir('refs', name, 'canvas')
  const save = {}, put = (f, b) => { writeFileSync(file(f), b); return `canvas/${f}` }, old = store.read('refs', name, 'ref.json')
  const where = `${c.tag} ${c.cw}x${c.ch}${c.w !== c.cw ? ` (drawn at ${c.w}x${c.h})` : ''} at y ${c.y}${c.fixed ? ', fixed' : ''}`
  out.push(`${host} ${c.id}: ${where}. ${[TYPES[c.type] || c.type, s.engine].filter(Boolean).join(', ')}.${c.worker ? ' Drawn in a worker.' : ''}${c.frame ? ` Inside a frame from ${new URL(c.frame).hostname}.` : ''}${c.shadow === 'closed' ? ' It sits in a closed shadow root, so no selector reaches it; it was caught when it asked for its context.' : ''}${s.late ? ' It appeared only after some seconds in view.' : ''}${s.via ? ` The visible canvas only shows it (${TYPES[s.via.type] || s.via.type}).` : ''}`)
  if (s.shown.length > 1) { const like = new Map(); for (const q of s.shown) { const k = `${q.tag} ${q.cw}x${q.ch}`; like.set(k, [...(like.get(k) || []), q]) } out.push('', table([['', 'canvas', 'size', 'y', 'draws with', ''], ...[...like.values()].slice(0, 14).map(l => [l.length > 3 ? `${l[0].id}…${l.at(-1).id}` : l.map(q => q.id).join(' '), clip(l[0].tag, 44) + (l.length > 1 ? ` x${l.length}` : ''), `${l[0].cw}x${l[0].ch}`, l.map(q => q.y).slice(0, 2).join(', ') + (l.length > 2 ? '…' : ''), TYPES[l[0].type] || l[0].type, l.some(q => q === c || q.id === c.id) ? 'this one' : l[0].frames ? '' : 'not drawing'])]) + (like.size > 14 ? `\n  +${like.size - 14} more kinds` : '')) }
  if (s.unread || s.never || s.busy || s.lost) return unread(ctx, s, { out, name, put, dir, old, host })

  const frame = r?.base.png || s.held?.png, crop = frame && !(r && bare(r.base)) ? await cropOf(frame, c.see).catch(() => null) : null, edge = cropText(crop)
  if (U) {
    out.push('', ...nature(s), ...(edge ? [edge] : [])); const shaders = []
    // Programs by how much of the picture they make; the rest are counted, not listed.
    const lines = [], ranked = [...new Map(U.passes.flatMap(p => [...p.materials.values()].filter(m => m.program).map(m => [m.program, { m, p }]))).values()].map(q => ({ ...q, share: Math.max(...U.passes.flatMap(p => [...p.materials.values()].filter(m => m.program === q.m.program).map(shareOf))) })).sort((a, b) => b.p.full - a.p.full || b.share - a.share), keep = new Set([...ranked.filter(q => !q.p.full).slice(0, 4), ...ranked.filter(q => q.p.full && q.share > 0.0005).slice(0, 3)].map(q => q.m.program))
    let run = null; const flush = () => { if (run) lines.push([run.from === run.to ? run.from : `${run.from}-${run.to}`, run.target, run.what, run.share]); run = null }
    U.passes.forEach((p, i) => {
      const list = [...p.materials.values()].sort((a, b) => shareOf(b) - shareOf(a)), to = p.screen ? 'screen' : sizeText(p.target), big = list.filter(m => shareOf(m) > 0.004 || p.full).slice(0, 3), show = big.length ? big : list.slice(0, 1), rest = list.length - show.length, reads = p.from.map(t => { const k = U.passes.findIndex(q => q.target?.tex === t && !q.screen); return k >= 0 && k !== i ? `${k + 1}` : null }).filter(Boolean)
      const text = show.map(m => { const n = m.draws.length, T = m.draws.reduce((a, d) => a + (shapeOf(d).tris || 0), 0); return `${m.program || ''} ${n > 1 ? `${n} ${m.shape.kind === 'model' ? `models, ${T.toLocaleString('en')} triangles` : `draws of ${m.shape.text}`}` : m.shape.text}${m.blend ? `, ${m.blend}` : ''}`.trim() }).join('; ') + (rest ? `; +${rest}${list.slice(show.length).every(m => m.share) ? ' that show little' : ' more'}` : '') + (p.copy ? ', a plain copy' : '') + (reads.length ? `, reads pass ${[...new Set(reads)].slice(0, 4).join(', ')}` : ''), share = s.weighed ? show.map(m => (p.copy ? '' : m.share ? pct(shareOf(m)) : '?')).join(' ') : ''
      const same = run && run.key === `${show[0].program}${show.length}` && list.length === 1 ? run : null; if (same) { same.to = i + 1; return } flush(); run = { key: `${show[0].program}${show.length}`, from: i + 1, to: i + 1, target: to, what: text, share }
    }); flush()
    const cutLines = lines.length > 14 ? [...lines.slice(0, 6), ['…', '', `${lines.length - 12} more passes`, ''], ...lines.slice(-6)] : lines
    out.push('', `One frame, ${many(U.draws.length, 'draw')}. Share is how much of the picture changes without it${s.weighed?.skipped ? ' (? = no time to find out)' : ''}.`, table([['', 'into', 'draws', 'share'], ...cutLines]))
    const heard = inputs(U); if (heard.length) out.push('', ...heard.map(([k, v]) => `${k.length > 15 ? k + '  ' : k.padEnd(16)}${v}`)); if (U.loops.length) out.push(`memory          ${many(U.loops.length, 'texture')} carried from one frame to the next (trails, fluid): the picture depends on what came before`)
    s.idle = (s.idle || []).filter(i => i.role !== 'rate' || !heard.some(([k, v]) => k === 'time' && v.includes(i.name)))
    if (s.idle.some(i => !/not read/.test(i.why))) { const by = new Map(); for (const i of s.idle) if (!/not read/.test(i.why)) (by.get(i.why) || by.set(i.why, new Map()).get(i.why)).set(i.name, i); out.push(...[...by].slice(0, 5).map(([w, m], n) => `${n ? '                ' : 'left alone      '}${[[w, m]].map(([w, m]) => `${[...m.values()].slice(0, 5).map(i => `${i.name}${i.value.length === 1 && i.value[0] && !/neutral/.test(w) ? ` ${sig(i.value[0])}` : ''}`).join(', ')}${m.size > 5 ? `, +${m.size - 5}` : ''}: ${w}`)}`)) }
    out.push('')
    const code = new Map(), share = p => ranked.find(q => q.m.program === p)?.share || 0, order = [...keep].sort((a, b) => share(b) - share(a))
    for (const p of order) { const P = U.programs.get(p); if (!P) continue; const text = `${P.trimmed.vertex}${P.trimmed.fragment}`; if (code.has(text)) { out.push(`${p.padEnd(5)}the same code as ${code.get(text)}, with other values`); continue } code.set(text, p)
      const src = listing(P), full = P.vs.split('\n').length + P.fs.split('\n').length; put(`${p}.glsl`, src); shaders.push({ program: p, file: `canvas/${p}.glsl`, lines: src.split('\n').length, of: full }); const lean = tree(P.outline.vertex); out.push(`${p.padEnd(5)}${file(`${p}.glsl`)}  ${src.split('\n').length} lines${full > src.split('\n').length * 1.15 ? `, cut from ${full}` : ''}`, ...(lean === 'main, with no helpers' ? [] : [`     vertex    ${clip(lean, 230)}`]), `     fragment  ${clip(tree(P.outline.fragment), 300)}`)
      if (P.unsettled.length) out.push(`     It calls ${P.unsettled[0]} with the limits out of order. GLSL leaves that open, and drawing without a graphics card settles it differently from most cards, so visitors may see something else.`)
      if (share(p) > 0.1 && P.uniforms.every(u => u.input || /^(sampler|mat)/.test(u.type) || !u.roles?.length)) out.push('     It has no controls: its numbers are written into the code, so there is nothing to turn. Read it.') }
    const others = U.programs.size - keep.size; if (others > 0) out.push(`     ${many(others, 'other program')} not saved: they draw little or are near copies.`); save.shaders = shaders
  } else {
    const o = Object.entries(D2.ops), n = o.reduce((m, [, v]) => m + v, 0); out.push('', D2.sequence ? `A picture sequence: ${D2.sequence.frames} images of ${D2.sequence.size} shown one after another. It is film stored as stills; there is no drawing code to learn, only how scroll or time picks the frame.` : D2.ops.drawImage && !D2.ops.fill && !D2.ops.stroke && !D2.ops.fillRect ? 'It only places pictures; there is no drawing code to learn.' : 'Drawn by script, stroke by stroke. There is no shader; what follows is what one frame draws.')
    if (edge) out.push(edge)
    out.push('', `one frame   ${o.slice(0, 8).map(([k, v]) => `${v} ${k}`).join(', ')}${n ? '' : 'nothing'}`, ...(D2.colours.length ? [`colours     ${D2.colours.slice(0, 6).map(([k, v]) => `${k} x${v}`).join('  ')}${D2.colourCount > 6 ? `  +${D2.colourCount - 6}` : ''}`] : []), ...(D2.widths.length ? [`lines       ${D2.widths.map(w => w[0]).join(', ')} wide`] : []), ...(D2.alphaCount > 1 ? [`opacity     ${D2.alphaCount} values, such as ${D2.alphas.map(a => a[0]).join(', ')}`] : []), ...(D2.modes.some(m => m[0] !== 'source-over') ? [`blending    ${D2.modes.map(m => m[0]).join(', ')}`] : []), ...(D2.fonts.length ? [`lettering   ${D2.fonts.map(f => f[0]).join('; ')}`] : []))
    if (!D2.wiped) out.push('It does not wipe the canvas first, so each frame adds to the last; the pairs show one frame on its own.')
  }

  if (s.locked) { out.push('', 'It shows pictures from another site, and browsers lock such a canvas against being read. So it can only be photographed, not redrawn with something left out.'); if (s.photo) save.original = put('original.png', s.photo); else out.push(NO_PHOTO) }

  // ---------- pairs
  const decisions = []
  if (r) {
    let next = (old?.canvas?.decisions || []).reduce((n, d) => Math.max(n, +d.id.slice(1) || 0), 0); const pairs = [], base = put('original.png', r.base.png); save.original = base
    if (r.all && r.shown.some(t => t.shot)) { put('neutral.png', r.all.png); pairs.push({ pics: [r.base.png, r.all.png], label: 'Everything at once', tags: ['as designed', 'every control listed below made neutral'], need: 0.25 }) }
    const keys = new Map(); for (const t of r.shown) { const like = r.shown.find(q => q !== t && keys.has(q) && Math.abs(q.m.distance - t.m.distance) < 1e-6 && q.m.changed === t.m.changed), id = (old?.canvas?.decisions || []).find(d => d.key === t.key)?.id || `g${++next}`; keys.set(t, id); const files = { without: put(`${id}-without.png`, t.shot) }; if (!like) { const k = await closeUp(r.base.png, t.shot, t.m); pairs.push({ pics: k.pics, label: `${id}  ${t.title}${t.one ? '  (sits at 1, perhaps only the default)' : ''}${k.close ? ', up close' : ''}`, tags: [/^as /.test(t.from) || t.kind === 'pass' ? t.from : `as designed: ${clip(String(t.from), 34)}`, t.kind === 'pass' || /^(its|their|left|none|plain|grey)/.test(t.to) ? t.to : `made ${t.to}`], need: k.need }) }
      decisions.push({ id, key: t.key, kind: t.kind, title: t.title, names: t.names, from: t.from, to: t.to, role: t.role, on: t.with, programs: t.programs, at1: t.one || undefined, like: t.like?.map(q => ({ title: q.title, to: q.to })), sameAs: like ? keys.get(like) : undefined, reach: { changed: +t.m.changed.toFixed(5), distance: +t.m.distance.toFixed(5), structure: +t.m.structure.toFixed(4) }, pair: { with: base, without: files.without } }) }
    const sheets = []; for (let from = 0; from < pairs.length && sheets.length < 2;) { const q = await pairSheet(pairs.slice(from), { maxHeight: 1900 }); sheets.push(put(`sheet-${sheets.length + 1}.png`, q.buf)); from += q.count } save.sheets = sheets
    const WHY = { exponent: 'bends', divisor: 'divides', gain: 'contrast of', keep: 'fades', count: 'repeats', mix: 'mixes in', amount: 'scales', frequency: 'spacing of', offset: 'added to', switch: 'switch' }, row = d => [d.id, clip(d.title, 44), `${clip(String(d.from), 26)} -> ${d.to}`, reach(d.reach), pct(d.reach.changed), d.like ? `the same as ${d.like.slice(0, 2).map(q => `${q.title} -> ${q.to}`).join(', ')}${d.like.length > 2 ? `, +${d.like.length - 2}` : ''}` : d.sameAs ? `same as ${d.sameAs}` : d.at1 ? 'at 1, perhaps only the default' : d.role && d.on ? `${WHY[d.role] || d.role} ${d.on}` : { texture: 'what is drawn on it', textures: 'together', colour: 'hue only' }[d.kind] || '']
    if (decisions.length) out.push('', `Undone one at a time on a frame that stands still${U ? '' : ''}. ${quality(s)}`, table([['id', 'control', 'was -> neutral', 'reach', 'pixels', 'what it does'], ...decisions.map(row)])); else out.push('', `Nothing in it could be made neutral with a visible result. ${quality(s)}`)
    const tail = [r.more.length && `measured but not pictured, rough reach: ${r.more.slice(0, 8).map(t => `${t.title} ${(t.quick * 100).toFixed(1)}${t.one ? ' (at 1, perhaps only the default)' : ''}`).join(', ')}${r.more.length > 8 ? `, +${r.more.length - 8}` : ''}`, r.still.length && `no visible effect in this frame: ${r.still.slice(0, 8).map(t => t.title).join(', ')}${r.still.length > 8 ? `, +${r.still.length - 8}` : ''}`, r.ruined.length && `these only hide or flip it: ${r.ruined.slice(0, 8).map(t => `${t.title} -> ${t.to}${t.blank.flip ? ` (${t.blank.flip})` : ''}`).join(', ')}${r.ruined.length > 8 ? `, +${r.ruined.length - 8}` : ''}`, r.left && `not tried, out of time: ${r.left} (--limit ${Math.min(900, limit * 2)} gives it longer)`].filter(Boolean); if (tail.length) out.push(...tail.map(t => `  ${t}`))
  }
  if (s.pictures?.length) { const small = s.pictures.sort((a, b) => /palette|table/.test(b.kind) - /palette|table/.test(a.kind)); for (const t of small.filter(t => /palette|table/.test(t.kind)).slice(0, 3)) put(`${t.id}-${t.kind}.png`, t.buf); save.textures = put('textures.png', await sheet(small.map(t => ({ buf: t.buf, label: `${t.id} ${t.kind} ${t.w}x${t.h}` })), { cols: Math.min(6, small.length), width: Math.min(1600, small.length * 270) })) }
  out.push('')
  for (const [k, f] of Object.entries(s.films)) if (f) { save[k] = put(`${k}.png`, f.sheet); const m = f.list.slice(1); out.push(k === 'time' ? `over time   ${f.still ? 'stands still' : m.map(q => `${q.t / 1000}s ${pct(q.m.changed)}`).join('  ')}${f.still ? '' : ' of pixels differ from the start'}` : k === 'pointer' ? `pointer     ${m.map(q => `${q.label} ${pct(q.m.changed)}`).join('  ')}${f.back ? `; back in the middle ${pct(f.back.changed)}${f.back.changed > 0.004 ? `, so ${f.back.changed > 0.6 * Math.max(...m.map(q => q.m.changed)) ? 'most of this' : 'that much'} is time or an after-effect, not the pointer` : ': the pointer alone'}` : ''}` : `scroll      ${m.map(q => `${q.y} ${pct(q.m.changed)}`).join('  ')}`) }
  if (s.density) out.push(`The scene is heavy for this machine, so it was read at ${c.w}x${c.h}. Fine grain and thin lines look coarser than on the site.`)
  if (!s.looped && !s.locked) out.push('It draws only when something happens, not continuously.')
  if (s.asked?.webgpu?.asked && !s.asked.webgpu.given) out.push('The page asked for WebGPU first. This browser has none, so this is its fallback and may be simpler than what visitors see.')
  if (s.trouble?.length) out.push(`${s.trouble.length} calls could not be recorded: ${clip(s.trouble[0], 90)}`); out.push(...s.notes)
  const pics = [...(save.sheets?.length ? save.sheets : [save.original]), save.time, save.pointer, save.scroll, save.textures].filter(Boolean).map(f => path.join(store.home, 'refs', name, f)); out.push('', ...pics, `${Math.round(seconds)}s. Saved to ${name}.${U ? ' Shader source is its author\'s: read it, then write your own.' : ''}`, quick ? `next: magpie canvas ${ctx.args[0] ?? ''} without --quick, to undo the controls one at a time` : U ? `next: read the saved shader beside the pairs, then write your own version as a move: magpie move new <file>` : 'next: magpie move new <file>')

  const strip = u => ({ name: u.name, type: u.type, value: u.value && u.value.length <= 16 ? u.value : undefined, input: u.input || undefined, roles: [...new Set((u.roles || []).map(q => q.role))] })
  const data = { at: new Date().toISOString(), url: s.url, canvases: found(s), read: c.id, type: c.type, library: s.engine || null, nature: U ? nature(s) : null, crop: crop && { seen: c.see, ...crop },
    ...(U && { passes: U.passes.map(p => ({ into: p.screen ? 'screen' : sizeText(p.target), whole: p.full, draws: [...p.materials.values()].map(m => ({ program: m.program, count: m.draws.length, shape: m.shape.text, blend: m.blend, share: m.share ? +shareOf(m).toFixed(4) : null })) })), programs: [...U.programs.values()].map(p => ({ id: p.id, uniforms: p.uniforms.map(strip) })), textures: [...U.textures.values()].map(({ id, w, h, kind, from, url }) => ({ id, w, h, kind, from, url })) }), ...(D2 && { drawing: D2 }), decisions, ...(r && { notPictured: r.more.map(t => ({ title: t.title, to: t.to, distance: +t.quick.toFixed(5), changed: +t.part.toFixed(4) })), noEffect: r.still.map(t => t.title), onlyHides: r.ruined.map(t => ({ title: t.title, to: t.to, how: t.blank.how, flip: t.blank.flip })), notTried: r.left }), leftAlone: (s.idle || []).map(i => ({ name: i.name, why: i.why })), notes: s.notes, noise: r?.floor ? { changed: r.floor.changed, distance: r.floor.distance } : null, matchesSite: s.match ? { changed: s.match.changed, distance: s.match.distance } : null, films: Object.fromEntries(Object.entries(s.films).filter(([, f]) => f).map(([k, f]) => [k, f.list.map(q => ({ at: q.t ?? q.y ?? q.label, changed: q.m?.changed ?? 0 }))])), ...save }
  keep(store, name, s, old, data); ctx.print(out.join('\n').replace(/\n{3,}/g, '\n\n'), { name, ...data, dir })
}

function quality(s) { const { r, match: m } = s, f = r.floor; return `${bare(r.base) ? 'BUT this frame is nearly one flat colour. If the site shows more, its scene had not begun yet, and what follows says nothing about it: try again when less is running on this machine. ' : ''}${m ? (m.changed === 0 && m.distance < 1e-6 ? 'Our redraw is identical to the site\'s own frame' : `Our redraw differs from the site's own frame in ${m.changed ? `${pct(m.changed)} of pixels` : `tone by a hair (reach ${(m.distance * 100).toPrecision(2)})`}${m.changed > 0.02 ? ', so trust small figures less' : ''}`) : 'The site\'s own frame could not be compared'}; ${!f ? 'the final check failed' : f.changed === 0 && f.distance === 0 ? 'before and after, the untouched picture is the same to the pixel' : `WARNING: untouched, the picture itself changed (reach ${reach(f)}, ${pct(f.changed)} of pixels); ignore anything near that`}.` }
const known = u => (u.target || /^sampler/.test(u.type) ? 'texture' : u.input ? `input: ${u.input.kind}` : u.value ? (/^mat/.test(u.type) ? null : (u.value || []).slice(0, 8).map(sig).join(', ') + (u.list?.length > 1 ? ' (differs per object)' : '')) : null)
/** The reachable source with the value each uniform had in this frame beside its declaration. */
function listing(P) {
  const vals = new Map(P.uniforms.map(u => [u.name.split(/[.[]/)[0], known(u)])), note = t => t.replace(/^(\s*uniform\s[^;{]*?\b(\w+)\s*(?:\[[^\]]*\])?\s*;)[^\n]*$/gm, (l, d, n) => (vals.get(n) ? `${d} // ${vals.get(n)}` : d))
  return `// ${P.id}. Source from the site, for study only: it is its author's code. Cut down to what main() reaches; values are from one frame.\n\n// ---- vertex stage\n${note(P.trimmed.vertex || P.vs)}\n// ---- fragment stage\n${note(P.trimmed.fragment || P.fs)}`
}
/** Other commands write the same file: read it again now and change only our own field. */
function keep(store, name, s, old, data) {
  const ref = store.read('refs', name, 'ref.json') || { name, url: s.url, title: clip(s.title || '', 90), handle: null, takenAt: new Date().toISOString(), widths: [1440], shots: {}, palette: [], type: [], omitted: [], draft: null, clean: null, check: null, decisions: [], behaviour: {} }
  ref.canvas = data; store.saveRef(ref)
}

const NO_PHOTO = 'Photographing it failed as well: it was off screen, or the browser was too busy.'
/** Why a canvas could not be read, in one or two plain sentences. */
export function reason({ c, gpu: g, lost, never, busy }) {
  if (lost) return 'It lost its graphics context twice while we read it, and went blank without an error. That happens when the graphics process dies or the page opens too many contexts. A blank is not what the site shows, so there are no pictures; try again later.'
  if (c.type === 'webgpu' && g) return `WebGPU: ${many(g.modules.length, 'shader')} read, ${many(g.passes.length, 'pass').replace('passs', 'passes')} in one frame. Its controls live in packed buffers without names, so they cannot be undone one at a time.`
  if (never) return 'It never drew anything while we watched, with the pointer moved and the page scrolled, so there is nothing to read. It may wait for a click or a sign-in.'
  if (busy) return 'The page did not answer in time when I asked for one of its frames, because it or this machine is too busy. So nothing can be said yet about what it draws. Try again when less is running, or with a longer --limit.'
  if (c.type === 'worker') return {
    late: 'It is drawn in a worker that made its drawing context before our recorder was in, so what it draws was not seen. Running this again may help.',
    silent: 'It is drawn in a worker that did not answer in time, because it or this machine is too busy. Try again when less is running, or with a longer --limit.',
    gone: 'It was handed over for drawing, but the worker meant to draw it is not running.',
  }[c.unseen] || 'It was handed to a worker that never asked for a context while we watched, so there is nothing to read yet.'
  if (c.type === 'bitmaprenderer') return 'It shows pictures handed over from somewhere we could not find, so only the result can be photographed.'
  return `A ${c.type} context cannot be read; only the result can be photographed.`
}
const found = s => s.shown.map(({ id, type, w, h, cw, ch, x, y, tag, path, frames, fixed, shadow, worker, frame }) => ({ id, type, w, h, cssWidth: cw, cssHeight: ch, x, y, element: tag, path, drawing: frames > 0, fixed, shadow, worker: worker || undefined, frame }))
function unread(ctx, s, { out, name, put, dir, old }) {
  const { c } = s, g = s.gpu, gpu = c.type === 'webgpu' && g && !s.lost, why = reason(s), data = { why, at: new Date().toISOString(), url: s.url, canvases: found(s), read: c.id, type: c.type, lost: s.lost, never: s.never || undefined, busy: s.busy || undefined, decisions: [] }; out.push('', why)
  if (gpu) {
    const text = g.modules.map(m => `// ${m.id} ${m.label}\n${m.code}`).join('\n\n'); if (text) data.shaders = [{ file: put('shaders.wgsl', text) }]
    out.push(...g.passes.slice(0, 12).map((p, i) => `  ${i + 1}  ${p.kind}${p.to?.screen ? ' to the screen' : p.to?.w ? ` into ${p.to.w}x${p.to.h}` : ''}  ${p.draws.slice(0, 3).map(d => `${d.k} ${d.a.filter(x => x !== undefined).join('x')}${d.pipeline ? ` with ${[...new Set([d.pipeline.vertex, d.pipeline.fragment, d.pipeline.compute].filter(Boolean))].join('+')}` : ''}`).join('; ')}`), ...(text ? [path.join(dir, 'shaders.wgsl')] : []))
  }
  if (s.photo) { data.original = put('original.png', s.photo); out.push(path.join(dir, 'original.png')) } else if (s.photo === null) out.push(NO_PHOTO)
  out.push(`Saved to ${name}.${data.shaders ? ' Shader source is its author\'s: read it, then write your own.' : ''}`)
  keep(ctx.store, name, s, old, data); ctx.print(out.join('\n'), { name, ...data })
}
