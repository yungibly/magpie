import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {workspace} from '../src/design/library.js'
import {commonWidths} from '../src/design/common-widths.js'
import {proof} from '../src/design/proof.js'
import {journey} from '../src/design/journey.js'

test('a phone-only stop sets the width for both a sheet and a route',async t=>{
  const root=await mkdtemp(join(tmpdir(),'magpie-widths-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const lib=await workspace({dir:()=>root})
  const width=390,height=844
  const image=await sharp({create:{width,height,channels:3,background:'white'}}).webp().toBuffer()
  const sample={width,height,image,boxes:[]}
  await lib.put('print',[{...sample,sections:[{...sample,stop:35,offset:700}]}])
  const ref=['print@35']
  const sheet=await proof(lib,[],{ref})
  assert.deepEqual(sheet.rows[0].views.map(v=>[v.width,v.offset]),[[390,700]])

  // Observe the requested viewport without opening a tab or visiting a site.
  const visits=[]
  const browser={newPage({viewport}){visits.push(viewport.width);throw Error('before navigation')}}
  await assert.rejects(journey(lib,{url:':3000',route:['/'],ref},{browser}),/before navigation/)
  assert.deepEqual(visits,[390])
})

const lib={async get(name){
  const [width,...rest]={full:[390,768,1440],other:[1440,390,1200],'phone@50':[390],wide:[1280]}[name]
  return {width,responsive:rest.map(width=>({width}))}
}}

test('sheets keep shared capture order and tours keep both default widths when possible',async()=>{
  const tour={preferDefaults:true}
  const ref=['full','other']
  assert.deepEqual(await commonWidths(lib,{ref}),[390,1440])
  assert.deepEqual(await commonWidths(lib,{ref:['full']},tour),[1440,390])
  assert.deepEqual(await commonWidths(lib,{ref:[...ref,'phone@50']},tour),[390])
  assert.deepEqual(await commonWidths(lib,{ref,widths:'390,1440'},tour),[390,1440])
  assert.deepEqual(await commonWidths(lib,{}),[1440,390])
})

test('explicit widths never silently fall back and disjoint references explain the conflict',async()=>{
  const options={ref:['full','phone@50'],widths:'390,768'}
  const message=/phone@50.*768px.*--widths 390/
  await assert.rejects(proof(lib,[],options),message)
  await assert.rejects(journey(lib,{url:':3000',route:['/'],...options},{}),message)
  await assert.rejects(commonWidths(lib,{ref:['wide','phone@50']}),/share a captured width.*wide.*1280.*phone@50.*390/)
})
