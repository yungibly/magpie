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
