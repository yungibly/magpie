import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, close } = await workbench()
let look, parts
const all = l => l.flatMap(i => [i, ...all(i.kids)])
before(async () => { await cli('open', fixture('site')); look = await cli('look', 's4'); parts = all(look.data.items) })
after(close)
const named = text => parts.find(i => i.text?.startsWith(text)).handle

test('look says what each part is and how it relates, and says a repeated thing once', () => {
  assert.deepEqual(look.data.items.map(i => i.role), ['heading', 'grid'], look.text)
  assert.match(look.text, /heading +"Three ways to move money" +40\/1\.1 w700/); assert.match(look.text, /3 equal/); assert.match(look.text, /432x320, #f2f5fa, radius 20, pad 12/)
  const card = parts.find(i => i.role === 'card'); assert.equal(card.like.length, 2); assert.match(look.text, new RegExp(`2 more like ${card.handle}: `))
})

test('marks stand beside what they label and never on it', async () => {
  const raw = f => sharp(f).removeAlpha().raw().toBuffer({ resolveWithObject: true }), a = await raw(look.data.files.marked), b = await raw(look.data.files.plain)
  // The marked picture is the plain one with a margin around it. Text pixels must have survived.
  const left = Math.round((a.info.width - b.info.width) / 2), top = Math.round((a.info.height - b.info.height) / 2), { box } = look.data
  assert.equal(look.data.scale, 1); let hurt = 0, seen = 0
  for (const i of parts.filter(i => i.type)) for (let y = Math.ceil(i.box.y - box.y); y < i.box.y - box.y + i.box.h - 1; y++) for (let x = Math.ceil(i.box.x - box.x); x < i.box.x - box.x + i.box.w - 1; x++) {
    const p = (y * b.info.width + x) * 3, q = ((y + top) * a.info.width + x + left) * 3; seen++; if (Math.abs(b.data[p] - a.data[q]) + Math.abs(b.data[p + 1] - a.data[q + 1]) + Math.abs(b.data[p + 2] - a.data[q + 2]) > 30) hurt++
  }
  assert.ok(seen > 20000); assert.equal(hurt, 0, `${hurt} of ${seen} text pixels are covered`)
})

test('look at another width measures that width and goes back', async () => {
  const { data, text } = await cli('look', 's4', '--width', 390); assert.equal(data.box.w, 390); assert.doesNotMatch(text, /3 equal/); assert.match(data.files.marked, /s4-390-marked/)
  assert.equal((await cli('look', 's4', '--depth', 1)).data.box.w, 1440)
})

test('proportions give type steps, colour by area, spacing and corners', async () => {
  const { data, text } = await cli('look', 's5', '--facts'); assert.equal(data.colours.areas[0].hex, '#0b1f3a'); assert.ok(data.colours.areas[0].share > 0.9, text)
  const page = (await cli('look', '--facts')).text; assert.match(page, /64px +/); assert.match(page, /20px x3/); assert.match(page, /vivid colour of any kind covers/)
})

test('why shows the declarations that won, resolved through their tokens', async () => {
  const card = parts.find(i => i.role === 'card'), t = (await cli('why', card.like[0].handle)).text
  assert.match(t, /subgrid of \w+: 12 equal columns of \d+, gap 24.*on columns 5-8 of 12/); assert.match(t, /border-radius: +var\(--r\) => 20px +\[\.card\]/); assert.match(t, /padding: +var\(--pad\) => 12px/)
  assert.match(t, /::before[\s\S]*background: +var\(--accent\) => #5b3df5/); assert.doesNotMatch(t, /box-sizing|content:/)
  assert.match((await cli('why', named('Every plan'), 'place')).text, /2\/-2|2 \/ -2/)
  const hero = (await cli('why', '.hero h1')).text
  assert.match(hero, /color: +var\(--ink\) -> --navy => #0b1f3a \([\d.]+:1 on #ffffff\)/); assert.match(hero, /letter-spacing: +-0?\.02em => -1\.28px/); assert.match(hero, /font-family: +Arial +\[body, from body, \d+ up\]/)
  assert.match((await cli('why', '.card .pic', 'border-radius')).text, /calc\(var\(--r\) - var\(--pad\)\) => 8px \(concentric with \w+: 20 - 12 inset\)/)
})

test('why compares, keeps to the properties asked for, and reports conditions', async () => {
  const { text } = await cli('why', '.btn', '.card'); assert.match(text, /border-radius\n +\w+ +999px \(pill\).*\n +\w+ +var\(--r\) => 20px/)
  assert.doesNotMatch((await cli('why', '.btn', 'padding')).text, /border-radius/); assert.match((await cli('why', '.card', 'place', '--width', 390)).text, /grid-column: +1 \/ -1 @ <=700px/)
  await assert.rejects(cli('why', '.btn', 'corner-softness'), /neither a handle nor a CSS property/); await assert.rejects(cli('why', 'e9999'), /not on the page any more/)
})

test('text is given the colour it has on screen, with the authored one behind it', async () => {
  await cli('open', fixture('blend')); const near = (text, start, want) => { const m = new RegExp(`${start}[^\\n]*?(#\\w{6}) on screen \\(`).exec(text); assert.ok(m, `${start} has no colour on screen in\n${text}`); for (const i of [1, 3, 5]) assert.ok(Math.abs(parseInt(m[1].slice(i, i + 2), 16) - parseInt(want.slice(i, i + 2), 16)) <= 2, `${start}: ${m[1]}, not ${want}`) }
  const page = (await cli('look', 'body')).text, line = start => page.split('\n').find(l => l.includes(start))
  // Hard light of half-transparent #000eff on #81b81a, by the formula in the specification.
  near(page, 'Words laid twice', '#41668c'); assert.match(line('Words laid twice'), /\(#81b81a, hard-light\)/)
  near(page, 'This sentence is black', '#808080'); assert.match(line('This sentence is black'), /\(#000000, opacity 50%\)/)
  near(page, 'Small light', '#6d7989'); near(page, 'A pale layer', '#e08080'); assert.match(line('A pale layer'), /a layer over it/); near(page, 'White that is', '#f4e0c5')
  for (const s of ['Nothing comes', 'A filter that']) assert.doesNotMatch(line(s), /on screen/)
  const why = (await cli('why', '.faded')).text; near(why, 'color:', '#808080'); assert.match(why, /(3\.9|4|4\.1):1 on #ffffff/); assert.match((await cli('look', '.hero')).text, /ink #\w{6} on screen \(#81b81a, hard-light\)/)
  const facts = (await cli('look', '--facts')).text; assert.match(facts, /#(7e|7f|80)\w{4} on screen \(#000000, opacity 50%\) \d+%/); assert.doesNotMatch(facts, /#000eff/); assert.match(facts, /#c00000 \d+%/)
})
