import { readFileSync } from 'node:fs'
/** An expected failure: printed as one plain line, without a stack. Say what to do next. */
export class UserError extends Error {}
/** Expand the :port/path spelling consistently across local and public commands. */
export const expandPort = s => /^:\d+(?:[/?#]|$)/.test(s) ? 'localhost' + s : s
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const slug = s => String(s).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
export const round = (n, d = 2) => { const p = 10 ** d; return Math.round(n * p) / p }
export const clip = (s, n = 60) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
/** Fixed-width text table. rows: array of arrays; first row is the header. */
export function table(rows, indent = '  ') {
  const w = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i] ?? '').length)))
  return rows.map(r => indent + r.map((c, i) => i === r.length - 1 ? String(c ?? '') : String(c ?? '').padEnd(w[i])).join('  ').trimEnd()).join('\n')
}

/**
 * Takes a picture again when Chromium refuses with "Unable to capture screenshot", which it now and then does on a busy
 * machine, once for longer than a second. Only that message: it means there is no picture at all, never a wrong one.
 * Use it around every screenshot.
 */
export async function steady(take, within = 15000) {
  const end = Date.now() + within
  for (let n = 1; ; n++) try { return await take() } catch (e) { if (Date.now() >= end || !/Unable to capture screenshot/.test(e?.message)) throw e; await sleep(Math.min(100 * n, 1000)) }
}

/** Is this process still at work? One that has ended but was never collected by its parent answers signals, and is not. */
export const alive = pid => {
  try { process.kill(pid, 0) } catch (e) { return e.code === 'EPERM' }
  try { return !/^\d+ \(.*\) [ZX]/s.test(readFileSync(`/proc/${pid}/stat`, 'utf8')) } catch { return true } // only Linux tells
}
