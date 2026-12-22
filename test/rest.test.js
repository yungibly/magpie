import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, onPage, close } = await workbench()
after(close)
const all = l => l.flatMap(i => [i, ...all(i.kids)])

test('sticky cards are measured where they are laid out, not piled up as the scroll left them', async () => {
  await cli('open', fixture('layers'))
  await onPage(undefined, () => scrollTo(0, 1500)); const { data } = await cli('look', '.pile'), [first, ...ys] = all(data.items).flatMap(i => (i.role === 'card' ? [i, ...i.like] : [])).map(i => Math.round(i.box.y)); assert.deepEqual(ys, [first + 400, first + 800])
  const { data: third } = await cli('look', '.pile > div:nth-child(3)'); assert.equal(third.box.y, first + 800); assert.match((await cli('why', '.pile > div:nth-child(2) h3')).text, /^\S+ <h3> "Second/)
  const { info } = await sharp(third.files.plain).raw().toBuffer({ resolveWithObject: true }), px = await sharp(third.files.plain).extract({ left: info.width / 2 | 0, top: info.height - 60, width: 1, height: 1 }).removeAlpha().raw().toBuffer(); assert.deepEqual([...px], [238, 238, 255])
})

test('a card cut off by the edge of its strip is one of the group, not an exception', async () => {
  const cards = all((await cli('look', '.strip')).data.items).filter(i => i.role === 'card'); assert.equal(cards.length, 1); assert.equal(cards[0].odd, undefined); assert.equal(Math.round(cards[0].box.w), 380); assert.ok(cards[0].like.some(k => k.box.w < 300))
})
