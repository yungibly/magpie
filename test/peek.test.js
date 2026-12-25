import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readdirSync } from 'node:fs'
import sharp from 'sharp'
import { invoke } from '../src/commands/batch.js'
import { workbench } from './fixtures/explore/workbench.js'

const { store, onPage, close } = await workbench()
const request = (...args) => invoke(['peek', ...args], store)
const html = `<!doctype html><title>Growing</title>
  <style>body{margin:0} h1{margin:0;font:54px/80px Arial} button{border:none;width:120px;height:46px;background:#14a389}</style>
  <main><h1 id="title">Field notes</h1><button>First</button><button>Second</button></main>`
const server = createServer((req, res) => {
  if (req.url === '/pending') return // Deliberately keep both requests open.
  if (req.url === '/denied') return res.writeHead(403).end()
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
  if (req.url === '/verify') return res.end('<title>Verify you are human</title>')
  if (req.url === '/dynamic') return res.end(html + `
    <style>@font-face{font-family:Late;src:url('/pending');font-display:swap} h1{font-family:Late,Arial}</style>
    <img src="/pending"><div style="height:3000px"></div><h2>Offscreen</h2>
    <script>document.querySelector('h1').textContent='Spring';document.currentScript.remove()</script>`)
  if (req.url === '/cover') return res.end(html + `<div id="cover" style="position:fixed;inset:0;background:green">Consent</div>`)
  if (req.url === '/late') return res.end(html + `<script>
    setTimeout(() => document.querySelector('h1').textContent = 'Late arrival', 40)
  </script>`)
  return res.end(html)
})
let url
before(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  url = 'http://127.0.0.1:' + server.address().port
})
after(async () => { server.close(); server.closeAllConnections(); await close() })

test('preview samples the viewport while the font and image are still loading', { timeout: 30000 }, async () => {
  const p = await request(url + '/dynamic', '--width', '390', '--height', '650')
  assert.equal(p.preview, true)
  assert.equal(p.status, 200)
  assert.equal(p.readyState, 'interactive')
  assert.equal(p.fonts, 'loading')
  assert.equal(p.scroll.y, 0)
  assert.deepEqual(p.hits.map(h => h.text), ['Spring', 'First', 'Second'])
  assert.equal(p.hits[0].style.fontSize, '54px')
  assert.notEqual(p.hits[1].selector, p.hits[2].selector)
  const image = sharp(p.file), { width, height } = await image.metadata()
  assert.deepEqual({ width, height }, { width: 390, height: 650 })
  const pixel = await image.extract({ left: 4, top: 100, width: 1, height: 1 }).raw().toBuffer()
  assert.deepEqual([...pixel].slice(0, 3), [20, 163, 137])
  assert.deepEqual(store.list('sessions'), [])
  assert.equal(store.read('current.json'), null)
})

test('points respect covers, input order and batch selection, with no screenshot writes', async () => {
  const files = () => readdirSync(store.dir('sessions', '.peek')), before = files()
  const result = await invoke({ args: ['peek', url + '/cover', '--at', '45,100', '--at', '6,5', '--no-shot'],
    select: ['hits.*.x', 'hits.*.selector', 'hits.0.text', 'file'] }, store)
  assert.deepEqual(result, { 'hits.*.x': [45, 6], 'hits.*.selector': ['#cover', '#cover'], 'hits.0.text': 'Consent', file: null })
  assert.deepEqual(files(), before)
  assert.deepEqual((await request(url + '/cover', '--no-shot')).hits.map(h => h.selector), ['#cover'])
})

test('the optional wait gives a late update time to arrive', async () => {
  const result = await request(url + '/late', '--wait', '150', '--no-shot')
  assert.equal(result.hits[0].text, 'Late arrival')
})

test('a live peek reads the present layout, preserving scroll, handles, freeze and session', async () => {
  const saved = await invoke(['open', url, '--as', 'live'], store)
  await onPage('live', () => {
    document.body.style.height = '3000px'
    document.querySelector('h1').textContent = 'Summer'
    scrollTo({ top: 20, behavior: 'instant' })
  })
  const state = () => onPage('live', () => [scrollY, window.__mp.frozen, document.body.outerHTML])
  const before = await state()
  assert.deepEqual(before.slice(0, 2), [20, true])
  const live = await request('--at', '15,10', '--at', '160,80', '--no-shot')
  assert.equal(live.session, 'live')
  assert.equal(live.scroll.y, 20)
  assert.deepEqual(live.hits.map(h => h.text), ['Summer', 'Second'])
  assert.equal(live.hits[0].selector, '#title')
  assert.equal(live.hits[0].box.y, -20)
  assert.equal(live.hits[1].style.backgroundColor, 'rgb(20, 163, 137)')
  const temp = await request(url, '--width', '520')
  const named = await request('--session', 'live')
  assert.notEqual(temp.file, named.file)
  assert.equal(named.viewport.width, saved.viewport.width)
  assert.deepEqual(await state(), before)
  assert.equal(store.session().targetId, saved.targetId)
  assert.deepEqual(store.list('sessions'), ['live'])
})

test('the local port shortcut works for previews and full sessions', async () => {
  const path = ':' + server.address().port + '/notes?item=3'
  const preview = await request(path, '--no-shot')
  assert.equal(preview.title, 'Growing')
  const session = await invoke(['open', path, '--as', 'local-port'], store)
  assert.equal(session.url, 'http://localhost' + path)
})

test('invalid options and refusal pages give useful errors', async () => {
  await assert.rejects(request('file:///x'), /HTTP or HTTPS/)
  await assert.rejects(request(url, '--width', '241.5'), /--width/)
  await assert.rejects(request(url, '--at', '20,-1'), /--at/)
  await assert.rejects(request(url, '--at', '1440,0'), /outside/)
  await assert.rejects(request(url, '--wait', '10001'), /--wait/)
  await assert.rejects(request(url, '--session', 'live'), /either a URL/)
  await assert.rejects(request('--width', '390'), /Only a new URL/)
  await assert.rejects(request(url + '/denied'), /HTTP 403/)
  await assert.rejects(request(url + '/verify'), /verification page/)
})
