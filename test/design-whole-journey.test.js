import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('full journeys keep the clicked viewport and collect entire pages in one visit',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  let visits=0
  const server=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/html'})
    if(req.url==='/')visits++
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Fresh</title>
    <style>body{margin:0} main{height:1700px;background:linear-gradient(#fff,teal)}button{height:100px}</style>
    <main>Before</main><button onclick="document.title='Order '+(++orders)">Buy</button>
    <script>let orders=0</script>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const url=':'+server.address().port
  const path=join(store.home,'steps.json')
  await writeFile(path,JSON.stringify([{route:'/'},{click:'button'}]))
  const review=await invoke(['review',url,'--mobile','--widths','390','--flow',path,'--full','--trace'],store)
  assert.equal(visits,1)
  assert.ok((await stat(review.pages)).isFile())
  assert.ok((await stat(review.map)).isFile())
  const [start,ordered]=review.sources.map(s=>s.views[0])
  assert.equal(start.offset,0)
  assert.ok(ordered.offset>600)
  assert.equal(ordered.title,'Order 1')
  assert.equal(ordered.full,join(review.fullDir,'390-2.png'))
  assert.equal((await readFile(ordered.full)).readUInt32BE(20),1800)
  assert.equal((await readFile(ordered.image)).readUInt32BE(20),844)
  const panel=await invoke(['match',review.fullDir,review.fullDir,'--goal','See the whole page'],store)
  assert.equal((await readFile(join(panel.packets[0],'A','390-2.png'))).readUInt32BE(20),1800)
  const tour=await invoke(['tour',url,'--route','/','--widths','390'],store)
  assert.equal(tour.fullDir,undefined)
  assert.equal(tour.sources[0].views[0].full,undefined)
})
