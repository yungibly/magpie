// Command registry. Every file in src/commands exports one command:
//   export default { name, summary, usage, flags: {bool:[...], alias:{}}, group, run(ctx) }
// Nothing here needs editing to add a command.
import { readdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import path from 'node:path'
import { Store } from './core/store.js'
import { connect } from './core/browser.js'
import { UserError } from './core/util.js'
import { fields } from './core/fields.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const GROUPS = ['explore', 'study', 'design', 'library', 'setup']

export async function loadCommands(wanted) {
  const dir = path.join(here, 'commands')
  const files = (await readdir(dir)).filter(f => f.endsWith('.js')).sort()
  const selected = wanted && files.find(f => f === wanted + '.js')
  const cmds = Object.create(null)
  for (const f of selected ? [selected] : files) {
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
    if (bool.has(a) && (v === 'true' || v === 'false')) v = v === 'true'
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

/** Words within two edits of each other, for "did you mean". */
export function nearest(word, options) {
  const far = (a, b) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next } return row[b.length] }
  return options.map(o => [far(word, o), o]).filter(([d, o]) => d <= Math.min(2, o.length - 1)).sort((a, b) => a[0] - b[0])[0]?.[1]
}

/** The help text is the list of valid options, so an option that works is always one you can read about. */
export function unknownFlag(flags, cmd) {
  if (cmd.broken) return null // its own load error says more
  const known = new Set(['json', 'help', 'home', 'session', ...(cmd.name === 'batch' ? [] : ['fields']), ...(cmd.flags?.bool || []), ...(cmd.flags?.multi || []), ...[...(cmd.usage || '').matchAll(/--([a-z][\w-]*)/g)].map(m => m[1])])
  const bad = Object.keys(flags).find(f => !known.has(f))
  if (!bad) return null
  const near = nearest(bad, [...known])
  return `"${cmd.name}" has no option --${bad}.${near ? ` Did you mean --${near}?` : ''} See: magpie ${cmd.name} --help`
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

// Discovery needs neither the browser nor the image processing stack.
const start = {
  reference: ['Save the real site at desktop and phone widths.', 'reference https://example.org --as print --stops 45 --board'],
  direction: ['Mix saved studies or fit your own headlines.', 'direction print print@45 --board'],
  review: ['See sketches, cut clutter or check a whole journey.', 'review :5173 --ref print --edit --trace']
}
const how = 'magpie guide   ·   magpie help COMMAND   ·   magpie help all\n--json for data, --fields board,path for selected JSON, --home DIR for a project.'

function overview(all) {
  return {
    name: 'help',
    async run({ print }) {
      if (all) {
        const cmds = await loadCommands()
        return print(help(cmds), Object.values(cmds).map(({name,group,summary}) => ({name,group,summary})))
      }
      const steps = Object.entries(start).map(([name,[summary,usage]]) => ({name,summary,example:'magpie '+usage}))
      print(['Magpie   ·   Design from references', ...steps.map(s => s.summary+'\n  '+s.example), how].join('\n\n'), {steps,help:how})
    },
  }
}

// Share discovery between the shell and JSON Lines without running main()
// (which writes to stdout and exits) inside a batch.
export async function resolveCommand(argv) {
  // Agents often keep a fixed prefix for the project and return format.
  // Only move leading global options. Leave values, -- and command-specific
  // options after a verb to the command's own parser.
  const prefix = []
  let json = false
  function globals() {
    while (argv.length) {
      const [flag, value] = argv[0].split('=', 2)
      if (argv[0] === '--json') json = true
      else if (['--home', '--session', '--fields'].includes(flag)) {
        prefix.push(argv[0])
        if (value === undefined && argv.length > 1) {
          prefix.push(argv[1])
          argv = argv.slice(1)
        }
      } else break
      argv = argv.slice(1)
    }
  }
  globals()
  const discovery = !argv[0] || ['help','--help','-h'].includes(argv[0])
  if (discovery) {
    argv = argv.slice(1)
    globals()
    const topic = argv[0]
    const all = topic === 'all' || topic === '--all'
    if (!topic || all)
      return { cmd: overview(all), argv: ['help', ...prefix, ...argv.slice(all ? 1 : 0)], json }
  }
  const name = argv[0]
  if (prefix.length) argv = [name, ...prefix, ...argv.slice(1)]
  // Never build an import path from user input. Keep the full registry for
  // discovery, misspellings, and third-party files with a different name.
  let cmds = await loadCommands(name)
  if (name && !cmds[name] && Object.keys(cmds).length === 1) cmds = await loadCommands()
  return { cmd: cmds[name], cmds, argv, json, topicHelp: discovery }
}

export async function main(input) {
  const { cmd, cmds, argv, json, topicHelp } = await resolveCommand(input)
  const name = argv[0]
  if (!cmd) { const near = nearest(name, Object.keys(cmds)); console.error(`There is no command "${name}".${near ? ` Did you mean "${near}"?` : ''}\nCommands: ${Object.keys(cmds).join(', ')}`); process.exit(2) }
  let browser
  try {
    const { args, flags } = parseArgs(argv.slice(1), cmd.flags)
    const project = fields(flags.fields?.split(','))
    if (json || flags.fields) flags.json = true
    if (topicHelp || flags.help) {
      const {summary,usage} = cmd
      console.log(flags.json ? JSON.stringify(project({summary,usage})) : `${summary}\n\n${usage || ''}`.trim())
      return
    }
    const wrong = unknownFlag(flags, cmd); if (wrong) throw new UserError(wrong)
    const store = new Store(flags.home)
    const ctx = {
      args, flags, store,
      /** Connects to (or starts) the shared browser. */
      async browser() { return (browser ??= await connect(store, { say: ctx.note })) },
      /** Human text by default, or the object under --json. Print once per command. */
      print(text, data) { console.log(flags.json ? JSON.stringify(project(data ?? { text })) : text) },
      note(text) { if (!flags.json) console.error(text) },
    }
    await cmd.run(ctx)
  } catch (e) {
    if (e instanceof UserError) { console.error(e.message); process.exitCode = 1 }
    else { console.error(e?.stack || String(e)); process.exitCode = 1 }
  } finally {
    await browser?.disconnect?.()
    // CDP sockets can hold the loop open. Wait for long JSON responses to
    // finish writing to a pipe before terminating the process.
    await Promise.all([process.stdout, process.stderr].filter(s => s.writableLength)
      .map(s => new Promise(done => s.write('', done))))
    process.exit(process.exitCode || 0)
  }
}
