import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { workbench, fixture } from './fixtures/explore/workbench.js'
import { privateBrowser } from '../src/core/browser.js'
import { PAGE_RUNTIME } from '../src/core/runtime.js'
import { arrive } from '../src/core/arrive.js'

const { store, cli, close } = await workbench()
let browser, page, session
before(async () => {
  browser = await privateBrowser(); page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); await page.addInitScript(PAGE_RUNTIME); await page.goto(fixture('late'))
  session = { name: 'late', openedAt: 'x', sections: [] }; store.write(session, 'sessions', 'late', 'session.json')
})
after(async () => { await browser?.close(); await close() })

test('waits for a canvas that mounts after three seconds in view, says so, and does not wait twice', async () => {
  const r = await arrive(page, '#late', { session, store }), c = r.late.find(l => l.what === 'canvas'); assert.ok(c, JSON.stringify(r)); assert.deepEqual([c.w, c.h], [1200, 480])
  assert.ok(c.after >= 2700 && c.after < 5900, `after ${c.after}`); assert.deepEqual(r.empty, []); assert.match(r.text.join(), /a canvas \(e\d+, 1200x480\) arrived after/)
  // It was still growing when it mounted: the disc must have reached its full size before the page was held.
  assert.equal(await page.evaluate(() => { const g = document.querySelector('canvas').getContext('2d').getImageData(600 + 190, 240, 1, 1).data; return g[3] }), 255); assert.ok(await page.evaluate(() => __mp.frozen))
  const t = Date.now(), again = await arrive(page, '#late', { session, store }); assert.ok(again.cached); assert.ok(Date.now() - t < 800); assert.ok(store.read('sessions', 'late', 'session.json').arrivals['#late@1440'])
})

test('sees parts take turns, counts them, and leaves the first one showing', async () => {
  const r = await arrive(page, '#turns', { session, store }), m = r.moves.find(m => m.what === 'states'); assert.ok(m, JSON.stringify(r)); assert.equal(m.states, 4); assert.ok(m.whole); assert.ok(Math.abs(m.every - 4000) < 300, String(m.every))
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.turns div')].findIndex(e => e.className === 'on')), m.first)
})

test('names a strip that runs, and has nothing to say about a still section', async () => {
  const strip = await arrive(page, '#strip'), calm = await arrive(page, '#calm')
  assert.deepEqual(strip.moves.map(m => [m.what, m.every]), [['marquee', 12000]]);
  assert.deepEqual(calm.text, []); assert.equal(await arrive(page, '#nowhere'), null)
})
