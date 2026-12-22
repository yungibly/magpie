// Detached process that owns one Chromium. Commands come and go; pages stay open.
// The default (persistent) context is used so pages survive a client disconnecting.
import { createRequire } from 'node:module'
import { writeFileSync, readFileSync, statSync, rmSync } from 'node:fs'
import path from 'node:path'
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const home = process.argv[2], info = path.join(home, 'browser.json'), profile = path.join(home, 'profile')
const IDLE_MS = 30 * 60_000

const ctx = await chromium.launchPersistentContext(profile, {
  viewport: null,
  args: ['--remote-debugging-port=0', '--window-size=1440,900', '--hide-scrollbars', '--force-color-profile=srgb',
    // Coloured text fringes vary by machine, skew colour measurements, and leave stray pixels when text repaints.
    '--disable-lcd-text'],
})
const [port, wsPath] = readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n')
writeFileSync(info, JSON.stringify({ pid: process.pid, ws: `ws://127.0.0.1:${port}${wsPath}` }))
const bye = async () => { try { rmSync(info) } catch {} ; try { await ctx.close() } catch {} ; process.exit(0) }
process.on('SIGTERM', bye); ctx.on('close', bye)
// Each command touches browser.json; when nobody has for a while, leave.
setInterval(() => { try { if (Date.now() - statSync(info).mtimeMs > IDLE_MS) bye() } catch { bye() } }, 30_000)
