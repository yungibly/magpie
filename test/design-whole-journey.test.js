import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {describe} from '../src/design/direction.js'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('full journeys keep the clicked viewport and collect entire pages in one visit',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  let visits=0
  const server=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/html'})
    if(req.url==='/short')return res.end('<!doctype html><meta name="viewport" content="width=device-width"><button>Buy</button><p>Spare</p>')
    if(req.url==='/')visits++
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><title>Fresh</title>
    <style>body{margin:0} main{height:1700px;background:linear-gradient(#fff,teal)}button{height:100px}</style>
    <main>Before</main><button onclick="document.title='Order '+(++orders)">Buy</button>
    <button hidden>Not available</button><script>let orders=0</script>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const url=':'+server.address().port
  const path=join(store.home,'steps.json')
  await writeFile(path,JSON.stringify([{route:'/'},{click:'button:visible'}]))
  const css=join(store.home,'large.css')
  await writeFile(css,'button{font-size:36px}')
  const review=await invoke(['review',url,'--mobile','--widths','390','--flow',path,'--full',
    '--trace','--edit','--cut','button','--try',css],store)
  const text=describe(review)
  assert.match(text,/390px touch/)
  assert.match(text,/largest measured DOM text/)
  assert.ok(text.includes(review.board)&&text.includes(review.pages))
  assert.doesNotMatch(text,/\bquiet\b/)
  assert.equal(visits,1)
  assert.ok((await stat(review.pages)).isFile())
  assert.ok((await stat(review.map)).isFile())
  const [start,ordered]=review.sources.map(s=>s.views[0])
  assert.equal(start.offset,0)
  assert.ok(ordered.offset>600)
  assert.deepEqual(review.edits.rows.map(r=>r.label),['original','cut 1','large'])
  const [original,cut,large]=review.edits.rows.map(r=>r.views[0])
  assert.equal(original.image,ordered.image)
  assert.equal(original.offset,ordered.offset)
  assert.equal(cut.matched,2)
  assert.equal(cut.hidden,1)
  assert.equal(original.controls,1)
  assert.equal(cut.lost,1)
  assert.equal(large.controls,1)
  assert.equal(large.display,36)
  assert.equal(review.edits.visits,0)
  assert.ok((await stat(review.edits.map)).isFile())
  assert.equal(ordered.title,'Order 1')
  assert.equal(ordered.full,join(review.fullDir,'390-2.png'))
  assert.equal((await readFile(ordered.full)).readUInt32BE(20),1800)
  assert.equal((await readFile(ordered.image)).readUInt32BE(20),844)
  const panel=await invoke(['match',review.fullDir,review.fullDir,'--goal','See the whole page'],store)
  assert.equal((await readFile(join(panel.packets[0],'A','390-2.png'))).readUInt32BE(20),1800)
  await writeFile(path,JSON.stringify([{route:'/'},{click:'button',capture:false}]))
  await assert.rejects(invoke(['review',url,'--flow',path,'--edit'],store),/Capture the last step/)
  assert.equal(visits,1)
  const tour=await invoke(['tour',url,'--route','/','--widths','390','--track','stage=main'],store)
  assert.ok((await stat(tour.details)).isFile())
  assert.equal(tour.fullDir,undefined)
  assert.equal(tour.sources[0].views[0].full,undefined)
  const simple=await invoke(['review',url+'/short','--full','--cut','p','--widths','390'],store)
  const v=simple.sources[0].views[0]
  assert.equal(simple.pages,simple.board)
  assert.equal(describe(simple).split(simple.board).length,2)
  assert.equal(simple.edits.rows[1].views[0].hidden,1)
  assert.equal(v.full,join(simple.fullDir,'390-1.png'))
  assert.deepEqual(await readFile(v.image),await readFile(v.full))
  assert.notEqual((await stat(start.image)).ino,(await stat(start.full)).ino)
  // Either name remains useful if an agent removes the other.
  const {unlink}=await import('node:fs/promises')
  await unlink(v.full)
  assert.ok((await stat(v.image)).isFile())
})
