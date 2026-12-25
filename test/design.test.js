import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {existsSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {join} from 'node:path'
import sharp from 'sharp'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'
import {quietRect,structure} from '../src/design/model/structure.js'
import {nearlyFlat} from '../src/design/capture.js'

const html=`<!doctype html><meta charset=utf-8>
<title>Studio</title>
<style>
body{font:18px Arial;background:#fee3bc;color:#1c1223;margin:0}
main{margin:32px 16px 0}
h1{font-size:36px} .letter{display:inline-block;font-size:82px;line-height:1}
button{display:block;color:white;background:navy;height:48px;padding:0 20px}
@media(max-width:500px){.letter{font-size:44px}}
</style><main><h1>Programme</h1><div><span class=letter>Get</span> <span class=letter>it</span></div>
<p>One show, no booking fee.</p><button>Reserve</button><output></output></main>
<script>
if(localStorage.getItem('reserved'))document.title='Reserved'
document.querySelector('button').onclick=()=>{localStorage.setItem('reserved','1');document.title='Done'}
</script>`

async function setup(t) {
  const {store,close}=await workbench()
  const server=createServer((req,res)=>{
    res.writeHead(req.url==='/gone'?404:200,{'content-type':'text/html; charset=utf-8'})
    if(req.url==='/submit'||req.url==='/receipt')return res.end(`<!doctype html>
      <meta name="viewport" content="width=device-width">
      <button style="padding:2em">Send</button>
      <script>
        document.title = 'Sent ' + (localStorage.clicks || 0)
        document.querySelector('button').onclick=()=>{
          if(location.pathname==='/receipt'){
            document.title='Confirmed '+localStorage.clicks
            setInterval(()=>history.replaceState(null,'','#'+Date.now()),40)
            return
          }
          localStorage.clicks=1+Number(localStorage.clicks||0)
          setTimeout(()=>location.assign('/receipt'),75)
        }
      </script>`)
    if(req.url==='/story')return res.end(html+`<div style="height:1600px"></div>
      <h2 style="font-size:94px">Finish</h2>
      <a href="/gone">Broken link</a>
      <button id="last" onclick="setTimeout(()=>localStorage.setItem('reserved','1'),100)">Save</button>
    `)
    if(req.url==='/intro')return res.end(html+'<aside style="position:fixed;inset:0;background:black"></aside><script>setTimeout(()=>document.querySelector("aside").remove(),950)</script>')
    if(req.url==='/shrinks')return res.end(html+`<article style="height:5000px">Feature</article>
      <footer style="height:1000px">Page links</footer>
      <script>addEventListener('scroll',()=>setTimeout(()=>{
        document.querySelector('article').remove()
        throw Error("component failed")
      },210),{once:true})</script>`)
    res.end(html)
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{server.close();await close()})
  const url='http://127.0.0.1:'+server.address().port
  function file(name,data){
    const path=store.file(name)
    writeFileSync(path,typeof data==='string'?data:JSON.stringify(data))
    return path
  }
  return {store,url,file,run:(...args)=>invoke(args,store)}
}

test('flat regions are located and small display pieces survive semantic heading detection',async()=>{
  assert.deepEqual(quietRect({w:4,h:2,quiet:[0,1,1,0,1,1,1,0]}),[25,0,50,100])
  assert.equal(quietRect({w:2,h:1,quiet:[0,0]}),null)
  const buffer=await sharp({create:{width:400,height:400,channels:3,background:'#a12356'}}).png().toBuffer()
  assert.ok(await nearlyFlat(buffer))
  const boxes=[['heading',24],['text',144],['text',144]].map(([role,size],i)=>({
    id:'e'+i,role,style:{chars:3,size,ink:'#ffffff'},x:50*i,y:0,w:50,h:100
  }))
  const result=await structure({width:400,height:400,boxes},buffer)
  assert.equal(result.type.pieces,2)
  assert.equal(result.type.headingPx,24)
  assert.equal(result.palette[0].hex,'#a12356')
  assert.equal(result.palette[0].percent,100)
})

test('responsive measurements, independent paint and local reviews share a home but keep references private',async t=>{
  const {store,url,run}=await setup(t)
  assert.match((await run('guide')).guide,/magpie direction/)
  await run('reference',url+'/intro','--as','poster','--widths','720,390')
  assert.deepEqual(store.list('refs'),[])
  assert.deepEqual((await run('reference')).studies,['poster'])
  await assert.rejects(run('reference',url,'--as','poster'),/exists/)
  await assert.rejects(run('direction','..'),/reference/)
  const plan=await run('direction','--take','type=poster','--take','layout=poster')
  const views=plan.sources[0].views
  assert.deepEqual(views.map(v=>v.type.px),[82,44])
  assert.ok(views.every(v=>v.layout.quiet<99&&existsSync(v.image)&&!v.palette))
  const past=await run('review','--ref','poster:390','--map')
  assert.ok(existsSync(past.views[0].map))
  const result=await run('review',url,'--widths','390','--bind','amount=p','--bind','action=button','--pair','amount,action')
  assert.equal(result.views[0].pins.action.state,'in frame')
  assert.ok(result.views[0].pairs[0].summary)
  const effect=store.file('effect.json')
  const isolated=await run('peel',url,'--width','390','--selector','button','--effects','background','--out',effect)
  assert.ok(isolated.tests.some(t=>t.changed>0))
  assert.ok(existsSync(effect))
  assert.equal((await run('sequence',url,'--width','390','--steps','3','--interval','100')).visits,1)
})

test('a blind CSS choice exposes a lost action on an unseen width and can be recalled',async t=>{
  const {url,file,run}=await setup(t)
  const css=file('trial.css','@media(max-width:350px){button{display:none}}h1{color:orange}')
  const comp=await run('compare',url,'--goal','Reserve','--try',css,'--widths','720','--guard','320','--bind','action=button')
  assert.doesNotMatch(JSON.stringify(comp),/baseline|trial/)
  const votes=file('votes.json',{720:{pick:'A',first:'price',because:'near action',cost:'less space'}})
  const d=await run('decide',comp.id,'--votes',votes,'--remember','order')
  assert.ok(d.concerns.some(c=>c.width===320&&c.problems.some(p=>p.kind==='target-hidden')))
  assert.equal((await run('review',url,'--widths','390','--recall','order')).memory.goal,'Reserve')
})

test('a multi-route tour shares state within each width, never between widths or replays',async t=>{
  const {url,file,run}=await setup(t)
  const flow=file('flow.json',[{route:'/'},{click:'button',capture:false},{route:'/booking',label:'after'}])
  const trip=await run('tour',url,'--flow',flow,'--widths','720,390')
  assert.deepEqual(trip.sources.map(s=>s.views.map(v=>v.title)),[['Studio','Studio'],['Reserved','Reserved']])
  assert.match(trip.sources[1].views[0].image,/720-3\.png$/)
  const other=await run('tour',url,'--route','/booking','--widths','390')
  assert.equal(other.sources[0].views[0].title,'Studio')
  await assert.rejects(run('tour',url,'--route','//example.com'),/origin/)
  await assert.rejects(run('match',trip.id,other.id,'--goal','Reserve'),/matching/)
  const match=await run('match',trip.id,trip.id,'--goal','Reserve','--panel','3')
  assert.equal(match.packets.length,3)
  assert.equal(existsSync(join(match.packets[0],'..','frames')),false)
  for(const packet of match.packets.slice(1)){
    assert.deepEqual(readFileSync(join(packet,'390.webp')),readFileSync(join(match.packets[0],'390.webp')))
  }
  assert.doesNotMatch(JSON.stringify(match),new RegExp(trip.id))
  assert.doesNotMatch(readFileSync(join(match.packets[0],'task.txt'),'utf8'),new RegExp(trip.id))
  assert.deepEqual(readdirSync(join(match.packets[0],'A')).sort(),['390-1.png','390-3.png','720-1.png','720-3.png'])
  const pick={pick:'tie',A:[2,2,3,3,2],B:[2,2,3,3,2],because:'same design',cost:'same cost',check:'tie'}
  const votes=file('reviews.json',[pick,{...pick,check:'right'},{...pick,pick:'A'}])
  const outcome=await run('decide',match.id,'--votes',votes)
  assert.equal(outcome.excluded,2)
  assert.equal(outcome.ties,1)
  assert.equal(outcome.preferred,null)
  const one=await run('match',trip.id,trip.id,'--goal','Same screens')
  assert.equal((await run('decide',one.id,'--votes',file('one.json',pick))).ties,1)
  writeFileSync(join(match.packets[0],'A','390-1.png'),'changed')
  assert.ok(readFileSync(join(match.packets[1],'A','390-1.png')).length>100)
  await assert.rejects(run('decide',match.id,'--votes',votes),/changed/)
})

test('a navigation during live measurement recovers without tapping twice',async t=>{
  const {url,run,file}=await setup(t)
  const path=file('order.json',[{route:'/submit',capture:false},{click:'button'}])
  const tour=await run('tour',url,'--flow',path,'--widths','390,1024','--mobile','--live','350')
  assert.equal(tour.sources.length,1)
  for(const view of tour.sources[0].views){
    assert.equal(view.route,'/receipt')
    assert.equal(view.title,'Sent 1')
    assert.ok(view.motion.frames>=1)
    assert.ok(existsSync(view.image))
  }
})

test('a skipped submit waits for its redirect, and changing hashes do not repeat the next action',async t=>{
  const {url,run,file}=await setup(t)
  const flow=expect=>file('submit.json',[{route:'/submit',capture:false},{click:'button',capture:false,expect},{click:'button'}])
  for(const expected of [undefined,'/receipt']){
    const tour=await run('tour',url,'--flow',flow(expected),'--widths','390','--mobile','--live','320')
    assert.equal(tour.sources[0].views[0].title,'Confirmed 1')
  }
  await assert.rejects(run('tour',url,'--flow',flow('//example.org')),/local path/)
})

test('a failed component can leave a convincing footer at the wrong position',async t=>{
  const {url,run,file}=await setup(t)
  const capture=(as,...args)=>run('reference',url+'/shrinks','--as',as,'--widths','640',...args)
  const broken=await capture('late','--stops','40,85')
  for(const s of broken.sources.slice(1)){
    const view=s.views[0]
    assert.equal(view.capture.collapsed,true)
    assert.ok(view.capture.scriptErrors>0)
    assert.match(view.warnings.join(' '),/shrank.*--early/)
  }
  const tour=await run('tour',url,'--widths','640')
  await assert.rejects(run('direction','late@85','--against',tour.id),/changed during capture/)
  await assert.rejects(capture('missing','--early'),/one --stops/)
  await assert.rejects(capture('two','--stops','40,85','--early'),/one --stops/)
  const quick=await capture('fast','--stops','40','--early')
  const v=quick.sources[1].views[0]
  assert.equal(v.capture.early,true)
  assert.match(v.warnings.join(' '),/Early frame/)
  assert.equal(v.offset,v.requestedY)
  assert.ok(v.offset>1500)
  assert.deepEqual((await run('direction','fast@40')).sources[0].views[0].capture,v.capture)
  const short=file('short.html',`<!doctype html><style>body{margin:0;height:1700px}</style>
    <h1>Welcome</h1><script>addEventListener('scroll',()=>document.body.style.height='500px')</script>`)
  const gone=await run('reference',short,'--as','short','--widths','640','--stops','85')
  assert.equal(gone.sources[1].views[0].capture.collapsed,true)
  await assert.rejects(run('direction','short@85','--against',tour.id),/missed the requested section/)
})

test('named chapters, cache invalidation, hover position, asynchronous writes and errors between steps',async t=>{
  const {url,run,file}=await setup(t)
  const study=await run('reference',url+'/story','--as','story','--widths','640','--stops','50,100','--board')
  assert.ok(existsSync(study.board))
  assert.equal(study.sources.length,3)
  const end=study.sources[2].views[0]
  assert.equal(end.type.px,94)
  assert.ok(end.offset>1000)
  assert.equal(end.offset,end.requestedY)
  const cut=await run('direction','--take','palette=story@100','--crop','story@100=25,10,50,50')
  assert.deepEqual(cut.sources[0].views[0].patch,[160,90,320,450])
  assert.ok(existsSync(cut.sources[0].views[0].image))
  await assert.rejects(run('direction','story','--crop','story=25,10,91,80'),/percentages/)
  const paint=()=>run('direction','--take','palette=story@100')
  assert.deepEqual((await paint()).sources[0].views[0].palette,end.palette)
  writeFileSync(end.image,await sharp({create:{width:640,height:900,channels:3,background:'#900'}}).webp().toBuffer())
  assert.equal((await paint()).sources[0].views[0].palette[0].percent,100)
  await assert.rejects(run('direction','story@0'),/name/)
  await assert.rejects(run('reference',url,'--as','bad','--stops','90,30'),/percentages/)
  const flow=file('story.json',[{route:'/story',capture:false},{hover:'#last'},{click:'#last',capture:false},{route:'/'}])
  const journey=await run('tour',url,'--flow',flow,'--wait','250','--widths','640')
  assert.ok(journey.sources[0].views[0].offset>1000)
  assert.equal(journey.sources[1].views[0].title,'Reserved')
  const broken=file('bad.json',[{route:'/story',capture:false},{click:'a'}])
  await assert.rejects(run('tour',url,'--widths','640','--flow',broken),/404/)
})

test('a second direction travels through the whole tour and live sampling catches transient overflow',async t=>{
  const {url,run,file}=await setup(t)
  const override=file('variant.css',`
    .letter{font-size:36px}
    @media (max-width:500px){.letter{font-size:84px}}
    @media (prefers-reduced-motion:no-preference){
      body::before{content:"";display:block;height:2px;width:100%;animation:wide .5s infinite alternate}
      @keyframes wide{to{width:calc(100% + 40px)}}
    }`)
  await run('reference',url,'--as','art','--widths','640,390')
  const t2=await run('tour',url,'--route','/','--route','/details','--widths','640,390','--live','720','--css',override)
  for(const s of t2.sources){
    assert.deepEqual(s.views.map(v=>v.type.px),[36,84])
    assert.ok(s.views.every(v=>v.motion.peak>=10&&v.warnings.some(w=>w.includes('peak overflow'))))
  }
  const aim=await run('direction','--take','type=art','--against',t2.id+':2','--board')
  assert.ok(aim.comparisons.some(c=>c.opposed))
  assert.ok(existsSync(aim.board))
  const phone=await run('tour',url,'--mobile','--widths','390')
  assert.equal(phone.sources[0].views[0].phone,true)
  assert.ok(phone.sources[0].views[0].warnings.some(w=>w.includes('viewport meta')))
  await assert.rejects(run('review','--ref','art','--wait','1'),/saved frame/)
})
