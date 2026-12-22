// Reads one canvas from start to finish: find it, hold a frame, describe it, undo it piece by piece, film it.
// The page is ours alone and closed afterwards, so nothing here has to be put back.
import sharp from 'sharp'
import { Lost, openHooked, arrive, canvases, linger, listen, holdFrame, pace, ready, search, understand, engineOf, walk, coarser } from './gl-read.js'
import { ablate, trials, trials2d, weigh } from './gl-ablate.js'
import { overTime, overPointer, overScroll } from './gl-film.js'
import { GL_TOOLS_2D } from './gl-tools-2d.js'
import { compare } from './image.js'
import { cut } from './pairs.js'
import { position, scrollToY } from './scroll.js'
import { UserError, sleep, steady } from './util.js'

const area = c => (c.cw || 0) * (c.ch || 0), guard = (p, ms, other = null) => Promise.race([p.catch(() => other), sleep(ms).then(() => other)])
/** Canvases a visitor can see, numbered from the top, and how many others the page keeps out of sight. */
export function seen(list) {
  const shown = list.filter(c => c.inPage && area(c) > 400 && c.opacity !== 0 || (c.inPage && area(c) > 400 && c.frames)); shown.forEach((c, i) => { c.id = `c${i + 1}` }); return { shown, hidden: list.filter(c => !shown.includes(c)) }
}
/** Which of them is meant: by selector (which may name something around it), by place on the page, or the one that matters most on arrival. {c} or {miss, y, h} */
async function choose(site, shown, { on, at }, last) {
  const have = shown.length ? `Found: ${shown.slice(0, 12).map(c => `${c.id} ${c.tag} (${c.cw}x${c.ch} at y ${c.y})`).join(', ')}${shown.length > 12 ? `, +${shown.length - 12}` : ''}.` : 'The page has no visible canvas.', big = l => l.sort((a, b) => area(b) - area(a))[0]
  if (on && /^c\d+$/.test(on)) { const c = shown.find(c => c.id === on); return c ? { c } : { miss: `There is no canvas ${on} here. ${have}` } }
  if (on) {
    const r = await guard(site.page.evaluate(on => {
      let list; try { list = [...document.querySelectorAll(on)] } catch { return { bad: true } }
      const up = n => n.parentNode || n.host, inside = e => list.some(q => { for (let n = e; n; n = up(n)) if (n === q) return true; return false }), b = list[0]?.getBoundingClientRect()
      return { y: b && b.top + scrollY, h: b?.height, some: list.length, hits: window.__mpGl.all.filter(X => X.canvas.nodeType === 1 && inside(X.canvas)).map(X => X.n), given: (window.__mpGl.handed || []).filter(([el]) => inside(el)).map(([el]) => window.__mpGl.where(el).path) }
    }, on), 4000, { hits: [], given: [] })
    if (r.bad) throw new UserError(`"${on}" is not a valid selector.`)
    const c = big(shown.filter(c => !c.frame && (c.worker ? r.given.includes(c.path) : r.hits.includes(c.n)))); return c ? { c } : { miss: `${r.some ? `No canvas at or inside "${on}"` : `Nothing on the page matches "${on}"`}. ${have}`, y: r.y, h: r.h }
  }
  if (at) {
    const c = big(shown.filter(c => at.paths?.some(p => c.path?.startsWith(p)))) || (last && big(shown.filter(c => c.fixed || (c.y < at.y + at.h - 20 && c.y + c.ch > at.y + 20))))
    return c ? { c } : { miss: `No canvas in ${at.name}. ${have}${shown.length ? ' Pass one with --on.' : ''}`, y: at.y, h: at.h }
  }
  const first = shown.filter(c => c.y < 900 && c.y + c.ch > 0); return { c: (first.some(c => c.frames) ? first : shown).slice().sort((a, b) => !!b.frames - !!a.frames || area(b) - area(a))[0] }
}
/** The same, going there and waiting when it is not there yet: some canvases mount only after seconds in view. */
async function find(site, scroll, want, height) {
  let all = await canvases(site); for (let i = 0; i < 12 && all.some(c => c.type === 'worker'); i++) { await sleep(500); all = await canvases(site) } // a worker can take a while to start
  let list = seen(all), hit = list.shown.length || want.on || want.at ? await choose(site, list.shown, want) : {}
  const again = async () => { list = seen(await canvases(site)); hit = await choose(site, list.shown, want); return !!hit.c }
  if (!hit.c && hit.miss && hit.y !== undefined) { const h = hit.h || 0, n = Math.min(3, Math.max(1, Math.ceil(h / height - 0.25))), y0 = hit.y; for (let i = 0; i < n && !hit.c; i++) await linger(site, scroll, n === 1 ? y0 + h / 2 - height / 2 : y0 + (h - height) * i / (n - 1), { found: again }); if (hit.c) list.late = true }
  else if (!hit.c && !hit.miss) { list.searched = await search(site, scroll, { height }); if (list.searched.found) { await again(); list.late = true } }
  if (!hit.c && want.at) hit = await choose(site, list.shown, want, true)
  if (!hit.c && hit.miss) throw new UserError(`${hit.miss}${hit.y !== undefined ? ' I went there and let several seconds pass, and none appeared.' : ''}`); return { ...list, c: hit.c }
}

/** What a visitor sees of it: all that is left to show when a canvas cannot be drawn again by us. */
async function photo(site, c, { width, height }) {
  const x = Math.max(0, c.x), y = Math.max(0, c.top), w = Math.min(width, c.x + c.cw) - x, h = Math.min(height, c.top + c.ch) - y; return w > 8 && h > 8 ? guard(steady(() => site.page.screenshot({ clip: { x, y, width: w, height: h } })), 20000) : null
}
/** A picture drawn on one canvas and copied to another: go to where it is really drawn. */
function source(c, all, D2) {
  if (c.type === 'bitmaprenderer') return all.find(o => o !== c && o.drawn && o.w === c.w && o.h === c.h) || all.find(o => o !== c && o.offscreen && o.drawn && /webgl/.test(o.type))
  if (D2 && !Object.keys(D2.ops).some(k => /^(fill|stroke|putImageData)/.test(k))) return all.find(o => o.feeds?.includes(c.n) && o.scope === c.scope && o.drawn && /webgl/.test(o.type)); return null
}

/** After its graphics process has died a few times Chromium refuses WebGL until it is started again, and every page looks as if it had no canvas. */
async function canDraw(site) {
  const refused = await guard(site.page.evaluate(() => Object.keys(window.__mpGl.asked).some(k => /webgl/.test(k)) && window.__mpGl.quietly(() => { const gl = document.createElement('canvas').getContext('webgl'); gl?.getExtension('WEBGL_lose_context')?.loseContext(); return !gl })), 5000, false)
  if (refused) throw new UserError('The page asked for WebGL and this browser cannot draw it, so nothing can be said about its canvases. If other sites worked before, the graphics process has died too often: run "magpie close" and try again.')
}
/** How long each step may take, in ms. Both grow with --limit: whoever gives a heavy scene more time wants more of it tried. */
export const shares = (limit, left) => { const more = Math.max(1, limit / 105000); return { weigh: Math.max(5000, Math.min(20000 * more, left * 0.25)), trials: Math.max(10000, Math.min(60000 * more, left * 0.6)) } }
/** Reads one canvas. If its context is lost on the way, once more from the start on a fresh page; if that happens again, what is known without a picture. */
export async function study(browser, url, o = {}) {
  const t0 = Date.now(), limit = o.limit || 105000
  try { return await once(browser, url, { ...o, limit }) } catch (e) { if (!(e instanceof Lost)) throw e; o.tick?.('context lost, starting again') }
  try { const s = await once(browser, url, { ...o, limit: Math.max(50000, limit - (Date.now() - t0)) }); s.notes.push('The canvas lost its graphics context on the first try and went blank. All of this is from a second one.'); return s } catch (e) { if (!(e instanceof Lost)) throw e; return { ...e.out, lost: true } }
}
async function once(browser, url, { width = 1440, height = 900, on, at, max = 10, quick = false, limit = 105000, films = ['time', 'pointer', 'scroll'], patience = 30000, tick = () => {} }) {
  let site = await openHooked(browser, url, { width, height }); const out = { url, films: {}, notes: [] }, t0 = Date.now(), left = () => limit - (Date.now() - t0), skipped = []
  try {
    tick('open'); let way = await arrive(site, { note: tick }); const slow = await pace(site); tick(`${Math.round(slow || 0)} ms a frame`)
    // Half the pixels each way costs a quarter. The page's layout does not change, only how finely its canvases are drawn.
    if (slow > 220) { const eased = await coarser(site, { width, height }); tick(eased ? 'half density' : 'keeps its own density'); if (!eased && slow > 600) { await site.close(); site = await openHooked(browser, url, { width, height, density: 0.5 }); way = await arrive(site, { note: tick }) } }
    // One canvas behind everything: there is little to find further down, and scrolling through a heavy scene takes long.
    const whole = !on && !at && slow > 220 && (await canvases(site)).some(c => c.fixed && c.frames && c.cw > width * 0.9 && c.ch > height * 0.8)
    Object.assign(way, await walk(site, { note: tick, still: whole })); if (whole) out.notes.push('One canvas sits behind the whole page, so I did not scroll down to look for others.'); tick('arrived'); await canDraw(site); const { shown, hidden, c: first, late, searched } = await find(site, way.scroll, { on, at }, height); out.late = late; out.searched = searched; out.scroll = way.scroll; out.title = await site.page.title().catch(() => ''); out.files = site.files
    out.asked = await guard(site.page.evaluate(() => ({ webgpu: window.__mpGl.gpu ? { asked: window.__mpGl.gpu.asked, given: window.__mpGl.gpu.given } : navigator.gpu ? null : { none: true }, failed: window.__mpGl.asked, shader: window.__mpGl.all.length })), 3000, {})
    if (way.loader === 'stuck') out.notes.push('A loading screen was still up after 20 seconds, so this may not be the finished picture.')
    out.shown = shown; out.hidden = hidden; if (!shown.length) { await canDraw(site); return out }
    let c = first; out.c = c
    const alive = async () => { if (await guard(c.scope.evaluate(async n => { await __mpGl.tick(); return __mpGl.gone(n) || (__mpGl.gpu?.lost && __mpGl.all[n]?.type === 'webgpu') }, c.n), 6000, false)) throw new Lost() }
    // No answer from a busy machine is not a canvas that draws nothing. Only the page's own count of frames can say that.
    const nothing = async () => { out[(await guard(c.scope.evaluate(n => __mpGl.all[n].frames, c.n), 10000)) === 0 ? 'never' : 'busy'] = true; return out }
    // Bring it into view: most canvases draw only while they can be seen.
    if (!c.fixed && c.y > height * 0.5) { await site.page.evaluate(() => window.__mpGl.hold(false)); await scrollToY(site.page, way.scroll, Math.max(0, c.y - Math.max(0, (height - c.ch) / 2)), { dwell: 400 }) } else if (way.scroll.kind !== 'none') {
      // No answer from a busy page counts as "not at the top": a scene that follows the scroll would otherwise be read at its end.
      let y = await guard(position(site.page), 3000); for (let i = 0; i < 3 && !(y !== null && y < 2); i++) { await guard(scrollToY(site.page, way.scroll, 0), 9000); y = await guard(position(site.page), 6000) }
      if (!(y !== null && y < 2)) out.notes.push(y === null ? 'The page was too busy to say where it is scrolled to, so this may not be the scene at its top.' : `The page did not go back to its top: this is the scene at ${Math.round(y)}.`)
    }
    if (!whole) await ready(site, { limit: 7000, frames: 3 }); const now = (await canvases(site)).find(q => q.scope === c.scope && q.n === c.n); if (now) Object.assign(c, { ...now, id: c.id })
    out.density = c.cw && c.w < c.cw * 0.7 && slow > 220 ? c.w / c.cw : 0; tick('in view')
    for (let i = 0; i < 24 && c.type === 'worker' && c.unseen !== 'late' && left() > 40000; i++) { await sleep(500); const up = (await canvases(site)).find(q => q.type !== 'worker' && q.path && q.path === c.path); if (up) { up.id = c.id; out.shown = shown.map(q => (q === c ? up : q)); out.c = c = up } } // the one asked for may start late
    let D2 = null; if (c.type === '2d') { await c.scope.evaluate(GL_TOOLS_2D); D2 = await guard(c.scope.evaluate(n => __mpGl.describe2d(n), c.n), 8000) }
    const real = source(c, shown.concat(hidden), D2); if (real) { out.via = { type: c.type, id: c.id }; Object.assign(real, { x: c.x, y: c.y, top: c.top, cw: c.cw, ch: c.ch, see: c.see, bg: c.bg, id: c.id, tag: c.tag, path: c.path, fixed: c.fixed }); out.c = c = real; D2 = null }
    if (!/^(webgl2?|2d)$/.test(c.type)) { out.unread = c.type; if (c.type === 'webgpu') out.gpu = await guard(c.scope.evaluate(() => { const g = __mpGl.gpu; return { modules: g.modules, passes: (g.last || []).map(p => ({ kind: p.kind, to: p.to, draws: p.draws })), frames: g.frames || 0 } }), 8000); out.photo = await photo(site, c, { width, height }); await alive(); return out }
    const ear = await listen(site, c, { scroll: way.scroll.kind !== 'none' }); out.looped = ear.looped; tick('listened')
    let held = await holdFrame(c); if (!held.png && !c.drawn && left() > 40000) held = await holdFrame(c); if (held.bare && left() > 60000) held = await holdFrame(c); // the scene may not have begun
    await alive(); if (!c.drawn && !held.png) return nothing(); out.held = held; if (held.growing) out.notes.push('The picture was still gaining contrast when I held it (fading in, or flickering), so the pairs may be darker or paler than the scene usually is.'); tick('held')
    const evaluate = f => guard(c.scope.evaluate(f, c.n), patience)
    if (c.type === '2d') { out.D2 = await evaluate(n => __mpGl.describe2d(n)); await alive(); if (!out.D2) return nothing()
      if (await evaluate(n => __mpGl.locked(n))) { out.locked = true; out.photo = await photo(site, c, { width, height }); await alive(); return out } }
    else { const D = await evaluate(n => __mpGl.describe(n)); await alive(); if (!D) return nothing(); out.U = understand(D, c); out.engine = await engineOf(c, D, site.files) }
    tick('described'); const T = out.U ? null : { trials: trials2d(out.D2), idle: [] }
    if (quick && out.U) { await c.scope.evaluate(([n, bg]) => __mpGl.draw(n, {}, { base: true, bg }), [c.n, c.bg]); out.weighed = await weigh(c, out.U, { budget: 12000 }) }
    // While the frame is still held: once the films let the page run, these may be gone.
    if (out.U) { out.pictures = []; for (const t of out.U.textures.values()) if (/palette|table|noise|picture|drawn/.test(t.kind) && out.pictures.length < 12 && (t.kind !== 'picture' || t.w * t.h <= 1100 * 1100)) { const b = await guard(c.scope.evaluate(([n, id]) => __mpGl.texture(n, id, 480), [c.n, t.id]), 10000); if (b) out.pictures.push({ ...t, buf: Buffer.from(b, 'base64') }) } }
    await alive()
    if (!quick) {
      if (out.U) { await c.scope.evaluate(([n, bg]) => __mpGl.draw(n, {}, { base: true, bg }), [c.n, c.bg]); out.weighed = await weigh(c, out.U, { budget: shares(limit, left()).weigh }); tick('weighed') }
      const list = T || trials(out.U); out.idle = list.idle; out.r = await ablate(c, list.trials, { max, budget: shares(limit, left()).trials }); await alive(); tick('ablated')
      if (out.r && held.png) out.match = await compare(held.png, out.r.base.png)
      const inputs = out.U ? [...out.U.programs.values()].flatMap(p => p.uniforms).map(u => u.input).filter(Boolean) : [], clocks = out.U ? [...out.U.programs.values()].flatMap(p => p.uniforms.filter(u => u.input?.kind === 'time' && u.value).map(u => ({ p: p.id, name: u.name, v: u.value }))) : [], hears = k => inputs.some(i => i.kind?.includes(k) || i.moves?.includes(k))
      // What was measured before still stands if the context goes now; only the strip is dropped.
      let gone = false; const room = k => !gone && (left() > 6000 || (skipped.push(k), false)), film = async (k, take) => { try { out.films[k] = await take(); await alive() } catch (e) { if (!(e instanceof Lost)) throw e; delete out.films[k]; gone = true; out.notes.push(`No strip over ${k}: the canvas lost its graphics context and went blank.`) } if (out.films[k]?.short) out.notes.push(`The strip over ${k} stops early: the page draws too slowly here for the last ${out.films[k].short}.`); tick(`filmed ${k}`); return !gone }
      // Too little time for whole strips: a short one of everything it answers to says more than a long one of time alone.
      const want = [films.includes('time') && ear.looped, films.includes('pointer') && hears('pointer'), films.includes('scroll') && (hears('scroll') || c.fixed) && way.scroll.height > height * 1.3].filter(Boolean).length, few = left() < want * 13000 && slow > 220
      if (few && want) out.notes.push(`The scene draws slowly here, so the strips have three frames instead of six. --limit ${Math.round(limit / 500)} gives whole ones.`)
      if (films.includes('time') && ear.looped && room('time')) { const ok = await film('time', () => overTime(site, c, { few, budget: Math.max(6000, Math.min(25000, left() - 5000)) })); if (ok && !out.films.time) out.notes.push('No strip over time: the page drew no second frame within the limit.') }
      if (films.includes('pointer') && (hears('pointer') || (out.D2 && out.films.time?.still)) && room('pointer')) { if (await film('pointer', () => overPointer(site, c, { clocks, few, budget: Math.max(3000, left() - 5000) })) && !out.films.pointer) out.notes.push('No strip over the pointer: the page drew too few frames in time.') }
      if (films.includes('scroll') && (hears('scroll') || c.fixed) && way.scroll.height > height * 1.3 && room('scroll')) { if (await film('scroll', () => overScroll(site, c, way.scroll, { width, height, clocks, few, budget: Math.max(3000, left() - 5000) })) && !out.films.scroll) out.notes.push('No strip over scroll: the canvas has no room to scroll in, or drew no second frame in time.') }
    }
    if (skipped.length) out.notes.push(`Not filmed, out of time: ${skipped.join(', ')}. For just that: --film ${skipped.join(',')} --max 1`)
    out.trouble = await guard(c.scope.evaluate(() => __mpGl.trouble), 3000, []); return out
  } catch (e) { if (e instanceof Lost) e.out = out; throw e } finally { await site.close() }
}

// ---------- showing what changed
async function raw(png) { const { data: px, info } = await sharp(png).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true }); return { px, width: info.width, height: info.height } }
/** Two pictures cut to where the change can be seen: whole when it is large, up close when it is fine texture. */
export async function closeUp(a, b, m) {
  const A = await raw(a), B = await raw(b); if (A.width !== B.width || A.height !== B.height) return { pics: [a, b], need: 0.2 }
  if (m.distance > 0.012 || (m.structure < 0.75 && m.changed > 0.05)) return { pics: [a, b], need: Math.min(0.4, 380 / A.width) }
  const cw = Math.ceil(A.width / 16), grid = new Float64Array(cw * Math.ceil(A.height / 16)); for (let y = 0; y < A.height; y++) for (let x = 0; x < A.width; x++) { const i = (y * A.width + x) * 3; grid[(y >> 4) * cw + (x >> 4)] += Math.abs(A.px[i] - B.px[i]) + Math.abs(A.px[i + 1] - B.px[i + 1]) + Math.abs(A.px[i + 2] - B.px[i + 2]) }
  // A window that fills half a sheet unscaled, over the busiest part.
  const w = Math.min(A.width, 390), h = Math.min(A.height, 240); let best = { s: -1 }; for (let y = 0; y + h <= A.height; y += 16) for (let x = 0; x + w <= A.width; x += 16) { let s = 0; for (let j = y >> 4; j < (y + h) >> 4; j++) for (let i = x >> 4; i < (x + w) >> 4; i++) s += grid[j * cw + i]; if (s > best.s) best = { s, x, y } }
  const at = { x: best.x || 0, y: best.y || 0, w, h }; return { pics: [await cut(A, at), await cut(B, at)], need: 1, close: true }
}
