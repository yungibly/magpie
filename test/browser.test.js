import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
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
  const from = Date.now(); assert.equal(await steady(() => Date.now() - from < 1500 ? refuse() : 'late picture'), 'late picture', 'a busy machine can refuse for longer than a second')
  n = 0; await assert.rejects(steady(refuse, 250), /Unable to capture/); assert.ok(n > 1 && n < 5, `tried ${n} times in 250ms`)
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

test('commands take turns on a page, also after one of them was killed', async () => {
  const store = new Store(home), said = [], [a, b, c] = await Promise.all([connect(store), connect(store, { say: t => said.push(t) }), connect(store)]), order = [], wait = ms => new Promise(r => setTimeout(r, ms))
  try {
    await a.hold('x'); await a.hold('x') // asking twice is fine
    const other = b.hold('y'), second = b.hold('x').then(() => order.push('b')); await other; await wait(2000); assert.deepEqual(order, []); assert.equal(said.length, 1); assert.match(said[0], /^Waiting for "magpie .*" to finish/)
    order.push('a'); a.free('x'); await second; assert.deepEqual(order, ['a', 'b'])
    await b.disconnect(); await c.hold('x'); c.free('x') // the end of a command lets go of everything
    // Two of a killed command's successors arrive together: only one may go first.
    writeFileSync(path.join(home, 'browser.busy-z'), '{"pid":999999999,"what":"look s1"}'); let inside = 0, most = 0
    await Promise.all([a, c].map(async k => { await k.hold('z'); most = Math.max(most, ++inside); await wait(300); inside--; k.free('z') })); assert.equal(most, 1)
  } finally { await Promise.all([a, b, c].map(k => k.disconnect())) }
  assert.deepEqual(readdirSync(home).filter(f => /busy/.test(f)), [])
})

test('looking at several sections at once gives the same pictures as one after the other', async () => {
  const h = place(), file = path.join(h, 'page.html'), env = { ...process.env, MAGPIE_HOME: h }, run = (...a) => new Promise((ok, no) => execFile(process.execPath, [bin, ...a], { env }, (e, out, err) => e ? no(new Error(err || out)) : ok(out)))
  writeFileSync(file, `<!doctype html><title>Three</title><style>body{margin:0;font:18px sans-serif}section{height:1000px;padding:80px}</style>${['Oak', 'Birch', 'Rowan'].map((w, i) => `<section style="background:hsl(${i * 90} 60% 80%)"><h2>${w}</h2></section>`).join('')}`)
  assert.match(await run('open', file, '--as', 'three'), /Body text 18px/) // no running text here, so the size comes from the page itself
  const shots = () => ['s1', 's2', 's3'].map(s => readFileSync(path.join(h, 'sessions/three/shots', `${s}.png`))), all = ['s1', 's2', 's3']
  for (const s of all) await run('look', s); const alone = shots(); for (const s of all) rmSync(path.join(h, 'sessions/three/shots', `${s}.png`))
  await Promise.all(all.map(s => run('look', s))); shots().forEach((b, i) => assert.ok(b.equals(alone[i]), all[i]))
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
