import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import sharp from 'sharp'
import { invoke } from '../src/commands/batch.js'
import { fixture, workbench } from './fixtures/explore/workbench.js'

const { store, onPage, close } = await workbench()
const pages = new Map(['inner', 'wheel'].map(name => [name, readFileSync(new URL(fixture(name)))]))
pages.set('refresh', '<!doctype html><title>Start</title><h1>Redirecting</h1>')
pages.set('destination', '<!doctype html><title>Day</title><h1>Garden in bloom</h1>')
pages.set('still', `<!doctype html><title>Still</title>
  <style>
    body,h1,h2{margin:0}
    section{height:100vh}
    h1,h2{font:64px Arial; position:sticky; top:0}
    section:last-child{background:#18468e;color:white}
  </style>
  <main>
    <section><h1>Day at the lake</h1></section>
    <section><h2>Night by the shore</h2></section>
  </main>`)
pages.set('delayed', `<!doctype html><title>Garden</title>
  <main><h1 style="font:72px Arial">A little patch of green</h1></main>
  <script>
    setTimeout(() => {
      document.querySelector('h1').textContent = 'Evening garden in bloom'
      document.body.style.background = '#ff5533'
    }, 2000)
    document.currentScript.remove()
  </script>`)
const server = createServer((req, res) => {
  const body = pages.get(req.url.slice(1))
  if (!body) return res.writeHead(404).end()
  if (req.url === '/refresh') res.setHeader('Refresh', '1; url=/destination')
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
})
before(async () => { server.listen(0, '127.0.0.1'); await once(server, 'listening') })
after(async () => { server.close(); await close() })
const open = name => invoke(['open', `http://127.0.0.1:${server.address().port}/${name}`, '--as', name], store)

test('batch applies select to command help', async () => {
  const got = await invoke({ args: ['open', '--help'], select: ['usage', 'missing'] }, store)
  assert.deepEqual(Object.keys(got), ['usage', 'missing'])
  assert.match(got.usage, /^magpie open/)
  assert.equal(got.missing, null)
})

test('batch keeps absent optional fields in selected search results', async () => {
  store.write({ id: 'garden', facet: 'type', claim: 'A large heading', fails: 'With many lines of text' }, 'moves', 'garden.json')
  const got = await invoke({ args: ['find', '--facet', 'type'], select: ['image', 'hits.0.caution', 'hits.*.caution', 'hits.*.id'] }, store)
  assert.deepEqual(got, { image: null, 'hits.0.caution': null, 'hits.*.caution': [null], 'hits.*.id': ['garden'] })
})

test('a one-screen page can still change after its script has removed itself', async () => {
  const s = await open('delayed')
  assert.equal(s.scroll.kind, 'none')
  assert.equal(await onPage('delayed', () => !!window.__mp.staticPage), false)
  assert.match(s.sections[0].label, /Evening garden in bloom/)
  const [r, g, b] = await sharp(s.overview.file).extract({ left: 700, top: 450, width: 1, height: 1 }).raw().toBuffer()
  assert.ok(r > 240 && g > 70 && g < 100 && b < 70, 'the overview also shows the new background')
})

test('a static document retains its scroll positions, blank-space checks and held state until edited', async () => {
  const s = await open('still')
  assert.equal(s.scroll.kind, 'document')
  assert.deepEqual(s.sections.map(s => s.y), [0, 900])
  const state = () => onPage('still', () => [scrollY, window.__mp.frozen, window.__mp.staticPage])
  assert.deepEqual(await state(), [0, true, true])
  const look = await invoke(['look', s.sections[1].handle], store)
  assert.equal(look.arrival.at, 900)
  assert.equal(look.arrival.cached, false)
  assert.deepEqual(look.arrival.moves, [])
  assert.deepEqual(look.arrival.late, [])
  assert.ok(look.arrival.empty.some(b => b.why === 'only space'))
  assert.match(look.items.map(i => i.text).join(' '), /Night by the shore/)
  const [r, g, b] = await sharp(look.files.plain).extract({ left: 700, top: 450, width: 1, height: 1 }).raw().toBuffer()
  assert.deepEqual([r, g, b], [24, 70, 142])
  assert.deepEqual(await state(), [900, true, true])
  await onPage('still', () => { document.querySelector('h1').textContent = 'Sunset' })
  assert.equal(await onPage('still', () => window.__mp.staticPage), false)
})

test('batch preserves inner and scripted scrolling when switching live sessions', async () => {
  const inner = await open('inner')
  assert.equal(inner.scroll.kind, 'element')
  assert.deepEqual(inner.sections.map(s => s.y), [0, 900, 1800])
  const wheel = await open('wheel')
  assert.equal(wheel.scroll.kind, 'virtual')
  assert.deepEqual(wheel.sections.map(s => s.y), [0, 900, 1800, 4500])
  assert.deepEqual(wheel.overview.unseen, [])
  assert.equal((await invoke(['open', 'inner'], store)).targetId, inner.targetId)
  assert.equal(store.session().name, 'inner')
  assert.deepEqual(await onPage('inner', () => [document.querySelector('main').scrollTop, window.__mp.frozen]), [0, true])
})

test('a server refresh is ineligible even for entirely static markup', async () => {
  const s = await open('refresh')
  assert.match(s.url, /\/destination$/)
  assert.equal(s.title, 'Day')
  assert.match(readFileSync(store.file('sessions','refresh','served.html'),'utf8'), /Garden in bloom/)
  assert.match(s.sections[0].label, /Garden in bloom/)
  assert.ok(await onPage('refresh', () => window.__mp.frozen))
  assert.equal(await onPage('refresh', () => !!window.__mp.staticPage), false)
})
