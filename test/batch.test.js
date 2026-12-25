import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { readFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { passive } from '../src/commands/open.js'

const bin = fileURLToPath(new URL('../bin/magpie.js', import.meta.url))
test('a removed script and late resources never qualify as a static page', async () => {
  const page = { evaluate: async () => true }
  for (const html of ['<script>setTimeout(show,500);document.currentScript.remove()</script>',
    '<img loading=lazy>', '<style>@import "theme.css"</style>', '<body onload=go()>', '<video autoplay>', '<style>.a{animation:x}</style>'])
    assert.equal(await passive(page, html), false)
  assert.equal(await passive(page, '<style>button{transition:color 1s}</style><button>ok</button>'), true)
})

test('two fresh loads, live follow-up, selected fields and recoverable errors in one pipe', {timeout:60000}, async t => {
  const root = await mkdtemp(join(tmpdir(),'mp-batch-'))
  let visits = 0
  const server = createServer((req, res) => {
    if (req.url !== '/') return res.writeHead(404).end()
    visits++
    res.writeHead(200, {'content-type':'text/html; charset=utf-8','cache-control':'no-store'}).end(
      '<!doctype html><title>Reading '+visits+'</title><main><h1 style="font-size:68px">A long summer</h1><p>Here is the first line.</p></main>')
  }).listen(0,'127.0.0.1')
  t.after(async () => { server.close(); await rm(root, {recursive:true, force:true}) })
  await once(server,'listening')
  const url = 'http://127.0.0.1:'+server.address().port
  const cli = spawn(process.execPath,[bin,'batch','--home',root],{stdio:['pipe','pipe','ignore']})
  let text = ''
  cli.stdout.setEncoding('utf8')
  cli.stdout.on('data', c => {text += c})
  const request = {args:['open',url,'--as','ref'],select:['title','sections.*.handle','missing']}
  cli.stdin.end([{...request,id:1},['batch'],{...request,id:2},['why','h1','font-size'],['close']].map(v=>JSON.stringify(v)).join('\n')+'\n')
  const [code] = await once(cli,'close')
  assert.equal(code, 1)
  const replies = text.trim().split('\n').map(line => JSON.parse(line))
  assert.deepEqual(replies.map(r=>r.ok),[true,false,true,true,true],text.slice(0,600))
  assert.equal(replies[0].data.title,'Reading 1')
  assert.equal(replies[2].data.title,'Reading 2')
  assert.equal(replies[0].data.missing,null)
  assert.equal(replies[0].data['sections.*.handle'][0],'s1')
  assert.deepEqual(Object.keys(replies[0].data),request.select)
  assert.equal(visits,2)
  const session = JSON.parse(await readFile(join(root,'sessions/ref/session.json')))
  assert.equal(session.title,'Reading 2')
  assert.ok((await readFile(session.overview.file)).length>1000)
})
