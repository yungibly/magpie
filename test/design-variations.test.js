import test from 'node:test'
import assert from 'node:assert/strict'
import {access,mkdir,readFile,stat,symlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workspace} from '../src/design/library.js'
import {workbench} from './fixtures/explore/workbench.js'

const pixel=async(image,left=0)=>[...await sharp(image).extract({left,top:0,width:1,height:1}).removeAlpha().raw().toBuffer()]

test('review sweeps a real drawing across states and widths with fresh storage and CSS hooks',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'study #1.html')
  const source=[
    '<!doctype html><meta name=viewport content="width=device-width">',
    '<script>const q=new URLSearchParams(location.search)</script>',
    '<link rel="stylesheet" href="drawing.css">',
    '<canvas width=10 height=10></canvas><script>',
    'if(localStorage.seen)throw Error("Not a fresh context")',
    'localStorage.seen=1',
    'const c=document.querySelector("canvas").getContext("2d")',
    'c.fillStyle=q.get("choice")==="left"?"red":"blue"',
    'c.fillRect(0,0,5+Number(q.get("offset")),10)',
    '</script>'
  ].join('\n')
  await writeFile(file,source)
  await writeFile(join(store.home,'drawing.css'),[
    'body{margin:0}canvas{display:block}html[data-layout=wide]{background:#ff0}',
    'html[data-layout=tall]{background:#0ff}',
    '@media(pointer:coarse){html[data-choice=left] canvas{background:lime}}'
  ].join('\n'))
  const r=await invoke(['review',file,'--vary','layout=wide,tall','--vary','offset=-2,2',
    '--states','choice=left,right','--widths','800,360','--mobile'],store)
  assert.equal(r.visits,16)
  assert.deepEqual(r.warnings,[])
  assert.deepEqual(r.variants.map(v=>v.values),[
    {layout:'wide',offset:'-2'},{layout:'wide',offset:'2'},
    {layout:'tall',offset:'-2'},{layout:'tall',offset:'2'}])
  assert.equal(r.variants[1].states[1].query,'?layout=wide&offset=2&choice=right')
  for(const {states:[a,b]} of r.variants){
    assert.deepEqual(a.views.map(v=>[v.width,v.height,v.phone]),[[800,900,false],[360,844,true]])
    assert.deepEqual(await pixel(a.views[1].image),[255,0,0])
    assert.deepEqual(await pixel(b.views[0].image),[0,0,255])
    assert.deepEqual(await pixel(a.views[1].image,9),[0,255,0])
  }
  const [wide,large,tall]=r.variants.map(v=>v.states[0].views[0].image)
  assert.deepEqual(await pixel(wide,5),[255,255,0])
  assert.deepEqual(await pixel(large,5),[255,0,0])
  assert.deepEqual(await pixel(tall,5),[0,255,255])
  const png=await sharp(wide).metadata()
  assert.deepEqual([png.format,png.width,png.height],['png',800,900])
  assert.equal((await sharp(r.board).metadata()).format,'webp')
  assert.equal((await stat(r.path)).mode&0o077,0)
  assert.deepEqual(JSON.parse(await readFile(r.path)).variants,r.variants)
  assert.equal(await readFile(file,'utf8'),source)
})

test('review keeps variations inside the local sketch folder and blocks network requests',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  let visits=0
  const server=createServer((req,res)=>{visits++;res.end()}).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const folder=join(store.home,'sketch'),file=join(folder,'a.html')
  await mkdir(folder)
  await writeFile(join(store.home,'private.css'),'body{background:red}')
  await symlink(join(store.home,'private.css'),join(folder,'outside.css'))
  await writeFile(file,'<link rel=stylesheet href="outside.css"><img src="http://127.0.0.1:'+server.address().port+'/private.png">')
  const r=await invoke(['review',file,'--vary','scale=.5,+1.25','--widths','360'],store)
  assert.equal(visits,0)
  assert.equal(r.visits,2)
  assert.equal(r.variants[1].states[0].query,'?scale=%2B1.25')
  assert.match(r.summary,/Blocked external request/)
  assert.match(r.summary,/Missing stylesheet/)
  assert.match(r.summary,/Same image as 1/)
  assert.doesNotMatch(r.summary,/private\.png/)
  assert.deepEqual(await pixel(r.variants[0].states[0].views[0].image,100),[255,255,255])
})

test('review rejects ambiguous, oversized or non-file sweeps before opening Chromium',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'a.html')
  await writeFile(file,'<h1>Example</h1>')
  const run=(...args)=>invoke(['review',file,...args],store)
  const vary=['--vary','mode=day,night']
  for(const bad of ['one','one=x','one=x,x','one=,b','one=red,x;','One=x,y','constructor=x,y','size=a,b,c,d,e,f,g'])
    await assert.rejects(run('--vary',bad),/--vary/)
  await assert.rejects(run('--states','choice=x,y'),/--vary/)
  await assert.rejects(run(...vary,'--states','mode=a,b'),/distinct name/)
  await assert.rejects(run(...vary,'--vary','tone=1,2','--vary','size=1,2'),/two --vary/)
  await assert.rejects(run(...vary,'--vary','size=1,2,3,4','--states','item=a,b'),/24 frames/)
  await assert.rejects(run(...vary,'--try','x=h1{color:red}'),/--try/)
  await assert.rejects(run(...vary,'--wait','10001'),/10000/)
  await assert.rejects(invoke(['review',':5173',...vary],store),/local HTML/)
  await assert.rejects(access(join(store.home,'browser.json')),{code:'ENOENT'})
})

test('a lineup uses local studies without extra visits and compares the same state across the primary decision',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const lib=await workspace(store)
  const frame=async color=>({width:390,height:844,boxes:[],
    image:await sharp({create:{width:390,height:844,channels:3,background:color}}).webp().toBuffer()})
  await lib.put('day',[{...await frame('red'),sections:[{...await frame('blue'),stop:40}]}])
  const file=join(store.home,'lineup.html')
  await writeFile(file,`<!doctype html><style>
    body{margin:0}main{width:120px;height:120px;background:black}
    [data-art=reverse] body {background:black;color:white}
    [data-art=reverse] main{background:white}
    [data-art=next] main{position:absolute;right:0;bottom:0}
    [data-size=small] main{width:30px}
  </style><main></main>`)
  const ref=['review',file,'--vary','art=first,reverse,next','--ref','day']
  await assert.rejects(invoke([...ref,'--ref','day'],store),/distinct/)
  await assert.rejects(invoke([...ref,'--widths','980'],store),/390/)
  await assert.rejects(invoke([...ref,'--ref','unknown'],store),/No study/)
  await assert.rejects(access(join(store.home,'browser.json')),{code:'ENOENT'})
  const r=await invoke([...ref,'--ref','day@40','--vary','size=big,small'],store)
  assert.equal(r.visits,6)
  assert.deepEqual(r.references,['day','day@40'])
  assert.deepEqual(r.changes.map(c=>[c.width,c.from,c.to]),[[390,1,3],[390,1,5],[390,3,5]])
  assert.ok(r.changes[0].contrast.overlap>92)
  assert.ok(r.changes[1].contrast.overlap<20)
  assert.match(r.summary,/1 and 3 put contrast/)
  assert.ok(!r.summary.includes('1 and 5 put contrast'))
  assert.equal((await sharp(r.lineup).metadata()).format,'webp')
  assert.deepEqual(await pixel(r.variants[0].states[0].views[0].image,60,60),[0,0,0])
})
