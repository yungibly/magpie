import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {join} from 'node:path'
import {readFile,readdir} from 'node:fs/promises'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {normalized,liveType} from '../src/design/model/live-type.js'
import {workbench} from './fixtures/explore/workbench.js'

const load=source=>import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const triangle=[[[3,2],[5,2],[5,3]]]

test('live paths preserve the bounds and shape of the caller’s drawing',async()=>{
  const {aspect,lettering}=await load(liveType([normalized(triangle)]))
  assert.deepEqual(aspect,[2])
  assert.equal(lettering((u,v)=>[u*20,v*10]),'M0 0 20 0 20 10Z')
  assert.throws(()=>lettering(()=>[0,NaN]),/finite/)
  assert.throws(()=>lettering(()=>[0,0],3),/index/)
  assert.throws(()=>normalized([]),/area/)
})

const font=[
  '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  '/System/Library/Fonts/Supplemental/Times New Roman.ttf',
  'C:/Windows/Fonts/times.ttf'
].find(existsSync)

test('one live title can follow a choice in SVG, without shipping the font or a runtime',{skip:!font},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const out=join(store.home,'type')
  const args=['direction','--font',font,'--type','Demo','--type','O','--live']
  const r=await invoke([...args,'--out',out],store)
  assert.deepEqual(await readdir(out),['lettering.js'])
  const source=await readFile(r.module,'utf8')
  assert.doesNotMatch(source,/Demo|DejaVu|<script/)
  const {aspect,lettering}=await load(source)
  assert.deepEqual(aspect,r.aspect)
  assert.ok(aspect[0]>aspect[1])
  const path=a=>lettering((x,y)=>[20+x*160,20+160*y+a*Math.sin(Math.PI*x)],1)
  assert.notEqual(path(0),path(20))
  const ink=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><path fill-rule="evenodd" d="'+path(0)+'"/></svg>')
  const alpha=await sharp(ink).ensureAlpha().extractChannel(3).raw().toBuffer()
  assert.equal(alpha[20100],0)
  assert.ok(alpha.some(a=>a===255))
  assert.equal((await invoke([...args,'--svg'],store)).outputs.length,8)
  await assert.rejects(invoke([...args,'--out',out],store),/new directory/)
  await assert.rejects(invoke([...args,'--shape','M0 0h10 / M0 5h10'],store),/--live/)
})
