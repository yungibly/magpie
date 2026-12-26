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

test('keep both pictures when an early retry with script errors actually reaches the lost section',async t=>{
  const {workspace}=await import('../src/design/library.js')
  const {readFile}=await import('node:fs/promises')
  const {store,close}=await workbench()
  t.after(close)
  const image=await sharp(Buffer.from('<svg width="390" height="844"><rect width="195" height="844" fill="#321"/></svg>')).webp().toBuffer()
  const original=await sharp({create:{width:390,height:844,channels:3,background:'#999'}}).webp().toBuffer()
  const base={url:'https://example.org/',width:390,height:844,boxes:[],pageHeight:6000,warnings:[]}
  const lost={...base,stop:70,image:original,offset:1900,requestedY:3609,capture:{afterHeight:2744,collapsed:true,missed:true,scriptErrors:2}}
  const top={...base,image:original,sections:[lost]}
  const retry={...base,stop:70,image,requestedY:3609,offset:3609,capture:{early:true,scriptErrors:1,
    initialHeight:6000,measuredHeight:6000,afterHeight:5999,missed:false}}
  for(const change of [{stop:69},{requestedY:3200},{offset:0},...[{afterHeight:8400},{measuredHeight:6100},
    {initialHeight:5950},{travel:{kind:'panel'}},{reflow:true}].map(c=>({capture:{...retry.capture,...c}}))]){
    await recoverSection(top,async()=>({sections:[{...retry,...change}]}))
    assert.equal(top.sections[0],lost)
  }
  lost.capture.missed=false
  await recoverSection(top,async()=>({sections:[retry]}))
  assert.equal(top.sections[0],lost)
  lost.capture.missed=true
  await recoverSection(top,async()=>({sections:[retry]}))
  assert.equal(top.sections[0].settledImage,original)
  assert.equal(top.sections[0].capture.scriptErrors,1)
  assert.equal(top.sections[0].capture.recovery.scriptErrors,2)
  const lib=await workspace(store)
  await lib.put('missing',[top])
  const result=await invoke(['direction','missing@70','--board','--fields','sources.*.views.*.image,sources.*.views.*.settledImage'],store)
  const v=await lib.get('missing@70:390')
  assert.deepEqual(await readFile(v.imagePath),image)
  assert.deepEqual(await readFile(v.settledPath),original)
  assert.ok(JSON.stringify(result).includes('390-settled.webp'))
  assert.equal(v.settledImage,undefined)
})

test('one deep scroll can keep the early target through a shrinking page without another scroll',async t=>{
  const {launchBrowser,longJump,measureStop}=await import('../src/design/capture.js')
  assert.equal(longJump([20,55,75],10000,800),55)
  assert.equal(longJump([20,55,75],3000,800),null)
  const browser=await launchBrowser()
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:390,height:800}})
  await page.setContent('<style>body{margin:0;height:10800px;background:linear-gradient(red,blue)}</style><script>let steps=0;addEventListener("scroll",()=>steps++)</script>')
  const cdp=await page.context().newCDPSession(page)
  const options={stop:60,maxWidth:390,maxHeight:800,saveFrame:true}
  let images=0
  const helpers={
    standby:true,height:800,initial:10800,errors:()=>0,
    shoot:async()=>{
      images++
      return page.screenshot()
    },
    snapshot:(frame,image)=>({...frame,image})
  }
  // Schedule after the metrics so the early geometry is stable.
  const session={send:async(...args)=>{
    const result=await cdp.send(...args)
    if(args[0]==='Page.getLayoutMetrics')await page.evaluate(()=>document.body.style.height='8800px')
    return result
  }}
  const {first,next}=await measureStop(session,options,helpers)
  assert.equal(images,1)
  assert.equal(first.offset,6000)
  assert.equal(next.offset,6000)
  assert.equal(next.requestedY,6000)
  assert.equal(first.pageHeight,10800)
  assert.equal(next.pageHeight,8800)
  assert.equal(await page.evaluate(()=>steps),1)
})
