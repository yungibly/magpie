import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { resolveCommand, parseArgs, unknownFlag } from '../cli.js'
import { connect } from '../core/browser.js'
import { UserError } from '../core/util.js'
import { fields } from '../core/fields.js'

export async function invoke(request, store) {
  const input = Array.isArray(request) ? request : request?.args
  if (!Array.isArray(input) || !input.length || input.length > 128 || input.some(a => typeof a !== 'string'))
    throw new UserError('Expected a nonempty array of command arguments.')
  const { cmd, argv, topicHelp } = await resolveCommand(input)
  if (!cmd) throw new UserError('Unknown command.')
  const { args, flags } = parseArgs(argv.slice(1), cmd.flags)
  if (cmd.name === 'batch' && !topicHelp && !flags.help) throw new UserError('Nested batches are unsupported.')
  if (flags.home !== undefined) throw new UserError('Set --home on batch once.')
  if (request.select != null && flags.fields) throw new UserError('Choose select or --fields.')
  const project = fields(request.select ?? flags.fields?.split(','))
  const wrong = unknownFlag(flags, cmd)
  if (wrong) throw new UserError(wrong)

  let browser, result
  const ctx = {
    store, args, flags: { ...flags, json: true, ...(request.select && {fields:request.select.join(',')}) },
    print(text, data) { result = data ?? { text } },
    note() {},
    async browser() { return browser ??= await connect(store) },
  }
  // Reuse the runtime and caches. Drop page locks and all temporary CDP
  // settings after every request, just like separate CLI invocations.
  try {
    if (topicHelp || flags.help) result = { summary: cmd.summary, usage: cmd.usage }
    else await cmd.run(ctx)
  } finally { await browser?.disconnect?.() }
  return project(result)
}

export default {
  name: 'batch', group: 'explore', summary: 'Run a stream of commands from trusted JSON Lines input, optionally selecting fields.',
  usage: `magpie batch [--home DIR]
Send one argument array or {"id":"…","args":[…],"select":["field","items.*.field"]} per line.
Receive one {id,ok,ms,data} or {id,ok,ms,error} per line. Missing fields become null.
The process exits 1 after any failed request. Later requests still run. Use only trusted input.
Use ["help"], ["help","all"] or ["help","review"] to discover commands.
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
