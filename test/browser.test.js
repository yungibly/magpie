import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { connect, targetId } from '../src/core/browser.js'
import { Store } from '../src/core/store.js'
import { steady } from '../src/core/util.js'

const home = mkdtempSync(path.join(tmpdir(), 'magpie-')), bin = fileURLToPath(new URL('../bin/magpie.js', import.meta.url))
after(() => { execFileSync(process.execPath, [bin, 'close'], { env: { ...process.env, MAGPIE_HOME: home } }) })

test('takes a refused picture again, gives up in the end, and lets every other error through at once', async () => {
  let n = 0; const refuse = () => { n++; throw new Error('Protocol error (Page.captureScreenshot): Unable to capture screenshot') }
  assert.equal(await steady(() => n < 2 ? refuse() : 'picture'), 'picture'); assert.equal(n, 2)
  n = 0; await assert.rejects(steady(refuse, 3), /Unable to capture/); assert.equal(n, 3)
  n = 0; await assert.rejects(steady(() => { n++; throw new Error('Target closed') }), /Target closed/); assert.equal(n, 1)
})

test('finds a session although another tab closes while it looks', async () => {
  const b = await connect(new Store(home))
  try {
    const gone = await b.newPage(), page = await b.newPage(), session = { name: 'x', url: 'about:blank', targetId: await targetId(page) }
    await gone.close(); b.context.pages = () => [gone, page]
    assert.equal(await b.page(session), page)
    await assert.rejects(b.page({ ...session, targetId: 'nothing' }), /The page for "x" is gone/)
  } finally { await b.disconnect() }
})
