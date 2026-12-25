import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { loadCommands, parseArgs, unknownFlag } from '../cli.js'
import { connect } from '../core/browser.js'
import { UserError } from '../core/util.js'

// A path can walk only returned JSON. Wildcards preserve array positions,
// including nulls, so two columns can be joined without guessing.
function select(data, path) {
  const keys = path.split('.')
  function read(value, i) {
    if (i === keys.length) return value ?? null
    const k = keys[i]
    if (k === '*') return Array.isArray(value) ? value.map(v => read(v, i + 1)) : null
    if (value == null || !Object.hasOwn(value, k)) return null
    return read(value[k], i + 1)
  }
  return read(data, 0)
}

export async function invoke(request, store) {
  const argv = Array.isArray(request) ? request : request?.args
  if (!Array.isArray(argv) || !argv.length || argv.length > 128 || argv.some(a => typeof a !== 'string'))
    throw new UserError('Expected a nonempty array of command arguments.')
  const paths = request.select
  if (paths != null && (!Array.isArray(paths) || !paths.length || paths.length > 32 ||
      paths.some(k => typeof k !== 'string' || k.length > 200 || !/^[\w*-]+(?:\.[\w*-]+){0,15}$/.test(k))))
    throw new UserError('Use 1–32 dot paths in select.')
  const name = argv[0]
  if (name === 'batch') throw new UserError('Nested batches are unsupported.')
  const cmd = (await loadCommands(name))[name]
  if (!cmd) throw new UserError('Unknown command.')
  const { args, flags } = parseArgs(argv.slice(1), cmd.flags)
  if (flags.home !== undefined) throw new UserError('Set --home on batch once.')
  const wrong = unknownFlag(flags, cmd)
  if (wrong) throw new UserError(wrong)

  let browser, result
  const ctx = {
    store, args, flags: { ...flags, json: true },
    print(text, data) { result = data ?? { text } },
    note() {},
    async browser() { return browser ??= await connect(store) },
  }
  // Reuse the runtime and caches. Drop page locks and all temporary CDP
  // settings after every request, just like separate CLI invocations.
  try {
    if (flags.help) result = { summary: cmd.summary, usage: cmd.usage }
    else await cmd.run(ctx)
  } finally { await browser?.disconnect?.() }
  return paths ? Object.fromEntries(paths.map(k => [k, select(result, k)])) : result ?? null
}

export default {
  name: 'batch', group: 'explore', summary: 'Run a stream of commands from trusted JSON Lines input, optionally selecting fields.',
  usage: `magpie batch [--home DIR]
Send one argument array or {"id":"…","args":[…],"select":["field","items.*.field"]} per line.
Receive one {id,ok,ms,data} or {id,ok,ms,error} per line. Missing fields become null.
The process exits 1 after any failed request. Later requests still run. Use only trusted input.
Example:
["open","https://example.org","--as","ref"]
{"args":["open"],"select":["sessions.*.name","sessions.*.width"]}
["close"]`,
  flags: {},
  async run({ store, args }) {
    if (args.length) throw new UserError('Send commands on stdin, one JSON value per line.')
    const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
    for await (const line of input) {
      if (!line.trim()) continue
      const start = performance.now()
      let id, reply
      const encode = response => JSON.stringify({ id, ...response, ms: Math.round(performance.now() - start) })
      try {
        if (line.length > 262144) throw new UserError('Input exceeds 262144 characters.')
        const request = JSON.parse(line)
        if (request?.id !== undefined) {
          if (!['string', 'number'].includes(typeof request.id)) throw new UserError('Choose a string or number ID.')
          id = request.id
        }
        reply = encode({ ok: true, data: await invoke(request, store) })
      } catch (e) {
        process.exitCode = 1
        reply = encode({ ok: false, error: e instanceof SyntaxError ? 'Invalid JSON.' : String(e?.message ?? e).slice(0, 700) })
      }
      if (!process.stdout.write(reply + '\n')) await once(process.stdout, 'drain')
    }
    await new Promise(done => process.stdout.write('', done))
  },
}
