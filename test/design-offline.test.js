import {test} from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {join} from 'node:path'
import {access} from 'node:fs/promises'
import {workspace} from '../src/design/library.js'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('offline review agrees with direction on translucent pixels and does not launch a browser',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const lib=await workspace(store)
  const width=640,height=480, data=Buffer.alloc(width*height*4,255)
  // A solid square against paper and a nearly invisible checkerboard.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const k=4*(y*width+x)
    if(x<320&&x>180&&y>130&&y<310)data.fill(0,k,k+3)
    if(x>=380&&((x>>2)+(y>>2))%2){data.fill(0,k,k+3);data[k+3]=5}
  }
  const image=await sharp(data,{raw:{width,height,channels:4}}).webp({lossless:true}).toBuffer()
  await lib.put('paper',[{width,height,pageHeight:height,image,boxes:[],warnings:[],viewport:{width,height}}])
  const reference=await invoke(['direction','paper','--board'],store)
  const review=await invoke(['review','--ref','paper','--map','--raw'],store)
  const layout=reference.sources[0].views[0].layout
  const v=review.views[0], composition=v.paint.composition
  assert.equal(layout.quiet,Math.round(composition.quiet*1000)/10)
  assert.ok(layout.quiet>80)
  assert.deepEqual(layout.hotspot,composition.hotspot)
  assert.ok(layout.hotspot[0]<340)
  const map=await sharp(v.map).removeAlpha().raw().toBuffer()
  const i=3*(240*width+480)
  assert.ok(map[i]<140, 'a faint layer must not turn into bright false heat')
  await assert.rejects(access(join(store.home,'browser.json')),{code:'ENOENT'})
})

test('distant patches of equal strength stay visible and a blank view abstains',async()=>{
  const {structure}=await import('../src/design/model/structure.js')
  const {attention}=await import('../src/design/attention.js')
  const sample={width:640,height:400,boxes:[]}
  const data=Buffer.alloc(640*400*3,255)
  const png=()=>sharp(data,{raw:{width:640,height:400,channels:3}}).png().toBuffer()
  assert.equal((await structure(sample,await png())).layout.alternate,undefined)
  for(const x of [96,496]){
    for(let y=168;y<208;y++)data.fill(0,3*(640*y+x),3*(640*y+x+32))
  }
  const image=await png()
  const {layout}=await structure(sample,image)
  const {report}=await attention({sample,image})
  assert.deepEqual(layout.alternate,report.composition.alternate)
  assert.equal(layout.alternate.relative,1)
  assert.deepEqual(layout.alternate.at,[layout.hotspot[0]+400,layout.hotspot[1]])
})
