import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import sharp from 'sharp'
import {labelSvg} from '../src/core/image.js'
import {contact} from '../src/design/board.js'
import {board} from '../src/design/frames.js'
import {quietRect,structure} from '../src/design/model/structure.js'

const temp=async t=>{
  const dir=await mkdtemp(join(tmpdir(),'magpie-render-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}

test('contact sheets keep the original labels, alpha flattening and gutters in both formats',async()=>{
  const frame=async(width,height,background)=>({width,height,
    image:await sharp({create:{width,height,channels:4,background}}).png().toBuffer()})
  const a=await frame(160,105,'#dd114477'),b=await frame(90,170,'#1486ff')
  const id='Left & <right>'
  const layers=[]
  for(const [view,left] of [[a,10],[b,180]]){
    const input=await sharp(view.image).flatten({background:'#fff'}).png().toBuffer()
    layers.push({input:labelSvg(view.width+'   '+id,view.width,{bg:'#222',px:14}),left,top:10},
      {input,left,top:36})
  }
  for(const proof of [false,true]){
    const source=sharp({create:{width:280,height:216,channels:3,background:proof?'#252526':'#555'}}).composite(layers)
    const expected=await (proof?source.webp({quality:93,effort:1}):source.png({compressionLevel:3})).toBuffer()
    assert.ok(expected.equals(await contact([{id,take:[],views:[a,b]}],proof)))
  }
})

test('boards center each row at one scale, preserve crops and render the grayscale glance offline',async t=>{
  const dir=await temp(t)
  const solid=(width,height,background)=>sharp({create:{width,height,channels:3,background}})
  const green=await solid(200,300,'#00ff00').webp({lossless:true}).toBuffer()
  const split=await solid(400,300,'#ff0000').composite([{input:green,top:0,left:200}]).png().toBuffer()
  const blue=await solid(120,300,'#0000ff').png().toBuffer()
  const tile={image:blue,width:120,height:300,label:'B'}
  const rows=[
    [{image:split,width:400,height:300,label:'A'},tile],
    [{image:green,width:200,height:300,label:'C'},tile],
    [{image:split,width:200,height:300,label:'D',crop:[200,0,200,300]}]
  ]
  const files=await board(null,rows,dir)
  async function read(path,width,height) {
    const {data,info}=await sharp(path).removeAlpha().raw().toBuffer({resolveWithObject:true})
    assert.equal(info.width,width)
    assert.equal(info.height,height)
    return (x,y)=>{
      const i=(y*width+x)*3
      return Array.from(data.subarray(i,i+3))
    }
  }
  // Three rows with 16px gutters and a 28px title strip.
  const rgb=await read(files.board,568,1048)
  assert.ok(rgb(60,90)[0]>240)
  assert.ok(rgb(300,90)[1]>240)
  assert.ok(rgb(460,90)[2]>240)
  assert.ok(rgb(150,450)[1]>240)
  assert.ok(rgb(420,450)[2]>240)
  assert.ok(rgb(195,810)[1]>240)
  assert.ok(rgb(160,810).every(c=>Math.abs(c-113)<5))
  const gray=await read(files.glance,327,621)
  for(const pixel of [gray(50,100),gray(200,100),gray(280,100),gray(135,500)])
    assert.ok(Math.max(...pixel)-Math.min(...pixel)<3)
  assert.ok(Math.abs(gray(50,100)[0]-54)<5)
  assert.ok(Math.abs(gray(200,100)[0]-182)<5)
  assert.ok(Math.abs(gray(280,100)[0]-18)<5)
  assert.ok(Math.abs(gray(135,500)[0]-182)<5)
  const label=await sharp(files.glance).extract({left:12,top:12,width:16,height:23}).greyscale().raw().toBuffer()
  assert.ok(Math.max(...label)>160)
})

test('the board accepts raster screenshots only',async t=>{
  const dir=await temp(t)
  const image=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>')
  await assert.rejects(board(null,[[{image,width:10,height:10,label:'A'}]],dir),/PNG or WebP/)
})

test('equal palette counts retain first-seen order when nearby buckets merge',async()=>{
  const width=32,height=16,boxes=[]
  const stripe=[[192,0,0],[0,0,255],[224,0,0],[0,255,0]]
  const data=Buffer.alloc(width*height*3)
  for(let i=0;i<width*height;i++)data.set(stripe[Math.floor((i%width)/8)],3*i)
  const image=await sharp(data,{raw:{width,height,channels:3}}).png().toBuffer()
  const {palette}=await structure({width,height,boxes},image)
  assert.deepEqual(palette,[
    {hex:'#d00000',percent:50,center:[35.9,46.9]},
    {hex:'#0000ff',percent:25,center:[35.9,46.9]},
    {hex:'#00ff00',percent:25,center:[85.9,46.9]}
  ])
})

test('a quiet region can begin before a shorter bar, and ties keep the first region',()=>{
  const w=5,h=4
  const scan=rows=>quietRect({w,h,quiet:rows.join('').split('').map(Number)})
  assert.deepEqual(scan(['00100','01110','01110','00000']),[20,25,60,50])
  assert.deepEqual(scan(['11011','11011','11011','11011']),[0,0,40,100])
  assert.equal(scan(['00000','00000','00000','00000']),null)
})
