import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {parseArgs} from '../src/cli.js'
import {invoke} from '../src/commands/batch.js'

const bin = fileURLToPath(new URL('../bin/magpie.js', import.meta.url))
const cli = (args, input) => execFileSync(process.execPath, [bin, ...args], {encoding:'utf8', input})

test('batch discovery gives the same data as shell help, including projections', () => {
  const requests = [
    ['help'], ['help','all'], ['help','review'], ['--json','review','--help'],
    ['-h','review','--fields','summary'],
    {id:5, args:['--help'], select:['steps.*.name']},
    {id:6, args:['help','all'], select:['*.name']},
  ]
  const replies = cli(['batch'], requests.map(r=>JSON.stringify(r)).join('\n')+'\n')
    .trim().split('\n').map(line=>JSON.parse(line))
  assert.equal(replies.length, requests.length)
  assert.ok(replies.every(r=>r.ok))
  const [start, all, review, direct, short, steps, names] = replies
  for (const [result, args] of [[start,[]],[all,['all']],[review,['review']]])
    assert.deepEqual(result.data, JSON.parse(cli(['--json','help',...args])))
  assert.deepEqual(direct.data, review.data)
  assert.deepEqual(short.data, {summary:review.data.summary})
  assert.equal(steps.id, 5)
  assert.deepEqual(steps.data['steps.*.name'], start.data.steps.map(s=>s.name))
  assert.deepEqual(names.data['*.name'], all.data.map(c=>c.name))
})

test('leading JSON still forbids nested execution and per-request project changes', async () => {
  await assert.rejects(invoke(['--json','batch']), /Nested/)
  await assert.rejects(invoke(['--json','review','--home','other']), /Set --home/)
  assert.match((await invoke(['help','batch'])).usage, /magpie batch/)
})

test('false switches neither select a design mode nor conflict with it', async () => {
  const {flags} = parseArgs(['--mobile=false','--crops=true','--goal=false'], {bool:['mobile','crops']})
  assert.deepEqual(flags, {mobile:false, crops:true, goal:'false'})
  // Stop just after dispatch so no files, browser or local app are needed.
  const store = {dir(){ throw Error('Reached workspace') }}
  for (const args of [
    ['review',':5173','--no-mobile','--bind','action=button'],
    ['review',':5173','--crops=false','--edit'],
    ['review',':5173','--route','/','--no-edit'],
    ['direction','print','--no-clamp','--board'],
  ]) await assert.rejects(invoke(args,store), /Reached workspace/)
  await assert.rejects(invoke(['review',':5173','--mobile=true','--bind','hero=.hero'],store), /--bind.*without --mobile.*--track/)
})

test('agents can set globals once before a command or a help topic', async () => {
  const help=await invoke(['help','review'])
  assert.deepEqual(await invoke(['--fields','summary','help','review']),{summary:help.summary})
  assert.deepEqual(await invoke(['help','--fields=summary','review']),{summary:help.summary})
  assert.deepEqual(await invoke(['--json','--session','help','help','review']),help)
  await assert.rejects(invoke(['--home','tmp','help']), /Set --home/)
  await assert.rejects(invoke(['--fields','guide','batch']), /Nested/)
  assert.equal(cli(['--home','project-name','--help','--json']),cli(['help','--json']))
  assert.equal(cli(['--help','--home','project-name']),cli(['--help']))
  assert.equal(cli(['--fields','guide','guide']),cli(['guide','--fields','guide']))
})
