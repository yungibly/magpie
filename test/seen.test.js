import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, close } = await workbench()
after(close)

test('text is given the colour it has on screen, with the authored one behind it', async () => {
  await cli('open', fixture('blend')); const near = (text, start, want) => { const m = new RegExp(`${start}[^\\n]*?(#\\w{6}) on screen \\(`).exec(text); assert.ok(m, `${start} has no colour on screen in\n${text}`); for (const i of [1, 3, 5]) assert.ok(Math.abs(parseInt(m[1].slice(i, i + 2), 16) - parseInt(want.slice(i, i + 2), 16)) <= 2, `${start}: ${m[1]}, not ${want}`) }
  const page = (await cli('look', 'body')).text, line = start => page.split('\n').find(l => l.includes(start))
  // Hard light of half-transparent #000eff on #81b81a, by the formula in the specification.
  near(page, 'Words laid twice', '#41668c'); assert.match(line('Words laid twice'), /\(#81b81a, hard-light\)/)
  near(page, 'This sentence is black', '#808080'); assert.match(line('This sentence is black'), /\(#000000, opacity 50%\)/)
  near(page, 'Small light', '#6d7989'); near(page, 'A pale layer', '#e08080'); assert.match(line('A pale layer'), /a layer over it/); near(page, 'White that is', '#f4e0c5')
  for (const s of ['Nothing comes', 'A filter that']) assert.doesNotMatch(line(s), /on screen/)
  const why = (await cli('why', '.faded')).text; near(why, 'color:', '#808080'); assert.match(why, /contrast on screen (3\.9|4|4\.1):1/); assert.match((await cli('look', '.hero')).text, /ink #\w{6} on screen \(#81b81a, hard-light\)/)
  const facts = (await cli('look', '--facts')).text; assert.match(facts, /#(7e|7f|80)\w{4} on screen \(#000000, opacity 50%\) \d+%/); assert.doesNotMatch(facts, /#000eff/); assert.match(facts, /#c00000 \d+%/)
})
