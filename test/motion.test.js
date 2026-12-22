import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import motion from '../src/commands/motion.js'
import { size } from '../src/core/image.js'
import { SLOW, inBrowser, near } from './fixtures/behaviour/harness.js'

const { on, store } = inBrowser(), pointer = existsSync(new URL('../src/commands/canvas.js', import.meta.url)) // the pointer to it is only printed where it exists
describe('in the browser', { concurrency: 4 }, () => {
  for (const slow of [1, 4]) test(`motion on load${slow > 1 ? `, on a machine ${slow} times slower` : ''}: written timings exactly, scripted ones fitted or marked unsure`, () => on('motion', { slow }, async p => {
    const { data, text } = await p.run(motion, ['#hero'], { on: 'load' }), all = data.load.moves, one = s => all.find(o => o.element.includes(s)) || assert.fail(`${s} is missing from\n${text}`)
    const words = one('word'); assert.equal(words.count, 4); assert.equal(words.durationMs, 800); near(words.stagger.each, 80, 2, 'stagger of the words'); assert.match(words.easing.css, /\.16, 1, \.3, 1/)
    const w = one('waapi'); assert.equal(w.durationMs, 600); assert.equal(w.delayMs, 150)
    const chips = one('chip'), hidden = (data.load.missed || []).filter(m => m.withinMs > 100 && m.element.includes('chip')).length; assert.ok(all.filter(o => o.element.includes('chip')).reduce((n, o) => n + o.count, hidden) >= 5, text)
    if (chips.easing.certainty !== 'unsure') { assert.equal(chips.count, 5, text); near(chips.durationMs, 900, 45, 'chips'); assert.match(chips.easing.name, /expo\.out/) ; near(chips.stagger.each, 60, 12, 'stagger of the chips') }
    // A move may fall into one long frame. That has to be said, with the frame that hid it.
    const unseen = (data.load.missed || []).filter(m => m.withinMs > 100), s = unseen.find(m => m.element.includes('springy')) ? null : one('springy'); if (s && s.easing.certainty !== 'unsure') { const [, k, d] = s.easing.name.match(/stiffness ([\d.]+), damping ([\d.]+)/) || assert.fail(`the spring was read as ${s.easing.name}`); near(+k, 170, 12, 'stiffness'); near(+d, 26, 2, 'damping') }
    const canvas = n => data.undecodable.canvases.find(c => c.element.includes(n)); assert.equal(canvas('moving').moving, true, text); assert.equal(canvas('still').moving, false, text); assert.match(text, /canvas#moving 200x100  moving/); if (pointer) assert.match(text, /canvas#moving .*read what it draws with: magpie canvas e\d+/)
    const loops = JSON.stringify(data.load.loops); assert.match(loops, /one turn every (3\.9[6-9]|4(\.0[0-4])?)s/, `${loops}\n${text}`); assert.ok(data.load.loops.some(l => l.durationMs === 20000))
    if (!data.films.length) { assert.ok(slow > 1 || SLOW > 1); assert.match(text, /No film: too few pictures/); return }
    assert.ok(existsSync(data.films[0].file)); assert.ok((await size(data.films[0].file)).width <= 1600)
  }))
  test('motion waits for a loading screen to leave, and names the canvas behind the section', () => on('loader', {}, async p => {
    const { data, text } = await p.run(motion, ['#first'], { on: 'load' }), late = data.load.moves.find(o => o.element.includes('late')) || assert.fail(text)
    assert.equal(late.durationMs, 700); assert.ok(late.startMs > 2400, text); assert.match(text, /A loading screen covered the page for the first \d/)
    store().saveRef({ name: 'loader', note: 'mine', behaviour: { act: { e9: { state: 'hover' } } } })
    const still = await p.run(motion, ['#second'], { on: 'idle', seconds: '1', ref: 'loader' }), c = still.data.undecodable.canvases[0]
    assert.equal(c.behindElement, true); if (/too few pictures were taken here to tell/.test(still.text)) assert.ok(SLOW > 1 && !c.moving, still.text); else { assert.equal(c.moving, true, still.text); assert.match(still.text, /canvas#stage 1440x900, behind it  moving/) }
    const r = store().ref('loader'), saved = Object.values(r.behaviour.motion)[0]; assert.equal(r.note, 'mine'); assert.equal(r.behaviour.act.e9.state, 'hover'); for (const f of saved.images) assert.ok(existsSync(path.join(store().home, 'refs/loader', f)), f)
  }))
  test('motion on scroll: a revealed row with its observer, and what is tied to scroll position', () => on('motion', { slow: 2 }, async p => {
    const { data, text } = await p.run(motion, ['body'], { on: 'scroll' }), a = data.scroll, c = a.moves.find(o => o.element.includes('reveal'))
    // On a starved machine the page cannot be scrolled in time. Then the command has to say how far it came, and there is nothing to compare.
    if (data.notes.some(n => /draws slowly here, so only the first \d+px/.test(n))) return
    assert.equal(c.count, 3, text); assert.equal(c.durationMs, 700); near(c.stagger.each, 100, 2, 'stagger'); assert.equal(c.trigger.change, '+.in'); assert.match(text, /threshold 0\.2/)
    const para = a.scrubbed.find(o => o.element.includes('para')); near(parseFloat(para.moves[0].from), 120, 1.5, 'start of the parallax'); near(parseFloat(para.moves[0].to), 0, 1.5, 'end of the parallax'); assert.match(text, /div#para .*-0\.13[2-5]px per px/)
    assert.match(text, /view\(\) range entry 0% to cover 40%/)
    // It pauses out of sight, but its speed is its own and must not be blamed on the scrolling.
    assert.equal(a.scrubbed.some(o => o.element.includes('belt')), false, text); const belt = a.loops.find(o => o.element.includes('belt')) || assert.fail(text), speed = +/at (?:a constant|about) ([\d.]+)px\/s/.exec(belt.loop)?.[1]
    // On a slow machine it may stay unknown, but a speed that is given has to be right.
    if (speed || SLOW === 1) near(speed, 120, 2, `speed of the belt in "${belt.loop}"`); else assert.match(belt.loop, /no period found/)
  }))
  test('motion on scroll: what is held in place, where, how long, and what slides over it', () => on('pile', {}, async p => {
    const { data, text } = await p.run(motion, ['#pile'], { on: 'scroll' }), held = data.scroll.held.map(h => [h.element, h.offset, h.from, h.to]); assert.doesNotMatch(text, /nothing moved/)
    assert.deepEqual(held, [['h2.title', 0, 1200, 2800], ['article.row', 100, 1200, 2400], ['article.row', 100, 1600, 2400], ['article.row', 100, 2000, 2400]], text)
    assert.deepEqual(data.scroll.held.map(h => h.covered[0].from), [2400, 1200, 1600, 2000]); assert.ok(data.scroll.held.every(h => h.handle && h.covered[0].by), 'everything has a handle')
    assert.match(text, /×3 +article\.row +each held 100px from the top of the screen, starting at 1200, 1600, 2000; all let go at 2400px\n +each next one slides over the one before it/); assert.ok(data.films.length)
  }))
  test('motion by script: a first step already on its way is not taken for the start, and what ends is not called endless', () => on('pile', {}, async p => {
    const { data, text } = await p.run(motion, ['#late'], { on: 'scroll' }), all = [...data.scroll.moves, ...(data.scroll.missed || [])]; assert.deepEqual(data.scroll.loops, [], text)
    for (const [name, prop, from, to] of [['fade', 'color', '#fff', '#757575'], ['climb', 'opacity', '0.2', '1']]) {
      const m = all.find(o => o.element.includes(name)) || assert.fail(`${name} is missing from\n${text}`), v = m.moves ? m.moves.find(x => x.prop === prop) : m; assert.equal(v.to, to)
      if (m.startUnseen) { assert.equal(m.easing.certainty, 'unsure'); assert.match(text, /already on its way when first seen/) } else assert.equal(v.from, from, text)
    }
  }))
})
