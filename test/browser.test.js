import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { connect, targetId } from '../src/core/browser.js'
import { Store } from '../src/core/store.js'
import { alive, steady } from '../src/core/util.js'

const bin = fileURLToPath(new URL('../bin/magpie.js', import.meta.url)), homes = []
const place = () => { const h = mkdtempSync(path.join(tmpdir(), 'magpie-')); homes.push(h); return h }, home = place()
const info = h => JSON.parse(readFileSync(path.join(h, 'browser.json'), 'utf8'))
after(() => { for (const h of homes) execFileSync(process.execPath, [bin, 'close'], { env: { ...process.env, MAGPIE_HOME: h } }) })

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

test('commands that start together share one browser', async () => {
  const h = place(), all = await Promise.all([1, 2, 3, 4].map(() => connect(new Store(h))))
  try {
    const page = await all[0].newPage(), id = await targetId(page)
    for (const b of all.slice(1)) { let ids = []; for (let i = 0; i < 100 && !ids.includes(id); i++) { ids = await Promise.all(b.context.pages().map(p => targetId(p).catch(() => null))); await new Promise(r => setTimeout(r, 50)) } assert.ok(ids.includes(id), 'every command sees the page the first one opened') }
  } finally { await Promise.all(all.map(b => b.disconnect())) }
})

test('is not misled by what an earlier browser left behind', async () => {
  const left = { 'a file that was never finished': '', 'half a file': '{"pid": 12', 'a process that is gone': '{"pid":999999999,"ws":"ws://127.0.0.1:1/devtools/browser/x"}', 'a number that now belongs to another process': `{"pid":${process.pid},"ws":"ws://127.0.0.1:1/devtools/browser/x"}` }
  await Promise.all(Object.entries(left).map(async ([what, text]) => {
    const h = place(); mkdirSync(path.join(h, 'profile')); writeFileSync(path.join(h, 'profile', 'DevToolsActivePort'), '1\n/devtools/browser/x'); writeFileSync(path.join(h, 'browser.json'), text)
    const b = await connect(new Store(h)); try { assert.ok(b.context, what); assert.notEqual(info(h).pid, process.pid, what) } finally { await b.disconnect() }
  }))
})

test('says why when the browser cannot start, and does not block the next try', async () => {
  const h = place(); writeFileSync(path.join(h, 'profile'), 'a file where the folder should be')
  await assert.rejects(connect(new Store(h)), /The browser did not start\. Log:/); assert.ok(!existsSync(path.join(h, 'browser.json')))
  rmSync(path.join(h, 'profile')); const b = await connect(new Store(h)); await b.disconnect()
})

test('close comes back when the browser is gone, so its folder can be deleted at once', async () => {
  const h = place(), b = await connect(new Store(h)); await (await b.newPage()).goto('data:text/html,<h1>Busy writing</h1>'); await b.disconnect(); const { pid } = info(h)
  assert.match(execFileSync(process.execPath, [bin, 'close'], { env: { ...process.env, MAGPIE_HOME: h }, encoding: 'utf8' }), /^Closed\./)
  assert.equal(alive(pid), false); rmSync(h, { recursive: true }); homes.splice(homes.indexOf(h), 1)
})
