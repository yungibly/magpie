import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

const sketch=`<!doctype html><meta name=viewport content="width=device-width">
  <style>body{margin:0}header{height:60px}
    h1{margin:0;font:50px sans-serif}p{margin:0;height:80px;background:#fb1325}
    [data-setting=spare] p,[data-setting=spare] .also{display:none}
    main button{display:block;background:green;width:180px;height:46px}
    canvas{background:#123aff;display:block}
  </style>
  <header><a href="/">Juniper</a> <a class=also href="/news">Our newsletter</a></header>
  <main><h1>The <em>harvest</em></h1><p>IrrelevantPrivateCopy</p><button>Choose fruit</button>
  <canvas></canvas></main>`

async function setup(t){
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'focus.html')
  await writeFile(file,sketch)
  return {file,run:(...args)=>invoke(['review',file,'--widths','390',...args],store)}
}

test('first settings can be edited without new loads, leaking text or replacing originals',async t=>{
  const {run,file}=await setup(t)
  const flags=['--vary','setting=busy,spare','--states','choice=early,late','--mobile']
  const r=await run(...flags,'--edit')
  assert.equal(r.visits,4)
  assert.deepEqual(r.counts,[{label:'1A early',width:390,words:8,actions:3,kept:5,remaining:2}])
  assert.ok(r.summary.includes(r.focus))
  // The copy sits above the action in the original. The right trial has
  // room for the drawing at the same height.
  const {data,info:{width}}=await sharp(r.focus).removeAlpha().raw().toBuffer({resolveWithObject:true})
  const scale=(width-30)/(2*390)
  const rgb=n=>{
    const i=3*((36+Math.round(181*scale))*width+10+n*(width-10)/2+Math.round(80*scale))
    return [...data.subarray(i,i+3)]
  }
  const [red,,b]=rgb(0),[r2,,blue]=rgb(1)
  assert.ok(red>220&&b<80&&r2<65&&blue>215,JSON.stringify([rgb(0),rgb(1)]))
  const v=r.variants[0].states[0].views[0]
  const point=await sharp(v.image).extract({left:80,top:161,width:1,height:1}).removeAlpha().raw().toBuffer()
  assert.deepEqual([...point],[251,19,37])
  assert.equal(await readFile(file,'utf8'),sketch)
  assert.doesNotMatch(await readFile(r.path,'utf8'),/IrrelevantPrivateCopy|exposure|Buffer/)
  const normal=await run('--vary','setting=busy,spare')
  assert.equal(normal.focus,undefined)
})

test('a local edit keeps the original even with a subsequent explicit cut',async t=>{
  const {run}=await setup(t)
  const r=await run('--sheet','--edit','--cut','canvas')
  assert.equal(r.visits,1)
  assert.equal(r.counts[0].remaining,2)
  assert.equal(r.counts[0].kept,5)
  assert.equal((await sharp(r.focus).metadata()).format,'webp')
  const simple=await run('--sheet','--try','one=p{display:none}')
  assert.equal(simple.focus,undefined)
})


test('a change of colour and material can leave the headline and artwork in the same positions',async t=>{
  const {file,run}=await setup(t)
  await writeFile(file,`<!doctype html><meta name=viewport content="width=device-width"><style>
    body{margin:0}
    h1{font:52px/1 sans-serif;position:absolute;top:12%;left:6%;width:90%;margin:0}
    canvas{position:absolute;width:310px;height:340px;top:36%;left:8%;background:green}
    [data-form=dark] body{background:navy;color:white}
    [data-form=dark] canvas{border-radius:50%;background:yellow}
    [data-form=over] h1{top:44%}
  </style><canvas></canvas><h1>Flora</h1>`)
  const r=await run('--vary','form=plain,dark,over','--edit','--mobile')
  const notes=r.warnings.filter(w=>w.includes('same split'))
  assert.equal(notes.length,1)
  assert.match(notes[0],/1 and 2 .*above the image at 390px/)
  assert.equal(r.variants[2].states[0].views[0].layout,undefined)
  assert.equal(r.focus,undefined)
})
