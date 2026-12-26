import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import sharp from 'sharp'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'

async function review(t,html,...args){
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'leading.html')
  await writeFile(file,'<!doctype html>'+html)
  return invoke(['review',file,'--widths','1440',...args],store)
}

const overlaps=row=>row.views[0].warnings.some(w=>w.startsWith('Display letters may overlap across lines'))

test('stacked spans need shared ink even where the V and A bounds intersect',async t=>{
  const r=await review(t,`<style>
    h1{margin:60px;font:700 100px/.58 Arial,sans-serif;text-transform:uppercase}
    span{display:block}
  </style><h1><span>v</span><span>a</span></h1>`,
  '--try','offset=h1 span+span{margin-left:.35em}',
  '--try','air=h1{line-height:.86}',
  '--try','pulled=h1{line-height:1.1}h1 span+span{margin-top:-.52em}')
  assert.equal(r.visits,1)
  assert.equal((await sharp(r.spacing).metadata()).format,'webp')
  const [pair]=r.rows[0].views[0].spacing
  assert.equal(pair.axis,'lines')
  assert.ok(pair.add>0&&pair.add<.4)
  assert.equal(r.rows[1].views[0].spacing,undefined)
  assert.doesNotMatch(JSON.stringify(r),/iVBOR/)
  assert.deepEqual(r.rows.map(overlaps),[true,false,false,true])
})

test('real wrapping and inline markup stay within one title and disclose no words',async t=>{
  const r=await review(t,`<style>
    h1{margin:0;font:700 72px/.52 Arial,sans-serif}
    main{padding:60px}
  </style>
  <main data-idea="wrap"><h1 style="width:4.5ch;font-family:monospace">HUSH HUSH</h1></main>
  <main data-idea="break"><h1><strong>Upper</strong><br><em>Lower</em></h1></main>
  <main data-idea="inline"><h1><strong>Upper</strong><em>Lower</em></h1></main>
  <main data-idea="separate"><h1>Upper</h1><h1>Lower</h1></main>
  <main data-idea="scaled"><h1 style="line-height:.8;transform:scale(.7)"><span>HUSH</span><br><span>HUSH</span></h1></main>`,
  '--ideas')
  assert.deepEqual(r.rows.filter(overlaps).map(row=>row.label),['wrap','break'])
  assert.doesNotMatch(JSON.stringify(r),/HUSH|Upper|Lower/)
})

test('a tour shows actual joins, preserving private text, controls and the subsequent action',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const server=createServer((req,res)=>res.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html>
    <style>h1{margin:50px;font:900 100px Arial,sans-serif;letter-spacing:-.2em}</style>
    <h1>BOOBERRY</h1><button onclick="document.querySelector('h1').style.letterSpacing='normal'">Set</button>`)).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const r=await invoke(['review',':'+server.address().port,'--widths','900','--flow',JSON.stringify([
    {label:'before',route:'/'},{click:'button',label:'after'}
  ])],store)
  assert.equal((await sharp(r.spacing).metadata()).format,'webp')
  assert.equal(r.sources[0].views[0].spacing[0].axis,'letters')
  assert.equal(r.sources[1].views[0].spacing,undefined)
  assert.doesNotMatch(await readFile(r.path,'utf8'),/BOOBERRY|iVBOR/)
})

test('overflow through a painted container is visible even when the page fits',async t=>{
  const r=await review(t,`<style>
    body{margin:55px}
    article{width:118px;border:1px solid black;font:21px monospace}
    span{display:block;white-space:nowrap}
    .cut{overflow:hidden;text-overflow:ellipsis}
    .scroll{overflow:auto}
    .spin{transform:rotate(8deg)}
    [data-idea="room"] article{width:320px}
  </style>`+['plain','cut','scroll','spin','room'].map(name=>
    `<section data-idea="${name}"><article><span class="${name}">Butterscotch</span></article></section>`).join(''),
    '--ideas')
  const hit=r.rows.filter(row=>row.views[0].spacing?.some(v=>v.axis==='edge'))
  assert.deepEqual(hit.map(row=>row.label),['plain'])
  const [view]=hit[0].views
  assert.equal(view.overflow,0)
  assert.equal(view.spacing[0].side,'right')
  assert.ok(view.spacing[0].px>8)
  assert.match(view.warnings.join(),/right edge/)
  assert.equal((await sharp(r.spacing).metadata()).format,'webp')
  assert.doesNotMatch(JSON.stringify(r),/Butterscotch/)
})

test('the proof checks painted artwork at a control, respecting transparent and clipped margins',async t=>{
  const r=await review(t,`<style>
    body{margin:50px}
    section{position:relative;height:400px}
    button{position:absolute;z-index:1;top:0;left:80px;width:160px;height:52px;background:gold;border-radius:28px}
    canvas{position:absolute;left:0;top:30px;clip-path:circle(44%)}
    .room{top:46px}.over{top:-80px}.turn{transform:rotate(22deg)}
    .clip{clip-path:circle(30%)}
  </style>`+['near','clear','clip','room','over','turn'].map(name=>
    `<section data-idea="${name}"><button>Start</button><canvas class="${name}" width="320" height="320"></canvas></section>`).join('')+
    `<script>for(const c of document.querySelectorAll('canvas')){
      const ctx=c.getContext('2d')
      ctx.arc(160,160,c.className==='clear'?88:141,0,Math.PI*2)
      ctx.fill()
    }</script>`,'--ideas')
  const hit=r.rows.filter(row=>row.views[0].spacing?.some(v=>v.axis==='art'))
  assert.deepEqual(hit.map(row=>row.label),['near'])
  const [view]=hit[0].views
  assert.equal(view.spacing[0].side,'bottom')
  assert.match(view.warnings.join(),/Artwork may touch/)
  assert.equal((await sharp(r.spacing).metadata()).format,'webp')
})
