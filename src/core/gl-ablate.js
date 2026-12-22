// Undoes one thing a canvas does at a time, on a frame that stands still, and measures how much of the picture it caused.
import { compare } from './image.js'
import { Lost, bare } from './gl-read.js'
import { sleep } from './util.js'

const guard = (p, ms, other = null) => Promise.race([p.catch(e => { if (process.env.MAGPIE_TIME) console.error(String(e).slice(0, 300)); return other }), sleep(ms).then(() => other)])
// A lost context draws a blank and reports no error, which would pass for the effect of whatever was being tried.
const draw = async (c, spec, o = {}) => {
  const r = await guard(c.scope.evaluate(async ([n, spec, o]) => { const G = __mpGl; let r = null, e = null; try { if (!G.gone(n)) r = await G.draw(n, spec, o) } catch (x) { e = x } await G.tick(); if (G.gone(n)) return { lost: true }; if (e) throw e; return r }, [c.n, spec, { bg: c.bg, ...o }]), 40000)
  if (r?.lost) throw new Lost(); return r
}
export const picture = async (c, spec = {}, o) => { const r = await draw(c, spec, { png: true, ...o }); return r?.png ? { ...r, png: Buffer.from(r.png, 'base64') } : null }

/** How much of the picture each program draws, from redrawing the frame without it. A pass over the whole picture is replaced by a plain copy of what it was given. */
export async function weigh(c, U, { budget = 25000 } = {}) {
  const t0 = Date.now(); let skipped = 0
  const jobs = U.passes.flatMap(p => [...p.materials.values()].map(m => ({ p, m, big: p.worth * (p.full ? 2 : Math.min(8, m.draws.length)) }))).sort((a, b) => b.big - a.big)
  for (const { p, m } of jobs) {
    if (p.copy) continue
    if (Date.now() - t0 > budget) { skipped++; continue }
    if (p.full && m.program) {
      const size = t => { const q = U.textures.get(t); return q?.w && q.target !== 34067 && Math.abs(q.w / q.h - (p.target.w || 1) / (p.target.h || 1)) < 0.05 ? q.w : 0 }, list = p.from.slice().sort((a, b) => size(b) - size(a)).slice(0, 2); let best = null
      for (const t of list) { const r = await draw(c, { through: m.draws.map(d => [d.i, t]) }); if (r && (!best || r.diff < best.r.diff)) best = { r, t } }
      if (best) { m.share = best.r; m.through = best.t; continue }
    }
    m.share = await draw(c, { drop: m.draws.map(d => d.i) })
  }
  return { skipped, ms: Date.now() - t0 }
}

// ---------- which value would take an effect away
const NAMED = /colou?r|tint|albedo|diffuse|emissive|ambient|specular|hue|shade|palette/i
/** A colour is three or four numbers in the range of light that end up in the picture and are not used as a place or a direction. */
export function isColour(u) {
  if (!/^vec[34]$/.test(u.type) || !u.value?.length) return false; const v = u.value, r = new Set(u.roles.map(q => q.role)), frag = u.roles.some(q => q.stage === 'fragment'); if (v.some(x => x < -0.001 || x > 4)) return false
  if (['direction', 'frequency', 'divisor', 'rate', 'index', 'gain'].some(q => r.has(q))) return false; return NAMED.test(u.name) || (frag && !r.has('offset') && v.some(x => x > 0))
}
const FIRST = ['exponent', 'divisor', 'gain', 'keep', 'count', 'mix', 'amount', 'frequency', 'offset'], close = (a, b) => Math.abs(a - b) <= 1e-4 * Math.abs(b) // no slack around 0: a speed of 0.00004 is not off
/**
 * The values to try, best first, from what the shader does with the uniform: {tries: [number…], role, with} or {grey: true} or {none: why}.
 * Its name is never needed. The first value that does not simply blank the picture is used.
 */
export function neutral(u) {
  if (isColour(u)) { const n = +u.type[3], v = u.value; let hue = 0; for (let i = 0; i + 2 < v.length; i += n) hue = Math.max(hue, Math.max(v[i], v[i + 1], v[i + 2]) - Math.min(v[i], v[i + 1], v[i + 2])); return hue < 0.02 && !u.list ? { none: 'colourless already', role: 'colour' } : { grey: true, role: 'colour' } }
  const roles = u.roles; if (roles.some(q => q.role === 'rate') && u.value?.every(x => x)) return { none: 'sets a speed, so a still picture cannot show it', role: 'rate' }
  const r = FIRST.map(k => roles.find(q => q.role === k)).find(Boolean), whole = !/^(float|vec)/.test(u.type), v = u.value || []
  if (!r) { const s = roles.find(q => q.role === 'switch'); if (s && v.length === 1) return v[0] || u.list?.length > 1 ? { tries: [0], role: 'switch' } : { none: 'a switch that is off', role: 'switch', idle: true }; const k = roles[0]?.role; return { none: { rate: 'only sets a speed', edge: 'a threshold, which has no neutral value', direction: 'a direction, which has no neutral value', index: 'picks an entry', sample: 'a texture' }[k] || (roles.length ? 'no neutral value can be read from the code' : 'not read by the code that runs'), role: k } }
  if (v.length && !(u.list?.length > 1) && v.every(x => x === 0)) return { none: 'switched off (0)', role: r.role, idle: true } // undoing never means switching something on
  const at = whole ? Math.round(r.at) : r.at, tries = [at]; if (/^(amount|frequency|offset|mix)$/.test(r.role) && !close(at, 1)) tries.push(1)
  if (v.length && v.every(x => close(x, at))) return { none: at === 0 ? 'switched off (0)' : `already neutral (${+at.toPrecision(3)})`, role: r.role, idle: true }
  // What the uniform comes to once constants on the way are applied: exactly 1 is the usual "leave it as it is".
  const one = /^(amount|frequency)$/.test(r.role) && v.length > 0 && v.every(x => close(r.k * x + r.c, 1)); if (one && r.c) return { none: 'at rest: it multiplies by 1', role: r.role, idle: true }
  return { tries: tries.filter(t => !v.every(x => close(x, t))), role: r.role, with: r.with, one }
}

const AXIS = /^(.*?)[_.]?(?:([xyzwrgbXYZWRGB])|(\d+))$/
/** Uniforms that differ only in a trailing axis or number, and are used the same way, are one decision. */
function stem(name) { const plain = name.replace(/\[\d+\]/g, '[]'); if (plain !== name) return plain; const m = AXIS.exec(name); return m && m[1].length >= 3 ? m[1] : null }
const say = v => (v.length === 1 ? sig(v[0]) : `(${v.slice(0, 4).map(sig).join(', ')}${v.length > 4 ? ', …' : ''})`)
export const sig = x => (Number.isInteger(x) ? String(x) : String(+x.toPrecision(3)))
export const hex = v => '#' + v.slice(0, 3).map(x => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')

/** Everything worth undoing in this frame: [{key, kind, title, from, to, note, specs: [spec…], programs}], and the controls that were left alone with the reason. */
export function trials(U) {
  const live = new Set(U.passes.flatMap(p => [...p.materials.values()].filter(m => !m.share || m.share.diff > 0.0004 || p.full).map(m => m.program))), found = new Map(), idle = []
  // Tools that export scenes number every value they make (nodeU0, nodeU1, …). Such numbers say nothing about what belongs together, not even between two programs.
  const numbers = new Map(); for (const P of U.programs.values()) for (const u of P.uniforms) { const m = /^(\D+?)_?(\d+)$/.exec(u.name); if (m) (numbers.get(m[1]) || numbers.set(m[1], new Set()).get(m[1])).add(m[2]) } const serial = name => { const m = /^(\D+?)_?\d+$/.exec(name); return !!m && numbers.get(m[1])?.size > 4 }
  for (const P of U.programs.values()) for (const u of P.uniforms) {
    if (u.input || u.target || /^(sampler|other|mat)/.test(u.type) || !u.value) continue
    if (!live.has(P.id)) continue; const n = neutral(u), sketchy = u.roles.map(r => r.role).sort().join(), base = serial(u.name) ? null : stem(u.name)
    if (n.none) { idle.push({ name: u.name, p: P.id, value: u.value, why: n.none, idle: !!n.idle, role: n.role }); continue }
    if (!n.grey && !n.tries.length) continue
    const key = (base ? `${base}*${n.role}:${n.grey ? 'grey' : n.tries[0]}` : u.name + ':' + u.type) + (u.name.length < 4 || serial(u.name) ? `:${sketchy}:${P.id}` : ''); (found.get(key) || found.set(key, []).get(key)).push({ P, u, n })
  }
  // Which draws a program makes, unless it paints over the whole picture: leaving such a pass out would say nothing.
  const drawn = new Map(), whole = new Set(); for (const p of U.passes) for (const m of p.materials.values()) if (p.full) whole.add(m.program); else drawn.set(m.program, [...(drawn.get(m.program) || []), ...m.draws.map(d => d.i)]); for (const p of whole) drawn.delete(p)
  const out = []
  for (const [key, list] of found) {
    const { n } = list[0], names = [...new Set(list.map(q => q.u.name))], tries = n.grey ? [null] : n.tries, label = names.length === 1 ? names[0] + (serial(names[0]) ? ` in ${list[0].P.id}` : '') : names.length <= 3 ? join(names) : `${stem(names[0]) || names[0]}… (${names.length})`
    const vals = [...new Map(list.map(q => [q.u.name, q.u])).values()], varies = list.some(q => q.u.list?.length > 1), from = n.grey ? [...new Set(vals.flatMap(u => (u.list || [u.value]).map(hex)))].slice(0, 4).join(' ') : vals.slice(0, 3).map(u => say(u.value)).join(' / ') + (varies ? ' (differs per object)' : '')
    out.push({ key, kind: n.grey ? 'colour' : 'control', names, title: label, from, tos: tries.map(t => (n.grey ? 'grey of the same lightness' : sig(t))), role: n.role, with: n.with, one: !n.grey && list.every(q => q.n.one), programs: [...new Set(list.map(q => q.P.id))], draws: list.every(q => drawn.has(q.P.id)) ? [...new Set(list.flatMap(q => drawn.get(q.P.id)))] : null, specs: tries.map(t => ({ set: list.map(q => ({ p: q.P.id, name: q.u.name, ...(n.grey ? { grey: true } : { v: [t] }) })) })) })
  }
  // Textures: replaced by their own average colour, which keeps the tone and removes what is drawn on them.
  const uses = new Map(); for (const p of U.passes) for (const m of p.materials.values()) if (live.has(m.program)) for (const [t, name] of m.textures) { const k = U.textures.get(t)?.kind; if (!k || /frame|volume|blank|data/.test(k)) continue; const e = uses.get(t) || uses.set(t, { t, k, on: new Map(), share: 0 }).get(t); e.on.set(m.program, name); e.share = Math.max(e.share, m.share?.diff || 0) }
  const flat = list => ({ flat: list.flatMap(e => [...e.on].map(([p, name]) => ({ p, name }))) }), art = [...uses.values()].sort((a, b) => b.share - a.share)
  for (const e of art.slice(0, 6)) { const T = U.textures.get(e.t); out.push({ key: `texture:${T.url || `${[...e.on.values()][0]}:${T.w}x${T.h}`}`, kind: 'texture', tex: e.t, title: `${KIND[e.k]} ${T.w}x${T.h} (${[...e.on.values()][0]})`, from: 'as drawn', tos: ['its average colour'], programs: [...e.on.keys()], specs: [flat([e])], names: [] }) }
  const pics = art.filter(e => /picture|video|drawn|surroundings/.test(e.k)); if (pics.length > 1) out.push({ key: 'textures', kind: 'textures', title: `all ${pics.length} pictures`, from: 'as drawn', tos: ['their average colours'], programs: [], specs: [flat(pics)], names: [] })
  U.passes.forEach((p, i) => { if (!p.full) return; const m = [...p.materials.values()][0]; if (m.through) out.push({ key: `pass:${i}:${m.draws.length}`, kind: 'pass', title: `pass ${i + 1} (${m.program}), over the whole picture`, from: 'on', tos: ['skipped'], known: m.share, programs: [m.program], specs: [{ through: m.draws.map(d => [d.i, m.through]) }], names: [] }) })
  // Strongest programs first, so that a slow scene still gets its main controls undone when time runs out.
  const rank = new Map(); for (const p of U.passes) for (const m of p.materials.values()) rank.set(m.program, Math.max(rank.get(m.program) || 0, m.share ? 0.2 + m.share.diff * 20 : p.worth * 0.5)); const of = t => (t.kind === 'textures' ? 9 : Math.max(0, ...t.programs.map(p => rank.get(p) || 0)))
  return { trials: out.map((t, i) => [t, i]).sort((a, b) => of(b[0]) - of(a[0]) || a[1] - b[1]).map(q => q[0]), idle }
}
const KIND = { picture: 'picture', video: 'video', palette: 'palette', table: 'table of values', noise: 'noise picture', drawn: 'canvas drawing', surroundings: 'surroundings map' }
/** u_bendX, u_bendY, u_bendZ -> u_bendX/Y/Z */
export function join(names) { let n = 0; while (names.every(q => q[n] === names[0][n]) && n < names[0].length) n++; return names[0] + names.slice(1).map(q => '/' + (q.slice(n) || q)).join('') }

/** Things to undo in a 2D drawing. There are no uniforms, but every colour, width and blend is a setting too. */
export function trials2d(D) {
  const out = [], add = (key, title, from, to, spec) => out.push({ key, kind: '2d', title, from, tos: [to], names: [], programs: [], specs: [spec] }), n = k => D.ops[k] || 0
  if (D.colours.some(([c]) => !/gradient|pattern/.test(c))) add('grey', `${D.colourCount} colours`, D.colours.slice(0, 3).map(c => c[0]).join(' '), 'greys of the same lightness', { grey: true })
  if (D.alphas.some(([a]) => a !== 1)) add('alpha', 'globalAlpha', D.alphas.map(a => a[0]).slice(0, 3).join(' / '), '1', { fix: { globalAlpha: 1 } })
  if (D.modes.some(([m]) => m !== 'source-over')) add('mode', 'blending', D.modes.map(m => m[0]).filter(m => m !== 'source-over').join(' / '), 'plain painting', { fix: { globalCompositeOperation: 'source-over' } })
  if (D.widths.length && D.widths.some(([w]) => w !== 1)) add('width', 'line width', D.widths.map(w => w[0]).slice(0, 3).join(' / '), '1', { fix: { lineWidth: 1 } })
  if (D.glow.length) add('glow', 'shadow or filter', D.glow.map(g => g[0]).join(' / '), 'none', { fix: { shadowBlur: 0, shadowColor: 'transparent', filter: 'none' } })
  const kinds = [['strokes', ['stroke', 'strokeRect']], ['fills', ['fill', 'fillRect']], ['pictures', ['drawImage', 'putImageData']], ['lettering', ['fillText', 'strokeText']]].filter(([, k]) => k.some(n)); if (kinds.length > 1) for (const [name, k] of kinds) add('no ' + name, name, String(k.reduce((s, q) => s + n(q), 0)), 'left out', { drop: k })
  return out
}

const blankish = (r, base) => (base.spread > 0.008 && r.spread < base.spread * 0.15) || (base.stuff > 0.02 && r.stuff < base.stuff * 0.12) || (base.alpha > 0.02 && r.alpha < base.alpha * 0.05)
/**
 * Whether a result teaches nothing, judged by the picture and not by the control's name: 'blank' when next to nothing is left,
 * 'flips' when it is the same picture mirrored, 'hides' when it is the picture without the things this control belongs to.
 * The last takes one more drawing, so it is only asked where much of the detail is gone.
 */
async function empty(c, t, r, base) {
  if (bare(base)) return null; if (blankish(r, base)) return { how: 'blank' }; if (r.flip) return { how: 'flips', flip: r.flip }
  if (!t.draws?.length || !(r.missing > 0.4)) return null; const without = await draw(c, { drop: t.draws }, { like: true })
  return without && without.like < without.diff * 0.25 ? { how: 'hides' } : null
}
/**
 * Measures the trials on one held frame. Small copies decide the order and which neutral value to use; the strongest `max` are then
 * photographed at full size and compared. The untouched frame is photographed first and last: `floor` is how much it changed by itself.
 */
export async function ablate(c, list, { max = 10, budget = 60000, together = true } = {}) {
  const t0 = Date.now(), first = await picture(c, {}, { base: true }); if (!first) return null
  const kept = [], still = [], ruined = []; let left = 0
  if (list.some(t => t.specs[0].flat)) { const ids = [...new Set(list.flatMap(t => t.tex || []))]; await guard(c.scope.evaluate(([n, ids]) => { const G = __mpGl; return G.means(n, ids.length ? ids : []) }, [c.n, ids]), 20000) }
  for (const t of list) {
    if (Date.now() - t0 > budget * 0.6) { left++; continue }
    let hit = null; for (const [i, spec] of t.specs.entries()) { const r = t.known || await draw(c, spec); if (!r) continue; const b = await empty(c, t, r, first); if (!hit || (hit.blank && !b)) hit = { r, spec, to: t.tos[i], blank: b }; if (!b) break }
    if (!hit) { left++; continue } Object.assign(t, { spec: hit.spec, to: hit.to, quick: hit.r.diff, part: hit.r.changed, blank: hit.blank })
    if (hit.r.diff < 2e-5 && hit.r.changed === 0) still.push(t); else (hit.blank ? ruined : kept).push(t)
  }
  kept.sort((a, b) => (a.one ? 0.0001 : 1) * -a.quick + (b.one ? 0.0001 : 1) * b.quick) // a factor of exactly 1 is most often just the default
  // Several controls can have exactly the same effect. One stands for them all and names the others.
  const seen = new Map(), alone = []; for (const t of kept) { const k = `${t.quick}/${t.part}`, first = seen.get(k); if (first && t.quick) (first.like ||= []).push(t); else { seen.set(k, t); alone.push(t) } } kept.splice(0, kept.length, ...alone)
  const shown = kept.slice(0, max), sums = []; let all = null
  for (const t of shown) { if (Date.now() - t0 > budget) { t.shot = null; continue } const q = await picture(c, t.spec); if (!q) continue; t.shot = q.png; sums.push(compare(first.png, q.png).then(({ heat, ...m }) => { t.m = m })) }
  await Promise.all(sums) // worked out while the next one is being drawn
  if (together && shown.filter(t => t.kind === 'control' || t.kind === 'colour' || t.kind === '2d').length > 1) { const spec = {}; for (const t of shown) if (!t.one && t.kind !== 'textures') for (const [k, v] of Object.entries(t.spec)) spec[k] = k === 'fix' ? { ...spec[k], ...v } : Array.isArray(v) ? [...(spec[k] || []), ...v] : v; if (spec.drop && c.type === '2d') delete spec.drop; const q = await picture(c, spec); if (q) all = { png: q.png, m: await compare(first.png, q.png), blank: blankish(q, first) } }
  const last = await picture(c, {}), floor = last ? await compare(first.png, last.png) : null
  return { base: first, shown: shown.filter(t => t.shot).sort((a, b) => (!!a.one - !!b.one) || b.m.distance - a.m.distance), more: kept.slice(max).concat(shown.filter(t => !t.shot)).sort((a, b) => b.quick - a.quick), still, ruined, left, floor, all, seconds: (Date.now() - t0) / 1000 }
}
