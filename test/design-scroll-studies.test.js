import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'

async function local(t,markup) {
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'story.html')
  await writeFile(file,'<!doctype html><style>body{margin:0}</style>'+markup)
  return (name,...opts)=>invoke(['reference',file,'--as',name,'--widths','390',...opts],store)
}
test('large inner reading pane has its own offset and ordinary view coordinates',async t=>{
  const capture=await local(t,`<main style="height:100vh;overflow:auto">
    <div style="height:1100px">Cover</div><div style="height:844px;background:teal">
    <div style="font-size:72px">Second</div></div></main>`)
  const result=await capture('inner','--stops','100')
  const v=result.sources[1].views[0]
  assert.deepEqual(v.capture.travel,{kind:'panel',requested:1100,actual:1100,connected:true})
  assert.equal(v.offset,0)
  assert.equal(v.capture.missed,false)
  assert.equal(v.type.px,72)
  assert.equal(v.type.rect[1],0)
})

test('wheel studies measure what is visible at cumulative inputs, even on a locked root',async t=>{
  const capture=await local(t,`<main style="height:100vh;overflow:hidden">Turn</main>
    <script>
      let pos=0
      addEventListener('wheel',event=>{
        pos+=event.deltaY
        document.querySelector('main').style.fontSize=(20+Math.min(pos,600)/10)+'px'
      })
    </script>`)
  const r=await capture('driven','--wheel','1200','--stops','25,50,100')
  const views=r.sources.slice(1).map(s=>s.views[0])
  assert.deepEqual(views.map(v=>v.capture.travel.sent),[300,600,1200])
  assert.deepEqual(views.map(v=>v.type.px),[50,80,80])
  assert.ok(views.every(v=>v.offset===0&&v.requestedY===undefined))
  assert.deepEqual(views.map(v=>v.capture.missed),[false,false,true])
  assert.match(views[2].warnings.join(' '),/No pixel change/)
})

test('a compact scroll widget is left alone and invalid wheel inputs fail early',async t=>{
  const capture=await local(t,`<main style="position:absolute;left:30%;top:40%;width:40%;height:20%;overflow:auto">
    <div style="height:300vh">Feed</div></main>`)
  const r=await capture('still','--stops','65')
  const {capture:state}=r.sources[1].views[0]
  assert.equal(state.travel,undefined)
  assert.equal(state.missed,true)
  for(const args of [['--wheel','700'],['--wheel','1','--stops','2'],['--wheel','800','--early','--stops','30']])
    await assert.rejects(capture('bad',...args),/Use --wheel/)
})
