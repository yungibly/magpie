// Detached process that owns one Chromium. Commands come and go; pages stay open.
// The default (persistent) context is used so pages survive a client disconnecting.
import { createRequire } from 'node:module'
import { writeFileSync, readFileSync, renameSync, statSync, rmSync } from 'node:fs'
import path from 'node:path'
import { alive, sleep } from './util.js'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const home = process.argv[2], info = path.join(home, 'browser.json'), profile = path.join(home, 'profile')
const IDLE_MS = 30 * 60_000, port = path.join(profile, 'DevToolsActivePort')
const read = f => { try { return readFileSync(f, 'utf8') } catch { return '' } }, known = () => { try { return JSON.parse(read(info)) } catch { return null } }

// Several commands may find no browser at the same moment, and each starts one of these. The first to create the file has the
// job, and the others leave. Until the browser can be reached, the file holds no address.
for (let i = 0; ; i++) {
  try { writeFileSync(info, JSON.stringify({ pid: process.pid }), { flag: 'wx' }); break } catch (e) { if (e.code !== 'EEXIST') throw e }
  const other = known(); if (other && alive(other.pid)) process.exit(0)
  if (other || i > 4) rmSync(info, { force: true }); else await sleep(100) // empty: it may be being written right now
}
const letGo = () => { if (known()?.pid === process.pid) rmSync(info, { force: true }) }

let ctx
try {
  rmSync(port, { force: true }) // left by an earlier browser, it would send everyone to the wrong address
  ctx = await chromium.launchPersistentContext(profile, {
    viewport: null,
    args: ['--remote-debugging-port=0', '--window-size=1440,900', '--hide-scrollbars', '--force-color-profile=srgb',
      // Coloured text fringes vary by machine, skew colour measurements, and leave stray pixels when text repaints.
      '--disable-lcd-text'],
  })
  // Chromium writes the port when it is ready, which can be after it has started to answer.
  let at; for (let i = 0; !(at = read(port).match(/^(\d+)\n(\/\S+)/)); i++) { if (i > 300) throw new Error('Chromium started but never said which port it listens on'); await sleep(100) }
  writeFileSync(`${info}.tmp`, JSON.stringify({ pid: process.pid, ws: `ws://127.0.0.1:${at[1]}${at[2]}` })); renameSync(`${info}.tmp`, info)
} catch (e) { letGo(); throw e }
const bye = async () => { try { letGo() } catch {} ; try { await ctx.close() } catch {} ; process.exit(0) }
process.on('SIGTERM', bye); ctx.on('close', bye)
// Each command touches browser.json; when nobody has for a while, leave.
setInterval(() => { try { if (Date.now() - statSync(info).mtimeMs > IDLE_MS) bye() } catch { bye() } }, 30_000)
