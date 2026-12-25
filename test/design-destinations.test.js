import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'

const action='<a class="read-article" href="/journal?story=fern">Read article</a>'
const pages={
  '/index':`<article><h2 hidden>Ferns in the shade</h2>${action}</article>`,
  '/library':`<a class="card" href="/journal?story=moss"><h2>A carpet of moss</h2></a>
    <a class="card" href="/journal?story=fern"><h2>Ferns in the shade</h2></a>
    <a class="card" href="/journal?story=pine"><h2>Among the pines</h2></a>`,
  '/named':`<article><h2>Ferns <em>in the</em> shade</h2>${action}</article>`,
  '/other':`<nav><a href="/journal?story=moss">Read article</a></nav>
    <article hidden><a href="/journal?story=pine">Read article</a></article>
    <article><a href="/journal?story=oak">Read article</a></article>`
}

async function tour(t,...routes) {
  const {store,close}=await workbench()
  const server=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
    res.end(`<!doctype html><title>Field notes</title><main><h1>Field notes</h1>${pages[req.url]??''}</main>`)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{server.close();await close()})
  const url='http://127.0.0.1:'+server.address().port
  return invoke(['tour',url,'--widths','390',...routes.flatMap(r=>['--route',r])],store)
}

test('a single-width tour uses a later linked heading to flag an unnamed feature',async t=>{
  const {sources,observations}=await tour(t,'/index','/library')
  const [index,library]=sources.map(s=>s.views[0])
  assert.equal(index.unnamedLinks.length,1)
  const [link]=index.unnamedLinks
  assert.match(link.selector,/\.read-article\b/)
  assert.equal(link.sourceStep,2)
  assert.ok(observations.some(line=>line.includes('/index')&&line.includes(link.selector)))
  assert.deepEqual(library.unnamedLinks??[],[])
})

test('tour recognizes a nearby split title and skips other queries, navigation and hidden links',async t=>{
  const {sources}=await tour(t,'/named','/library','/other')
  for(const {views:[view]} of sources)assert.deepEqual(view.unnamedLinks??[],[],view.route)
})
