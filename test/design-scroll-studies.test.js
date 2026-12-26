import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {writeFile} from 'node:fs/promises'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'
import {recoverSection} from '../src/design/capture.js'
import sharp from 'sharp'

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

test('a scroll anchor displaced by a lazy block is retargeted once',async t=>{
  const capture=await local(t,`<main style="height:4000px;background:linear-gradient(to right,teal,white)">A</main>
    <script>
      addEventListener('scroll',()=>{
        document.querySelector('main').style.height='5000px'
        scrollTo(0,scrollY+1000)
      },{once:true})
    </script>`)
  const v=(await capture('grown','--stops','50')).sources[1].views[0]
  assert.deepEqual(v.capture.retarget,{requested:1578,actual:2578})
  assert.equal(v.offset,2078)
  assert.equal(v.capture.missed,false)
})

test('large nonzero misses and a partial collapse after a script failure are flagged',async t=>{
  const capture=await local(t,`<main style="height:11000px;background:linear-gradient(to right,teal,white)">A</main>
    <script>
      addEventListener('scroll',()=>{
        document.querySelector('main').style.height='7200px'
        scrollTo(0,4500)
        throw Error('lost')
      },{once:true})
    </script>`)
  const v=(await capture('drift','--stops','75')).sources[1].views[0]
  assert.equal(v.offset,4500)
  assert.equal(v.capture.missed,true)
  assert.equal(v.capture.collapsed,true)
  assert.equal(v.capture.recovery,undefined)
})

test('public recovery keeps the failed evidence for a mismatched or unstable second visit',async()=>{
  // The white half of a transparent image disappears on the study's paper.
  const half=color=>sharp(Buffer.from(`<svg width="100" height="100"><rect width="50" height="100" fill="${color}"/></svg>`)).webp().toBuffer()
  const image=await half('black'), invisible=await half('white')
  const lost={stop:75,requestedY:7575,offset:3953,url:'https://example.org/',
    capture:{afterHeight:7200,scriptErrors:1,collapsed:true}}
  const top={pageHeight:11000,height:900,sections:[lost,{...lost,stop:90}]}
  const early={...lost,image,warnings:[],offset:7575,capture:{early:true,initialHeight:11000}}
  for(const attempt of [
    async()=>{throw Error('site failed')},
    async()=>({sections:[{...early,image:invisible}]}),
    async()=>({sections:[{...early,url:'https://example.org/other'}]}),
    async()=>({sections:[{...early,capture:{...early.capture,moved:true}}]}),
    async()=>({sections:[{...early,capture:{...early.capture,initialHeight:7000}}]})
  ]){
    await recoverSection(top,attempt)
    assert.equal(top.sections[0],lost)
  }
  let visits=0
  await recoverSection(top,async stop=>{
    assert.equal(stop,75)
    visits++
    return {sections:[early]}
  })
  assert.equal(visits,1)
  assert.deepEqual(top.sections[0].capture.recovery,{requested:7575,actual:3953,afterHeight:7200,scriptErrors:1})
  assert.match(top.sections[0].warnings[0],/provisional/)
  assert.equal(top.sections[1].capture.recovery,undefined)
})
