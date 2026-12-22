import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { store, cli, close } = await workbench()
after(close)

test('open waits for a picture before it photographs the page, and says where one is still missing', async () => {
  const { text } = await cli('open', fixture('late'), '--as', 'stage'); assert.match(text, /s2: a canvas \(e\d+, 1200x480\) arrived after/); assert.match(text, /s5: a picture is probably missing: 1200x480/); assert.doesNotMatch(text, /s[3467]: |WebGL/)
  const s = store.read('sessions', 'stage', 'session.json'), { data, info } = await sharp(s.overview.file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  let blue = 0, red = 0; for (let i = 0; i < data.length; i += info.channels) { const [r, g, b] = data.subarray(i, i + 3); if (r < 100 && g < 75 && b > 240) blue++; if (r > 240 && g > 70 && g < 100 && b < 70) red++ }
  assert.ok(blue > 0.7 * Math.PI * 200 ** 2 * s.overview.scale ** 2, `the canvas that mounted late: ${blue} pixels at ${s.overview.scale}`); assert.ok(red > 0.9 * 600 * 480 * s.overview.scale ** 2, `the canvas that drew late: ${red} pixels`)
})

test('open says so when the browser cannot draw WebGL and the page has artwork', async () => {
  const { text } = await cli('open', fixture('nogl'), '--as', 'nogl'); assert.match(text, /cannot draw WebGL.*magpie close/)
})
