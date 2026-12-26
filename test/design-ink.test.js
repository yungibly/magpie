import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,lstat} from 'node:fs/promises'
import {join} from 'node:path'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'
import {stroke,hatch,follow} from '../src/design/model/ink.js'

test('a gesture has variable pressure and seeded bristles',()=>{
  const points=[[5,50,0],[55,50,1],[115,50,0]]
  const d=stroke(points,{width:40,steps:22})
  assert.match(d,/^M5 50 .*55 30 .*55 70 .*5 50Z$/)
  const options={dry:.8,width:30,seed:414,rough:2}
  const bristles=stroke(points,options)
  assert.equal(stroke(points,options),bristles)
  assert.notEqual(stroke(points,{...options,seed:415}),bristles)
  assert.ok(bristles.split('M').length>10)
  assert.match(bristles,/^[MZ0-9. -]+$/)
  assert.equal(stroke([[1,1],[1,1]]),'')
  assert.throws(()=>stroke([[0,1]]))
  assert.throws(()=>stroke(()=>[NaN,2]))
  assert.throws(()=>stroke(points,{dry:2}))
  assert.throws(()=>hatch(t=>[t,0],{lines:300}))
})

test('motifs follow distance and local direction independent of speed and count',()=>{
  const dots=follow(t=>[3+400*t**2,20],5)
  assert.deepEqual(dots.map(m=>Math.round(m.x)),[3,103,203,303,403])
  assert.equal(follow([[2,3],[2,3],[2,13]],1)[0].y,8)
  assert.deepEqual(follow(t=>[t,1],1).map(m=>m.x),[.5])
  const [a,b]=follow(t=>[Math.cos(t*Math.PI/2),Math.sin(t*Math.PI/2)],2)
  assert.ok(Math.abs(a.angle-Math.PI/2)<.03&&Math.abs(b.angle-Math.PI)<.03)
  const lines=hatch((u,v)=>[u,v],{lines:4,width:.03})
  assert.equal(lines.split('M').length,5)
})

test('the exported drawing file is portable, offline and leaves existing work in place',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const dir=join(store.home,'art')
  const run=(...args)=>invoke(['direction','--live','--out',dir,...args],store)
  await assert.rejects(run('--widths','390'))
  await assert.rejects(run('--font','bad.ttf'))
  const {module,board}=await run()
  assert.equal(module,join(dir,'ink.js'))
  const file=await readFile(module)
  assert.ok(file.length<6500)
  const entry=await import('data:text/javascript;base64,'+file.toString('base64'))
  const line=u=>[u*20,u*30]
  assert.equal(entry.stroke(line),stroke(line))
  const info=await sharp(board).metadata()
  assert.equal(info.format,'webp')
  assert.ok(info.width>800)
  assert.equal(await lstat(join(store.home,'browser.json')).catch(()=>null),null)
  await assert.rejects(run(),/new directory/)
  assert.deepEqual(await readFile(module),file)
  const quick=await invoke(['direction','--live','--fields','module'],store)
  assert.deepEqual(await readFile(quick.module),file)
})
