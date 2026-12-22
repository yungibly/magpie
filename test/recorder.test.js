import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bezier, fitCurve, namedCurve, readEasing, spring } from '../src/core/behaviour-easing.js'
import { certainty, curveText, fitText, lasts, recipe, stagger, staggerText } from '../src/core/behaviour-recipe.js'
import { RECORDER } from '../src/core/behaviour-record.js'
import { inBrowser, near } from './fixtures/behaviour/harness.js'

/** Samples of a curve the way a browser would show them: on frames, rounded, still before and after. */
const film = (fn, { ms, fps = 60, start = 213, digits = 3, jitter = 0 }) => { const out = [], step = 1000 / fps; for (let t = 0, i = 0; t < start + ms + 300; t += step * (1 + jitter * ((i++ * 7) % 5 - 2) / 2)) out.push({ t, v: +(100 * fn(Math.max(0, t - start))).toFixed(digits) }); return out }

test('curves are recovered from frames: named, custom and sprung, at a full and a poor frame rate', () => {
  for (const fps of [60, 24]) for (const jitter of [0, 0.6]) {
    for (const [ms, name] of [[300, 'ease'], [500, 'ease-in-out'], [400, 'linear'], [900, 'expo.out'], [700, 'power3.out'], [1200, 'power2.inOut']]) {
      const c = namedCurve(name), f = fitCurve(film(t => c(Math.min(1, t / ms)), { ms, fps, jitter })), at = `${name} at ${fps}fps`
      if (!f.sure) { assert.ok(fps < 60, `${at} should be certain`); continue }
      near(f.duration, ms, ms * 0.04, at); assert.ok(f.error < 0.01, `${at} missed by ${f.error}`)
      const g = namedCurve(f.name) || readEasing(f.css, f.duration).fn; for (let k = 0.1; k < 1; k += 0.1) near(g(k), c(k), 0.03, `${at} read as ${f.name}, at ${k}`)
    }
    const b = bezier(0.7, 0.1, 0.1, 1), f = fitCurve(film(t => b(Math.min(1, t / 700)), { ms: 700, fps, jitter })); near(f.duration, 700, 45, 'a custom curve')
    const s = fitCurve(film(t => spring(170, 26)(t / 1000), { ms: 1600, fps, jitter })); assert.equal(s.kind, 'spring'); near(s.stiffness, 170, 9, 'stiffness'); near(s.damping, 26, 1.5, 'damping')
  }
})
test('a curve seen in too few frames is never called certain', () => {
  const s = spring(170, 26), late = [[0, 0], [600, 0], [733, 97.7], [837, 98.4], [924, 99.8], [981, 99.92], [1050, 99.94], [1100, 100], [1150, 100]].map(([t, v]) => ({ t, v }))
  assert.equal(fitCurve(late).sure, false)
  assert.equal(fitCurve(film(t => s(t / 1000), { ms: 1400, fps: 3 })).sure, false)
})
test('a recording that was cut off, or drawn too slowly to time a script, never claims a fitted curve', () => {
  const facts = { 0: { h: 'e1', path: 'body>i', name: 'i.box', tag: 'i', text: '', order: 0, ix: 0, sib: 1, box: [0, 0, 50, 50], inView: true } }
  const read = (step, until, long = 1500, lead = 0) => { const frames = [...Array.from({ length: lead }, (_, i) => 1000 - (lead - i) * 16.7), ...Array.from({ length: Math.ceil(until / step) + 1 }, (_, i) => 1000 + i * step)], y = t => 100 * (1 - Math.min(1, Math.max(0, t - 1200) / long)) ** 3
    return recipe({ t0: 1000, frames, ticks: frames, anims: [], classes: [], texts: [], tweens: [], scrolls: [[1000, 0]], io: [], facts, dropped: 0, vh: 900, series: [{ el: 0, p: { transform: frames.filter((t, i) => !i || y(t) !== y(frames[i - 1])).map(t => [t, `translateY(${y(t).toFixed(3)}px)`, 0]) } }] }) }, one = (...a) => { const r = read(...a); assert.deepEqual([r.once.length, r.loops.length], [1, 0], 'one move, not a loop'); return r.once[0] }
  const whole = one(16.7, 3000), cut = one(16.7, 900), slow = one(300, 4500), late = one(55, 200 + 3000 + 55 * 5, 3000), long = one(55, 2700, 3000)
  assert.equal(certainty(whole), 'fitted'); near(whole.duration, 1500, 40, 'duration')
  assert.equal(certainty(cut), 'unsure'); assert.match(fitText(cut), /still moving when the recording stopped/)
  assert.equal(late.cut, false); near(late.duration, 3000, 90, 'a long move that has just ended'); assert.equal(long.cut, true)
  assert.equal(certainty(slow), 'unsure'); assert.match(fitText(slow), /too few frames/)
  const blink = read(2000, 4000); assert.equal(blink.once.length, 0); assert.deepEqual([blink.missed[0].from, blink.missed[0].to, blink.missed[0].within], ['100px', '0', 2000], 'a move that fits into one frame is not passed over')
  const hidden = read(300, 4500, 1500, 60); assert.equal(certainty(hidden.once[0]), 'unsure', 'a second of quick frames before it changes nothing'); assert.equal(hidden.frameGap, 300); assert.match(lasts(hidden.once[0]), /^between 100ms and 1\.\d+s$/); assert.match(lasts(whole), /^1\.\d+s$/)
})
test('a wheel recorded for less than one turn never stops, even where one frame was noted late, right before the next', () => {
  const facts = { 0: { h: 'e1', path: 'body>i', name: 'i.box', tag: 'i', text: '', order: 0, ix: 0, sib: 1, box: [0, 0, 50, 50], inView: true } }, ticks = Array.from({ length: 85 }, (_, i) => 100 + i * 33.4)
  const read = (value, late) => { const frames = ticks.map((t, i) => i === late ? ticks[i + 1] + 1 : t + 2); return recipe({ t0: 100, frames, ticks, anims: [], classes: [], texts: [], tweens: [], scrolls: [[100, 0]], io: [], facts, dropped: 0, vh: 900, series: [{ el: 0, p: { transform: frames.map((f, i) => [f, value(ticks[i]), 0]) } }] }) }
  for (const late of [-1, 10, 30, 60, 75]) {
    const wheel = read(t => `rotate(${(t * 0.09 % 360).toFixed(2)}deg)`, late); assert.deepEqual([wheel.loops.length, wheel.once.length], [1, 0], `with frame ${late} noted late`); near(wheel.loops[0].loop.period, 4000, 15, 'one turn')
    // What is about to come to rest is still told from it.
    const rest = read(t => `translateY(${(100 * (1 - (t - 100) / 3200) ** 4).toFixed(3)}px)`, late); assert.deepEqual([rest.loops.length, rest.once.length], [0, 1], `slowing down, with frame ${late} noted late`); assert.equal(certainty(rest.once[0]), 'unsure')
  }
})
test('a quick move that only a handful of frames caught gets a range and no curve of its own, however small the error', () => {
  const facts = { 0: { h: 'e1', path: 'body>i', name: 'i.box', tag: 'i', text: '', order: 0, ix: 0, sib: 1, box: [0, 0, 50, 50], inView: true } }, ease = bezier(0, 0, 0.58, 1), still = Array.from({ length: 20 }, (_, i) => i * 16.7)
  const read = moving => { const frames = [...still, ...moving.map(t => 400 + t), ...still.map(t => 1000 + t)], y = t => (40 * (1 - ease(Math.min(1, Math.max(0, t - 398) / 200)))).toFixed(4)
    return recipe({ t0: 0, frames, ticks: frames, anims: [], classes: [], texts: [], tweens: [], scrolls: [[0, 0]], io: [], facts, dropped: 0, vh: 900, series: [{ el: 0, p: { transform: [...new Map(frames.map(t => [y(t), t]))].map(([v, t], i) => [i ? frames.find(f => y(f) === v) : 400, `translateY(${v}px)`, 0]) } }] }).once[0] }
  for (const seen of [[0, 22, 41, 53, 102, 199], [0, 27, 45, 97, 174, 207], [0, 24, 37, 50, 89, 147, 248], [0, 60, 130, 210]]) {
    const o = read(seen), at = `${seen}: ${lasts(o)} ${curveText(o)} ${fitText(o)}`; assert.equal(certainty(o), 'unsure', at); assert.match(fitText(o), /only \d frames? caught it/, at); assert.doesNotMatch(curveText(o), /cubic-bezier/, at)
    assert.ok(o.least <= 200 && o.most >= 200, at); assert.match(lasts(o), /^(between|at most) /, at)
  }
  const smooth = read(Array.from({ length: 16 }, (_, i) => i * 16.7)); assert.equal(certainty(smooth), 'fitted'); near(smooth.duration, 200, 10, 'the same move at full speed'); assert.equal(smooth.ease.name, 'ease-out')
})
test('a move that was already going when it was first seen: the start is looked up where possible, and otherwise called unknown', () => {
  const facts = { 0: { h: 'e1', path: 'body>i', name: 'i.box', tag: 'i', text: '', order: 0, ix: 0, sib: 1, box: [0, 0, 50, 50] } }, frames = Array.from({ length: 140 }, (_, i) => 1000 + i * 16.7)
  // White to grey in 500ms. The first value written is `lead` ms into the move; before that the element has no inline style.
  const read = ({ lead, at = 40, first = '', base, early = true }) => {
    const grey = t => { const v = Math.round(255 - 138 * Math.min(1, (t - frames[at] + lead) / 500)); return `rgb(${v}, ${v}, ${v})` }, l = frames.slice(at).map(t => [t, grey(t), 0]).filter((x, i, a) => !i || x[1] !== a[i - 1][1])
    return recipe({ t0: 1000, early, frames, ticks: frames, anims: [], classes: [], texts: [], tweens: [], scrolls: [], io: [], facts, dropped: 0, vh: 900, series: [{ el: 0, base: base && { color: base }, p: { color: [[frames[Math.max(0, at - 1)], first, 0], ...l] }, box: { top: 0, left: 0, w: 50, h: 50, y: 0 } }] }).once[0]
  }
  const soon = read({ lead: 30, base: 'rgb(255, 255, 255)' }); assert.deepEqual([soon.moves[0].from, soon.moves[0].to, certainty(soon)], ['#fff', '#757575', 'fitted']); near(soon.duration, 500, 45, 'duration')
  const jump = read({ lead: 300, base: 'rgb(255, 255, 255)' }); assert.equal(certainty(jump), 'unsure'); assert.match(fitText(jump), /already on its way when first seen \(it is #fff before/); assert.match(lasts(jump), /^at least \d+ms$/)
  const own = read({ lead: 30, base: 'rgb(117, 117, 117)' }); assert.equal(own.moves[0].from, '#f7f7f7', 'a script that sets its own starting point is taken at its word')
  const joined = read({ lead: 200, at: 1, first: 'rgb(204, 204, 204)', early: false }); assert.equal(certainty(joined), 'unsure'); assert.match(fitText(joined), /already on its way/)
  assert.equal(certainty(read({ lead: 0, at: 1, first: 'rgb(255, 255, 255)' })), 'fitted', 'a recording that began with the page has missed nothing')
})
test('a written stagger is read from the delays, even if slow frames pull the starts apart', () => {
  const frames = [0, 130, 260, 390, 900], row = (late, exact = true) => [0, 1, 2, 3].map(i => ({ exact, order: i, delay: i * 80, start: 100 + i * 80 + late[i] }))
  assert.equal(stagger(row([0, 0, 130, 130]), frames).each, 80); assert.equal(stagger(row([0, 130, 130, 130]).slice(0, 2), frames).each, 80)
  assert.equal(stagger(row([0, 0, 130, 130]), frames).apart, undefined, 'one slow frame is not worth a word')
  const smooth = Array.from({ length: 200 }, (_, i) => i * 16.7), each = stagger(row([0, 500, 1000, 1500]), smooth); assert.deepEqual([each.each, each.apart], [80, 1500]); assert.match(staggerText(each), /^stagger 80ms in order, on top of being set off up to 1\.5s apart$/)
  assert.equal(stagger(row([0, 500, 1000, 1500]).map(x => ({ ...x, start: x.start - x.delay, delay: 0 })), smooth).each, 500, 'without written delays the starts are all there is')
})
test('one very long frame does not split a row into two events, a real pause does', () => {
  const rows = (frames, late) => recipe({ t0: 0, frames, ticks: frames, classes: [], texts: [], tweens: [], scrolls: [], io: [], dropped: 0, vh: 900, series: [],
    facts: Object.fromEntries([0, 1, 2, 3].map(i => [i, { h: `e${i}`, path: `body>b:nth-of-type(${i + 1})`, name: 'b.word', tag: 'b', text: '', order: i, ix: i, sib: 4, box: [0, 0, 50, 50], inView: true }])),
    anims: [0, 1, 2, 3].map(i => ({ el: i, pseudo: null, type: 'CSSAnimation', name: 'rise', duration: 800, delay: i * 80, easing: 'linear', iterations: 1, direction: 'normal', rate: 1, frames: [{ at: 0, easing: 'linear', opacity: '0' }, { at: 1, easing: 'linear', opacity: '1' }], timeline: null, range: null, seen: 0, start: i ? late : 10, state: 'finished', box: {} })) }).once.map(o => [o.n, o.stagger?.each])
  const smooth = n => Array.from({ length: n }, (_, i) => i * 16.7)
  assert.deepEqual(rows([...smooth(3), ...smooth(150).map(t => t + 1300)], 1300), [[4, 80]]); assert.deepEqual(rows(smooth(300), 2000), [[1, undefined], [3, 80]])
})
test('scrolling down and back in a few uneven frames: what follows the scroll is told from what has its own clock', () => {
  // Frames 40 to 900ms apart, as on a starved machine. The parallax runs from 120px to 0 over 900px of scrolling, the belt at 120px/s but only
  // while it is on screen, the wheel turns every 4s whether anyone sees it or not.
  const gaps = [40, 90, 260, 120, 900, 60, 200, 340, 110, 75], frames = [1000]; while (frames.at(-1) < 26000) frames.push(frames.at(-1) + gaps[frames.length % gaps.length])
  // Scripts reckon with the time a frame was due, which is earlier than when it is seen, and some write before the recorder has noted the frame.
  const ticks = frames.map((t, i) => t - [6, 38, 20, 55, 9, 30, 14][i % 7]), seen = frames.map((t, i) => i % 4 === 1 ? t - 3 : t)
  const y = t => { const p = (t - 2000) / 9000; return Math.round(p < 0 ? 0 : p < 1 ? 1900 * p : p < 1.3 ? 1900 : Math.max(0, 1900 * (2.3 - p))) }, shown = t => y(t) < 1000; let ran = 0
  const belt = ticks.map((t, i) => { if (i && shown(t)) ran += t - ticks[i - 1]; return [seen[i], `translateX(${(-0.12 * ran).toFixed(2)}px)`, y(t)] }), fresh = l => l.filter((x, i) => !i || x[1] !== l[i - 1][1])
  const facts = Object.fromEntries(['para', 'belt', 'wheel'].map((n, i) => [i, { h: 'e' + i, path: `body>${n}`, name: `div#${n}`, tag: 'div', text: '', order: i, ix: i, sib: 3, box: [0, [1600, 900, 0][i], 200, 200], inView: true }]))
  const series = [frames.map(t => [t, `translateY(${(120 * Math.min(1, Math.max(0, (1600 - y(t)) / 900))).toFixed(2)}px)`, y(t)]), belt, ticks.map((t, i) => [seen[i], `rotate(${((t * 0.09) % 360).toFixed(2)}deg)`, y(t)])].map((l, el) => ({ el, p: { transform: fresh(l) } }))
  const r = recipe({ t0: 1000, frames, ticks, anims: [], classes: [], texts: [], tweens: [], scrolls: frames.map(t => [t, y(t)]), io: [], facts, dropped: 0, vh: 900, series }), of = (l, n) => l.find(o => o.els.includes(n)) || assert.fail(`${facts[n].name} is not where it belongs`)
  const para = of(r.scrubbed, 0); near(para.perPx, -0.1333, 0.001, 'px per px'); near(para.from.top, 100, 1, 'start'); near(para.to.top, 0, 1, 'end'); near(para.linear, 0, 0.01, 'straightness')
  near(Math.abs(of(r.loops, 1).loop.speed), 120, 0.5, 'speed of the belt'); near(of(r.loops, 2).loop.period, 4000, 5, 'a turn of the wheel')
})

const { on } = inBrowser()
test('frames are counted once, however often recording starts and stops between two of them', () => on('loader', {}, async p => {
  await p.page.evaluate(() => window.__mp.thaw()); await p.page.evaluate(RECORDER)
  const [real, counted] = await p.page.evaluate(async () => { const R = window.__mpRec; for (let i = 0; i < 5; i++) { R.start(); R.stop() } R.start(); let n = 0; await new Promise(r => { const f = () => ++n < 20 ? window.__mp.raf(f) : r(); window.__mp.raf(f) }); return [n, R.drawn()] })
  assert.ok(Math.abs(counted - real) <= 1, `${counted} counted, ${real} drawn`)
}))
test('asking how an element stands without its script changes nothing on the page', () => on('pile', {}, async p => {
  await p.page.evaluate(() => window.__mp.thaw()); await p.page.evaluate(RECORDER)
  const ask = time => p.page.evaluate(async time => {
    const R = window.__mpRec, e = document.querySelector('#fade'), tick = () => new Promise(r => window.__mp.raf(r)); e.style.cssText = `transition: color ${time}`; await tick(); R.start(); await tick(); await tick()
    for (const v of [240, 200, 150]) { e.style.color = `rgb(${v}, ${v}, ${v})`; await tick() } while (time !== '90s' && e.getAnimations().length) await tick(); await tick(); R.stop()
    const look = () => [e.getAttribute('style'), e.getAnimations().length], before = look(), d = R.dump(document.querySelector('#late')); return { base: d.series.find(s => s.p.color)?.base, before, after: look() }
  }, time)
  const calm = await ask('60ms'); assert.equal(calm.base?.color, 'rgb(255, 255, 255)'); assert.deepEqual(calm.after, calm.before); assert.equal(calm.after[1], 0, 'putting it back starts no transition')
  const busy = await ask('90s'); assert.equal(busy.base, undefined); assert.deepEqual(busy.after, busy.before); assert.equal(busy.after[1], 1, 'one that is running goes on')
}))
