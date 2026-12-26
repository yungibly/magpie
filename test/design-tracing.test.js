import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {tracing} from '../src/design/tracing.js'
import {describeShift} from '../src/design/model/contrast-shift.js'

async function shot(rects=[],boxes=[],{width=320,height=200,format='png',background='#fff'}={}) {
  const image=await sharp({create:{width,height,channels:3,background}})
    .composite(rects.map(([left,top,width,height,background='#000'])=>
      ({input:{create:{width,height,channels:3,background}},left,top})))
    .toFormat(format).toBuffer()
  return {width,height,boxes,label:'draft',image}
}

const heading={x:0,y:10,w:310,h:78,role:'heading',style:{chars:48,size:30,ink:'#000000',leading:1.2}}
const ink=(x,y,n)=>Array.from({length:n},(_,i)=>[x+i*12,y,5,20])

test('draft shifts follow painted contrast and exclude blank, reference and mismatched frames',async()=>{
  const frame=async (rects,label,kind='draft',options)=>({...await shot(rects,[],options),kind,label})
  const empty=await frame([],'empty')
  const small=[20,20,34,24]
  const ref=await frame([small],'study','reference')
  const first=await frame([small],'first')
  const inverted=await frame([[...small,'#fff']],'inverted','style',{background:'#000'})
  const far=await frame([[260,152,34,24]],'far')
  const tall=await frame([small],'tall','draft',{height:300})
  const {shifts}=await tracing([[ref],[first],[inverted],[far],[empty],[tall]])
  assert.deepEqual(shifts.map(x=>x.to),['inverted','far','empty'])
  assert.equal(shifts[0].contrast.overlap,100)
  assert.equal(shifts[1].contrast.overlap,0)
  assert.equal(shifts[1].contrast.less.region,'upper left')
  assert.equal(shifts[1].contrast.more.region,'lower right')
  assert.match(describeShift(shifts[1]),/first → far.*upper left.*lower right/)
  assert.equal(shifts[2].contrast,null)
  assert.match(describeShift(shifts[2]),/too little/)
})

test('projects visible lines, merges spans and collapses duplicates without drawing glyphs',async()=>{
  const frame=await shot([...ink(40,22,10),...ink(40,58,4)],[heading])
  const split={...frame,boxes:[heading,heading,...Array.from({length:10},(_,i)=>
    ({...heading,x:40+i*12,w:12,h:36,style:{...heading.style,chars:1}}))]}
  const {image,rows:[[a,b]]}=await tracing([[frame,split]])
  assert.deepEqual(a,b)
  assert.deepEqual(a.line,[40,22,113,20])
  assert.ok(a.x.includes(40))
  assert.equal(a.left,100)
  assert.equal(a.top,100)
  assert.ok(a.clear[1]>=78)
  const {data,info}=await sharp(image).removeAlpha().raw().toBuffer({resolveWithObject:true})
  // Count continuous red strokes, including across the holes in the input.
  const spans=new Set()
  for(let y=0;y<info.height;y++){
    let length=0
    for(let x=0,p=3*y*info.width;x<info.width;x++,p+=3) {
      if(data[p]>180 && data[p+1]<120 && data[p+2]<120) length++
      else {
        if(length>5)spans.add(length)
        length=0
      }
    }
  }
  assert.ok([...spans].some(n=>Math.abs(n-113)<=2))
  assert.ok([...spans].some(n=>Math.abs(n-41)<=2))
})

test('unpainted headings and uniform frames do not invent emphasis',async()=>{
  const plain=await shot([], [heading])
  const dark=await shot([], [heading],{background:'#000',format:'webp'})
  const {rows:[[a,b]]}=await tracing([[plain,dark]])
  assert.deepEqual(a,b)
  assert.equal(a.line,null)
  assert.equal(a.left,null)
  assert.equal(a.top,null)
  assert.equal(a.peak,null)
  assert.equal(a.quiet,100)
  assert.deepEqual(a.clear,[0,0,320,200])
  assert.deepEqual(a.x,[])
  assert.deepEqual(a.y,[])
})

test('finds a shared centre through cropped boxes and abstains when a texture covers the type',async()=>{
  const box={...heading,x:-80,w:440,role:'paragraph',style:{...heading.style,chars:0}}
  const visible=await shot([...ink(100,22,10),...ink(136,58,4)],[box])
  const covered=await shot(Array.from({length:40},(_,i)=>[i*8,0,4,200]),[box])
  const {rows:[[a,b]]}=await tracing([[visible,covered]])
  assert.deepEqual(a.line,[100,22,113,20])
  assert.ok(a.x.includes(157))
  assert.equal(b.line,null)
  assert.ok(b.quiet<a.quiet)
})

test('measures changed CSS paint, equal-luma colour edges and negative space without DOM hints',async()=>{
  const options={format:'webp',background:'#004c00'}
  const frames=await Promise.all([20,230].map(x=>shot([[x,30,70,120,'#ff0000']],[],options)))
  const {rows:[[left,right]]}=await tracing([frames])
  assert.ok(left.left>=98 && right.left<=2)
  assert.ok(left.peak[0]<100 && right.peak[0]>220)
  assert.ok(left.clear[0]>=90 && right.clear[0]===0)
  assert.ok(right.x.some(x=>Math.abs(x-230)<=2))
  assert.ok(right.y.some(y=>Math.abs(y-150)<=2))
  assert.equal(right.line,null)
})

test('groups by width at a constant scale, returning compact reports in input order',async()=>{
  const full=await shot(ink(40,22,10),[heading],{format:'jpeg'})
  const phone=await shot([],[],{width:390,height:844,format:'webp'})
  const input=Array.from({length:4},(_,i)=>[{...full,label:'<draft & '+i+'>'},phone])
  const a=await tracing(input)
  const b=await tracing([input.map(row=>row[0]),input.map(row=>row[1])])
  assert.deepEqual(a.image,b.image)
  const meta=await sharp(a.image).metadata()
  assert.equal(meta.format,'webp')
  assert.ok(meta.width<=1600)
  assert.deepEqual(a.rows.map(row=>row.length),[2,2,2,2])
  for(const [wide,narrow] of a.rows) {
    assert.ok(wide.line)
    assert.equal(narrow.line,null)
    assert.ok(Buffer.byteLength(JSON.stringify(wide))<=240)
    assert.doesNotMatch(JSON.stringify(wide),/draft/)
  }
})

test('rejects oversized samples, non-raster input and mismatched dimensions',async()=>{
  const f=await shot()
  await assert.rejects(tracing([]),/frames/)
  await assert.rejects(tracing([Array(17).fill(f)]),/frames/)
  await assert.rejects(tracing([[{...f,width:16000,height:16000}]]),/bounded/)
  await assert.rejects(tracing([[{...f,boxes:Array(241).fill(heading)}]]),/bounded/)
  await assert.rejects(tracing([[{...f,image:Buffer.from('<svg width="320" height="200"/>')}]]),/screenshot/)
  await assert.rejects(tracing([[{...f,height:220}]]),/dimensions/)
})
