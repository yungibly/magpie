import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {privateBrowser} from '../src/core/browser.js'
import {track,describeTracks} from '../src/design/track.js'
import {details} from '../src/design/details.js'
import {journey} from '../src/design/journey.js'
import {describe} from '../src/design/direction.js'
import sharp from 'sharp'
import {mkdtemp,rm,readFile,writeFile} from 'node:fs/promises'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

let browser
before(async()=>{browser=await privateBrowser()})
after(()=>browser.close())
async function fixture(t,html,mobile=false){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:mobile,hasTouch:mobile})
  t.after(()=>page.close())
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{margin:0}article,button{display:block;width:100%;height:100px}</style>`+html)
  return page
}

test('tour tracks the current phone window, including partial and covered rows under a pinned bar',async t=>{
  const page=await fixture(t,`
    <footer style="position:fixed;bottom:0;width:100%;height:86px;background:gold;z-index:1"></footer>
    ${'<article><button><span>Private price</span></button></article>'.repeat(10)}
    <article hidden style="display:none"></article>`,true)
  const result=await track(page,{rows:'article',orders:'button',prices:'span',saved:'.saved'})
  const {rows,orders,prices,saved}=result
  assert.deepEqual([rows.total,rows.visible,rows.full,rows.partial,rows.hidden,rows.outside],[11,10,7,1,1,1])
  assert.deepEqual([rows.occluded,rows.covered,rows.nextPx,rows.nextEdge],[2,1,42,'bar'])
  assert.deepEqual(rows.firstFull,[0,0,390,100])
  assert.deepEqual(rows.firstPartial,[0,700,390,100])
  assert.deepEqual([orders.controls,orders.reachable,prices.full,saved.total],[9,8,8,0])
  assert.doesNotMatch(JSON.stringify(result),/Private price/)
  assert.match(describeTracks(result)[0],/7\/10 full.*42px/)
  assert.match(describeTracks(result)[3],/no matches/)
})

test('tracked details keep viewport pixels, skip unreliable geometry and include partial examples',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'magpie-detail-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  const width=390,height=844
  const image=await sharp({create:{width,height,channels:3,background:'#101420'}})
    .composite([{input:{create:{width:1,height:1,channels:3,background:'#f44633'}},left:145,top:522}]).png().toBuffer()
  const frame=tracks=>({view:{tracks},tile:{image,width,height,label:'4 / 390'}})
  const partial={firstPartial:[100,502,90,40]}
  const empty=await details([[frame({a:{...partial,scale:.5},b:{total:0}})]],dir)
  assert.deepEqual(empty,{skipped:1})
  const result=await details([[frame({amount:partial})]],dir)
  const pixel=await sharp(result.file).extract({left:12+145,top:12+26+79,width:1,height:1})
    .removeAlpha().raw().toBuffer()
  assert.equal(pixel.toString('hex'),'f44633')
})

test('window and nested scroller gaps stay distinct after an action has scrolled the document',async t=>{
  const page=await fixture(t,`
    <header style="position:sticky;top:0;height:40px;background:gold;z-index:1"></header>
    ${'<article></article>'.repeat(12)}
    <section style="position:fixed;top:50px;height:275px;width:150px;overflow:auto">
      ${'<button></button>'.repeat(4)}
    </section>`)
  await page.evaluate(()=>scrollTo(0,120))
  const {rows,options}=await track(page,{rows:'article',options:'button'})
  assert.deepEqual([rows.nextPx,rows.nextEdge],[76,'window'])
  assert.ok(rows.occluded>=1)
  assert.deepEqual([options.full,options.partial,options.hidden,options.nextPx,options.nextEdge],[2,1,1,25,'clip'])
  assert.deepEqual(await page.evaluate(()=>[scrollY,document.querySelector('section').scrollTop]),[120,0])
})

test('disabled, inert and pointer-disabled controls can still fit, unboxed items stay unknown',async t=>{
  const page=await fixture(t,`
    <button disabled></button><button inert></button><button style="pointer-events:none"></button>
    <button aria-disabled="true"></button><button id="private-target" value="secret"><span>Order</span></button>
    <article style="display:contents">Unboxed</article><article style="opacity:0"></article>
    <script>document.addEventListener('click',()=>document.body.remove())</script>`)
  const result=await track(page,{buy:'button',rows:'article',choice:'#private-target'})
  assert.deepEqual([result.buy.full,result.buy.reachable],[5,1])
  assert.deepEqual(result.buy.firstActionable,[0,400,390,100])
  assert.deepEqual([result.rows.unknown,result.rows.hidden,result.rows.full],[1,1,0])
  assert.doesNotMatch(JSON.stringify(result),/secret|private-target|Order/)
  assert.equal(await page.evaluate(()=>document.activeElement===document.body&&!!document.body),true)
})

test('a pass-through texture preserves box fit with a paint caveat',async t=>{
  const page=await fixture(t,`
    <style>body::after{content:"";position:fixed;inset:0;background:black;opacity:.08;pointer-events:none}</style>
    <main tabindex="-1"><article><button>Choose</button></article></main>`)
  const result=await track(page,{rows:'article',actions:'button'})
  for(const t of Object.values(result))assert.deepEqual([t.full,t.paintUncertain,t.unknown],[1,1,0])
  assert.equal(result.actions.reachable,1)
  assert.equal(result.rows.controls,undefined)
  assert.match(describeTracks(result)[0],/check paint/)
})

test('large groups report omitted matches and invalid selectors identify the track',async t=>{
  const page=await fixture(t,'<article></article>'.repeat(405))
  const {rows}=await track(page,{rows:'article'})
  assert.deepEqual([rows.total,rows.full,rows.partial,rows.omitted],[405,8,1,5])
  await assert.rejects(track(page,{choices:'['}),/Invalid CSS selector for --track choices/)
  assert.deepEqual(await track(page,{}),{})
})

test('a journey compares the tracked gift itself after consecutive actions on one document',async t=>{
  const root=await mkdtemp(join(tmpdir(),'magpie-track-'))
  t.after(()=>rm(root,{force:true,recursive:true}))
  let visits=0
  const server=createServer((req,res)=>{
    if(req.url==='/')visits++
    res.writeHead(200,{'content-type':'text/html'})
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>main{width:220px;height:100px;margin-bottom:20px}</style>
      <main>Postcard</main><input>
      <button onclick="document.querySelector('main').textContent=document.querySelector('input').value">Apply</button>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const flow=join(root,'flow.json')
  await writeFile(flow,JSON.stringify([
    {route:'/',capture:false},{fill:'input',value:'For Kit'},
    {fill:'input',value:'For Mae',label:'New name'},{click:'button'},
    {fill:'input',value:'For Pat',capture:false},{click:'button'},{route:'/'}
  ]))
  const result=await journey({root},{url:':'+server.address().port,flow,widths:'390',mobile:true,
    track:['gift=main']},{browser})
  const saved=JSON.parse(await readFile(result.path,'utf8'))
  const tracks=saved.sources.map(s=>s.views[0].tracks.gift)
  assert.deepEqual(tracks.map(t=>t.pixels),[undefined,{fromStep:2,identical:true},
    {fromStep:3,identical:false},undefined,undefined])
  assert.equal(visits,2)
  assert.doesNotMatch(JSON.stringify(tracks),/Kit|Mae|Pat|timeOrigin|area/)
  assert.match(describe(result),/same box pixels as step 2/)
  assert.match(describe(saved),/box pixels differ from step 3/)
})

test('pixel comparisons use the full-resolution edge and exclude context and changing geometry',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'magpie-pixels-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  const page=await fixture(t,`<main style="position:absolute;left:15.25px;top:14px;width:350px;height:650px"></main>`)
  const width=390,height=844,base=Buffer.alloc(width*height*3,70)
  const frames=[]
  async function record(options={}){
    const tracks=await track(page,{gift:'main'})
    const image=await sharp(base,{raw:{width,height,channels:3}}).png().toBuffer()
    const view={tracks,route:'/',offset:0,...options}
    frames.push({view,tile:{image,width,height,label:(frames.length+1)+' / 390'}})
  }
  await record()
  base[(100*width+366)*3]++ // Neighbour of the right boundary at 365.25.
  await record()
  base[(100*width+365)*3]++ // A single level in one channel of the edge pixel.
  await record()
  await page.locator('main').evaluate(el=>el.style.left='15.375px')
  await record() // Same rounded box, different fractional position.
  await record({motion:{frames:3}})
  await record()
  await record({warnings:['Page or media still changing. Check this frame.']})
  await record()
  await details([frames],dir)
  const boxes=frames.map(f=>f.view.tracks.gift)
  assert.deepEqual(boxes[2].firstFull,boxes[3].firstFull)
  assert.deepEqual(boxes.map(t=>t.pixels),[undefined,{fromStep:1,identical:true},
    {fromStep:2,identical:false},undefined,undefined,undefined,undefined,undefined])
})

test('ambiguous, clipped, animated and uncertain examples keep their coverage without pixel claims',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'magpie-exposure-'))
  t.after(()=>rm(dir,{force:true,recursive:true}))
  const page=await fixture(t,`<style>
    @keyframes pulse {to{color:red}}
    section{height:40px;animation:pulse 5s infinite}
    aside{height:40px}
    footer{position:fixed;top:241px;left:20px;width:100px;height:20px;background:#1112;pointer-events:none}
    main{height:900px}
    </style><article></article><article></article><section></section><aside></aside><footer></footer><main></main>`)
  const rows=[]
  for(const step of [1,2]){
    const tracks=await track(page,{many:'article',cut:'main',moving:'section',covered:'aside'})
    const image=await page.screenshot()
    rows.push({view:{tracks,route:'/'},tile:{image,width:390,height:844,label:step+' / 390'}})
  }
  await details([rows],dir)
  const {many,cut,moving,covered}=rows[1].view.tracks
  assert.deepEqual([many.full,cut.partial,moving.full,covered.paintUncertain],[2,1,1,1])
  for(const t of [many,cut,moving,covered])assert.equal(t.pixels,undefined)
})

test('after a choice, show how much of the result remains in view without scrolling back',async t=>{
  const page=await fixture(t,`<main style="height:400px;width:240px;margin-left:-60px"></main>
    <article></article><article></article><section style="height:1200px"></section>`,true)
  await page.evaluate(()=>scrollTo(0,280))
  const {proof,group}=await track(page,{proof:'main',group:'main,article'})
  assert.deepEqual(proof.clip,{edges:['left','top'],percent:22.5})
  assert.match(describeTracks({proof})[0],/22.5% of box in view · clipped left \+ top/)
  assert.equal(group.clip,undefined)
  assert.equal(await page.evaluate(()=>scrollY),280)
  await page.addStyleTag({content:'main{opacity:.5}'})
  assert.equal((await track(page,{proof:'main'})).proof.clip,undefined)
})
