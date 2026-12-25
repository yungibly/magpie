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
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
    if(req.url==='/intro')return res.end(html+'<aside style="position:fixed;inset:0;background:black"></aside><script>setTimeout(()=>document.querySelector("aside").remove(),950)</script>')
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
  assert.doesNotMatch(JSON.stringify(match),new RegExp(trip.id))
  assert.doesNotMatch(readFileSync(join(match.packets[0],'task.txt'),'utf8'),new RegExp(trip.id))
  assert.deepEqual(readdirSync(join(match.packets[0],'A')).sort(),['390-1.png','390-3.png','720-1.png','720-3.png'])
  const pick={pick:'tie',A:[2,2,3,3,2],B:[2,2,3,3,2],because:'same design',cost:'same cost',check:'tie'}
  const votes=file('reviews.json',[pick,{...pick,check:'right'},{...pick,pick:'A'}])
  const outcome=await run('decide',match.id,'--votes',votes)
  assert.equal(outcome.excluded,2)
  assert.equal(outcome.ties,1)
  assert.equal(outcome.preferred,null)
  writeFileSync(join(match.packets[0],'A','390-1.png'),'changed')
  await assert.rejects(run('decide',match.id,'--votes',votes),/changed/)
})
