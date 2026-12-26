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
const idea=(name,scene)=>`<main data-idea="${name}" data-scene="${scene}">${name}</main>`

test('a saved journey lends scenes and actual prints to a new sketch after the app is closed',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const print=await sharp({create:{width:110,height:180,channels:3,background:'#bb0077'}}).png().toBuffer()
  let visits=0
  const server=createServer((req,res)=>{
    if(req.url!=='/')return res.writeHead(204).end()
    visits++
    res.setHeader('content-type','text/html')
    res.end(head+'<style>body{background:#669933}</style><button onclick="document.body.style.background=\'#123456\'">Go</button>'+
      '<a download="private.png" href="data:image/png;base64,'+print.toString('base64')+'">Save</a>')
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const run=(...args)=>invoke(['review',...args],store)
  const flow=[{route:'/',label:'cover'},{click:'button',capture:false},{scroll:'button',label:'finish'},{download:'a',label:'print of the day'}]
  const tour=await run(':'+server.address().port,'--mobile','--widths','900,360','--flow',JSON.stringify(flow))
  assert.equal(visits,2)
  await new Promise(done=>server.close(done))
  const file=join(store.home,'rough.html')
  const draft=head+'<style>body{background:#000}@media(pointer:coarse){body{background:#ff0}}</style>'
  const scenes=['shot-3','finish']
  await writeFile(file,draft+scenes.map(s=>idea('fold',s)).join(''))
  const check=(...args)=>run(file,'--against',tour.id,...args)
  const result=await check()
  assert.equal(result.visits,2)
  assert.deepEqual(result.rows.map(row=>[row.kind,row.scene,row.views[0].step]),[
    ['draft','shot-3',undefined],['saved','shot-3',4],['draft','finish',undefined],['saved','finish',3]])
  for(const {views} of result.rows)assert.deepEqual(views.map(v=>[v.width,!!v.phone]),[[900,false],[360,true]])
  const [drawing,saved,,edited]=result.rows.map(r=>r.views[1].image)
  assert.deepEqual(await point(drawing),[255,255,0])
  assert.deepEqual(await point(saved),[187,0,119])
  assert.deepEqual(await point(edited),[18,52,86])
  assert.deepEqual(await point(tour.sources[2].views[1].image),[18,52,86])
  const quick=await check('--ideas','--widths','360','--fields','board')
  assert.equal((await sharp(quick.board).metadata()).format,'webp')
  await writeFile(file,draft+['fold','seam'].flatMap(n=>scenes.map(s=>idea(n,s))).join(''))
  const panel=await check('--panel','1','--goal','Choose a paper','--widths','360')
  assert.equal(panel.visits,1)
  const [dir]=panel.packets
  const key=JSON.parse(await readFile(join(dir,'../record.json')))
  assert.deepEqual(key.inputs,['fold','seam',tour.id])
  const letter='ABC'[key.key[0].order.indexOf(2)]
  assert.deepEqual(await point(join(dir,letter,'360-1.png')),[187,0,119])
  assert.deepEqual(await point(join(dir,letter,'360-2.png')),[18,52,86])
  assert.doesNotMatch(await readFile(join(dir,'task.txt'),'utf8'),/rough\.html|current|shot-3|finish|private\.png/)
  assert.equal(visits,2)

  await writeFile(file,draft+idea(tour.id,'cover'))
  await assert.rejects(check(),/Reserve/)
  await assert.rejects(check('--widths','390'),/width|390/)
  await assert.rejects(check('--no-mobile'),/mobile|touch/)
  await assert.rejects(check('--flow','[]'),/--flow/)
  await assert.rejects(check('--cut','.bad'),/--cut/)
  await assert.rejects(run(file,file,'--against',tour.id),/one local sketch/)
  await assert.rejects(run(file,'--against','../'+tour.id),/tour|TOUR/)
  await writeFile(file,draft+idea('fold','missing'))
  await assert.rejects(check(),/scene|capture|label|stop/i)
  await writeFile(file,draft+idea('fold','finish')+idea('fold','shot-2'))
  await assert.rejects(check(),/same|once|duplicate|already|twice/i)

  await writeFile(file,draft+idea('fold','finish'))
  const path=tour.path
  const alter=mutate=>{
    const copy=structuredClone(tour)
    mutate(copy)
    return writeFile(path,JSON.stringify(copy))
  }
  await alter(t=>{t.sources[0].id='finish'})
  await assert.rejects(check(),/ambig|label|duplicate|once|match/i)
  await alter(t=>{t.sources[1].id='shot-1'})
  await writeFile(file,draft+idea('fold','shot-1'))
  await assert.rejects(check(),/ambig|label|duplicate|conflict|match/i)
  await alter(t=>{t.sources[0].views[1].image=join(dirname(path),'900-1.png')})
  await assert.rejects(check())
  await alter(()=>{})
  const image=tour.sources[0].views[1].image
  await rename(image,image+'.old')
  await symlink(image+'.old',image)
  await assert.rejects(check())
  // Looking at another moment does not require or decode this frame.
  await writeFile(file,draft+idea('current','finish'))
  assert.equal((await check('--widths','360')).visits,1)
})
