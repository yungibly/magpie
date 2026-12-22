// Rows that pin and pile up while the page scrolls: what is said about them has to be true of what can be seen.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, onPage, close } = await workbench()
after(close)
const all = l => l.flatMap(i => [i, ...all(i.kids)]), idOf = s => onPage(undefined, `document.querySelector('${s}').getAttribute('data-mp')`)
/** How many pixels of a picture have about this colour. */
const count = async (file, [r, g, b], { by = 40 } = {}) => { const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let n = 0; for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i] - r) < by && Math.abs(data[i + 1] - g) < by && Math.abs(data[i + 2] - b) < by) n++; return n }
const page = await cli('open', fixture('pile')), section = l => page.data.sections.find(s => s.label.includes(l))

test('the overview keeps a heading that pins, and shows a pinned scene at every moment of it', async () => {
  const o = page.data.overview; assert.ok(await count(o.file, [0, 224, 160]) > 100, 'the heading over the pile is there')
  const bells = await count(o.file, [224, 48, 42]) / (300 * 300 * o.scale ** 2); assert.ok(bells > 3.6 && bells < 4.4, `the bell shows in ${bells.toFixed(2)} of 4 moments`)
  assert.match(page.text, /"Hung this year" .*4 cards stacked/); assert.doesNotMatch(page.text, /"Hung this year".*scroll-driven/, 'plain coloured tiles fill the section, so nothing is waiting for the scroll')
  assert.match(page.text, /"Hung this year".*parts of it pin while the page scrolls/); assert.doesNotMatch(section('Six sizes').note, /pin while/)
})

test('all of a group are counted, also those of another size', () => {
  assert.match(section('What we use').note, /\b4 (images|items|cards) stacked/); assert.match(section('Six sizes').note, /6 cards of mixed widths, up to 3 across/)
})

test('words in a row that others pile up on are read uncovered, wherever the page is scrolled', async () => {
  for (const y of [0, 1400, 2300]) {
    await onPage(undefined, `scrollTo(0, ${y})`); const { text, data } = await cli('why', '.row:nth-child(3) .words b')
    assert.deepEqual(data.over, [], `scrolled to ${y}`); assert.doesNotMatch(text, /contrast on screen 1:1|left no trace|not known|covers them/)
  }
  const { data } = await cli('look', '.row:nth-child(3) .words'); assert.ok(await count(data.files.plain, [255, 255, 255]) > 60, 'and photographed uncovered')
  const { text } = await cli('why', '#lost'), over = await idOf('.lost i'); assert.match(text, new RegExp(`its words left no trace in the picture.*${over} covers them`)); assert.doesNotMatch(text, /contrast on screen/)
})

test('look says what pins and where, and what cannot be seen at rest', async () => {
  const { text, data } = await cli('look', section('Hung this year').handle), l = all(data.items), eye = l.find(i => i.unseen)
  assert.equal(eye.handle, await idOf('.eye')); assert.match(text, /invisible at rest \(opacity 0\), 48x48/); assert.equal(l.filter(i => i.unseen).length, 1)
  assert.equal(l.find(i => i.role === 'heading').sticky, 'top 0'); assert.equal(l.find(i => i.like?.length === 3).sticky, 'top 116'); assert.match(text, /frame .*sticky top 116/)
  assert.equal(data.content.w, 1360, 'the coloured tile is part of the content')
  assert.match((await cli('look', '.row .words')).text, /inside a part that is sticky top 116/); assert.match((await cli('look', '.eye')).text, /invisible at rest/)
  // A reveal that has happened is no secret, though it goes back to opacity 0 as soon as it leaves the window.
  const end = await cli('look', section('Come and hear').handle); assert.doesNotMatch(end.text, /invisible|sticky/)
})

test('why gives the size of the words people see, or says where it is set', async () => {
  const { text, data } = await cli('why', '.tags', 'font-size', 'line-height'), by = await idOf('.tags span')
  assert.match(text, new RegExp(`font-size: +13px \\(reaches none of its words, which are 21px, set on ${by} and 2 more\\)`)); assert.match(text, new RegExp(`Its words are styled again further in: magpie why ${by}`)); assert.equal(data.worn['font-size'].value, '21px')
  assert.doesNotMatch((await cli('why', '.tags span')).text, /reaches none/)
  const both = (await cli('why', '.tags', '.name')).text; assert.match(both, /13px \(reaches none of its words, which are 21px/)
})
