import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { workbench, fixture } from './fixtures/explore/workbench.js'
import { workOut } from '../src/core/reasons.js'
import { group } from '../src/core/palette.js'

const { cli, onPage, close } = await workbench()
let ids
before(async () => { await cli('open', fixture('layers')); const { data } = await cli('look'); ids = Object.fromEntries(data.sections.map((s, i) => [['hero', 'tiles', 'acts'][i], s.handle])) })
after(close)
const all = l => l.flatMap(i => [i, ...all(i.kids)])

test('a text set twice with a drawing between: both copies have handles, and the order and the worst contrast are told', async () => {
  const look = await cli('look', ids.hero), h = all(look.data.items).find(i => i.role === 'heading'); assert.match(h.copy, /^e\d+$/); assert.match(look.text, new RegExp(`set twice, its copy ${h.copy} is blended hard-light`))
  const { text, data } = await cli('why', h.handle); assert.match(text, new RegExp(`painted from the bottom up: ${h.handle} itself  \\|  canvas e\\d+, over part of it  \\|  its copy ${h.copy} \\(#0014ff/50%, blended hard-light\\)`))
  assert.ok(data.contrast.typical > 7, JSON.stringify(data.contrast)); assert.ok(data.contrast.worst < data.contrast.typical * 0.8); assert.match(text, /:1 at its worst, in "\w+/)
  // Nothing of the measuring stays behind on the page.
  assert.deepEqual(await onPage(undefined, () => [document.querySelectorAll('[data-mp-mute],[data-mp-hide]').length, getComputedStyle(document.querySelectorAll('h1')[1]).pointerEvents, getComputedStyle(document.querySelector('h1')).webkitTextFillColor]), [0, 'none', 'rgb(28, 90, 42)'])
  const two = await cli('why', h.handle, h.copy); assert.match(two.text, /mix-blend-mode/); assert.doesNotMatch(two.text, /not set|\n {2}font-size\n/)
})

test('every variable is followed to its value, and what decides a fluid size is said', async () => {
  const h = all((await cli('look', ids.hero)).data.items).find(i => i.role === 'heading'), { text } = await cli('why', h.handle, 'font-size')
  assert.match(text, /max\(min\(6lvh, ?3rem\), ?2rem\) => 48px \(3x body, 3rem is the limit, 6lvh would be 54px\)/)
  const w = { vw: 1000, vh: 500, rem: 16, em: 20 }; assert.equal(workOut('clamp(1rem, 2vw + 4px, 3rem)', w), '2vw + 4px decides'); assert.equal(workOut('clamp(1rem, 10vw, 3rem)', w), '3rem is the limit, 10vw would be 100px'); assert.equal(workOut('max(12px, 1rem)', w), ''); assert.equal(workOut('min(100%, 10vw)', w), '')
})

test('comparing three lists only what differs, and those that agree share a line', async () => {
  const l = all((await cli('look', ids.acts)).data.items), b = l.filter(i => /button|link/.test(i.role)), d = l.find(i => i.media), { text } = await cli('why', b[0].handle, b[1].handle, d.handle)
  assert.doesNotMatch(text, /not set|default/); assert.match(text, new RegExp(`${b[0].handle} ${b[1].handle} +6px`)); assert.match(text, /var\(--brand\) -> --violet => #5b34ff/); assert.doesNotMatch(text, /font-size/)
})

test('the odd tile does not stand for the others; its area and rows are named; a mock-up and a drawing can be opened', async () => {
  const { data, text } = await cli('look', ids.tiles), l = all(data.items), tall = l.find(i => i.odd), rest = l.find(i => i.like?.length === 3); assert.match(tall.odd, /^424 tall where the other 4 are 200/); assert.ok(rest && rest.handle !== tall.handle, text)
  const mock = l.find(i => i.role === 'mock'); assert.equal(mock.made.ground, '#14141c'); assert.equal(mock.made.colours[0].hex, '#2a2a38'); assert.match(mock.made.weight, /left/); assert.match(text, /on #14141c: #2a2a38 \d+%, #19c37d \d+%; fills \d+% of its box, weight to the/); assert.ok(all((await cli('look', mock.handle)).data.items).length > 1)
  const why = (await cli('why', tall.handle)).text; assert.match(why, /spanning rows 1-2 of 2/); assert.match(why, /area "tall" of the template "tall a b" "tall c d"/)
  const inline = (await cli('why', rest.like.find(k => k.handle).handle)).text; assert.ok((inline.match(/usually written by script/g) || []).length <= 1)
  const drawing = all((await cli('look', ids.acts)).data.items).find(i => i.media?.kind === 'svg'), shapes = (await cli('look', drawing.handle)).data.items; assert.deepEqual(shapes.map(s => s.drawn.inks[0]), ['#ff5a36', '#5b34ff', '#19c37d'])
})

test('surfaces that nearly match stay apart, and an uneven section says so', async () => {
  const { data, text } = await cli('look', ids.tiles, '--facts'), c = data.colours; assert.deepEqual(c.areas.slice(0, 2).map(a => a.hex), ['#ffffff', '#fbfaf8']); assert.match(text, /#fbfaf8 +\d+% +fill, only 1\.\d% darker than the ground/); assert.match(text, /uneven across: left third/)
  const flat = new Map([[0xffffff, 700], [0xfefefe, 20], [0xfbfaf8, 280]]); assert.deepEqual(group(flat, ['#ffffff', '#fbfaf8']).map(g => g.n), [720, 280]); assert.deepEqual(group(flat).map(g => g.n), [1000])
})
