// Opens a page with the recorder in place, finds its canvases, sees which values answer to time, pointer and scroll,
// and turns one recorded frame into a description a person can read. Nothing here changes what the canvas draws.
import { GL_HOOK } from './gl-hook.js'
import { GL_OTHER } from './gl-hook-other.js'
import { GL_TOOLS } from './gl-tools.js'
import { parse, roles, trim, outline, unsettled } from './gl-glsl.js'
import { settle } from './page.js'
import { clearOverlays, waitForLoader } from './overlays.js'
import { findScroller, warmThrough, scrollToY } from './scroll.js'
import { UserError, sleep } from './util.js'

/** The canvas's drawing context died under us. Everything it shows from then on is blank, and none of it may be reported. */
export class Lost extends Error {}

const FILES = { model: /\.(glb|gltf|drc|obj|fbx|splinecode|buf|usdz)(\?|$)/i, picture: /\.(ktx2|basis|hdr|exr|dds|png|jpe?g|webp|avif)(\?|$)/i, video: /\.(mp4|webm|mov|m3u8)(\?|$)/i, rive: /\.riv(\?|$)/i, lottie: /\.lottie(\?|$)|lottie.*\.json/i }

/** A fresh page with the hooks in before any site script, workers included. {page, scopes(), files, close()} */
export async function openHooked(browser, url, options) {
  const page = await browser.newPage()
  // Before setup succeeds the caller has no site to close on failure.
  const cutShort = () => { Promise.race([page.close().catch(() => {}), sleep(1500)]).then(() => process.exit(130)) }
  const close = () => { for (const s of ['SIGTERM', 'SIGINT']) process.off(s, cutShort); return page.close().catch(() => {}) }
  for (const s of ['SIGTERM', 'SIGINT']) process.once(s, cutShort)
  try { return await installHooks(page, url, options, close) }
  catch (e) { await close(); throw e }
}

async function installHooks(page, url, { width, height, density = 1 }, close) {
  const files = new Map(), cdp = await page.context().newCDPSession(page)
  await page.addInitScript(GL_HOOK + ';' + GL_OTHER); const hook = `globalThis.__mpGl || (() => { ${GL_HOOK}; ${GL_OTHER} })(); 1`
  page.on('request', r => { const u = r.url(); if (/^data:/.test(u)) return; for (const [k, re] of Object.entries(FILES)) if (re.test(u)) { (files.get(k) || files.set(k, new Set()).get(k)).add(u.slice(0, 300)); break } })
  page.on('dialog', d => d.dismiss().catch(() => {}))
  const scopes = () => [...page.frames(), ...page.workers()]
  // The recorder goes into workers as well. Pausing them catches most before their first line; what the page sends them waits in any case (see gl-hook.js).
  // Several can share an address, made by the page, a frame or another worker, and nothing says which is which. So all of them wait for the last.
  const got = new Map(); page.on('worker', async w => {
    const u = w.url().split('#')[0]; await w.evaluate(hook).catch(() => {}); got.set(u, (got.get(u) || 0) + 1)
    const from = scopes().filter(s => s !== w), made = await Promise.all(from.map(s => guard(s.evaluate(u => globalThis.__mpGl?.made?.(u) || 0, u), 5000, 0)))
    if (got.get(u) >= made.reduce((a, n) => a + n, 0)) from.forEach((s, i) => made[i] && s.evaluate(([u, n]) => globalThis.__mpGl.hooked(u, n), [u, made[i]]).catch(() => {}))
  })
  cdp.on('Target.attachedToTarget', async e => {
    let n = 0; const send = (method, params = {}) => cdp.send('Target.sendMessageToTarget', { sessionId: e.sessionId, message: JSON.stringify({ id: ++n, method, params }) }).catch(() => {})
    if (e.targetInfo.type === 'worker') await send('Runtime.evaluate', { expression: hook }); await send('Runtime.runIfWaitingForDebugger')
  })
  await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: false }).catch(() => {})
  await page.setViewportSize({ width, height }); const set = (width, height, k) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: k, mobile: false }).catch(() => {}); if (density !== 1) await set(width, height, density)
  let res; try { res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }) } catch (e) { throw new UserError(`${new URL(url).hostname || url} could not be opened: ${e.message.split('\n')[0].replace(/^page\.goto: /, '')}`) }
  const status = res?.status() || 200; if (status === 403 || status === 429) throw new UserError(`${new URL(url).hostname} refuses automated visits (HTTP ${status}). magpie does not work around that; pick another reference.`)
  return { page, scopes, files, close, status, density: set }
}

const guard = (p, ms, other = null) => Promise.race([p.catch(() => other), sleep(ms).then(() => other)])
/** Every canvas in the page, its frames and its workers: [{scope, n, …}], nearest the top first. */
export async function canvases(site) {
  const out = []
  // Side by side: a page can have a dozen workers busy unpacking models, and each may take seconds to answer.
  const lists = await Promise.all(site.scopes().map(async scope => [scope, await guard(scope.evaluate(`globalThis.__mpGl?.list || (() => {${GL_TOOLS}})(); ({ list: globalThis.__mpGl?.list?.() || [], missed: globalThis.__mpGl?.missed })`), 6000)]))
  for (const [scope, r] of lists) for (const c of r?.list || []) out.push({ ...c, scope, worker: !scope.mainFrame && !scope.parentFrame, frame: scope.parentFrame?.() ? scope.url() : undefined })
  // A worker cannot see where its canvas is shown; the page that handed it over can.
  const main = site.page.mainFrame(), handed = (await guard(main.evaluate(() => (window.__mpGl?.handed || []).map(([el]) => ({ ...window.__mpGl.where(el), w: el.width, h: el.height }))), 4000, [])).filter(h => h.inPage)
  for (const c of out) if (c.worker && c.offscreen) { const k = handed.findIndex(h => h.w === c.w && h.h === c.h); const h = handed.splice(Math.max(0, k), 1)[0]; if (h) Object.assign(c, h, { w: c.w, h: c.h }) }
  // Handed over, but nothing is known of it from its worker. Listed all the same, or the numbering would depend on luck.
  const theirs = lists.filter(([s]) => !s.mainFrame && !s.parentFrame).map(l => l[1]), unseen = theirs.some(r => r?.missed) ? 'late' : theirs.some(r => !r) ? 'silent' : theirs.length ? 'idle' : 'gone'
  for (const [i, h] of handed.entries()) out.push({ ...h, n: 1e6 + i, type: 'worker', unseen, frames: 0, worker: true, scope: main })
  return out.sort((a, b) => (a.y ?? 1e9) - (b.y ?? 1e9) || a.n - b.n)
}

const pulse = scope => guard(scope.evaluate(() => (globalThis.__mpGl?.all || []).map(X => [X.frames, X.programs?.size || 0, ...[...(X.tex?.values() || [])].filter(t => !t.gone).reduce((s, t) => [s[0] + 1, s[1] + Math.min(3, t.uploads)], [0, 0])])), 5000, [])
/** Waits until canvases have drawn and no more programs or textures arrive. Counts frames, not seconds: heavy scenes manage two a second here. */
export async function ready(site, { limit = 28000, frames = 4, only } = {}) {
  let last = '', since = Date.now(), seen = {}; const t0 = Date.now()
  while (Date.now() - t0 < limit) {
    const now = (await Promise.all(site.scopes().map(pulse))).flat()
    const key = now.map(q => q.slice(1).join()).join(), drawn = now.filter(q => q[0] > 0), f = now.reduce((s, q) => s + q[0], 0)
    if (key !== last) { last = key; since = Date.now(); seen = f } else if (Date.now() - since > 1600 && (drawn.length ? f - seen >= frames || Date.now() - since > 5000 : Date.now() - t0 > (only ? limit : now.length ? 6000 : 2500))) return { ok: true, drawn: drawn.length }
    await sleep(250)
  }
  return { ok: false }
}

/** Milliseconds this machine needs for one frame of the page's canvases, or null when nothing is drawn. */
export async function pace(site, ms = 1500) {
  const count = async () => (await Promise.all(site.scopes().map(pulse))).flat().reduce((m, q) => Math.max(m, q[0]), 0), a = await count(), t0 = Date.now(); if (!a) return null
  await sleep(ms); const b = await count(); return b > a ? (Date.now() - t0) / (b - a) : null
}
/** Waits until the opened page is past its loader and banners and its first canvases are complete. */
export async function arrive(site, { note = () => {} } = {}) {
  const { page } = site; await settle(page, { quiet: 500, limit: 6000 }); note('settled')
  const loader = await waitForLoader(page, { limit: 20000 }), cleared = await clearOverlays(page); note('past any loader'); await ready(site); note('first canvases ready'); return { loader, cleared }
}
/** Halves the pixel density without a reload, for pages that follow it. Returns whether the canvases became smaller. */
export async function coarser(site, { width, height }) {
  const wide = async () => Math.max(0, ...(await canvases(site)).filter(c => c.inPage).map(c => c.w)), was = await wide(); await site.density(width, height, 0.5)
  await guard(site.page.evaluate(() => window.dispatchEvent(new Event('resize'))), 4000); await sleep(900); if (await wide() < was * 0.75) { await ready(site, { limit: 8000, frames: 3 }); return true } await site.density(width, height, 1); return false
}
/** Scrolls through once, so that canvases further down get made. `still` only finds out how the page scrolls. */
export async function walk(site, { note = () => {}, still = false } = {}) {
  const { page } = site, cleared = []
  const scroll = await findScroller(page); note(`scroller: ${scroll.kind}`); if (still) return { cleared, scroll }; await guard(warmThrough(page, scroll), 25000); cleared.push(...await clearOverlays(page)); note('scrolled through'); await ready(site, { limit: 9000, frames: 2 })
  return { cleared, scroll }
}
/** Some canvases mount only after a few seconds in view. Runs the page's clock ahead there, timers included, until `found` says enough. */
export async function linger(site, scroll, y, { ms = 7000, cap = 5000, found } = {}) {
  const { page } = site, count = () => guard(page.evaluate(() => window.__mpGl.all.length), 3000, 0); await guard(page.evaluate(() => window.__mpGl.hold(false)), 3000); await guard(scrollToY(page, scroll, y, { dwell: 150 }), 9000)
  const before = await count(), t0 = Date.now(); for (let far = 0; far < ms && Date.now() - t0 < cap;) { far += await guard(page.evaluate(cap => window.__mp.fast(1200, { cap }), Math.min(1500, cap)), 6000, 0) || 400; if (await count() > before) { await sleep(300); if (!found || await found()) return true } }
  return found ? found() : (await count()) > before
}
/** Every screen in turn, for a page that has shown no canvas so far. */
export async function search(site, scroll, { height, limit = 30000 } = {}) {
  const t0 = Date.now(); let y = 0; for (; y < scroll.height; y += height * 0.8) { if (Date.now() - t0 > limit) return { to: Math.round(y) }; if (await linger(site, scroll, y, { ms: 3500, cap: 1800 })) return { found: true } } return { all: true }
}

// ---------- what moves a value
/** Runs the page's own clock with the pointer still, moving, and with the wheel turning, so each uniform shows what it listens to. */
export async function listen(site, c, { scroll = true } = {}) {
  const { page } = site, { scope } = c, phase = p => Promise.all(site.scopes().map(s => guard(s.evaluate(p => { if (globalThis.__mpGl) __mpGl.phase = p }, p), 3000))), run = ms => guard(Promise.all([...new Set([scope, page.mainFrame()])].map(s => s.evaluate(([ms, cap]) => globalThis.__mpGl?.run(ms, cap) ?? 0, [ms, cap]))).then(r => r[0]), 9000, 0), go = on => guard(page.evaluate(on => window.__mpGl.hold(!on), on), 3000)
  const cx = Math.max(60, Math.min(1380, (c.x ?? 0) + (c.cw || 800) / 2)), cy = Math.max(60, Math.min(840, (c.top ?? 0) + (c.ch || 600) / 2))
  // Heavy scenes work out only a few frames a second here even undrawn. A handful a phase is enough to see what a value follows.
  let cap = 2500; const t0 = Date.now(); await page.mouse.move(cx, cy); await run(600); const heavy = Date.now() - t0 > 1200; if (heavy) cap = 900; await phase('rest'); const far = await run(2400)
  const x0 = Math.max(4, c.x || 0), x1 = Math.min(1436, (c.x || 0) + (c.cw || 1440)), y0 = Math.max(4, c.top || 0), y1 = Math.min(896, (c.top || 0) + (c.ch || 900))
  await phase('pointer'); for (const [u, v] of [[0.15, 0.3], [0.85, 0.8], [0.7, 0.35]].slice(0, heavy ? 2 : 3)) { await go(true); await page.mouse.move(x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, { steps: 4 }); await run(350) }
  await phase('after'); await go(true); await page.mouse.move(cx, cy, { steps: 3 }); await run(1200)
  if (scroll) { await phase('scroll'); for (const d of heavy ? [480] : [240, 240]) { await go(true); await page.mouse.wheel(0, d); await sleep(120); await run(350) } await phase('after'); await go(true); await page.mouse.wheel(0, -480); await sleep(120); await run(1500) }
  await phase('hold'); return { looped: far > 0 }
}
/** Next to nothing to see: one flat colour, or that with film grain on it. A sparse scene has some tenfold of either. */
export const bare = r => r.spread < 0.012 && r.stuff < 0.003
/** Holds a frame worth looking at: past any intro, so not blank and no longer changing wholesale. Returns the site's own picture of it. */
export async function holdFrame(c, { tries = 5 } = {}) {
  let shot = null, waited = 0
  for (let i = 0; i < tries; i++) {
    const r = await guard(c.scope.evaluate(async ([n, bg]) => { const G = __mpGl, s = await G.next(n); await G.tick(); if (G.gone(n)) return { lost: true }; if (!s) return { none: true }; const m = G.quietly(() => G.sum(s, bg)), was = G.seen?.[n]; (G.seen ??= {})[n] = m; let d = 1; if (was && was.d.length === m.d.length) { d = 0; for (let i = 0; i < m.d.length; i += 4) d += Math.abs(m.d[i] - was.d[i]) + Math.abs(m.d[i + 1] - was.d[i + 1]) + Math.abs(m.d[i + 2] - was.d[i + 2]); d /= (m.d.length / 4) * 765 } G.kept = s; return { spread: m.spread, stuff: m.stuff, alpha: m.alpha, d, grew: was ? m.spread / Math.max(was.spread, 1e-4) : 2 } }, [c.n, c.bg]), 30000, { none: true })
    if (r.lost) throw new Lost(); if (r.none) { if (!i) await guard(c.scope.evaluate(n => __mpGl.stay(n), c.n), 3000); shot = null; break }
    shot = r; if (r.spread > 0.02 && r.d < 0.03 && r.grew < 1.12) break // a dark scene fading in changes little from frame to frame, but its contrast keeps growing
    if (i < tries - 1) waited += await guard(c.scope.evaluate(() => __mpGl.run(1500, 2500)), 9000, 0)
  }
  const png = shot && await guard(c.scope.evaluate(bg => __mpGl.png(__mpGl.on(__mpGl.kept, bg)), c.bg), 15000)
  return { png: png && Buffer.from(png, 'base64'), spread: shot?.spread ?? null, bare: !!shot && bare(shot), growing: shot?.grew > 1.12 && shot.d !== 1, waited: Math.round(waited) }
}

// ---------- putting it into words
const near = (a, b, t = 0.02) => Math.abs(a - b) <= Math.abs(b) * t + 1e-6
export function inputOf(u, c) {
  const v = u.value || [], b = u.by || {}, rest = b.rest, moved = p => b[p] && b[p].changed > 0
  if (/^mat/.test(u.type) || /^mat/.test(u.type || '')) return { kind: 'matrix', moves: ['rest', 'pointer', 'scroll'].filter(moved).filter((p, _, a) => p === 'rest' || !a.includes('rest')) }
  if (rest && rest.changed > 0) {
    if (u.type === 'float') { const s = rest.s.filter((q, i, a) => !i || q[0] > a[i - 1][0]), up = s.slice(1).map((q, i) => q[1] - s[i][1]).filter(x => x), sign = Math.sign(up[0]), back = up.filter(x => Math.sign(x) !== sign).length
      // A clock runs one way at one pace. It may start again from the beginning now and then.
      if (up.length > 4 && back <= up.length * 0.1) { let from = s.length - 1; while (from > 0 && Math.sign(s[from][1] - s[from - 1][1] || sign) === sign) from--; const r = s.slice(from), [t0, v0] = r[0], [t1, v1] = r.at(-1), pace = (v1 - v0) / (t1 - t0 || 1); if (r.length > 4 && r.every(([t, v]) => Math.abs(v - v0 - pace * (t - t0)) <= Math.abs(v1 - v0) * 0.12) && (pace > 2e-6 || pace < -1e-5)) return { kind: 'time', perSecond: pace * 1000 } } }
    return { kind: 'animated' }
  }
  if (u.type === 'vec2' || u.type === 'vec3' || u.type === 'vec4' || u.type === 'ivec2') { const pairs = [[c.w, c.h], [c.cw, c.ch], [1440, 900], ...(c.sizes || [])]; if (pairs.some(([w, h]) => w > 4 && h > 4 && ((near(v[0], w) && near(v[1], h)) || (near(v[0], 1 / w) && near(v[1], 1 / h)) || (u.type !== 'vec2' && near(v[2], w) && near(v[3], h))))) return { kind: 'size' } }
  if (u.type === 'float' && [c.w, c.h, c.cw, c.ch].some(q => q > 40 && near(v[0], q, 0.002))) return { kind: 'size' }
  const p = moved('pointer'), q = moved('scroll'); if (p || q) return { kind: p && q ? 'pointer and scroll' : p ? 'pointer' : 'scroll' }
  return null
}

const area = d => (d.view ? d.view[2] * d.view[3] : 0)
/** Names a piece of geometry from the numbers in its buffers. */
export function shapeOf(d) {
  const real = (d.geo || []).filter(g => !g.fixed && g.axes && !g.div), pts = Math.max(0, ...real.map(g => g.points)), pos = real.find(g => /pos|vert/i.test(g.name)) || real.find(g => g.size === 3) || real[0], many = d.instances > 1 ? ` x${d.instances} instances` : ''
  if (d.k === 'blit') return { kind: 'copy', text: 'copy' }
  if (d.mode === 0) return { kind: 'points', text: `${(d.count * (d.instances || 1)).toLocaleString('en')} points` }
  if (/^[123]$/.test(d.mode)) return { kind: 'lines', text: `${d.count} line vertices${many}` }
  const tris = Math.round(d.mode === 4 ? d.count / 3 : Math.max(0, d.count - 2)); if (!real.length) return { kind: d.count <= 6 ? 'quad' : 'made', text: d.count <= 6 ? 'quad' : `${tris} triangles numbered in the shader${many}`, tris }
  if (pts <= 6 && tris <= 2) return { kind: 'quad', text: `quad${many}` }
  // A regular sheet: the points fill every crossing of two axes.
  for (const g of real) for (let a = 0; a < g.axes.length; a++) for (let b = a + 1; b < g.axes.length; b++) { const p = g.axes[a].distinct, q = g.axes[b].distinct; if (p > 2 && q > 2 && near(p * q, g.points, 0.002) && near(g.points, Math.max(...real.map(x => x.points)), 0.02) && g.count >= g.points) return { kind: 'sheet', text: `sheet of ${Math.max(p, q)}x${Math.min(p, q)} points${many}`, tris } }
  if (pos?.axes?.length >= 3) { if (pos.axes.slice(0, 3).every(a => a.distinct <= 2)) return { kind: 'box', text: `box${many}`, tris }; if (pos.far > 0 && near(pos.near, pos.far, 0.01)) return { kind: 'sphere', text: `sphere, ${tris} triangles${many}`, tris } }
  return { kind: 'model', text: `model, ${tris.toLocaleString('en')} triangles${many}`, tris }
}

const FORMAT = { 34842: 'half float', 34836: 'float', 6407: '', 6408: '', 32856: '', 35907: 'sRGB', 33189: 'depth', 33190: 'depth', 35898: 'packed float', 33325: 'half float, 1 channel', 33327: 'half float, 2 channels' }
export const sizeText = t => `${t.w}x${t.h}${FORMAT[t.format] ? ` ${FORMAT[t.format]}` : ''}`
const BLEND = f => { if (!f) return null; const [s, d] = f.f; return d === 1 ? 'adds light' : (d === 771 && (s === 770 || s === 1)) ? 'over' : s === 774 || d === 768 ? 'multiplies' : s === 1 && d === 0 ? null : 'mixed' }

/** What a texture is for: something the frame made, a picture, a video, a table of colours, noise. */
export function textureKind(t) {
  if (t.rendered) return 'frame'; if (t.from === 'video') return 'video'; if (t.w <= 4 && t.h <= 4) return 'blank'
  if (t.target === 34067) return 'surroundings'; if (t.target === 32879) return 'volume'
  if (/lut|palette|gradient|ramp|noise/i.test(t.url || '')) return /noise/i.test(t.url) ? 'noise' : 'palette'
  if (Math.min(t.w, t.h) <= 8 && Math.max(t.w, t.h) <= 2048) return Math.max(t.w, t.h) < 16 ? 'blank' : Math.min(t.w, t.h) <= 2 && !/float/.test(FORMAT[t.format] || '') ? 'palette' : 'table'; if (t.from === 'data' && !t.url && t.uploads > 6) return 'data'
  if (/canvas/i.test(t.from || '')) return 'drawn'; return 'picture'
}

/** Which engine drew it, from what it leaves behind rather than from file names. */
export async function engineOf(c, D, files) {
  const g = c.frame || c.worker ? {} : await guard(c.scope.evaluate(() => ({ three: window.__THREE__, pixi: !!(window.PIXI || window.__PIXI_APP__ || window.__PIXI_RENDERER__), babylon: window.BABYLON?.Engine?.Version, unicorn: !!window.UnicornStudio || !!document.querySelector('[data-us-project],[data-us-initialized]'), spline: !!document.querySelector('spline-viewer'), paper: !!document.querySelector('[data-paper-shader]'), pc: !!window.pc?.version, unity: !!window.createUnityInstance, gsap: !!window.gsap })), 3000, {})
  const src = D ? D.programs.map(p => p.vs + p.fs).join('\n') : '', names = new Set((D?.programs || []).flatMap(p => p.uniforms.map(u => u.name))), attr = new Set((D?.programs || []).flatMap(p => p.attributes || []))
  const extra = files.get('model')?.size && [...files.get('model')].some(f => /splinecode/i.test(f)) ? 'Spline on ' : ''
  if (c.engine && !/true|false/.test(c.engine)) return extra + c.engine; if (files.get('rive')?.size && !src) return 'Rive'
  if (g.unicorn || (names.has('uArtboardResolution') && attr.has('aVertexPosition'))) return 'Unicorn Studio (curtains.js underneath)'; if (g.paper || /u_worldWidth|u_originX/.test(src)) return 'Paper Shaders'
  if (/#define SHADER_NAME|#define HIGH_PRECISION[\s\S]*uniform mat4 modelViewMatrix/.test(src)) return `${extra}three.js${g.three ? ` r${g.three}` : ''}`
  if (attr.has('aVertexPosition') && names.has('uMVMatrix')) return 'curtains.js'; if (g.babylon) return `Babylon.js ${g.babylon}`; if (g.pixi || (names.has('uProjectionMatrix') && names.has('uWorldTransformMatrix')) || (names.has('projectionMatrix') && names.has('uSamplers'))) return 'PixiJS'
  if (g.pc || names.has('matrix_viewProjection')) return 'PlayCanvas'; if (names.has('modelViewMatrix') && !g.three) return 'OGL or similar small library'; if ([...names].some(n => /^_[0-9a-f]{2,4}$/i.test(n))) return 'regl or generated code'
  return D ? 'no known library: raw WebGL or a small one of their own' : null
}

/** The whole reading of one held frame: passes, programs, textures, uniforms sorted into inputs and controls. */
export function understand(D, c) {
  const progs = new Map(), sizes = [...new Set(D.draws.filter(d => d.target?.w).map(d => `${d.target.w}x${d.target.h}`))].map(s => s.split('x').map(Number)), view = { ...c, w: D.w, h: D.h, sizes }, tex = new Map(D.textures.map(t => [t.id, { ...t, kind: textureKind(t) }]))
  for (const p of D.programs) {
    const opts = {}, stages = { vertex: safe(() => parse(p.vs, opts)), fragment: safe(() => parse(p.fs, opts)) }, uniforms = p.uniforms.filter(u => !/^gl_/.test(u.name)).map(u => ({ ...u, input: u.target || /^sampler/.test(u.type) ? null : inputOf(u, view) })), clocks = new Set(uniforms.filter(u => u.input?.kind === 'time').map(u => u.name))
    for (const u of uniforms) u.roles = safe(() => roles(stages, u.name.split(/[.[]/)[0], { clocks, field: /\.(\w+)$/.exec(u.name)?.[1] || null })) || []
    const names = new Set(uniforms.map(u => u.name.split(/[.[]/)[0]))
    progs.set(p.id, { id: p.id, stages, uniforms, unsettled: [stages.vertex, stages.fragment].flatMap(q => (q && safe(() => unsettled(q))) || []), vs: p.vs, fs: p.fs, trimmed: { vertex: stages.vertex && trim(stages.vertex), fragment: stages.fragment && trim(stages.fragment) }, outline: { vertex: stages.vertex ? outline(stages.vertex, names) : [], fragment: stages.fragment ? outline(stages.fragment, names) : [] } })
  }
  // One pass is everything drawn into the same picture before the target changes.
  const passes = [], into = d => (d.screen ? 'screen' : d.target?.tex || JSON.stringify(d.target)), alone = i => into(D.draws[i]) !== (D.draws[i - 1] && into(D.draws[i - 1])) && into(D.draws[i]) !== (D.draws[i + 1] && into(D.draws[i + 1]))
  D.draws.forEach((d, i) => { const key = into(d), last = passes.at(-1), full = d.k !== 'blit' && shapeOf(d).kind === 'quad' && (!d.depth || alone(i)) && !!d.textures?.some(t => tex.get(t.tex)?.kind === 'frame'); if (last?.key === key && last.full === full && (!full || last.program === d.program)) last.draws.push(d); else passes.push({ key, full, program: d.program, screen: d.screen, target: d.target, draws: [d] }) })
  for (const p of passes) { p.materials = new Map(); for (const d of p.draws) { const m = p.materials.get(d.program) || { program: d.program, draws: [], shape: shapeOf(d), blend: BLEND(d.blend), area: area(d), textures: new Map() }; m.draws.push(d); for (const t of d.textures || []) m.textures.set(t.tex, t.name); p.materials.set(d.program, m) } p.from = [...new Set(p.draws.flatMap(d => (d.textures || []).filter(t => tex.get(t.tex)?.kind === 'frame').map(t => t.tex)))] }
  // How near a pass is to the finished picture, and how much of it it can cover. Says what to look at first when redrawing is slow.
  const full = D.w * D.h || 1, near = new Map(), reach = (i, k) => { if (near.has(i) && near.get(i) >= k) return; near.set(i, k); for (const t of passes[i].from) for (let j = i - 1; j >= 0; j--) if (passes[j].target?.tex === t && !passes[j].screen) { reach(j, k * 0.8); if (passes[j].full) break } }
  passes.forEach((p, i) => { if (p.screen) reach(i, 1) }); passes.forEach((p, i) => { const s = p.screen ? 1 : Math.min(1, (p.target?.w || 1) * (p.target?.h || 1) / full); p.worth = (near.get(i) || 0.02) * Math.max(0.02, s); p.copy = p.full && copies(progs.get(p.program)) })
  return { ...D, passes, programs: progs, textures: tex }
}
/** A shader that only hands on what it was given: one texture read and nothing to set. */
const copies = P => !!P && P.uniforms.every(u => /^(sampler|mat)/.test(u.type) || !u.roles?.length) && ((P.trimmed.fragment || '').replace(/\/\/.*$/gm, '').split(/\bmain\s*\(/)[1] || '').replace(/\s+/g, ' ').length < 160 && (P.trimmed.fragment.match(/\btexture\w*\s*\(/g) || []).length === 1
const safe = f => { try { return f() } catch { return null } }
