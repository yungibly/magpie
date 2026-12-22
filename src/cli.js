// Command registry. Every file in src/commands exports one command:
//   export default { name, summary, usage, flags: {bool:[...], alias:{}}, group, run(ctx) }
// Nothing here needs editing to add a command.
import { readdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { Store } from './core/store.js'
import { connect } from './core/browser.js'
import { UserError } from './core/util.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const GROUPS = ['explore', 'study', 'library', 'setup']

export async function loadCommands() {
  const dir = path.join(here, 'commands')
  const files = (await readdir(dir)).filter(f => f.endsWith('.js')).sort()
  const cmds = {}
  for (const f of files) {
    try {
      const c = (await import(pathToFileURL(path.join(dir, f)).href)).default
      if (c?.name) cmds[c.name] = c
    } catch (e) {
      // One broken command must not take the others down.
      cmds[f.replace(/\.js$/, '')] = { name: f.replace(/\.js$/, ''), summary: `(failed to load: ${e.message})`, group: 'setup', broken: e, run() { throw e } }
    }
  }
  return cmds
}

export function parseArgs(argv, spec = {}) {
  const bool = new Set(['json', 'help', ...(spec.bool || [])]), alias = { h: 'help', ...(spec.alias || {}) }
  const multi = new Set(spec.multi || []) // flags that may repeat; always an array
  const args = [], flags = {}
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i]
    if (a === '--') { args.push(...argv.slice(i + 1)); break }
    if (!/^--?[a-zA-Z]/.test(a)) { args.push(a); continue }
    a = a.replace(/^--?/, '')
    let v
    if (a.includes('=')) { v = a.slice(a.indexOf('=') + 1); a = a.slice(0, a.indexOf('=')) }
    a = alias[a] || a
    if (v === undefined) {
      if (bool.has(a)) v = true
      else if (a.startsWith('no-') && bool.has(a.slice(3))) { a = a.slice(3); v = false }
      else if (argv[i + 1] === undefined) throw new UserError(`--${a} needs a value`)
      else v = argv[++i]
    }
    if (multi.has(a)) (flags[a] ??= []).push(v); else flags[a] = v
  }
  return { args, flags }
}

function help(cmds) {
  const out = ['magpie: study how a site is designed, and keep the decisions rather than the page.', '']
  for (const g of GROUPS) {
    const list = Object.values(cmds).filter(c => (c.group || 'setup') === g)
    if (!list.length) continue
    out.push(g.toUpperCase())
    for (const c of list) out.push(`  ${c.name.padEnd(10)} ${c.summary}`)
    out.push('')
  }
  out.push('magpie <command> --help for usage. Add --json to any command for machine output.')
  return out.join('\n')
}

export async function main(argv) {
  const cmds = await loadCommands()
  const name = argv[0]
  if (!name || name === 'help' || name === '--help' || name === '-h') { console.log(help(cmds)); return }
  const cmd = cmds[name]
  if (!cmd) { console.error(`Unknown command "${name}".\n\n${help(cmds)}`); process.exit(2) }
  let browser
  try {
    const { args, flags } = parseArgs(argv.slice(1), cmd.flags)
    if (flags.help) { console.log(`${cmd.summary}\n\n${cmd.usage || ''}`.trim()); return }
    const store = new Store(flags.home)
    const ctx = {
      args, flags, store,
      /** Connects to (or starts) the shared browser. */
      async browser() { return (browser ??= await connect(store)) },
      /** Human text by default, or the object under --json. Print once per command. */
      print(text, data) { console.log(flags.json ? JSON.stringify(data ?? { text }, null, 2) : text) },
      note(text) { if (!flags.json) console.error(text) },
    }
    await cmd.run(ctx)
  } catch (e) {
    if (e instanceof UserError) { console.error(e.message); process.exitCode = 1 }
    else { console.error(e?.stack || String(e)); process.exitCode = 1 }
  } finally {
    await browser?.disconnect?.()
    // CDP sockets can hold the loop open; everything durable is already on disk.
    process.exit(process.exitCode || 0)
  }
}
