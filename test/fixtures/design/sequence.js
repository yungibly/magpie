import {describe} from 'node:test'
import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {privateBrowser as launchBrowser} from '../../../src/core/browser.js'
import {sequence} from '../../../src/design/sequence.js'

describe('sequence',()=>{
  let browser
  before(async()=>{browser=await launchBrowser()})
  after(()=>browser.close())
  async function fixture(t,html,options={}) {
    const parent=resolve('.magpie/seq-lab')
    await mkdir(parent,{recursive:true,mode:0o700})
    const root=await mkdtemp(join(parent,'fixture-'))
    t.after(()=>rm(root,{recursive:true,force:true}))
    const url=join(root,'PRIVATE-PATH.html')
    await writeFile(url,'<!doctype html><title>Private title</title><style>body{margin:0}</style>'+html)
    const result=await sequence({root},{url,width:390,interval:110,steps:4,...options},{browser})
    assert.equal(result.format,'magpie/sequence@1')
    assert.equal(result.visits,1)
    const json=await readFile(result.path,'utf8')
    assert.doesNotMatch(json,/Private title|PRIVATE-PATH|private-value|private-target|sentinel|http:\/\//)
    assert.deepEqual(JSON.parse(json),result)
    assert.equal((await readFile(result.board)).toString('ascii',8,12),'WEBP')
    if(process.platform!=='win32') for(const path of [result.path,result.board]) assert.equal((await stat(path)).mode&0o077,0)
    assert.equal(result.frames[0].ms,0)
    assert.ok(result.frames.every((f,i,all)=>i===0||f.ms>all[i-1].ms))
    assert.ok(result.frames.every(f=>Number.isFinite(f.anchorMs)))
    return result
  }

  test('sticky intervals use observed scroll offsets and end when the element is released',async t=>{
    const report=await fixture(t,`
      <div style="height:100px"></div>
      <section style="height:400px"><header style="position:sticky;top:0;height:100px;background:indigo">sentinel</header></section>
      <main style="height:2000px"></main>`,{selector:'header',scroll:600,steps:6})
    assert.equal(report.mode,'scroll')
    assert.equal(report.anchor.pin,'sticky')
    assert.deepEqual(report.frames.map(f=>f.scrollY),[0,0,100,200,300,400,500,600,600])
    assert.deepEqual(report.motion.pinned,[{from:3,to:6,startY:100,endY:400,y:0}])
    assert.deepEqual(report.motion.displacement,{x:0,y:-300})
    assert.equal(report.frames.at(-1).phase,'hold')
    assert.equal(report.motion.control.pixels.changed,0)
  })

  test('ordinary page translation clears after alignment, missing overlap stays unknown',async t=>{
    const r=await fixture(t,`
      <main style="height:3000px;background:repeating-linear-gradient(#155 0 40px,#ff0 40px 80px)"></main>`,
      {scroll:360,steps:3,at:'22,44'})
    assert.equal(r.anchor.source,'point')
    assert.equal(r.mode,'scroll')
    assert.deepEqual(r.motion.displacement,{x:0,y:-360})
    assert.equal(r.motion.pinned.length,0)
    for(const f of r.frames.filter(f=>f.phase==='scroll')) {
      assert.ok(f.pixels.changedPct>95)
      assert.equal(f.pixels.residual,0)
      assert.equal(f.pixels.anchorPct,0)
    }
    const long=await fixture(t,'<main style="height:1700px"></main>',{scroll:3300,steps:3})
    assert.equal(long.frames[2].pixels.residual,null)
    assert.equal(long.motion.scrollY,856)
    assert.match(long.summary,/overlap/)
    assert.match(long.summary,/requested scroll/)
  })

  test('a hover changes canvas paint and geometry without clicking, focusing or reading the form',async t=>{
    const r=await fixture(t,`
      <canvas id="private-target" width="170" height="90" style="transition:transform .15s linear"></canvas>
      <input value="private-value"><p style="margin-top:300px">sentinel</p>
      <script>
        const node=document.querySelector('canvas'),ctx=node.getContext('2d')
        const draw=color=>{ctx.fillStyle=color;ctx.fillRect(0,0,170,90)}
        draw('#ee1111')
        node.addEventListener('pointerenter',()=>{draw('#2200dd');node.style.transform='translateX(18px)'})
        for(const type of ['focusin','click','keydown','input']) document.addEventListener(type,()=>node.remove())
        Element.prototype.getBoundingClientRect=()=>({x:99999})
      </script>`,{selector:'#private-target',steps:5})
    assert.equal(r.mode,'hover')
    assert.ok(r.frames.slice(0,2).every(f=>f.anchor?.hover===false))
    assert.deepEqual(r.action.point,[85,45])
    assert.equal(r.action.received,true)
    assert.ok(r.frames[1].ms<=r.action.ms&&r.action.ms<=r.frames[2].ms)
    assert.deepEqual(r.motion.displacement,{x:18,y:0})
    assert.equal(r.motion.control.pixels.changed,0)
    assert.ok(r.frames.some(f=>f.pixels?.canvasPct>90))
    assert.ok(r.frames.some(f=>f.pixels?.anchorPct>90))
    assert.ok(r.track.some(row=>row[3]===18))
    assert.match(r.summary,/masked/)
  })

  const animated=`<canvas width="185" height="120" style="position:fixed;top:0;left:0"></canvas>
    <script>
      const ctx=document.querySelector('canvas').getContext('2d')
      let n=0
      function draw(){
        n++
        ctx.fillStyle='rgb('+[n*47%256,n*103%256,n*149%256]+')'
        ctx.fillRect(0,0,185,120)
        requestAnimationFrame(draw)
      }
      draw()
    </script>`

  test('autonomous canvas activity survives a stationary DOM and is separated from new changes',async t=>{
    const idle=await fixture(t,animated)
    assert.equal(idle.mode,'idle')
    assert.equal(idle.action,null)
    assert.equal(idle.anchor.kind,'canvas')
    assert.deepEqual(idle.motion.displacement,{x:0,y:0})
    assert.ok(idle.frames.some(f=>f.pixels?.canvasPct===100))
    const active=await fixture(t,animated+'<main style="height:1800px"></main>',{scroll:240})
    assert.ok(active.motion.control.pixels.changed>0)
    assert.ok(active.motion.peak.residual>0)
    assert.equal(active.motion.peak.outsideRestPct,0)
    assert.match(active.summary,/before input/)
  })

  test('wheel-only scenes keep virtual movement separate from document movement',async t=>{
    const r=await fixture(t,`
      <main style="position:fixed;top:300px;width:100px;height:100px;background:orange">sentinel</main>
      <script>
        let n=0
        addEventListener('wheel',e=>{n+=e.deltaY;document.querySelector('main').style.transform='translateY('+(-n*.25)+'px)'})
      </script>`,{selector:'main',scroll:400})
    assert.equal(r.action.kind,'wheel')
    assert.deepEqual(r.action.point,[50,350])
    assert.equal(r.motion.scrollY,0)
    assert.deepEqual(r.motion.displacement,{x:0,y:-100})
    assert.deepEqual(r.motion.pinned,[])
    assert.match(r.summary,/virtual scroller/)
  })

  test('incidental overflow still sends a wheel gesture, or aim explicitly on a long document',async t=>{
    for(const [extra,wheel] of [[4,false],[1300,true]]){
      const r=await fixture(t,`<div style="height:calc(100vh + ${extra}px)"></div>
        <main style="position:fixed;top:100px;width:150px;height:200px;background:#024"></main>
        <script>
          let n=0
          document.querySelector('main').onwheel=e=>{
            e.preventDefault()
            n+=e.deltaY
            e.currentTarget.style.transform='translateY('+(-n*.1)+'px)'
          }
        </script>`,{at:'65,150',scroll:400,wheel,interval:150})
      assert.equal(r.action.kind,'wheel')
      assert.deepEqual(r.action.point,[65,150])
      assert.deepEqual(r.motion.displacement,{x:0,y:-40})
    }
  })

  test('wheel over a selected side panel scrolls the panel on a long document',async t=>{
    const r=await fixture(t,`
      <main style="height:2400px">
        <aside id="private-target" style="width:140px;height:220px;overflow:auto">
          <div style="height:1800px"></div>
        </aside>
      </main>`,{selector:'#private-target',scroll:360,wheel:true,steps:3,interval:160})
    assert.equal(r.action.kind,'wheel')
    assert.deepEqual(r.action.point,[70,110])
    assert.equal(r.motion.panelY,360)
    assert.equal(r.motion.scrollY,0)
    assert.ok(r.frames.every(f=>!('hover' in f.anchor)))
  })

  test('a nested scroller aligns only the pixels inside its own viewport',async t=>{
    const r=await fixture(t,`
      <div style="margin-top:150px;height:510px;overflow:auto">
        <main style="height:2500px;background:repeating-linear-gradient(#155 0 40px,#ff0 40px 80px)"></main>
      </div>`,{selector:'main',scroll:360,steps:3,interval:160})
    assert.equal(r.motion.scrollY,0)
    assert.equal(r.motion.panelY,360)
    assert.equal(r.motion.displacement.y,-360)
    assert.ok(r.frames.some(f=>f.pixels?.changedPct>50))
    assert.equal(r.motion.peak.residual,0)
  })

  test('a fixed WebGL canvas repaints on scroll without moving the anchor',async t=>{
    const r=await fixture(t,`
      <main style="height:2400px"></main>
      <canvas width="320" height="280" style="position:fixed;top:160px;left:20px"></canvas>
      <script>
        const node=document.querySelector('canvas'),gl=node.getContext('webgl2')
        if(!gl) node.hidden=true
        else {
          const render=()=>{gl.clearColor(.2,scrollY/1500,.75,1);gl.clear(gl.COLOR_BUFFER_BIT)}
          render()
          addEventListener('scroll',render)
        }
      </script>`,{selector:'canvas',scroll:600,interval:180})
    if(!r.frames[0].anchor.visible) return t.skip('WebGL2 unavailable in this browser.')
    assert.equal(r.motion.control.pixels.changed,0)
    assert.deepEqual(r.motion.displacement,{x:0,y:0})
    assert.equal(r.motion.peak.canvasPct,100)
    assert.equal(r.motion.peak.anchorPct,100)
    assert.equal(r.motion.peak.residual,320*280)
  })

  test('detached anchors are never replaced and invalid requests fail',async t=>{
    const r=await fixture(t,'<button onpointerenter="this.remove()">sentinel</button><button>new</button>',{at:'8,8',steps:3})
    assert.equal(r.frames.at(-1).anchor,null)
    assert.equal(r.motion.displacement,null)
    assert.match(r.summary,/detached/)
    for(const args of [{steps:2},{steps:13},{interval:25},{interval:1001},{scroll:0},{scroll:50001},
      {selector:'button',at:'8,8'},{at:'1,'},{at:[0,844],width:390}])
      await assert.rejects(sequence({},args,{browser}),/steps|interval|distance|selector|point/)
    await assert.rejects(fixture(t,'<button>sentinel</button>',{selector:']'}),/Invalid CSS/)
    await assert.rejects(fixture(t,'<button>sentinel</button>',{selector:'aside'}),/No element/)
    await assert.rejects(fixture(t,'<aside hidden></aside>',{selector:'aside',scroll:100,wheel:true}),/uncovered wheel target/)
    await assert.rejects(sequence({},{url:'http://192.168.0.1'},{browser}),/public web address/)
  })
})
