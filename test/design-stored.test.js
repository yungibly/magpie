import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {join,dirname} from 'node:path'
import {readFile,writeFile,rename,symlink} from 'node:fs/promises'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

const point=async file=>[...await sharp(file).extract({left:166,top:429,width:1,height:1}).removeAlpha().raw().toBuffer()]
const head='<meta name=viewport content="width=device-width">'

test('compare two saved alternatives, journeys or real downloads without the sketch, app or browser',async t=>{
  const {store,cli,close}=await workbench()
  t.after(close)
  const print=await sharp({create:{width:110,height:180,channels:3,background:'#bb0077'}}).png().toBuffer()
  const server=createServer((req,res)=>{
    res.setHeader('content-type','text/html')
    res.end(head+'<style>body{background:#669933}</style><a download="name.png" href="data:image/png;base64,'+print.toString('base64')+'">Save</a>')
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const run=(...args)=>invoke(['review',...args],store)
  const flow=[{route:'/',label:'right'},{download:'a',label:'left'}]
  const record=mobile=>run(':'+server.address().port,...(mobile?['--mobile']:[]),'--widths','900,360','--flow',JSON.stringify(flow))
  const tour=await record(true),desktop=await record(false)
  await new Promise(done=>server.close(done))
  const file=join(store.home,'rough.html')
  await writeFile(file,head+'<style>html{background:#000}[data-shape=b]{background:#00f}[data-choice=right]{background:#ff0}</style>')
  const study=await run(file,'--mobile','--widths','900,360','--vary','shape=a,b','--states','choice=left,right')
  await rename(file,file+'.old')
  await cli('close')
  const pair=(left,right,...opts)=>run(left,'--against',right,...opts)
  const a=study.id+':1',b=study.id+':2'
  const result=await pair(b,tour.id)
  assert.equal(result.visits,0)
  assert.deepEqual(result.rows.map(r=>[r.idea,r.scene,r.views[0].step]),[
    [b,'1,2',1],[tour.id,'1,2',2],[b,'2,1',2],[tour.id,'2,1',1]])
  const [blue,saved,yellow,cover]=result.rows.map(r=>r.views[1].image)
  assert.deepEqual(await point(blue),[0,0,255])
  assert.deepEqual(await point(saved),[187,0,119])
  assert.deepEqual(await point(yellow),[255,255,0])
  assert.deepEqual(await point(cover),[102,153,51])
  const quick=await pair(a,b,'--fields','board')
  assert.equal((await sharp(quick.board).metadata()).format,'webp')
  const panel=await pair(b,tour.id,'--widths','360','--pair','2,2','--panel','1','--goal','Choose a print')
  assert.equal(panel.visits,0)
  const [dir]=panel.packets
  const key=JSON.parse(await readFile(join(dir,'../record.json')))
  assert.deepEqual(key.inputs,[b,tour.id])
  assert.deepEqual(await point(join(dir,'AB'[key.key[0].order.indexOf(1)],'360-1.png')),[187,0,119])
  assert.doesNotMatch(await readFile(join(dir,'task.txt'),'utf8'),/rough\.html|name\.png|v-[a-zA-Z0-9]{6}/)
  const matched=await pair(tour.id,desktop.id,'--widths','900','--pair','1,2','--pair','2,1')
  assert.equal(matched.visits,0)
  assert.equal(matched.rows.length,4)
  await assert.rejects(pair(tour.id,desktop.id),/Phone mode/)
  await assert.rejects(pair(a,a),/different/)
  await assert.rejects(pair(a,b,'--wait','1'),/--wait/)
  await assert.rejects(pair(study.id,b),/number/)
  await assert.rejects(pair(study.id+':3',b),/alternative/)
  await assert.rejects(pair(a,b,'--widths','390'),/width/)
  await assert.rejects(pair(a,b,'--pair','1,1','--pair','1,1'),/distinct/)
  await assert.rejects(pair(a,b,'--pair','2,3'),/positions/)
  await assert.rejects(pair(a,'../'+tour.id),/tour/)
  const copy=JSON.parse(await readFile(study.path))
  copy.variants[1].states[0].views[0].image=join(dirname(study.path),'900-1.png')
  await writeFile(study.path,JSON.stringify(copy))
  await assert.rejects(pair(a,b),/Invalid/)
  await writeFile(study.path,JSON.stringify(study))
  const image=study.variants[1].states[0].views[0].image
  await rename(image,image+'.old')
  await symlink(image+'.old',image)
  await assert.rejects(pair(a,b),/local PNG/)
  assert.equal((await pair(a,b,'--pair','2,2')).visits,0)
  assert.ok(!store.read('browser.json')?.pid)
})
