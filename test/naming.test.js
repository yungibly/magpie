// A handle is only good inside magpie. For everywhere else look and why name a selector, and it has to hold in the page as the server sends it.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, onPage, close } = await workbench()
after(close)
await cli('open', fixture('naming'))
const nameOf = async (t, by = 'why') => (await cli(by, t)).text.match(/^selector {2}(.*?) {2}\((.*)\)$/m)?.slice(1)
/** Counts matches in the source as it is on disk, read by a page that never ran it. */
const inSource = css => onPage('naming', new Function(`return new DOMParser().parseFromString(${JSON.stringify(readFileSync(fileURLToPath(fixture('naming')), 'utf8'))}, 'text/html').querySelectorAll(${JSON.stringify(css)}).length`))
const onlyHere = (css, own) => onPage('naming', new Function(`const l = document.querySelectorAll(${JSON.stringify(css)}); return l.length === 1 && l[0].matches(${JSON.stringify(own)})`))

test('look and why name a selector for exactly this element, here and in the page as sent', async () => {
  const cases = [['h1', 'h1'], ['main > section:has(h1)', 'section:has(h1)'], ['.tide-table', '.tide-table'], ['.trays p:nth-child(2)', '.trays > p:nth-of-type(2)'], ['.trays', '.trays']]
  for (const [at, want] of cases) { const [css, said] = await nameOf(at); assert.equal(css, want); assert.match(said, /^unique here and in the HTML the server sends/); assert.equal(await inSource(css), 1); assert.ok(await onlyHere(css, at)) }
  assert.deepEqual(await nameOf('.tide-table', 'look'), await nameOf('.tide-table'))
  assert.match((await nameOf('.trays p:nth-child(2)'))[1], /by its place among its siblings/)
})

test('no attribute of ours, no name a build made up, no class a script added', async () => {
  for (const at of ['.Q7xkPz', '.kUyDqE', '.harbour_soundings__aB3xZ', '.tide-table']) { const [css, said] = await nameOf(at); assert.doesNotMatch(css, /data-mp|Q7xkPz|kUyDqE|aB3xZ|ready-set/); assert.equal(await inSource(css), 1, css); assert.ok(await onlyHere(css, at), css); assert.match(said, /^unique here and in/) }
  assert.equal((await nameOf('.harbour_soundings__aB3xZ'))[0], '[class*="soundings"]')
})

test('says so when no selector holds in the page as sent', async () => {
  const [css, said] = await nameOf('#moon'); assert.equal(css, '#moon'); assert.match(said, /none was found that is unique in the HTML the server sends too, where this one matches nothing/)
})

test('names that other commands print without the hash of the build are taken as they are', async () => {
  const [a, b, c] = await Promise.all([cli('look', '.harbour_soundings__aB3xZ')]).then(async ([a]) => [a, await cli('look', 'div.soundings'), await cli('look', '.harbour_soundings h2').catch(e => e)])
  assert.equal(b.data.handle, a.data.handle); assert.ok(c); await assert.rejects(cli('look', '.sounding'), /Nothing matches "\.sounding"/)
})
