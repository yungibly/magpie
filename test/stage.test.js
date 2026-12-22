// Framed sections, and parts that stay in the window while the page scrolls on under them.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, onPage, close } = await workbench()
after(close)

test('sections are told apart although lines and corner marks run from one into the next', async () => {
  const { data } = await cli('open', fixture('frames')), at = await onPage('frames', () => [...document.querySelectorAll('header,main>section,footer')].map(e => Math.round(e.getBoundingClientRect().top)))
  assert.deepEqual(data.sections.map(s => s.y), at); assert.match(data.sections[1].label, /^hero "Bells that will outlast/); assert.match(data.sections.at(-1).label, /^footer/)
})

test('a fixed part is photographed and read where it is, however far down its text sits', async () => {
  await cli('open', fixture('stage')); const last = await cli('look', 'h1 span:nth-child(6)')
  // "an open window" is widest at its end and stands on the yellow there; the line two above it is not that long.
  const { data, info } = await sharp(last.data.files.plain).removeAlpha().raw().toBuffer({ resolveWithObject: true }), box = await onPage('stage', () => { const e = document.querySelector('h1 span:nth-child(6)'), g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect().width })
  let far = 0; for (let y = 34; y < info.height - 34; y++) for (let x = 0; x < info.width; x++) { const i = (y * info.width + x) * 3; if (data[i] + data[i + 1] + data[i + 2] < 160) far = Math.max(far, x) }
  assert.ok(Math.abs(far - 24 - box) < 14, `ink ends at ${far - 24}, the words at ${Math.round(box)}`)
  const { text } = await cli('why', 'h1'); assert.doesNotMatch(text, /1:1 at its worst|cannot be seen|left no trace/); assert.match(text, /contrast on screen 1[67]\.\d:1/)
  assert.match((await cli('why', 'h1 span:nth-child(6)')).text, /contrast on screen 1[67]\.\d:1/)
  // A lid over one word: what cannot be measured gets no number, and is named.
  await onPage('stage', () => { const s = document.querySelector('.stage'), e = document.querySelector('h1 span:nth-child(6)').firstChild, g = document.createRange(), o = s.getBoundingClientRect(); g.setStart(e, 8); g.setEnd(e, 14); const r = g.getBoundingClientRect(), d = document.createElement('div'); d.style.cssText = `position:absolute;background:#345;left:${r.x - o.x - 6}px;top:${r.y - o.y}px;width:${r.width + 12}px;height:${r.height}px`; s.append(d) })
  const lid = (await cli('why', 'h1')).text; assert.match(lid, /contrast on screen 1[67]\.\d:1.*; not known for "window", of which nothing shows/); assert.doesNotMatch(lid, / 1:1/)
})

test('lines are counted where they sit, whatever scales them and whatever their leading', async () => {
  const { text } = await cli('look', 'h1'); assert.match(text, /6 lines of/)
  await onPage('stage', () => { const s = document.querySelector('.stage'); s.style.transform = 'scale(.6)' }); const small = await cli('look', 'h1'); assert.match(small.text, /6 lines of/)
  const lead = await onPage('stage', () => { const [a, b] = document.querySelectorAll('h1 span'); return (b.getBoundingClientRect().top - a.getBoundingClientRect().top) / 0.6 / 80 })
  assert.ok(Math.abs(+small.text.match(/ 80\/([\d.]+) /)[1] - lead) < 0.02, `${small.text.match(/ 80\/\S+/)} for ${lead}`)
})
