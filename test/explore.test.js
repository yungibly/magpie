import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { privateBrowser } from '../src/core/browser.js'
import { PAGE_RUNTIME } from '../src/core/runtime.js'
import { freeze, shootElement } from '../src/core/page.js'
import { compare, size } from '../src/core/image.js'
import { sleep } from '../src/core/util.js'

const fixture = n => 'file://' + fileURLToPath(new URL(`./fixtures/explore/${n}.html`, import.meta.url))
let browser
before(async () => { browser = await privateBrowser() })
after(() => browser?.close())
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
