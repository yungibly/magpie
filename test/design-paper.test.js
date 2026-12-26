import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import sharp from 'sharp'
import {paper} from '../src/design/model/paper.js'
import {workbench} from './fixtures/explore/workbench.js'

const w=240,h=192,stock=[234,218,181,255],leaf=[58,97,77,255],pen=[63,42,24,255]
function sheet(){
  const data=Buffer.alloc(w*h*4)
  const put=(x,y,color)=>data.set(color,4*(y*w+x))
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const shade=(13*x+17*y)%9-4-(y>=128&&y<160?21:0)
    const border=x<7||x>=w-7||y<5||y>=h-5
    put(x,y,border?pen:[234+shade,218+shade,181+shade,255])
  }
  return {data,put}
}

function scan(){
  const {data,put}=sheet()
  for(let y=35;y<=98;y++)for(let x=55;x<=170;x++){
    // Clear space in a loop, a nearly paper-coloured wash, and fine hatching.
    if(x>67&&x<95&&y>50&&y<78)continue
    if(x>105&&x<142&&y>48&&y<76)put(x,y,[220,208,179,255])
    else if(x>105&&x<162&&y>79&&y<94&&y%3)put(x,y,stock)
    else put(x,y,leaf)
  }
  for(let i=1;i<=19;i++)put(55-i,35-i,pen)
  for(let y=99;y<=171;y++)put(114,y,pen)
  for(let x=119;x<168;x++)put(x,157,pen)
  put(45,125,pen)
  return data
}

test('paper keeps fine strokes, hatching and a pale wash, dropping notes and a shadow across a stem',()=>{
  const input=scan(),original=Buffer.from(input)
  const {left,top,width,height,data}=paper(input,w,h)
  assert.deepEqual([left,top,width,height],[35,15,137,158])
  const at=(x,y)=>{
    const i=4*((y-top)*width+x-left)
    return [...data.subarray(i,i+4)]
  }
  for(const [x,y] of [[36,16],[51,31],[114,130],[114,171]])assert.deepEqual(at(x,y),pen)
  for(const [x,y] of [[81,63],[145,157],[45,125],[117,130]])assert.equal(at(x,y)[3],0)
  assert.deepEqual(at(120,62),[220,208,179,255])
  assert.deepEqual(at(121,83),stock)
  assert.deepEqual(at(161,63),leaf)
  assert.deepEqual(input,original)
})

test('paper leaves a blank scan or a dark backing alone',()=>{
  assert.equal(paper(sheet().data,w,h),null)
  assert.equal(paper(Buffer.alloc(w*h*4,Buffer.from(pen)),w,h),null)
})

test('direction exports the paper cut through the standard art path',async t=>{
  const {store,close,cli}=await workbench()
  t.after(close)
  const file=join(store.home,'scan.png')
  await sharp(scan(),{raw:{width:w,height:h,channels:4}}).png().toFile(file)
  const {data:{items:[item]}}=await cli('direction','--art',file,'--ground','paper')
  assert.deepEqual(item.crop,[35,15,137,158])
  assert.deepEqual(Object.keys(item.outputs),['cut','ink','screen'])
  const alpha=await sharp(item.outputs.cut).extractChannel(3).raw().toBuffer()
  assert.equal(alpha[0],0)
  assert.equal(alpha[137+1],255)
})
