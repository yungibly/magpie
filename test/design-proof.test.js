import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {once} from 'node:events'
import {createServer} from 'node:http'
import sharp from 'sharp'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'
import {displayBlock} from '../src/design/type-source.js'

test('headline fitting groups tightly set words and keeps distant titles out',()=>{
  const line=(l,t,w)=>({l,r:l+w,t,b:t+32,em:40})
  const block=displayBlock([line(0,0,180),line(0,38,60),line(75,38,85),line(0,400,120)],2,2)
  assert.deepEqual(block.rect,[0,0,360,140])
  assert.deepEqual(block.lines,[[0,0,360,64],[0,76,320,64]])
  assert.equal(displayBlock([]),null)
})

const doc=`<!doctype html><meta name=viewport content="width=device-width">
<style>
*{margin:0} body{font:14px sans-serif;background:white} h1{font-size:38px}
.panel{box-shadow:0 2px 6px #333;border:2px solid blue;border-radius:12px;padding:8px}
.ad{background:red;height:120px} main{padding-bottom:1000px}
button{display:block;height:30px}a{display:inline-block;padding:8px}
</style>
<header><a href="/all?private-token">Shop</a></header>
<main>
<div class="ad" style="color:white">Notes</div>
<article class="panel">
<p class="intro">Our offer</p><h1>Distinctive copy</h1>
<p class="date">Doors 9pm</p><h2>Late shifts</h2>
<div aria-live="polite">Out of stock</div><h2>Stock</h2>
<p class="quantity">Sold out</p><p class="quantity">Sold out</p>
<a href="/all?private-token">Everything</a>
<button class="buy">Buy</button></article></main>`

async function site(t) {
  const {store,close}=await workbench()
  let visits=0
  const server=createServer((req,res)=>{
    if(req.url==='/favicon.ico')return res.writeHead(204).end()
    visits++
    res.writeHead(200,{'content-type':'text/html'}).end(doc)
  }).listen(0,'127.0.0.1')
  t.after(async()=>{server.close();await close()})
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  return {url,store,visits:()=>visits,run:(...args)=>invoke(args,store)}
}

test('review isolates CSS and cut alternatives in a single visit and measures their cost',async t=>{
  const {url,run,store,visits}=await site(t)
  const style=join(store.home,'blue.css'),restore=join(store.home,'control.css')
  await writeFile(style,'body{background:blue}.buy{display:none}')
  await writeFile(restore,'body{background:white}')
  const r=await run('review',url,'--widths','390','--edit','--cut','.ad','--try',style,'--try',restore,'--png')
  assert.equal(visits(),1)
  assert.equal(r.visits,1)
  assert.deepEqual(r.rows.map(row=>row.label),['original','edit','cut 1','blue','control'])
  const [base,edit,cut,blue,restored]=r.rows.map(row=>row.views[0])
  assert.deepEqual(edit.removed,['p.intro'])
  assert.deepEqual(edit.frames,['article.panel'])
  assert.deepEqual(base.echoes,['p.quantity'])
  assert.equal(base.destinations[0].count,2)
  assert.equal(edit.lost,0)
  assert.equal(cut.heightChange,-120)
  assert.equal(cut.moved.from-cut.moved.to,120)
  assert.equal(blue.heightChange,-30)
  assert.equal(blue.lost,1)
  assert.deepEqual(blue.missing,['button.buy'])
  assert.equal(restored.heightChange,0)
  const pixels=v=>sharp(v.image).raw().toBuffer()
  assert.ok((await pixels(base)).equals(await pixels(restored)))
  assert.ok(!(await pixels(base)).equals(await pixels(edit)))
  assert.doesNotMatch(await readFile(r.path,'utf8'),/Distinctive copy|private-token|Out of stock|Sold out/)
  assert.equal((await sharp(r.board).metadata()).format,'webp')
  assert.equal((await stat(r.path)).mode&0o077,0)
})

test('a single reference works offline, beside a file, or across a local journey',async t=>{
  const {url,run,store,visits}=await site(t)
  const first=await run('reference',url,'--as','print','--widths','390','--board')
  const again=await run('direction','print','--board')
  assert.equal(again.board,first.board)
  const picked=await run('direction','print','--board','--fields','board,sources.*.views.*.image')
  assert.deepEqual(picked,{board:first.board,'sources.*.views.*.image':[[first.sources[0].views[0].image]]})
  const different=await run('direction','--take','layout=print','--board')
  assert.notEqual(different.board,first.board)
  const before=visits()
  const saved=await run('review','--ref','print','--sheet','--trace')
  assert.equal(saved.visits,0)
  assert.equal(visits(),before)
  assert.deepEqual(saved.rows[0].views.map(v=>v.width),[390])
  const file=join(store.home,'draft.html')
  await writeFile(file,doc)
  const drafts=await run('review',file,file,'--ref','print','--trace')
  assert.equal(drafts.visits,2)
  assert.equal(drafts.trace.length,3)
  assert.deepEqual(drafts.shifts,[{width:390,from:'draft 1',to:'draft 2',contrast:{overlap:100}}])
  assert.equal((await sharp(drafts.map).metadata()).format,'webp')
  assert.equal(await readFile(file,'utf8'),doc)
  const tour=await run('review',url,'--widths','390','--route','/','--route','/cart','--ref','print','--trace')
  assert.deepEqual(tour.references,['print'])
  assert.equal(tour.sources.length,2)
  assert.equal(tour.trace.length,3)
  assert.equal(tour.shifts,undefined)
  const transfer=await run('direction','print','--against',tour.id+':2')
  assert.equal(transfer.target.views[0].route,'/cart')
})

test('mode mistakes and bad inputs fail before the agent runs the wrong experiment',async t=>{
  const {run,visits,url}=await site(t)
  await assert.rejects(run('review',url,'--route','/','--cut',' '),/cut selector/)
  await assert.rejects(run('review',url,'--edit','--bind','buy=button'),/--bind/)
  await assert.rejects(run('review',url,url,'--edit'),/one local target/)
  await assert.rejects(run('review','https://example.org','--sheet'),/local HTML/)
  await assert.rejects(run('review',url,'--cut',''),/cut selector/)
  await assert.rejects(run('review',url,'--ref','../other'),/reference/)
  await assert.rejects(run('review',url,'--sheet','--wait','10001'),/10000/)
  await assert.rejects(run('direction','print','other','--type','copy'),/one study/)
  assert.equal(visits(),0)
  await assert.rejects(run('review',url,'--widths','390','--scope','main','--cut','header'),/outside the scope/)
  await assert.rejects(run('review',url,'--widths','390','--cut','.absent'),/matched no element/)
})

test('one sketch shows independent compositions, preserving styles with one visit per width',async t=>{
  const {store,run}=await site(t)
  const file=join(store.home,'ideas.html')
  const doc=`<!doctype html><meta name="viewport" content="width=device-width">
    <style>html[data-idea="fold"]{background:red}html[data-idea="turn"]{background:blue}
    @media(max-width:600px){html[data-idea="turn"]{background:green}}</style>
    <header><a href="/">Shared</a></header>
    <main data-idea="fold" style="display:flex!important"><button>Start</button></main>
    <main data-idea="turn"><h1>Other</h1></main>
    <footer data-idea="fold"><button>Finish</button></footer>`
  await writeFile(file,doc)
  const args=['review',file,'--ideas','--mobile','--png']
  const r=await run(...args)
  assert.equal(r.visits,2)
  assert.deepEqual(r.rows.map(row=>row.label),['fold','turn'])
  assert.deepEqual(r.rows.flatMap(row=>row.views.map(v=>v.controls)),[3,3,1,1])
  for(const {views} of r.rows)for(const v of views){
    assert.equal(v.lost,0)
    assert.equal(v.heightChange,undefined)
    assert.ok(!v.warnings.length)
  }
  const pixel=v=>sharp(v.image).extract({left:40,top:600,width:1,height:1}).removeAlpha().raw().toBuffer()
  assert.deepEqual([...await pixel(r.rows[0].views[1])],[255,0,0])
  assert.deepEqual([...await pixel(r.rows[1].views[0])],[0,0,255])
  assert.deepEqual([...await pixel(r.rows[1].views[1])],[0,128,0])
  const {board}=await run(...args,'--fields','board')
  assert.deepEqual(await readFile(board),await readFile(r.board))
  assert.equal(await readFile(file,'utf8'),doc)
})

test('sketch groups reject ambiguous content, modes, widths and combinations',async t=>{
  const {store,run}=await site(t)
  const file=join(store.home,'ideas.html')
  const check=async(html,re)=>{
    await writeFile(file,'<!doctype html>'+html)
    await assert.rejects(run('review',file,'--ideas','--widths','390'),re)
  }
  await assert.rejects(run('review',file,file,'--ideas'),/one sketch/)
  await assert.rejects(run('review',file,'--ideas','--cut','main'),/--cut/)
  await check('<main data-idea="alone"></main>',/data-idea/)
  await check('<main data-idea="a"><p data-idea="b"></p></main>',/nest/)
  await check('<main data-idea="a"></main><b data-idea="x\\y"></b>',/data-idea/)
  await writeFile(file,'<!doctype html><p data-idea="one"></p><p data-idea="two"></p><script>if(innerWidth<700) document.querySelector("p").dataset.idea="other"</script>')
  await assert.rejects(run('review',file,'--ideas'),/same ideas/)
})

test('the working page and its edits can sit beside the original ideas in one proof',async t=>{
  const {url,run,visits,store}=await site(t)
  const rough=join(store.home,'rough.html'),patch=join(store.home,'bigger.css')
  await writeFile(rough,'<!doctype html><main data-idea="fold"><button>Open</button></main><main data-idea="turn">Letters</main>')
  await writeFile(patch,'h1{font-size:74px}')
  const args=['review',rough,url,'--ideas','--widths','390','--cut','.ad','--try',patch]
  const r=await run(...args)
  assert.deepEqual(r.rows.map(v=>v.label),['fold','turn','current','cut 1','current + bigger'])
  assert.equal(r.visits,2)
  assert.equal(visits(),1)
  const [fold,turn,page,cut,style]=r.rows.map(v=>v.views[0])
  assert.equal(fold.controls,1)
  assert.equal(turn.controls,0)
  assert.equal(turn.lost,0)
  assert.equal(page.display,38)
  assert.equal(cut.heightChange,-120)
  assert.equal(style.display,74)
  const {board}=await run(...args,'--fields','board')
  assert.deepEqual(await readFile(board),await readFile(r.board))
  await assert.rejects(run(...args,'--cut','.one','--cut','.two','--cut','.three','--cut','.four'),/room/)
})

test('keep starts from the original static source, not a page snapshot, and never overwrites',async t=>{
  const {store,run,url}=await site(t)
  const folder=store.home,file=join(folder,'ideas.html')
  const original=`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width">
   <style>html[data-idea=fold] body{background:red}main{padding:7px}</style>
   <header>Shared</header><main data-idea="fold"><h1>Live type</h1></main>
   <main data-idea="turn">Other drawing</main><footer data-idea="fold">Tail</footer>
   <script>document.body.dataset.runtime='changed during visit'</script></html>`
  await writeFile(file,original)
  const r=await run('review',file,'--keep','fold','--widths','390','--png')
  assert.equal(r.kept,join(folder,'fold.html'))
  assert.equal(r.visits,1)
  const kept=await readFile(r.kept,'utf8')
  assert.match(kept,/<html lang="en" data-idea="fold">/)
  assert.match(kept,/Shared.*Live type/s)
  assert.match(kept,/Tail/)
  assert.doesNotMatch(kept,/Other drawing|data-runtime=/)
  assert.equal(await readFile(file,'utf8'),original)
  const again=await run('review',file,r.kept,'--ideas','--widths','390','--png')
  assert.deepEqual(await readFile(again.rows[0].views[0].image),await readFile(again.rows[2].views[0].image))
  await assert.rejects(run('review',file,'--keep','fold'),/existing file/)
  await assert.rejects(run('review',file,'--keep','../other'),/short name/)
  await assert.rejects(run('review',url,'--keep','fold'),/local HTML/)
  await assert.rejects(run('review',file,'--keep','fold','--panel','3'),/Cannot use --keep/)
  await assert.rejects(run('review',file,'--keep','absent','--widths','390'),/No such data-idea/)
})

test('test a named local rule on touching type, without disclosing the words or applying a fix',async t=>{
  const {run,store,url}=await site(t)
  const file=join(store.home,'tight.html')
  await writeFile(file,'<!doctype html><style>h1{font:900 88px Arial,sans-serif;letter-spacing:-.19em}</style><h1>BOOBERRY</h1>')
  const warning=/Display letters may join/
  const r=await run('review',file,'--widths','1440','--try','room=h1{letter-spacing:-.03em}')
  assert.equal(r.visits,1)
  assert.deepEqual(r.rows.map(row=>row.label),['original','room'])
  assert.match(r.rows[0].views[0].warnings.join(),warning)
  assert.doesNotMatch(r.rows[1].views[0].warnings.join(),warning)
  assert.doesNotMatch(JSON.stringify(r),/BOOBERRY/)
  await assert.rejects(run('review',file,'--try','bad=@import "external.css";h1{color:red}'),/self-contained/)
  const trip=await run('review',url,'--route','/','--widths','1440','--try','large=h1{font-size:56px}')
  assert.equal(trip.edits.rows[1].views[0].display,56)
})

test('even a board-only sketch signals missing local assets without changing the original frame',async t=>{
  const {run,store}=await site(t)
  const file=join(store.home,'sketch.html')
  const html='<!doctype html><main data-idea="one">One</main><main data-idea="two">Two</main>'
  const sheet=()=>run('review',file,'--ideas','--widths','390')
  await writeFile(file,html)
  const normal=await sheet()
  await writeFile(file,html+'<link rel="stylesheet" href="../not-here.css">')
  const missing=await sheet()
  const {board}=await run('review',file,'--ideas','--widths','390','--fields','board')
  assert.match(missing.rows[0].views[0].warnings.join(),/Missing stylesheet/)
  assert.deepEqual(await readFile(normal.rows[0].views[0].image),await readFile(missing.rows[0].views[0].image))
  assert.deepEqual(await readFile(board),await readFile(missing.board))
  assert.notDeepEqual(await readFile(board),await readFile(normal.board))
})
