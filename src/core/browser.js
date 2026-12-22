import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { openSync, utimesSync, readFileSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { UserError, alive, sleep } from './util.js'
import { PAGE_RUNTIME } from './runtime.js'

const require = createRequire(import.meta.url)
export function playwright() {
  try { return require('playwright') } catch { throw new UserError('Playwright is missing. Install it with: npm i playwright && npx playwright install chromium') }
}

const known = store => { try { return store.read('browser.json') } catch { return null } } // null too while it is being written

/** How to reach this home's browser, started if need be: {pid, ws}. */
async function running(store) {
  let info = known(store), left = null
  if (!info || !alive(info.pid)) {
    const log = openSync(store.file('browser.log'), 'a')
    spawn(process.execPath, [fileURLToPath(new URL('./daemon.js', import.meta.url)), store.home], { detached: true, stdio: ['ignore', log, log] }).on('exit', code => { left = code }).unref()
  }
  // Another command may have won the start, so what counts is that a living one says where it is, not that ours does.
  for (let i = 0; i < 400 && !left; i++) { info = known(store); if (info?.ws && alive(info.pid)) return info; await sleep(100) }
  throw new UserError(`The browser did not start. Log: ${store.file('browser.log')}\n${readFileSync(store.file('browser.log'), 'utf8').slice(-600)}`)
}

/** Shared browser: {context, page(session), newPage(opts), disconnect()} */
export async function connect(store) {
  const { chromium } = playwright(), file = path.join(store.home, 'browser.json'); store.dir()
  let b; for (let again = false; !b; again = true) {
    const info = await running(store), now = new Date(); try { utimesSync(file, now, now) } catch {}
    try { b = await chromium.connectOverCDP(info.ws) } catch (e) {
      // Nobody listens there: the browser died without a word, and its process number may belong to something else by now.
      if (again || !/ECONNREFUSED/.test(e.message)) throw e
      if (known(store)?.ws === info.ws) rmSync(file, { force: true })
    }
  }
  const context = b.contexts()[0]
  return {
    context,
    /** A page that lives past this command. Runtime hooks (freeze etc.) are installed before any site script. */
    async newPage() { const p = await context.newPage(); await p.addInitScript(PAGE_RUNTIME); return p },
    /** The open page behind a session, matched by DevTools target id. */
    async page(session) {
      for (const p of context.pages()) if (await targetId(p).catch(() => null) === session.targetId) { await p.addInitScript(PAGE_RUNTIME); return p } // a tab may close while we look; init scripts end with the connection that added them
      throw new UserError(`The page for "${session.name}" is gone. Reopen it with: magpie open ${session.url} --as ${session.name}`)
    },
    async disconnect() { try { await b.close() } catch {} }, // closes the connection, not the browser
  }
}
export async function targetId(page) {
  const c = await page.context().newCDPSession(page)
  try { return (await c.send('Target.getTargetInfo')).targetInfo.targetId } finally { await c.detach().catch(() => {}) }
}
/** A separate, private headless browser: for rendering local files and for clean-room measurement. Caller closes it. */
export async function privateBrowser() {
  return playwright().chromium.launch({ args: ['--hide-scrollbars', '--force-color-profile=srgb', '--disable-lcd-text'] })
}
