import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { loadCommands, parseArgs } from '../src/cli.js'
import { connect, privateBrowser } from '../src/core/browser.js'
import { Store } from '../src/core/store.js'
import { visit } from '../src/core/visit.js'
import { PAGE_RUNTIME } from '../src/core/runtime.js'
import { freeze, resize, shootElement } from '../src/core/page.js'
import { compare, size } from '../src/core/image.js'
import { sleep } from '../src/core/util.js'

const fixture = n => 'file://' + fileURLToPath(new URL(`./fixtures/explore/${n}.html`, import.meta.url))
const home = mkdtempSync(path.join(tmpdir(), 'magpie-explore-')), store = new Store(home), commands = await loadCommands()
let browser
before(async () => { browser = await privateBrowser() })
after(async () => {
  await browser?.close(); const pid = store.read('browser.json')?.pid; await cli('close')
  for (let i = 0; pid && i < 50; i++) { try { process.kill(pid, 0) } catch { break } await sleep(100) } // its profile is written until the end
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})
async function open(name, viewport = { width: 1440, height: 900 }, slow = 1) {
  const page = await browser.newPage({ viewport }); await page.addInitScript(PAGE_RUNTIME)
  if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  await page.goto(fixture(name)); await sleep(150); return page
}

for (const slow of [1, 6]) test(`shooting a tall element never resizes the page and leaves it as it was${slow > 1 ? `, on a machine ${slow} times slower` : ''}`, async () => {
  const page = await open('tall', undefined, slow); await page.evaluate(() => scrollTo(0, 300)); await sleep(150); await freeze(page)
  const state = () => page.evaluate(() => [document.documentElement.scrollHeight, scrollY].join())
  // What the picture is made of, so that a failure says whether the page or only its drawing changed.
  const drawn = () => page.evaluate(() => { const c = s => getComputedStyle(document.querySelector(s)); return JSON.stringify({ background: c('.tall').backgroundColor, reveal: c('.late').opacity, tick: document.getElementById('tick').textContent, animations: document.getAnimations().map(a => `${a.transitionProperty || a.animationName} ${a.playState} ${Math.round(a.currentTime)}`) }) })
  const was = await state(), a = await shootElement(page, '#tall'), first = await drawn(), b = await shootElement(page, '#tall'), second = await drawn()
  assert.deepEqual(await page.evaluate(() => window.resizes), [])
  assert.equal(await state(), was)
  assert.deepEqual(await size(a), { width: 1440, height: 2300 })
  if (!a.equals(b)) { const d = await compare(a, b, { threshold: 0.002 }); assert.fail(`two shots of a frozen page differ in ${d.changed} of pixels, mean distance ${d.distance}, at ${JSON.stringify(d.box)}\nafter the first:  ${first}\nafter the second: ${second}`) }
  await page.close()
})

test('joined pieces show no seam, no floating menu and no hole where a scroll reveal was waiting', async () => {
  const page = await open('tall'); await freeze(page)
  const joined = await shootElement(page, '#tall')
  // The same section photographed in one piece, in a window tall enough to hold it.
  const big = await open('tall', { width: 1440, height: 3400 })
  await big.addStyleTag({ content: 'nav{display:none}.hero{height:100px!important}.late{opacity:1!important}.stick{position:static!important}' }); await sleep(700)
  await big.evaluate(() => { document.getElementById('tall').className = document.getElementById('tall').className }); await freeze(big)
  const bg = async buf => [...(await sharp(buf).extract({ left: 1300, top: 40, width: 1, height: 2200 }).removeAlpha().raw().toBuffer())].reduce((s, v, i, a) => (i % 3 ? s : s.add(a.slice(i, i + 3).join())), new Set())
  assert.equal((await bg(joined)).size, 1, 'one background colour from top to bottom')
  const tick = p => p.evaluate(() => { document.getElementById('tick').style.visibility = 'hidden' })
  await tick(page); await tick(big)
  const one = await shootElement(page, '#tall'), whole = await big.locator('#tall').boundingBox().then(b => big.screenshot({ clip: b }))
  const d = await compare(await sharp(one).toBuffer(), whole, { threshold: 0.12 })
  assert.ok(d.changed < 0.0005, `differs in ${d.changed} of pixels at ${JSON.stringify(d.box)}`)
  await page.close(); await big.close()
})

test('floating things can be kept on request', async () => {
  const page = await open('tall'); await page.evaluate(() => scrollTo(0, 1000)); await sleep(100); await freeze(page)
  const top = async o => (await sharp(await shootElement(page, 'h2', { pad: 420, ...o })).removeAlpha().raw().toBuffer()).slice(0, 3).join()
  assert.notEqual(await top(), await top({ floating: 'keep' }))
  await page.close()
})

// ---- the commands, against a browser that outlives each of them -----------------------------------
/** Runs a command the way the CLI does, with its own connection. Returns {text, data}. */
async function cli(name, ...argv) {
  let link, out = {}; const { args, flags } = parseArgs(argv, commands[name].flags)
  const ctx = { args, flags, store, note() {}, async browser() { return (link ??= await connect(store)) }, print(text, data) { out = { text, data } } }
  try { await commands[name].run(ctx) } finally { await link?.disconnect() } return out
}
const onPage = async (session, fn) => { const b = await connect(store); try { return await (await b.page(store.session(session))).evaluate(fn) } finally { await b.disconnect() } }

test('open finds the bands a designer would name, whatever the wrappers', async () => {
  const { data, text } = await cli('open', fixture('site'))
  assert.deepEqual(data.sections.map(s => s.kind), ['nav', 'hero', 'logos', 'cards', 'band', 'footer'], text)
  assert.match(data.sections[3].label, /Three ways to move money/); assert.equal(data.sections[3].also.length, 1, 'the heading and its cards are siblings, one section')
  assert.equal(await onPage('site', () => window.said), 'no'); assert.match(text, /cookie banner.*Reject all/)
  const sheet = await size(data.overview.file); assert.ok(sheet.width > 700 && sheet.height > 300)
})

test('a page opened narrow stays narrow, and another width does not outlive the command', async () => {
  await cli('open', fixture('site'), '--as', 'phone', '--width', '390'); const now = () => onPage('phone', () => [innerWidth, innerHeight, sizes.length].join())
  const was = await now(); assert.match(was, /^390,900,/); assert.equal(await now(), was, 'coming back does not resize it')
  // As a killed command would leave it.
  const b = await connect(store), p = await b.page(store.session('phone')); await resize(p, { width: 800, height: 3000 }); await b.disconnect(); assert.match(await now(), /^800,3000,/)
  const c = { store, flags: { session: 'phone' }, browser: async () => (c.link ??= await connect(store)) }, v = await visit(c, { width: 1024 })
  assert.equal(await v.page.evaluate(() => innerWidth), 1024); await v.leave(); const left = await v.page.evaluate(() => sizes.length); await c.link.disconnect()
  assert.equal(await now(), `390,900,${left}`, 'back at its own size before the connection ends')
})

test('inner scrollers and scripted wheels are read as one long page', async () => {
  const inner = (await cli('open', fixture('inner'))).data; assert.equal(inner.scroll.kind, 'element'); assert.deepEqual(inner.sections.map(s => s.y), [0, 900, 1800])
  const wheel = (await cli('open', fixture('wheel'))).data; assert.equal(wheel.scroll.kind, 'virtual')
  assert.deepEqual(wheel.sections.map(s => [s.y, s.kind]), [[0, 'hero'], [900, 'band'], [1800, 'canvas'], [4500, 'band']]); assert.deepEqual(wheel.overview.unseen, [])
})
