import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import sweep from '../src/commands/sweep.js'
import { formula, pieces, widthEdges } from '../src/core/behaviour-responsive.js'
import { size } from '../src/core/image.js'
import { inBrowser, near } from './fixtures/behaviour/harness.js'

test('width conditions are read in every notation', () => {
  const is = (q, ...w) => assert.deepEqual(widthEdges(q).sort((a, b) => a - b), w, q)
  is('(min-width: 48em)', 768); is('(max-width: 639.98px)', 640); is('(max-width: 767px)', 768); is('(width >= 1024px)', 1024); is('(40rem <= width < 64rem)', 640, 1024); is('(max-width: calc(64rem - 1px))', 1024); is('(inline-size > 400px)', 401); is('(min-height: 500px)')
})
test('a clamped line is taken apart at its corners', () => {
  const p = pieces([360, 440, 520, 600, 760, 920, 1080, 1240, 1400, 1599, 1600, 1760, 1920].map(w => ({ w, v: +Math.min(64, Math.max(32, 16 + 0.03 * w)).toFixed(1) })), 0.12)
  assert.deepEqual(p.map(formula), ['32', '3vw + 16', '64'].slice(-p.length)); near(p.at(-1).from, 1600, 12, 'the upper corner')
})

const { on, store } = inBrowser()
describe('in the browser', { concurrency: 4 }, () => {
  test('sweep finds breakpoints of every kind and states the rules between them', () => on('responsive', {}, async p => {
    const { data, text } = await p.run(sweep, ['#sec'], { from: '600', to: '1320' }), at = n => data.breakpoints.find(b => b.at === n) || assert.fail(`${n} is missing from\n${text}`), says = b => b.changes.map(c => `${c.element} ${c.changes.join(', ')}`).join('; ')
    assert.match(says(at(1024)), /grid columns 3 → 2/); assert.match(says(at(1024)), /font-size 18 → 15/); assert.match(says(at(1024)), /aside hidden/)
    assert.equal(at(900).kind, 'script'); assert.equal(at(864).kind, 'container'); assert.match(says(at(768)), /split columns 2 → 1, order changes/); assert.match(says(at(640)), /grid columns 2 → 1/)
    assert.deepEqual(data.withoutEffect, [1300]); assert.ok(data.breakpoints.some(b => b.kind === 'wrap'))
    const h1 = data.rules.find(r => r.element === 'h1'); assert.equal(h1.ranges.length, 1); assert.equal(h1.ranges[0].written, 'clamp(2rem, 1rem + 3vw, 4rem)'); near(h1.ranges[0].fit[0].slope, 0.03, 0.0005, 'slope'); near(h1.ranges[0].fit[0].intercept, 16, 0.4, 'intercept')
    assert.match(JSON.stringify(data.height), /6lvh/)
    assert.deepEqual(await p.page.evaluate(() => [innerWidth, innerHeight, window.__mp.frozen]), [1440, 900, true]);
    assert.deepEqual(await p.page.evaluate(() => { const e = document.querySelector('.late'); return [e.textContent, getComputedStyle(e).opacity] }), ['Wide part', '1'], 'parts mounted for the restored width must have finished appearing');
    assert.ok((await size(data.image)).width <= 1600)
  }))
  test('sweep at given widths, saved into a reference without touching the rest of it', () => on('responsive', {}, async p => {
    store().saveRef({ name: 'kept', note: 'mine', behaviour: { act: { e9: { state: 'hover' } } } })
    const { data } = await p.run(sweep, ['#sec'], { widths: '500,900,1200', ref: 'kept' }), r = store().ref('kept'); assert.deepEqual(data.breakpoints.map(b => b.between), [[900, 1200], [500, 900]])
    const saved = Object.values(r.behaviour.sweep)[0]; assert.equal(r.note, 'mine'); assert.equal(r.behaviour.act.e9.state, 'hover'); assert.ok(existsSync(path.join(store().home, 'refs/kept', saved.images[0])))
  }))
  test('a sticky column is measured where it belongs, not where it is stuck', () => on('sticky', {}, async p => {
    await p.page.evaluate(() => scrollTo(0, 2000)); const { text } = await p.run(sweep, ['#s'], { widths: '1200,900,700' })
    assert.match(text, /columns 2 → 1/); assert.doesNotMatch(text, /order changes/)
  }))
  test('padding around a drawing is not its shape, and what disappears is never one of the smaller changes', () => on('pile', {}, async p => {
    const { data, text } = await p.run(sweep, ['#mark'], { widths: '1300,1000,700,400' }), svg = data.rules.find(r => r.element === 'svg'); assert.match(text, /svg +shape \(w:h\) +keeps 1[01](\.\d+)?\b/); assert.ok(svg)
    assert.match(text, /also hidden: e\d+ p\n/); assert.match(text, /…and \d+ smaller change/); assert.doesNotMatch(text, /cropped|stretched/)
  }))
  test('two widths do not make a formula', () => on('pile', {}, async p => {
    const { text } = await p.run(sweep, ['#mark .t1'], { widths: '1200,700' }); assert.match(text, /h3\.t1 +font-size +32 → 64, seen at 2 widths only/); assert.doesNotMatch(text, /vw|fluid/)
  }))
  test('the film marks sticky parts where they are drawn', () => on('pile', {}, async p => {
    const { data, text } = await p.run(sweep, ['#pile'], { widths: '1200,700' }); assert.match(text, /font-size +20 \/ 48 fixed, stepping at 700-1200/)
    const { data: px, info } = await sharp(data.image).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let low = 0, n = 0
    for (let i = 0; i < px.length; i += 3) if (px[i] === 0xe6 && px[i + 1] === 0 && px[i + 2] === 0x7a) { low = Math.floor(i / 3 / info.width); n++ }
    assert.ok(n > 60, 'something is marked'); assert.ok(low < 110, `a mark ${low}px down, for a part that lies at the top`)
  }))
})
