import test from 'node:test'
import assert from 'node:assert/strict'
import {join,dirname} from 'node:path'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

async function setup(t){
  const {store,close}=await workbench()
  t.after(close)
  const path=join(store.home,'no. 1.png')
  const data=Buffer.alloc(40*24*4,255)
  // A rectangle with a white hole and a dark-to-light ramp.
  for(let y=4;y<20;y++)for(let x=5;x<35;x++){
    if(x>15&&x<21&&y>9&&y<14)continue
    const i=4*(y*40+x)
    data.fill(4*x,i,i+3)
  }
  const photo=sharp(data,{raw:{width:40,height:24,channels:4}})
  await photo.png().toFile(path)
  return {home:store.home,path,photo,run:(...args)=>invoke(['direction','--art',...args],store)}
}

test('offline art compares a source with cut, continuous and screened versions',async t=>{
  const {run,home,path}=await setup(t)
  const out=join(home,'exports')
  const report=await run(path,'--ink','#b20','--out',out)
  const [item]=report.items
  assert.deepEqual(item.ground,[255,255,255])
  assert.deepEqual(item.crop,[4,3,32,18])
  assert.deepEqual(await readdir(dirname(report.board)).then(f=>f.sort()),['art.json','proof.webp'])
  assert.deepEqual(Object.keys(item.outputs),['cut','ink','screen'])
  const {cut,ink,screen}=item.outputs
  assert.equal(dirname(ink),out)
  assert.equal((await sharp(report.board).metadata()).width,1322)
  const pixels=file=>sharp(file).ensureAlpha().raw().toBuffer()
  const rgba=await pixels(cut)
  assert.equal(rgba[3],0)
  assert.equal(rgba[(32*8+13)*4+3],255)
  const wash=await pixels(ink)
  assert.deepEqual([...wash.subarray(132,136)],[187,34,0,255])
  assert.equal(wash[(32*8+13)*4+3],0)
  assert.notDeepEqual(wash,await pixels(screen))
  await assert.rejects(run(path,'--out',out),/new directory/)
  assert.deepEqual(await pixels(ink),wash)
})

test('art honours orientation, keep, existing alpha, narrow fields and solid subjects',async t=>{
  const {run,path,photo,home}=await setup(t)
  const rotated=join(home,'photo.jpg')
  await photo.withMetadata({orientation:6}).jpeg().toFile(rotated)
  const kept=await run(rotated,'--ground','keep')
  assert.deepEqual(kept.items[0].crop,[0,0,24,40])
  assert.ok(!kept.items[0].outputs.cut)
  const alpha=join(home,'stamp.webp')
  await sharp({create:{width:10,height:10,channels:4,background:{r:240,g:210,b:5,alpha:.65}}}).webp().toFile(alpha)
  const {items}=await run(alpha)
  assert.equal(items[0].ground,null)
  assert.equal(items[0].solid,true)
  assert.ok(!items[0].outputs.screen)
  assert.ok(Math.abs((await sharp(items[0].outputs.ink).raw().toBuffer())[3]-166)<=1)
  const {board}=await run(path,'--fields','board')
  assert.deepEqual(await readdir(dirname(board)),['proof.webp'])
  const full=await run(path)
  assert.deepEqual(await readFile(board),await readFile(full.board))
})

test('art rejects incompatible options and only exports complete sets of valid local images',async t=>{
  const {run,path,home}=await setup(t)
  const bad=join(home,'bad.png'),out=join(home,'absent')
  await writeFile(bad,'<svg/>')
  await assert.rejects(run(path,bad,'--out',out),/JPEG/)
  await assert.rejects(readdir(out),{code:'ENOENT'})
  await assert.rejects(run(...Array(9).fill(path)),/eight/)
  await assert.rejects(run(path,'--ink','test'),/hex colour/)
  await assert.rejects(run(path,'--widths','320'),/--widths/)
  await assert.rejects(run(path,'--font','font.ttf'),/--font/)
  await assert.rejects(run('https://example.org/x.jpg'),/local/)
})

test('smooth changes along an edge lift without taking the enclosed colour with them',async t=>{
  const {run,home}=await setup(t)
  const path=join(home,'scan.png')
  const data=Buffer.alloc(160*100*3)
  for(let y=0;y<100;y++)for(let x=0;x<160;x++){
    const v=Math.round(49*(1-Math.abs(x-80)/80)*(1-y/100))
    const i=(y*160+x)*3
    const rim=(y===30||y===70)&&x>=60&&x<=100||(x===60||x===100)&&y>=30&&y<=70
    data[i]=rim?220:v
    data[i+1]=rim?200:Math.round(v/4)
  }
  await sharp(data,{raw:{width:160,height:100,channels:3}}).png().toFile(path)
  const {items:[item]}=await run(path)
  assert.deepEqual(item.crop,[59,29,43,43])
  const crop=await sharp(item.outputs.cut).ensureAlpha().raw().toBuffer()
  assert.equal(crop[4*(21*43+21)+3],255)
})

test('the SVG proof previews the exported curves, holes and hatched paths in one ink',async t=>{
  const {run,home}=await setup(t)
  const path=join(home,'shape.png'),out=join(home,'marks')
  const data=Buffer.alloc(80*60*4)
  for(let y=4;y<56;y++)for(let x=4;x<76;x++){
    const hole=x>=29&&x<51&&y>=18&&y<42
    if(!hole)data[(y*80+x)*4+3]=255
  }
  await sharp(data,{raw:{width:80,height:60,channels:4}}).png().toFile(path)
  const report=await run(path,'--ink','#b20','--svg','--out',out)
  const {mark,hatch}=report.items[0].outputs
  assert.deepEqual((await readdir(out)).sort(),['1-shape-hatch.svg','1-shape-mark.svg'])
  for(const file of [mark,hatch]){
    const xml=await readFile(file,'utf8')
    assert.match(xml,/^<svg [^>]* fill="#bb2200"><path fill-rule="evenodd" d="M[-0-9 QLMlz]+"\/><\/svg>$/)
    assert.ok(xml.split(' d="')[1].includes(file===hatch?'l':'Q'))
    const {data,info:{width,height}}=await sharp(file).ensureAlpha().raw().toBuffer({resolveWithObject:true})
    const at=(x,y)=>4*(Math.floor(height*y)*width+Math.floor(width*x))
    for(const i of [at(.1,.1),at(.2,.4),at(.86,.8)])
      assert.deepEqual([...data.subarray(i,i+4)],[187,34,0,255])
    assert.equal(data[at(.5,.5)+3],0)
    assert.equal(data[3],0)
  }
  const {board}=await run(path,'--svg','--ink','#b20','--fields','board')
  assert.deepEqual(await readFile(board),await readFile(report.board))
  assert.deepEqual(await readdir(dirname(board)),['proof.webp'])
  await assert.rejects(run(path,'--svg','--out',out),/new directory/)
})

test('illustrations reject empty paths without writing partial output',async t=>{
  const {run,home,path}=await setup(t)
  const empty=join(home,'empty.png'),out=join(home,'empty')
  await sharp({create:{width:30,height:27,channels:4,background:'#0000'}}).png().toFile(empty)
  await assert.rejects(run(path,empty,'--svg','--out',out),/No printable/)
  await assert.rejects(readdir(out),{code:'ENOENT'})
  await assert.rejects(run(path,'--svg','--type','text'),/--svg/)
})

test('dark ground vector proofs hold coloured subjects and neutral highlights',async t=>{
  const {run,home}=await setup(t)
  const path=join(home,'night.png')
  const data=Buffer.alloc(128*128*3,12)
  for(let y=20;y<108;y++)for(let x=15;x<113;x++){
    const i=(y*128+x)*3
    if(x<55)data[i]=232
    if(x>72)data.fill(190,i,i+3)
  }
  await sharp(data,{raw:{width:128,height:128,channels:3}}).png().toFile(path)
  const {items:[{reverse,outputs}]}=await run(path,'--svg')
  assert.equal(reverse,true)
  const {data:alpha,info:{width,height}}=await sharp(outputs.mark).ensureAlpha().extractChannel(3).raw().toBuffer({resolveWithObject:true})
  const mid=Math.floor(height/2)*width
  assert.deepEqual([.25,.5,.75].map(f=>alpha[mid+Math.floor(width*f)]),[255,0,255])
})

test('JPEG edge ringing recedes at high contrast while a dim subject keeps the narrow matte',async()=>{
  const {lift}=await import('../src/design/model/plates.js')
  const w=160,h=130
  async function proof(ink){
    const data=Buffer.alloc(w*h*3)
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      if(Math.hypot(x-77,y-65)>47)continue
      data.fill(ink,3*(y*w+x),3*(y*w+x+1))
    }
    const jpg=await sharp(data,{raw:{width:w,height:h,channels:3}}).jpeg({quality:84}).toBuffer()
    const decoded=await sharp(jpg).ensureAlpha().raw().toBuffer()
    const original=lift(decoded,w,h,'auto')
    const revised=lift(decoded,w,h,'auto',true)
    return {original,revised}
  }
  const {original,revised}=await proof(205)
  const energy=({left,top,width,height,data})=>{
    let noise=0,inside=0
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const r=Math.hypot(x+left-77,y+top-65)
      if(r>=49)noise+=data[(y*width+x)*4+3]
      if(r<46)inside+=data[(y*width+x)*4+3]
    }
    return {noise,inside}
  }
  assert.ok(energy(revised).noise<.3*energy(original).noise)
  assert.equal(energy(revised).inside,energy(original).inside)
  const dim=await proof(35)
  assert.deepEqual(dim.original,dim.revised)
})

test('retitling reuses verified artwork with fresh editable files and invalidates changed inputs',async t=>{
  const {composeArt}=await import('../src/design/reprint.js')
  const {unlink}=await import('node:fs/promises')
  const {path,home}=await setup(t)
  const art=(ink='#426')=>composeArt({root:home},[path],{ink})
  const first=await art(),expected=await readFile(first.items[0].outputs.cut)
  const cached=await art()
  const index=join(home,'analysis',(await readdir(join(home,'analysis')))[0])
  const current=async()=>JSON.parse(await readFile(index,'utf8')).id
  assert.equal(await current(),first.id)
  assert.notEqual(first.id,cached.id)
  assert.deepEqual(await readFile(first.board),await readFile(cached.board))
  await writeFile(first.items[0].outputs.cut,'someone edited the cut')
  assert.deepEqual(await readFile(cached.items[0].outputs.cut),expected)
  const repaired=await art()
  assert.equal(await current(),repaired.id)
  assert.deepEqual(await readFile(repaired.items[0].outputs.cut),expected)
  await unlink(repaired.board)
  const restored=await art()
  assert.equal(await current(),restored.id)
  assert.deepEqual(await readFile(restored.board),await readFile(first.board))
  assert.notDeepEqual(await readFile((await art('#753')).board),await readFile(first.board))
  const replacement=await sharp({create:{width:40,height:24,channels:3,background:'#f77'}}).png().toBuffer()
  await writeFile(path,replacement)
  const changed=await art()
  assert.notDeepEqual(await readFile(changed.board),await readFile(first.board))
  assert.equal((await readdir(join(home,'analysis'))).length,3)
})

test('the engraved plate carries pale borders, separate tones and open holes',async()=>{
  const {relief}=await import('../src/design/model/relief.js')
  const width=490,height=196,data=Buffer.alloc(4*width*height)
  for(let y=8;y<188;y++)for(let x=20;x<470;x++){
    if(y>116&&y<150&&x>205&&x<285)continue
    const i=(y*width+x)*4
    data.fill([0,32,62,95,128,164,199,222,255][Math.floor((x-20)/50)],i,i+3)
    data[i+3]=255
  }
  const {hatch}=await relief({width,height,data},[29,42,53],false)
  const alpha=await sharp(hatch).ensureAlpha().extractChannel(3).raw().toBuffer()
  const mean=(x,y,w,h)=>{
    let sum=0
    for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)sum+=alpha[j*width+i]
    return sum/(255*w*h)
  }
  const tones=Array.from({length:9},(_,i)=>mean(30+i*50,25,30,80))
  assert.ok(tones.every((t,i)=>!i||tones[i-1]-t>.045),tones)
  assert.ok(tones[7]>.05&&tones[1]<.97,tones)
  assert.ok(mean(430,8,30,1)>.65)
  assert.equal(mean(212,120,64,26),0)
  assert.equal(mean(0,0,18,height),0)
  assert.ok(hatch.length<50000)
})
