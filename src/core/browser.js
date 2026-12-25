import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { closeSync, openSync, utimesSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { UserError, alive, clip, sleep } from './util.js'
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
    // The daemon inherits its own descriptors. A batch can start it many times.
    try {
      spawn(process.execPath, [fileURLToPath(new URL('./daemon.js', import.meta.url)), store.home], { detached: true, stdio: ['ignore', log, log] }).on('exit', code => { left = code }).unref()
    } finally { closeSync(log) }
  }
  // Another command may have won the start, so what counts is that a living one says where it is, not that ours does.
  for (let i = 0; i < 400 && !left; i++) { info = known(store); if (info?.ws && alive(info.pid)) return info; await sleep(100) }
  throw new UserError(`The browser did not start. Log: ${store.file('browser.log')}\n${readFileSync(store.file('browser.log'), 'utf8').slice(-600)}`)
}

/**
 * One command at a time per open page. Commands scroll it, resize it and hold it still, so two at once would spoil each
 * other's pictures without noticing. The others wait their turn. Resolves to a function that lets go again.
 */
async function hold(store, name, say = () => {}, limit = 600000) {
  const file = store.file(`browser.busy-${name}`), guard = file + '.guard', mine = JSON.stringify({ pid: process.pid, id: Math.random(), what: clip(process.argv.slice(2).join(' ') || 'a script', 60) })
  const held = () => { try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return null } }
  const make = (f, text = '') => { try { writeFileSync(f, text, { flag: 'wx' }); return true } catch (e) { if (e.code !== 'EEXIST') throw e; return false } }
  const older = (f, ms) => { try { return Date.now() - statSync(f).mtimeMs > ms } catch { return false } }
  for (const t0 = Date.now(); !make(file, mine);) {
    const by = held()
    // Left by a command that was killed. Only one of those waiting may clear it away, or it could take a new holder's place.
    if (by ? !alive(by.pid) : older(file, 5000)) {
      if (make(guard)) { try { const now = held(); if (now ? !alive(now.pid) : older(file, 5000)) rmSync(file, { force: true }) } finally { rmSync(guard, { force: true }) } } else if (older(guard, 5000)) rmSync(guard, { force: true })
      continue
    }
    if (by && Date.now() - t0 > 1500) { say(`Waiting for "magpie ${by.what}" to finish with this page.`); say = () => {} }
    if (Date.now() - t0 > limit) throw new UserError(`"magpie ${by?.what}" (process ${by?.pid}) has been using the page "${name}" for ${Math.round(limit / 60000)} minutes. Stop it, or open the page under another name: magpie open <url> --as <name>`)
    await sleep(60 + Math.random() * 90)
  }
  return () => { if (readFileSync(file, 'utf8') === mine) rmSync(file, { force: true }) }
}

/** Shared browser: {context, page(session), hold(name), free(name), newPage(opts), disconnect()} */
export async function connect(store, { say } = {}) {
  const { chromium } = playwright(), file = path.join(store.home, 'browser.json'); store.dir()
  let b; for (let again = false; !b; again = true) {
    const info = await running(store), now = new Date(); try { utimesSync(file, now, now) } catch {}
    try { b = await chromium.connectOverCDP(info.ws) } catch (e) {
      // Nobody listens there: the browser died without a word, and its process number may belong to something else by now.
      if (again || !/ECONNREFUSED/.test(e.message)) throw e
      if (known(store)?.ws === info.ws) rmSync(file, { force: true })
    }
  }
  const context = b.contexts()[0], holding = new Map(), free = name => { try { holding.get(name)?.() } catch {} holding.delete(name) }
  return {
    context,
    /** Keeps other commands off a page until free() or the end of this one. */
    async hold(name) { if (holding.has(name)) return; holding.set(name, await hold(store, name, say)) },
    free,
    /** A page that lives past this command. Runtime hooks (freeze etc.) are installed before any site script. */
    async newPage() { const p = await context.newPage(); await p.addInitScript(PAGE_RUNTIME); return p },
    /** The open page behind a session, matched by DevTools target id. */
    async page(session) {
      // Whoever had the page before us may have reloaded it, so what we read about it earlier could be out of date.
      await this.hold(session.name); Object.assign(session, store.read('sessions', session.name, 'session.json'))
      for (const p of context.pages()) if (await targetId(p).catch(() => null) === session.targetId) { await p.addInitScript(PAGE_RUNTIME); return p } // a tab may close while we look; init scripts end with the connection that added them
      throw new UserError(`The page for "${session.name}" is gone. Reopen it with: magpie open ${session.url} --as ${session.name}`)
    },
    async disconnect() { try { await b.close() } catch {} for (const name of [...holding.keys()]) free(name) }, // closes the connection, not the browser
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
