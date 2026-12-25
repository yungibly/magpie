import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { loadCommands, nearest, parseArgs, unknownFlag } from '../src/cli.js'

const bin = fileURLToPath(new URL('../bin/magpie.js', import.meta.url)), home = mkdtempSync(path.join(tmpdir(), 'magpie-'))
const run = (...a) => new Promise(r => execFile(process.execPath, [bin, ...a], { env: { ...process.env, MAGPIE_HOME: home } }, (e, out, err) => r({ code: e?.code ?? 0, out, err })))

test('every command loads and has a summary and a usage line', async () => {
  for (const c of Object.values(await loadCommands())) { assert.ok(!c.broken, `${c.name}: ${c.broken?.message}`); assert.ok(c.summary && c.usage && c.group, c.name) }
})
test('options: values, repeats, --no- and =', () => {
  assert.deepEqual(parseArgs(['a', '--n', '3', '--on', '--no-off', '--k=v', '--t', '1', '--t', '2'], { bool: ['on', 'off'], multi: ['t'] }), { args: ['a'], flags: { n: '3', on: true, off: false, k: 'v', t: ['1', '2'] } })
})

test('focused help, full discovery and compact projections work without a browser',async()=>{
  const [start,all,help,short,bad]=await Promise.all([run('--json','help'),run('help','all','--json'),
    run('help','review','--json'),run('reference','--fields','studies,absent'),run('reference','--fields','foo..bar')])
  assert.deepEqual(JSON.parse(start.out).steps.map(s=>s.name),['reference','direction','review'])
  const names=JSON.parse(all.out).map(c=>c.name)
  for(const name of ['batch','open','peek','tour','match','why','close'])assert.ok(names.includes(name))
  assert.match(JSON.parse(help.out).usage,/--edit/)
  assert.deepEqual(JSON.parse((await run('help','review','--fields','summary')).out),{summary:JSON.parse(help.out).summary})
  assert.equal(short.out,'{"studies":[],"absent":null}\n')
  assert.equal(bad.code,1)
  assert.match(bad.err,/dot paths/)
})
test('an option that is not in the help is refused, with a suggestion', () => {
  const cmd = { name: 'x', usage: 'magpie x [--facet type]' }
  assert.equal(unknownFlag({ facet: 'type', json: true }, cmd), null)
  assert.match(unknownFlag({ facets: 'type' }, cmd), /no option --facets\. Did you mean --facet\?/)
  assert.equal(unknownFlag({ as: 'hero' }, { name: 'x', broken: new Error('bad import') }), null, 'a command that failed to load should show why')
})
test('typos get one short answer, not the whole manual', async () => {
  const [cmd, flag] = await Promise.all([run('lok'), run('open', 'https://example.com', '--nmae', 'x')])
  assert.equal(cmd.code, 2); assert.match(cmd.err, /Did you mean "look"\?/); assert.ok(cmd.err.split('\n').length <= 3)
  assert.equal(flag.code, 1); assert.match(flag.err, /no option --nmae/)
  assert.equal(nearest('zzzzzz', ['open']), undefined)
})
