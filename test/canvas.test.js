import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { fileURLToPath } from 'node:url'
import { size } from '../src/core/image.js'
import { join, neutral, sig } from '../src/core/gl-ablate.js'
import { outline, parse, roles, trim, unsettled } from '../src/core/gl-glsl.js'
import { GL_HOOK } from '../src/core/gl-hook.js'
import { privateBrowser } from '../src/core/browser.js'
import { Store } from '../src/core/store.js'
import { seen, shares, study } from '../src/core/gl.js'
import { reason } from '../src/commands/canvas.js'
import { cropOf, cropText } from '../src/core/crop.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url)), FIX = path.join(ROOT, 'test/fixtures/canvas'), home = mkdtempSync(path.join(tmpdir(), 'magpie-canvas-')), store = new Store(home), at = name => path.join(FIX, name + '.html')
const run = (...args) => new Promise(done => { const p = spawn(process.execPath, [path.join(ROOT, 'bin/magpie.js'), ...args], { env: { ...process.env, MAGPIE_HOME: home } }); let out = '', err = ''; p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d }); p.on('close', code => done({ code, out, err })) })
const ask = async (...args) => { const r = await run('canvas', ...args, '--json'); assert.equal(r.code, 0, r.err); return JSON.parse(r.out) }
// The reason comes first, so that a log that is cut off still has it. With a long limit, a slow machine gets to everything as well.
const canvas = async (...args) => { const d = await ask(...args, '--limit', '400'); assert.ok(d.passes || d.drawing, `${d.why || 'no reason given'} [${args.slice(1).join(' ')}]`); return d }
/** Where every control went, for the message of a failed check: one that is not ranked has to be somewhere else. */
const where = d => JSON.stringify({ ranked: d.decisions.map(q => [q.title, q.to, ...(q.like || []).map(l => l.title)]), notPictured: d.notPictured, noEffect: d.noEffect, onlyHides: d.onlyHides, notTried: d.notTried, notes: d.notes })
// Pages mostly wait, so they are read side by side.
const jobs = {}
before(async () => {
  store.write({ name: 'sheet', url: 'https://example.com', decisions: [{ id: 'd1' }], mine: 'keep this' }, 'refs', 'sheet', 'ref.json')
  jobs.sheet = canvas(at('sheet'), '--as', 'sheet'); jobs.sheet.catch(() => {}); await new Promise(r => setTimeout(r, 1500)) // the first one starts the browser
  Object.assign(jobs, { shut: canvas(at('places'), '--on', '#shut', '--as', 'shut', '--film', 'none'), worker: canvas(at('places'), '--on', '#w', '--as', 'worker', '--film', 'none'), later: canvas(at('places'), '--on', '#later', '--as', 'later', '--quick'), slice: canvas(at('places'), '--on', '#slice', '--as', 'slice', '--quick'), once: canvas(`file://${at('lost')}?once`, '--as', 'once', '--quick'), lost: ask(at('lost'), '--as', 'lost', '--quick') })
  Object.assign(jobs, { shelf: canvas(at('shelf'), '--as', 'shelf', '--film', 'none'), twice: canvas(`file://${at('shelf')}?twice`, '--as', 'twice', '--film', 'none'), begins: canvas(`file://${at('shelf')}?dark=22000`, '--as', 'begins', '--film', 'none', '--max', '2'), black: run('canvas', `file://${at('shelf')}?dark=900000`, '--as', 'black', '--film', 'none') })
  jobs.flat = run('open', at('places'), '--as', 'places').then(r => { assert.equal(r.code, 0, r.err); const s = store.read('sessions', 'places', 'session.json').sections.find(q => q.y > 1300 && q.y < 1600); return canvas(s.handle, '--film', 'none') }); jobs.gone = jobs.flat.then(() => run('canvas', 'e9999', '--session', 'places')); jobs.none = run('canvas', at('none')); jobs.wrong = run('canvas', at('places'), '--on', '#nowhere')
  for (const j of Object.values(jobs)) j.catch(() => {})
})
after(async () => { await run('close'); rmSync(home, { recursive: true, force: true }) })

// ---------- where the frame cuts a drawing off
const drawn = (shapes, ground = '#fff') => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="${ground}"/>${shapes}</svg>`)).png().toBuffer()
test('says which sides cut a drawing off, and where along them', async () => {
  const ribbon = await cropOf(await drawn('<path d="M160 -10H320L420 80V160Z" fill="#c36"/>')); assert.deepEqual(Object.keys(ribbon.sides), ['top', 'right']); assert.ok(Math.abs(ribbon.sides.top[0][0] - 0.45) < 0.02 && Math.abs(ribbon.sides.top[0][1] - 0.83) < 0.02, JSON.stringify(ribbon)); assert.match(cropText(ribbon), /cuts it off at the top \(4\d-8\d% across\) and the right \(\d+-7\d% down\), so it seems to go on outside\. It stays clear of the bottom and the left/)
  const free = await cropOf(await drawn('<circle cx="200" cy="100" r="60" fill="#e8b"/>', '#101418')); assert.deepEqual(free.sides, {}); assert.match(cropText(free), /stands free/)
  const full = await cropOf(await drawn('<defs><linearGradient id="g" y2="1"><stop stop-color="#04f"/><stop offset=".5" stop-color="#fd2"/><stop offset="1" stop-color="#f27"/></linearGradient></defs><rect width="400" height="200" fill="url(#g)"/>')); assert.ok(full.fills); assert.match(cropText(full), /fills its frame/)
  assert.equal(cropText(await cropOf(await drawn(''))), null, 'an empty picture has nothing to cut'); const twice = await cropOf(await drawn('<path d="M40 -5h60v205h-60zM240 -5h60v205h-60z" fill="#286"/>')); assert.equal(twice.sides.top.length, 2); assert.match(cropText(twice), /the top \(2 places, 10-75% across\)/)
})
test('looks at a drawing through the window a visitor sees it in', async () => {
  const d = await jobs.slice; assert.deepEqual([d.crop.seen.x, d.crop.seen.w, d.crop.seen.h].map(v => +v.toFixed(2)), [0.31, 0.63, 0.75]); assert.deepEqual(Object.keys(d.crop.sides), ['left'], JSON.stringify(d.crop)) // whole on its own canvas, cut by the box around it
})

// ---------- reading shaders
const FRAG = `precision highp float;
#define TWO 2.
#ifdef NOT_HERE
float hidden(float x) { return x; }
#endif
varying vec2 w; uniform float a, b, c, d, e, f, g, h, i, z; uniform sampler2D t;
float unused(float x) { return x * 3.; }
float grain(vec2 p) { return fract(sin(dot(p, vec2(12.1, 78.2))) * 4371.5); }
float curve(float x, float k) { return pow(x, k); }
void main() {
  vec3 col = texture2D(t, w).rgb;
  float bright = dot(col, vec3(.21, .71, .07));
  col = mix(vec3(bright), col, a);
  col = (col - .5) * b + .5;
  col += c * (grain(w) - .5);
  col *= curve(w.y, d);
  col += sin(w.x * e + z * f) * TWO;
  col *= (texture2D(t, w.yx).r - 1.) * i + 1.;
  if (w.x > g) col *= 1. - h;
  gl_FragColor = vec4(col, 1.);
}`
test('works out what a value does from how it is used, whatever it is called', () => {
  const stages = { vertex: null, fragment: parse(FRAG, {}) }, role = n => { const r = roles(stages, n, { clocks: new Set(['z']) }); return [r[0]?.role, r[0]?.at] }
  assert.deepEqual(role('a'), ['keep', 1]); assert.deepEqual(role('b'), ['gain', 1]); assert.deepEqual(role('c'), ['amount', 0]); assert.deepEqual(role('i'), ['amount', 0]); assert.deepEqual(role('d'), ['exponent', 1]) // through a function's own parameter
  assert.deepEqual(role('e'), ['frequency', 0]); assert.equal(role('f')[0], 'rate'); assert.ok(['switch', 'edge'].includes(role('g')[0])); assert.deepEqual(role('h'), ['amount', 1]) // 1 - h: at 1 nothing is left of the factor
})
test('keeps only the code that main reaches', () => {
  const P = parse(FRAG, {}), text = trim(P), rows = outline(P, new Set(['a', 'd'])); assert.match(text, /float curve/); assert.doesNotMatch(text, /unused|hidden/); assert.equal(rows[0].fn, 'main'); assert.ok(rows.some(r => r.does.includes('random hash'))); assert.ok(!rows.some(r => r.fn === 'unused'))
  assert.deepEqual(unsettled(P), []); assert.deepEqual(unsettled(parse('uniform float x; float never(float q) { return clamp(1., 0., q); } void main() { gl_FragColor = vec4(clamp(0., 1., x), clamp(x, 0., 1.), clamp(never(1.), -2., x), 1.); }', {})), ['clamp(0, 1, x)'])
  const long = 'precision highp float;uniform float a;' + 'float k(float x){float y=x*2.;for(int i=0;i<3;i++){y+=.1;}return y;}'.repeat(1) + 'void main(){float v=k(a);' + 'v+=.01;'.repeat(40) + 'gl_FragColor=vec4(v);}', nice = trim(parse(long, {})); assert.ok(nice.split('\n').length > 40); assert.match(nice, /for \(int i=0;i<3;i\+\+\)|for\(int i=0;i<3;i\+\+\)/) // one long line becomes readable, loops stay whole
})
test('neutral values take the effect away without blanking or switching things on', () => {
  const u = (role, value, extra = {}) => ({ name: 'q', type: 'float', value, roles: [{ role, at: { amount: 0, exponent: 1, gain: 1, switch: 0 }[role], k: 1, c: 0, stage: 'fragment' }], ...extra })
  assert.equal(neutral(u('amount', [0.4])).tries[0], 0); assert.equal(neutral(u('exponent', [3])).tries[0], 1); assert.ok(neutral(u('exponent', [1])).none || !neutral(u('exponent', [1])).tries.length); assert.ok(neutral(u('switch', [0])).none); assert.equal(neutral(u('switch', [1])).tries[0], 0)
  assert.equal(join(['u_bendX', 'u_bendY']), 'u_bendX/Y'); assert.equal(sig(0.00004), '0.00004') // a small speed is not zero
})
test('a longer limit is spent on trying more, not only on films', () => {
  assert.deepEqual(shares(105000, 90000), { weigh: 20000, trials: 54000 }); const long = shares(240000, 220000); assert.ok(long.trials > 130000 && long.weigh > 40000, JSON.stringify(long))
  assert.deepEqual(shares(105000, 3000), { weigh: 5000, trials: 10000 }, 'a little is always tried'); assert.ok(shares(60000, 50000).trials <= 30000)
})
test('numbers the canvases people can see and sets the helpers apart', () => { const big = { inPage: true, cw: 300, ch: 200, opacity: 1, frames: 3 }, { shown, hidden } = seen([{ ...big }, { ...big, inPage: false }, { ...big, cw: 1, ch: 1 }, { ...big }]); assert.deepEqual(shown.map(c => c.id), ['c1', 'c2']); assert.equal(hidden.length, 2) })

// ---------- reading canvases
test('undoes a two-pass drawing one control at a time, though its names say nothing', async () => {
  const d = await jobs.sheet, to = Object.fromEntries(d.decisions.map(q => [q.title, q.to])), img = f => path.join(home, 'refs/sheet', f)
  assert.equal(d.passes.length, 2); assert.match(d.passes[0].draws[0].shape, /49x17/); assert.ok(d.passes[1].whole)
  assert.equal(d.noise.changed, 0); assert.equal(d.noise.distance, 0); assert.ok(d.matchesSite.changed < 0.002, `${d.matchesSite.changed}`)
  assert.equal(to.a, '0', where(d)); assert.equal(to.b, '1', where(d)); assert.equal(to.c, '0'); assert.equal(to.d, '0'); assert.equal(to.e, '0'); assert.ok(!('g' in to) && d.leftAlone.some(q => q.name === 'g'), 'already neutral'); assert.ok(d.decisions.some(q => q.kind === 'texture')); assert.ok(d.decisions.some(q => q.kind === 'pass' || q.like?.some(l => /^pass/.test(l.title))), 'leaving out the grain pass is the same as taking out all its grain')
  const inputs = Object.fromEntries(d.programs.flatMap(p => p.uniforms).filter(u => u.input).map(u => [u.name, u.input.kind])); assert.equal(inputs.t0, 'time'); assert.match(inputs.m, /pointer/)
  assert.ok(d.films.time.at(-1).changed > 0.01); assert.ok(d.films.pointer.some(f => f.changed > 0.002))
  for (const f of [...d.sheets, d.time, d.pointer, d.original, ...d.shaders.map(s => s.file), ...d.decisions.map(q => q.pair.without)]) assert.ok(existsSync(img(f)), f); assert.ok((await size(readFileSync(img(d.sheets[0])))).width <= 1600)
  assert.doesNotMatch(readFileSync(img('canvas/p1.glsl'), 'utf8'), /neverUsed/)
  const ref = store.read('refs', 'sheet', 'ref.json'); assert.equal(ref.mine, 'keep this'); assert.deepEqual(ref.decisions, [{ id: 'd1' }]); assert.equal(ref.canvas.read, 'c1')
})
test('reaches a closed shadow root and a worker', async () => {
  const [a, b] = await Promise.all([jobs.shut, jobs.worker]); assert.equal(a.canvases.find(c => c.id === a.read).shadow, 'closed'); assert.ok(b.canvases.find(c => c.id === b.read).worker)
  for (const d of [a, b]) { assert.equal(d.type, 'webgl'); assert.equal(d.noise.changed, 0); const k = [...d.decisions, ...d.onlyHides].find(q => q.title === 'k'); assert.ok(k.to === '1' || d.onlyHides.includes(k), 'at 0 nothing would be left'); assert.ok(d.decisions.some(q => q.kind === 'colour')) }
})
test('controls that only hide the drawing or turn it over are named in passing, not ranked', async () => {
  const d = await jobs.shelf, only = Object.fromEntries(d.onlyHides.map(t => [t.title, t])), top = d.decisions.flatMap(q => [q, ...(q.like || [])]).map(q => q.title), text = JSON.stringify(d.onlyHides)
  assert.equal(only.h?.how, 'hides', text); assert.equal(only.u?.flip, 'upside down', text); assert.equal(only.r?.flip, 'only the red, upside down', text)
  for (const k of ['h', 'u', 'r']) assert.ok(!top.includes(k), `${k} is ranked: ${top}`)
  for (const k of ['k', 's']) { assert.ok(top.includes(k), `${k} is missing from ${top}`); assert.ok(!only[k], text) } // k makes it far darker, but everything is still there
})
test('a page that draws some frames twice has not moved its controls', async () => {
  const d = await jobs.twice, once = await jobs.shelf, all = q => [...new Set([...q.decisions.flatMap(t => [t, ...(t.like || [])]), ...q.onlyHides].map(t => t.title))].filter(t => !/^pass/.test(t)).sort() // the frame it keeps may be one of the doubled ones, with twice the passes
  assert.deepEqual(all(d), all(once), where(d)); assert.deepEqual(d.programs.flatMap(p => p.uniforms).filter(u => u.input).map(u => u.name), [])
})
test('waits once more for a scene that has not begun, and says so when it never does', async () => {
  const d = await jobs.begins, found = d.decisions.map(q => q.title), black = await jobs.black
  assert.equal(d.passes.length, 2, 'read before it began: the shelves are not drawn yet'); assert.match(JSON.stringify(d.passes[0].draws), /"?30/)
  // A slow machine may run out of time before it gets to k. Then it has to say that something is left.
  assert.ok(found.includes('k') || d.notTried > 0 || d.notPictured.some(t => t.title === 'k'), `k is missing without a word: ${where(d)}`)
  assert.equal(black.code, 0, black.err); assert.match(black.out, /BUT this frame is nearly one flat colour/); assert.doesNotMatch(black.out, /only hide or flip/) // there is nothing there to hide
})
test('never takes a canvas that lost its context for a blank one', async () => {
  const [once, lost] = await Promise.all([jobs.once, jobs.lost]); assert.equal(once.passes.length, 1); assert.ok(once.notes.some(n => /second one/.test(n)), once.notes.join(' '))
  assert.match(lost.why, /lost its graphics context twice/); assert.ok(lost.lost && !lost.original && !lost.passes && !lost.decisions.length)
})
test('a page that does not answer in time is called busy, not empty', async () => {
  const browser = await privateBrowser(), look = (file, o) => study(browser, 'file://' + file, { quick: true, films: [], ...o })
  try {
    const busy = await look(at('shelf'), { patience: 1 }); assert.equal(busy.never, undefined); assert.equal(busy.busy, true); assert.match(reason(busy), /did not answer in time/); assert.doesNotMatch(reason(busy), /never/)
  } finally { await browser.close() }
})
test('what a page sends a worker waits for the recorder, and arrives as it was sent', async () => {
  const browser = await privateBrowser()
  try {
    const p = await browser.newPage(); await p.addInitScript(GL_HOOK); await p.goto('file://' + at('none'))
    const r = await p.evaluate(async () => {
      const url = URL.createObjectURL(new Blob([`onmessage = ({ data: d }) => postMessage(d.canvas ? 'canvas ' + d.canvas.width : d.bytes ? 'bytes ' + new Uint8Array(d.bytes)[1] : d.word)`])), got = [], w = new Worker(url), wait = ms => new Promise(r => setTimeout(r, ms)); w.onmessage = e => got.push(e.data)
      const note = { word: 'first' }, bytes = new Uint8Array([4, 7]).buffer, c = Object.assign(document.createElement('canvas'), { width: 30 }).transferControlToOffscreen(); let refused = null
      w.postMessage(note); note.word = 'changed later'; w.postMessage({ bytes }, [bytes]); w.postMessage({ canvas: c }, { transfer: [c] }); try { w.postMessage(() => {}) } catch (e) { refused = e.name }
      await wait(400); const early = got.length, given = bytes.byteLength; __mpGl.hooked(url, __mpGl.made(url)); for (let i = 0; i < 100 && got.length < 3; i++) await wait(50); w.postMessage({ word: 'after' }); for (let i = 0; i < 100 && got.length < 4; i++) await wait(50)
      return { early, given, refused, got, same: w instanceof Worker && w.constructor === Worker }
    })
    assert.deepEqual(r, { early: 0, given: 0, refused: 'DataCloneError', got: ['first', 'bytes 7', 'canvas 30', 'after'], same: true })
  } finally { await browser.close() }
})
test('waits for a canvas that mounts only after seconds in view', async () => { const d = await jobs.later; assert.equal(d.canvases.find(c => c.id === d.read).element, 'canvas#late'); assert.equal(d.passes.length, 1) })
test('takes a handle, reads a 2D drawing, and says when there is nothing', async () => {
  const [none, wrong, d, gone] = await Promise.all([jobs.none, jobs.wrong, jobs.flat, jobs.gone])
  assert.equal(none.code, 0, none.err); assert.match(none.out, /no visible canvas/); assert.equal(wrong.code, 1); assert.match(wrong.err, /Nothing on the page matches "#nowhere".*c1/)
  assert.equal(gone.code, 1); assert.match(gone.err, /There is no e9999 on this page as it was last loaded\. For new handles: magpie look/)
  assert.equal(d.type, '2d'); assert.equal(d.drawing.ops.stroke, 14); assert.ok(d.decisions.some(q => q.title === 'line width')); assert.equal(d.noise.changed, 0)
})

test('the example shader move stands still when asked to, and falls back without WebGL', async () => {
  const browser = await privateBrowser(), file = path.join(ROOT, 'examples/moves/light-from-the-squeeze.html')
  try {
    const open = async (o, before) => { const c = await browser.newContext({ viewport: { width: 900, height: 700 }, ...o }), p = await c.newPage(); if (before) await p.addInitScript(before); await p.goto('file://' + file); return p }, look = p => p.evaluate(() => document.querySelector('canvas').toDataURL().length + document.querySelector('canvas').toDataURL().slice(-400))
    const still = await open({ reducedMotion: 'reduce' }), a = await look(still); await still.hover('.cloth', { position: { x: 40, y: 100 } }); await still.waitForTimeout(250); assert.equal(await look(still), a)
    const plain = await open({}, () => { HTMLCanvasElement.prototype.getContext = () => null }); assert.deepEqual(await plain.evaluate(() => { const b = document.querySelector('.cloth'); return [b.className, getComputedStyle(b.querySelector('canvas')).display, /gradient/.test(getComputedStyle(b).backgroundImage)] }), ['cloth plain', 'none', true])
  } finally { await browser.close() }
})
