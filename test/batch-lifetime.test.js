import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readdirSync, readlinkSync, realpathSync } from 'node:fs'
import { createServer } from 'node:http'
import { invoke } from '../src/commands/batch.js'
import { stage } from '../src/core/ablate.js'
import { connect } from '../src/core/browser.js'
import { openHooked } from '../src/core/gl-read.js'
import { workbench } from './fixtures/explore/workbench.js'

const signals = ['SIGINT', 'SIGTERM']
const listeners = () => signals.map(s => process.listeners(s))

test('an unserializable command result fails just that line', () => {
  // Simulate a command returning a BigInt. Isolate the replacement in its own process.
  const script = `
    import batch from './src/commands/batch.js'
    import open from './src/commands/open.js'
    open.run = async ({ print }) => print('test', { count: 1n })
    await batch.run({ args: [] })
  `
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
    input: '{"id":1,"args":["open"]}\n{"id":2,"args":["open","--help"]}\n',
  })
  assert.equal(child.status, 1, child.stderr)
  const lines = child.stdout.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(lines.map(r => [r.id, r.ok]), [[1, false], [2, true]])
  assert.match(lines[0].error, /BigInt/i)
})

test('success, failure and restarting the browser release only the command’s resources', { timeout: 60000 }, async t => {
  const { store, close, onPage } = await workbench()
  const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    .end('<!doctype html><style>button:hover{color:red}</style><main><h1>Field notes</h1><button>Read</button></main>'))
  const unrelated = () => {}
  for (const s of signals) process.on(s, unrelated)
  t.after(async () => {
    for (const s of signals) process.off(s, unrelated)
    server.close()
    await close()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const run = (...args) => invoke(args, store)
  await run('open', url, '--as', 'notes')
  const before = listeners()
  const result = await run('act', 'button', 'hover')
  assert.equal(result.state, 'hover')
  assert.deepEqual(listeners(), before)
  for (const args of [['act', '#missing', 'hover'], ['motion', '#missing'], ['sweep', '#missing']]) {
    await assert.rejects(run(...args), /Nothing matches/)
    assert.deepEqual(listeners(), before)
    assert.equal(existsSync(store.file('browser.busy-notes')), false)
  }
  assert.equal(await onPage('notes', () => window.__mp.frozen), true)

  await run('close')
  assert.equal((await run('peek', url, '--no-shot')).status, 200)
  await run('close')
  // Only count this home's browser log. The test runner can open other files.
  if (existsSync('/proc/self/fd')) {
    const log = realpathSync(store.file('browser.log'))
    for (const fd of readdirSync('/proc/self/fd')) {
      let target
      try { target = readlinkSync('/proc/self/fd/' + fd) } catch { continue }
      assert.notEqual(target, log)
    }
  }
})

test('failure before stage or canvas setup finishes still runs cleanup', async () => {
  const { store, close } = await workbench()
  let browser
  try {
    browser = await connect(store)
    const page = await browser.newPage(), before = listeners()
    await page.setContent('<main data-mp="s1">Notes</main>')
    await assert.rejects(stage(page, 's2'))
    assert.deepEqual(listeners(), before)
    const prepared = await stage(page, 's1')
    try { assert.ok((await prepared.shoot()).png.length) } finally { await prepared.close() }
    assert.deepEqual(listeners(), before)
    const tabs = browser.context.pages().length
    await assert.rejects(openHooked(browser, 'about:blank', { width: 'invalid', height: 900 }), /width/)
    assert.equal(browser.context.pages().length, tabs)
    assert.deepEqual(listeners(), before)
    const site = await openHooked(browser, 'about:blank', { width: 390, height: 900 })
    await site.close()
    assert.equal(browser.context.pages().length, tabs)
    assert.deepEqual(listeners(), before)
  } finally { await browser?.disconnect(); await close() }
})
