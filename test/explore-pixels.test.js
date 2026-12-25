import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { gridOf } from '../src/core/arrive.js'
import { edgeColour, pixels, rowsOf } from '../src/core/image.js'
import { marked } from '../src/core/marks.js'
import { areas, composition, group } from '../src/core/palette.js'

// Row and column colours vary independently, with a flat 6px rim.
async function sample(width, height, channels) {
  const input = Buffer.alloc(width * height * channels)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * channels
    if (x < 6 || x >= width - 6) input.set([3, 71, 51], i)
    else input.set([x % 256, y % 256, (x + y) % 256], i)
    if (channels === 4) input[i + 3] = (x * y) % 256
  }
  return sharp(input, { raw: { width, height, channels } }).png().toBuffer()
}

test('one RGB or RGBA image serves the rim, area counts and clipped crops without modifying the pixels', async () => {
  for (const channels of [3, 4]) {
    const shot = await sample(173, 146, channels), frame = await pixels(shot)
    assert.equal(await pixels(frame), frame)
    const original = Buffer.from(frame.input)
    assert.equal(await edgeColour(frame), '#034733')
    assert.deepEqual(await areas([frame]), await areas([shot]))
    for (const [box, crop] of [
      [{ x: 20.2, y: 43.7, w: 126.5, h: 70.3 }, { left: 20, top: 44, width: 127, height: 70 }],
      [{ x: -3, y: 5.4, w: 81, h: 221 }, { left: 0, top: 5, width: 81, height: 141 }],
      [{ x: 123, y: 75, w: 80, h: 121 }, { left: 123, top: 75, width: 50, height: 71 }]
    ]) {
      const separate = await sharp(shot).extract(crop).png().toBuffer()
      const expected = await composition(separate, { x: 0, y: 0, w: crop.width, h: crop.height })
      assert.deepEqual(await composition(frame, box), expected)
    }
    assert.equal(await composition(frame, { x: 150, y: 0, w: 98, h: 80 }), null)
    assert.equal(await composition(frame, { x: 0, y: 900, w: 80, h: 80 }), null)
    assert.ok(frame.input.equals(original))
  }
})

test('a ground colour is excluded from both the area shares and the centre of the ink', async () => {
  const block = { create: { width: 30, height: 40, channels: 3, background: '#c80038' } }
  const shot = await sharp({ create: { ...block.create, width: 100, height: 100, background: '#f8f7e4' } })
    .composite([{ input: block, left: 70, top: 10 }]).png().toBuffer()
  assert.deepEqual(await composition(await pixels(shot), { x: 0, y: 0, w: 100, h: 100 }),
    { ground: '#f8f7e4', colours: [{ hex: '#c80038', share: 1 }], filled: 0.12, weight: 'upper right', cut: ['right'] })
})

test('photographic colour counts keep exactly the first 4000 entries of a stable sort, even across ties', () => {
  const flat = new Map()
  for (let i = 0; i < 10003; i++) flat.set((i * 0x6402db) & 0xffffff, 1 + i % 3)
  const first = [...flat].sort((a, b) => b[1] - a[1]).slice(0, 4000)
  assert.deepEqual(group(flat), group(new Map(first)))
})

test('row views match a separate crop in canvas checks and multi-column markup', async () => {
  const shot = await sample(190, 971, 4), frame = await pixels(shot)
  const slice = rowsOf(frame, 32, 913)
  assert.equal(slice.input.buffer, frame.input.buffer)
  const crop = { left: 0, top: 32, width: 190, height: 913 }
  const separate = await sharp(shot).extract(crop).png().toBuffer()
  assert.deepEqual(await gridOf(slice, crop), await gridOf(separate, crop))
  const boxes = [40, 810].map((y, i) => ({ handle: 'e' + i, role: 'media', box: { x: 40, y, w: 100, h: 75 } }))
  const mark = input => marked(input, boxes, { x: 0, y: 0 }, { maxHeight: 330 })
  const a = await mark(slice), b = await mark(separate)
  assert.equal(a.scale, 1)
  assert.ok(a.buf.equals(b.buf))
  assert.equal((await sharp(a.buf).metadata()).width, 3 * (190 + 88))
})
