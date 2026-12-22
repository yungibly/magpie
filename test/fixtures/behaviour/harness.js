// Runs a real command against a fixture in a private browser, on a machine as slow as asked.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { privateBrowser } from '../../../src/core/browser.js'
import { PAGE_RUNTIME } from '../../../src/core/runtime.js'
import { freeze } from '../../../src/core/page.js'
import { Store } from '../../../src/core/store.js'
import { sleep } from '../../../src/core/util.js'

export const SLOW = +process.env.MAGPIE_SLOW || 1 // MAGPIE_SLOW=4 holds the CPU back throughout, as on a busy build machine
export const url = n => 'file://' + fileURLToPath(new URL(`./${n}.html`, import.meta.url))
export async function lab() {
  const browser = await privateBrowser(), store = new Store(mkdtempSync(path.join(tmpdir(), 'magpie-behaviour-')))
  return {
    store,
    /** A fixture opened the way `magpie open` leaves it: settled and frozen. run(command, args, flags) gives {text, data}. */
    async open(name, { slow: rate = 1, width = 1440, height = 900 } = {}) {
      const slow = Math.max(rate, SLOW)
      const context = await browser.newContext({ viewport: { width, height } })
      const newPage = async () => { const p = await context.newPage(); await p.addInitScript(PAGE_RUNTIME); if (slow > 1) await (await context.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow }); return p }
      const page = await newPage(); await page.goto(url(name)); await sleep(150)
      await page.evaluate(() => { const l = [...document.querySelectorAll('section')]; (l.length ? l : [document.body]).forEach((e, i) => e.setAttribute('data-mp', 's' + (i + 1))) }); await freeze(page)
      const session = { name: `${name}-${slow}`, url: url(name), viewport: { width, height }, scroll: { kind: 'document' } }; store.saveSession(session)
      return {
        page, session, close: () => context.close(),
        async run(command, args, flags = {}) { const out = {}; await command.run({ args, flags: { session: session.name, ...flags }, store, browser: async () => ({ context, newPage, page: async () => page }), print(text, data) { out.text = text; out.data = data }, note() {} }); return out },
      }
    },
    async close() { await browser.close(); rmSync(store.home, { recursive: true, force: true }) },
  }
}

export const near = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a}, expected ${b} give or take ${tol}`)
/** One browser for a whole test file. on(fixture, options, fn) opens a page for one test and closes it after. */
export function inBrowser() {
  let L; before(async () => { L = await lab() }); after(() => L?.close())
  return { store: () => L.store, on: async (fixture, options, fn) => { const p = await L.open(fixture, options); try { return await fn(p) } finally { await p.close() } } }
}
