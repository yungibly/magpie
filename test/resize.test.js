import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { workbench } from './fixtures/explore/workbench.js'
import { connect, targetId } from '../src/core/browser.js'
import { resize, frames } from '../src/core/page.js'
import { visit } from '../src/core/visit.js'

test('visits ignore browser decorations and repair a window resized behind emulation', async () => {
  const { store, onPage, close } = await workbench(), viewport = { width: 390, height: 900 }
  const server = createServer((req, res) => res.end('<!doctype html><script>window.resizes = 0; onresize = () => resizes++</script>'))
  let browser
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening')
    browser = await connect(store)
    const tab = await browser.newPage()
    await resize(tab, viewport)
    await tab.goto(`http://127.0.0.1:${server.address().port}/`)
    store.saveSession({ name: 'phone', targetId: await targetId(tab), viewport })
    await browser.disconnect()

    browser = await connect(store)
    const ctx = { store, flags: {}, browser: async () => browser }
    const { page, changed } = await visit(ctx)
    assert.equal(changed, false, 'the visible page already has the right dimensions')
    const c = await page.context().newCDPSession(page)
    const { windowId, bounds } = await c.send('Browser.getWindowForTarget')
    await page.setViewportSize(viewport)
    await c.send('Browser.setWindowBounds', { windowId, bounds: { width: 800, height: 1200 } })
    assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), [390, 900])
    await visit(ctx)
    assert.deepEqual((await c.send('Browser.getWindowForTarget')).bounds, bounds)
    await frames(page)
    await browser.disconnect()
    assert.deepEqual(await onPage('phone', () => [innerWidth, innerHeight, resizes]), [390, 900, 0])
  } finally { server.close(); await browser?.disconnect(); await close() }
})
