// Loaded before the commands under test when MAGPIE_SLOW is set: every page they touch has the CPU held back, as on a busy build machine.
import { playwright } from '../../../src/core/browser.js'

const rate = +process.env.MAGPIE_SLOW, { chromium } = playwright()
const hold = async p => { await (await p.context().newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate }).catch(() => {}); return p }
const pages = c => { if (c.held) return c; c.held = true; for (const p of c.pages()) hold(p); const open = c.newPage.bind(c); c.newPage = async (...a) => hold(await open(...a)); return c }
const whole = b => { b.contexts().forEach(pages); const context = b.newContext.bind(b), page = b.newPage.bind(b); b.newContext = async (...a) => pages(await context(...a)); b.newPage = async (...a) => hold(await page(...a)); return b }
for (const k of ['launch', 'connectOverCDP']) { const f = chromium[k].bind(chromium); chromium[k] = async (...a) => whole(await f(...a)) }
