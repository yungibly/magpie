// A handle that no longer answers says why, as far as that is known, and names a command that gives new ones.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { workbench, fixture } from './fixtures/explore/workbench.js'

const { cli, onPage, close } = await workbench()
after(close)
const refusal = (...a) => cli(...a).then(() => assert.fail(`${a.join(' ')} was not refused`), e => e.message)
/** The handle of an element on the page, by its id. */
const handleOf = id => onPage(undefined, `document.getElementById('${id}').getAttribute('data-mp')`)
/** Runs the command that the text recommends, exactly as it is written there. */
const recommended = async text => { const [, name, rest] = text.match(/magpie (open|look) (.+)$/); return cli(name, ...rest.replace(/'/g, '').split(' ')) }

test('a part the site swaps at another width is refused as that, and the command in the refusal gives handles that work', async () => {
  await cli('open', fixture('swap')); await cli('look', 's3')
  const south = await handleOf('south'), year = 's2'
  // At the other width: gone there, and only a page opened at that width gives handles that last.
  const there = await refusal('look', year, '--width', 390)
  assert.match(there, /^s2 is not on the page any more: the site took that part out.* laid out at 390 wide\. The page was not reloaded\./); assert.match(there, /open 'file:.*swap\.html' --width 390$/)
  // Back at the usual width. #crew came back as it was, so its handle still answers; the others are new elements.
  assert.equal((await cli('look', 's4')).data.handle, 's4')
  const e = await refusal('why', south); assert.match(e, /laid out at 390 wide/); assert.match(e, /magpie look s3$/, 'its section is still there')
  await recommended(e); const fresh = await handleOf('south'); assert.ok(fresh && fresh !== south); assert.match((await cli('why', fresh)).text, /The south/)
  const back = await refusal('look', year); assert.match(back, /laid out at 390 wide/); assert.match(back, /--width 1440$/); await recommended(back); assert.match((await cli('look', year)).text, /The whole year/)
  await recommended(there); assert.match((await cli('look', year)).text, /Today/); assert.equal((await cli('look', year)).data.width, 390)
})

test('a swap that nothing is known about names no cause', async () => {
  await cli('open', fixture('swap'), '--width', 1440); await cli('look', 's3'); const south = await handleOf('south')
  await onPage(undefined, () => { for (const id of ['south', 'crew']) { const e = document.getElementById(id), n = e.cloneNode(true); n.removeAttribute('data-mp'); e.replaceWith(n) } })
  for (const h of [south, 's4']) { const t = await refusal('look', h); assert.match(t, /the site has replaced that part since\. The page was not reloaded\./); assert.doesNotMatch(t, /wide\. The page/) }
  // A later change of width does not become the cause of what was gone before it.
  await cli('look', 's3', '--width', 900); assert.match(await refusal('look', 's4'), /has replaced that part since/)
})

test('a handle that this page never had is not called replaced', async () => {
  assert.match(await refusal('look', 'e9999'), /^There is no e9999 on this page as it was last loaded\./); assert.match(await refusal('look', 's77'), /^There is no s77 .*magpie open '/)
})
