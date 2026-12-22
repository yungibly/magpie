// Where a page is held decides what is in the picture: a headline may leave as one scrolls on, or only come then.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, close } = await workbench()
after(close)
const all = l => l.flatMap(i => [i, ...all(i.kids)]), headline = d => all(d.items).find(i => i.role === 'heading')
const count = async (file, [r, g, b], by = 40) => { const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let n = 0; for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i] - r) < by && Math.abs(data[i + 1] - g) < by && Math.abs(data[i + 2] - b) < by) n++; return n }
const open = await cli('open', fixture('fade'))

test('a headline that fades out as one scrolls on is in the picture of its section, whatever was looked at before', async () => {
  const { data } = await cli('look', 's1'); assert.equal(headline(data).unseen, undefined); assert.ok(await count(data.files.plain, [194, 24, 91]) > 1500)
  await cli('look', 's2'); const again = await cli('look', 's1'); assert.ok(await count(again.data.files.plain, [194, 24, 91]) > 1500); assert.doesNotMatch(again.text, /missing|invisible/)
  await cli('look', 's2'); assert.match((await cli('why', 'h1')).text, /font-size: +72px/); assert.ok(await count((await cli('look', 'h1')).data.files.plain, [194, 24, 91]) > 1500)
})

test('a headline that only comes with the scroll is in the picture as well', async () => {
  const { data } = await cli('look', 's3'); assert.equal(headline(data).unseen, undefined); assert.ok(await count(data.files.plain, [255, 213, 79]) > 1500)
})

test('look and open say so when the largest text of a section cannot be shown', async () => {
  const { text } = await cli('look', 's4'); assert.match(text, /largest text is missing from this picture: "A line that waits for a click"/)
  const said = open.data.notes.filter(n => /heading cannot be seen/.test(n)); assert.equal(said.length, 1); assert.match(said[0], /^s4: /)
})
