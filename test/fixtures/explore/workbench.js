// Runs commands the way the CLI does, each with its own connection, against a browser in a home of its own.
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadCommands, parseArgs } from '../../../src/cli.js'
import { connect } from '../../../src/core/browser.js'
import { Store } from '../../../src/core/store.js'
import { sleep } from '../../../src/core/util.js'

if (+process.env.MAGPIE_SLOW > 1) await import('../distil/slow.mjs') // MAGPIE_SLOW=6 holds the CPU back throughout, as on a busy build machine

export const fixture = n => new URL(`./${n}.html`, import.meta.url).href
/** {store, cli(name, ...argv) -> {text, data}, onPage(session, fn), close()}. Await it before registering hooks or tests. */
export async function workbench() {
  const home = mkdtempSync(path.join(tmpdir(), 'magpie-explore-')), store = new Store(home), commands = await loadCommands()
  const cli = async (name, ...argv) => {
    let link, out = {}; const { args, flags } = parseArgs(argv.map(String), commands[name].flags)
    const ctx = { args, flags, store, note() {}, async browser() { return (link ??= await connect(store)) }, print(text, data) { out = { text, data } } }
    try { await commands[name].run(ctx) } finally { await link?.disconnect() } return out
  }
  return { store, cli,
    async onPage(session, fn) { const b = await connect(store); try { return await (await b.page(store.session(session))).evaluate(fn) } finally { await b.disconnect() } },
    async close() {
      const pid = store.read('browser.json')?.pid; await cli('close')
      for (let i = 0; pid && i < 50; i++) { try { process.kill(pid, 0) } catch { break } await sleep(100) } // its profile is written until the end
      rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } }
}
