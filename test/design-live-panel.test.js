import test from 'node:test'
import assert from 'node:assert/strict'
import {join,dirname} from 'node:path'
import {readFile,writeFile,readdir,mkdir} from 'node:fs/promises'
import {createServer} from 'node:http'
import {EventEmitter,once} from 'node:events'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('one flow across local builds produces independent, anonymous full-page packets',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const run=(...args)=>invoke(args,store)
  const file=join(store.home,'steps.json')
  const urls=[],visits=[],clicks=[]
  const builds=['print','drawing','poster']
  for(const name of builds){
    const server=createServer(async(req,res)=>{
      if(req.url==='/bought')clicks.push(name)
      if(req.url!=='/')return res.writeHead(204).end()
      visits.push(name)
      // Editing the on-disk recipe mid-run must not change another visit.
      await writeFile(file,'[]')
      res.writeHead(200,{'content-type':'text/html'})
      res.end(`<!doctype html><meta name="viewport" content="width=device-width">
        <style>body{margin:0;height:1270px}</style>
        <button onclick="this.remove();document.body.style.background='pink';fetch('/bought')">${name}</button>`)
    }).listen(0,'127.0.0.1')
    t.after(()=>server.close())
    await once(server,'listening')
    urls.push(':'+server.address().port)
  }
  const opts=['--goal','Choose an illustration','--panel','3','--mobile','--widths','390','--full']
  const request=(...args)=>run('review',...urls,...opts,...args)
  await writeFile(file,JSON.stringify([{route:'/'},{click:'button'}]))
  await assert.rejects(request('--ref','missing'),/missing|unknown|no study|not found|no such/i)
  await assert.rejects(request('--route','/','--flow',file),/either/)
  await assert.rejects(request('--cut','button'),/--cut/)
  await assert.rejects(request('--route','http://127.0.0.1'+urls[0]+'/'),/origin/)
  await assert.rejects(run('review',urls[0],'https://example.org',...opts),/loopback/)
  await assert.rejects(run('review',urls[0],file,...opts),/running local/)
  await assert.rejects(run('review',...urls,'--panel','3'),/goal/)
  await assert.rejects(request('--wait','10001'),/--wait/)
  await assert.rejects(request('--theme','blue'),/theme/)
  assert.deepEqual(visits,[])
  const r=await request('--flow',file)
  assert.deepEqual(visits,builds)
  assert.deepEqual(clicks,builds)
  assert.equal(r.packets.length,3)
  for(const url of urls)assert.ok(!JSON.stringify(r).includes(url))
  for(const dir of r.packets){
    const task=await readFile(join(dir,'task.txt'),'utf8')
    assert.ok(!urls.some(k=>task.includes(k)))
    for(const letter of 'ABC'){
      const folder=join(dir,letter)
      assert.deepEqual((await readdir(folder)).sort(),['390-1.png','390-2.png'])
      const image=await readFile(join(folder,'390-2.png'))
      assert.equal(image.readUInt32BE(16),390)
      assert.equal(image.readUInt32BE(20),1270)
    }
  }
  assert.deepEqual(JSON.parse(await readFile(join(r.packets[0],'../record.json'))).inputs,urls)
  const pair=await run('review',...urls.slice(0,2),'--panel','1','--goal','Compare','--widths','390')
  assert.equal((await readFile(join(pair.packets[0],'B/390-1.png'))).readUInt32BE(20),844)
  assert.equal(visits.length,5)
  assert.equal(clicks.length,3)
})

test('mobile panels wait for the browser tap tint without changing the control',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const server=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/html'})
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>body{margin:0}button{width:210px;height:125px;cursor:pointer;background:white;
      -webkit-tap-highlight-color:rgba(0,180,255,.8)}[aria-pressed=true]{background:#ff4c30}</style>
      <button aria-pressed="false" onclick="this.ariaPressed='true'">Choose</button>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const url=':'+server.address().port,file=join(store.home,'taps.json')
  await writeFile(file,JSON.stringify([{click:'button'}]))
  const steps=['--flow',file,'--widths','390','--mobile']
  const r=await invoke(['review',url,url+'/alt','--goal','Choose','--panel','1',...steps],store)
  const trip=await invoke(['review',url,...steps],store)
  const files=['A','B'].map(letter=>join(r.packets[0],letter,'390-1.png'))
  for(const file of [...files,trip.sources[0].views[0].image]){
    const pixel=await sharp(file).extract({left:20,top:20,width:1,height:1}).removeAlpha().raw().toBuffer()
    assert.equal(pixel.toString('hex'),'ff4c30')
  }
})

test('two HTML sketches can be reviewed blind with their local assets and no scripted actions',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const files=['one.html','two.html'].map(f=>join(store.home,f))
  for(const path of files)await writeFile(path,`<!doctype html><meta name="viewport" content="width=device-width">
    <link rel="stylesheet" href="paper.css"><h1>Start</h1>`)
  await writeFile(join(store.home,'paper.css'),'body{background:#ac3c16}')
  const args=['review',...files,'--panel','1','--mobile','--widths','390','--full','--goal','Shop']
  await assert.rejects(invoke([...args,'--route','/'],store),/without --flow/)
  const r=await invoke(args,store)
  const file=join(r.packets[0],'B','390-1.png')
  const pixel=await sharp(file).extract({left:260,top:200,width:1,height:1}).removeAlpha().raw().toBuffer()
  assert.equal(pixel.toString('hex'),'ac3c16')
  assert.doesNotMatch(await readFile(join(r.packets[0],'task.txt'),'utf8'),/one\.html|two\.html/)
  const ballot={check:'tie',pick:'tie',A:[1,1,1,1,1],B:[1,1,1,1,1],because:'Same',cost:'Scale',
    develop:{pick:'A',keep:'Line',test:'Space'}}
  await writeFile(join(r.packets[0],'ballot.json'),JSON.stringify(ballot))
  const d=await invoke(['decide',r.id],store)
  assert.equal(d.ties,1)
  assert.equal(d.develop.preferred,null)
  assert.equal(d.results[0].develop.valid,false)
  assert.equal(d.develop.missing,1)
})

test('wide phone sketches retain the visible right edge and disclose full-page scaling',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const files=['short.html','long.html'].map(f=>join(store.home,f))
  for(const [i,path] of files.entries())await writeFile(path,`<!doctype html>
    <meta name="viewport" content="width=device-width">
    <style>body{margin:0;width:410px;height:${i?1700:600}px;background:white}
    div{margin-left:391px;width:19px;height:300px;background:#000}</style><div></div><h1>Exhibition</h1>`)
  const args=['review',...files,'--panel','1','--mobile','--widths','390','--goal','Compare']
  const css=join(store.home,'fit.css')
  await writeFile(css,'body{width:100%;overflow-x:clip}div{display:none}')
  const review=await invoke(['review',...files,'--try',css,'--mobile','--widths','390,768','--trace','--png'],store)
  assert.equal(review.visits,4)
  const [first,before,after]=review.rows.map(r=>r.views[0])
  assert.equal(before.phone,true)
  assert.deepEqual(review.rows.map(r=>r.views[0].visibleWidth),[410,410,390])
  assert.deepEqual(review.rows.map(r=>r.views[0].overflow),[20,20,0])
  assert.ok(review.rows.every(row=>!row.views[1].phone))
  assert.match(before.warnings.join(' '),/410px visible on a 390px device/)
  assert.doesNotMatch(after.warnings.join(' '),/visible|overflow/)
  assert.equal(before.chars,10)
  assert.equal(review.trace[1][0].line,null)
  assert.ok(review.trace[2][0].line)
  const pixels=path=>sharp(path).removeAlpha().raw().toBuffer()
  const original=await pixels(first.image)
  assert.ok(original.equals(await pixels(before.image)))
  assert.ok(!original.equals(await pixels(after.image)))
  for(const mode of [[],['--full']]){
    const result=await invoke([...args,...mode],store)
    assert.match(result.warnings.join(' '),/20px of horizontal/)
    assert.equal(result.warnings.some(s=>s.includes('resampled')),!!mode.length)
    const heights=[]
    for(const letter of ['A','B']){
      const image=sharp(join(result.packets[0],letter,'390-1.png'))
      if(!mode.length)assert.ok(original.equals(await pixels(join(result.packets[0],letter,'390-1.png'))))
      const {width,height}=await image.metadata()
      assert.equal(width,390)
      heights.push(height)
      const sample=await image.extract({left:383,top:110,width:1,height:1}).raw().toBuffer()
      assert.ok(sample[0]<20)
    }
    assert.deepEqual(heights.sort((a,b)=>a-b),mode.length?[844,1617]:[844,844])
  }
})

test('a single sketch can show touch-only controls without a server',async t=>{
  const {store,cli,close}=await workbench()
  t.after(close)
  const file=join(store.home,'post.html')
  await writeFile(file,`<!doctype html><meta name="viewport" content="width=device-width">
    <style>@media (pointer:fine){button{display:none}}</style><button>Pick</button>`)
  const {data}=await cli('review',file,'--mobile','--widths','390,768')
  assert.deepEqual(data.rows[0].views.map(v=>v.controls),[1,0])
  const normal=await cli('review',file,'--no-mobile','--sheet','--widths','390')
  assert.equal(normal.data.rows[0].views[0].controls,0)
})

test('blind sketch panels separate what to keep from what works today',async t=>{
  const {store,cli,close}=await workbench()
  t.after(close)
  const files=await Promise.all(['red','orange','green'].map(async colour=>{
    const file=join(store.home,colour+'.html')
    await writeFile(file,'<!doctype html><style>body{background:'+colour+'}</style>')
    return file
  }))
  for(const n of [2,3]){
    const inputs=files.slice(0,n)
    const r=await invoke(['review',...inputs,'--widths','390','--panel','3','--goal','Send a card'],store)
    const {key}=JSON.parse(await readFile(join(r.packets[0],'../record.json')))
    const letters='ABC'.slice(0,n)
    const votes=key.map(({order},i)=>{
      const pick=letters[order.indexOf(0)],other=letters[order.indexOf(1)]
      const rank=[[pick],[...letters].filter(l=>l!==pick)]
      const ballot=n===3?{craft:rank,restraint:rank,overall:rank,evidence:{A:'a',B:'b',C:'c'},tradeoff:'balance',change:'scale'}:
        {pick,A:[3,3,2,2,4],B:[4,3,4,2,1],because:'spacing',cost:'clarity'}
      return {...ballot,check:'tie',develop:{pick:i===2?'tie':other,keep:'The curve',test:i===0?null:'Move the name'}}
    })
    const task=await readFile(join(r.packets[0],'task.txt'),'utf8')
    assert.match(task,/"develop":/)
    assert.doesNotMatch(task,/later states|across routes|complete sites/)
    const cast=async()=>{
      for(const [i,path] of r.packets.entries())await writeFile(join(path,'ballot.json'),JSON.stringify(votes[i]))
      return cli('decide',r.id)
    }
    const {text,data}=await cast()
    assert.equal(data.preferred,inputs[0])
    assert.equal(data.develop.preferred,inputs[1])
    assert.deepEqual(data.develop.wins,n===3?[0,2,0]:[0,2])
    assert.equal(data.develop.ties,1)
    assert.match(text,/Move the name/)
    assert.match(text,/Leave as drawn/)
    assert.equal(data.results[0].develop.test,null)
    assert.equal(data.results[0].develop.winner,1)
    assert.equal(data.results[2].develop.winner,null)
    votes[1].develop.pick='Z'
    await assert.rejects(cast(),/develop.pick/)
    delete votes[1].develop
    votes[2].check='right'
    const {data:split}=await cast()
    assert.equal(split.preferred,inputs[0])
    assert.equal(split.develop.preferred,null)
    assert.equal(split.develop.missing,1)
    assert.equal(split.excluded,1)
    assert.equal(split.results[2].develop.valid,false)
  }
})

test('one sketch can go straight to a blind panel without another visit or staging files',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'rough.html'),names=['inkstone','counterform','relief']
  const source=names.map((n,i)=>'<main data-idea="'+n+'" style="background:rgb('+i*100+',40,50);height:80vh"></main>').join('')
  await writeFile(file,'<!doctype html><meta name=viewport content="width=device-width">'+source)
  const run=(...args)=>invoke(['review',file,'--ideas','--mobile','--panel','3',...args],store)
  const opts=['--goal','Choose a print']
  await assert.rejects(run(),/--goal/)
  await assert.rejects(run(...opts,'--route','/'),/--route/)
  const r=await run(...opts)
  assert.equal(r.visits,2)
  const record=JSON.parse(await readFile(join(r.packets[0],'../record.json')))
  assert.deepEqual(record.inputs,names)
  assert.equal(record.sketches,true)
  for(const [i,path] of r.packets.entries()){
    const task=await readFile(join(path,'task.txt'),'utf8')
    assert.match(task,/"develop"/)
    assert.doesNotMatch(task,/inkstone|counterform|relief|rough\.html/)
    for(const [j,letter] of [...'ABC'].entries())for(const width of [1440,390]){
      const pixels=await sharp(join(path,letter,width+'-1.png')).extract({left:40,top:40,width:1,height:1}).raw().toBuffer()
      assert.equal(pixels[0],100*record.key[i].order[j])
    }
  }
  await writeFile(file,source+'<main data-idea="fourth"></main>')
  await assert.rejects(run(...opts),/2 to 3/)
})

test('a download action shows the rendered output and keeps its original name private',async t=>{
  const {store,close}=await workbench()
  const run=(...args)=>invoke(args,store)
  const flow=join(store.home,'flow.json')
  const art=fill=>'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="100%" height="100%" fill="'+fill+'"/></svg>'
  const png=await sharp(Buffer.from(art('blue'))).png().toBuffer()
  const server=createServer((req,res)=>{
    const source=req.url==='/other'?art('green'):art('red')
    res.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html><meta name="viewport" content="width=device-width"><a id="pass" download="private-id.svg" href="data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}">Print</a>
      <main style="width:210px;height:105px;background:yellow"></main>
      <a id="picture" onclick="document.querySelector('main').hidden=true" download="private.png" href="data:image/png;base64,${png.toString('base64')}">Save a photo</a>
      <a id="other" download="private.html" href="data:text/html,hello">Wrong format</a>`)
  }).listen(0,'127.0.0.1')
  t.after(async()=>{server.close();await close()})
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  await writeFile(flow,JSON.stringify([{download:'#pass'},{download:'#picture'}]))
  const args=['--flow',flow,'--widths','390','--mobile']
  const r=await run('review',url,...args,'--track','preview=main')
  const pixel=file=>sharp(file).extract({left:100,top:50,width:1,height:1}).removeAlpha().raw().toBuffer()
  const [a,b]=r.sources.map(s=>s.views[0].download)
  assert.equal(a.format,'svg')
  assert.equal(b.format,'png')
  assert.deepEqual(a.preview,{width:210,height:105,shownWidth:210})
  assert.match(b.preview.skipped,/fully visible preview/)
  assert.match(r.sources[1].views[0].warnings.join(' '),/compare the preview/)
  assert.deepEqual([a.width,a.height],[200,100])
  assert.deepEqual([...await pixel(a.image)],[255,0,0])
  assert.deepEqual([...await pixel(b.image)],[0,0,255])
  assert.ok((await sharp(r.downloads).metadata()).height>400)
  assert.doesNotMatch(JSON.stringify(r),/private-id|data:image/)
  const panel=await run('review',url,url+'/other',...args,'--panel','1','--goal','Print')
  const record=JSON.parse(await readFile(join(panel.packets[0],'../record.json')))
  assert.notEqual(...record.hashes['390-1.png'])
  assert.equal(...record.hashes['390-2.png'])
  await writeFile(flow,JSON.stringify([{download:'#other'}]))
  await assert.rejects(run('review',url,...args),/image|self-contained/)
  await writeFile(flow,JSON.stringify([{download:'#pass',capture:false}]))
  await assert.rejects(run('review',url,...args),/Capture the download/)
})

test('sketch a decision and its outcome in one visit, with the same blind letters for both',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'drawings.html')
  const run=(...args)=>invoke(['review',file,'--mobile','--widths','390',...args],store)
  const head='<!doctype html><meta name="viewport" content="width=device-width"><style>html[data-scene=sheet] section{border-top:5px solid yellow}</style>'
  const part=(name,scene,i)=>'<section data-idea="'+name+'" data-scene="'+scene+'" style="height:85vh;background:rgb('+i+',30,90)"></section>'
  const a=part('blue','rack',60)+part('blue','sheet',80)
  const b=part('red','sheet',180)+part('red','rack',160)
  await writeFile(file,head+a+b)
  const kept=await run('--keep','blue')
  assert.equal(kept.visits,1)
  assert.deepEqual(kept.rows.map(v=>[v.idea,v.scene]),[['blue','rack'],['red','rack'],['blue','sheet'],['red','sheet']])
  const page=await readFile(kept.kept,'utf8')
  assert.doesNotMatch(page,/data-idea="red"/)
  assert.equal(page.match(/data-idea="blue"/g).length,3)
  const r=await run('--ideas','--panel','2','--goal','Make a sheet')
  assert.equal(r.visits,1)
  assert.deepEqual(r.scenes,['rack','sheet'])
  const record=JSON.parse(await readFile(join(r.packets[0],'../record.json')))
  assert.deepEqual(record.inputs,['blue','red'])
  for(const [i,path] of r.packets.entries()){
    const content=await readFile(join(path,'task.txt'),'utf8')
    assert.doesNotMatch(content,/rack|blue|drawings\.html/)
    assert.match(content,/across all rows/)
    for(const [j,letter] of [...'AB'].entries())for(const step of [1,2]){
      const pixels=await sharp(join(path,letter,'390-'+step+'.png')).extract({left:20,top:40,width:1,height:1}).raw().toBuffer()
      assert.equal(pixels[0],100*record.key[i].order[j]+40+step*20)
    }
  }
  await writeFile(file,head+a+part('red','rack',160))
  await assert.rejects(run('--ideas'),/same scenes/)
  await writeFile(file,head+a+'<section data-idea="red"></section>')
  await assert.rejects(run('--ideas'),/data-scene/)
  await writeFile(file,head+a+b+part('green','rack',0)+part('green','third',0))
  await assert.rejects(run('--ideas'),/same scenes/)
  await writeFile(file,head+a+b+part('green','rack',0)+part('green','third',0)+part('green','fourth',0)+part('green','fifth',0))
  await assert.rejects(run('--ideas'),/Too many scenes/)
})

test('one local project can request a critique of an actual journey with no invented opponent',async t=>{
  const {store,close}=await workbench()
  const server=createServer((req,res)=>res.writeHead(200,{'content-type':'text/html'}).end('<button>Choose</button>')).listen(0,'127.0.0.1')
  t.after(async()=>{server.close();await close()})
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  const r=await invoke(['review',url,'--route','/','--widths','390','--panel','1','--goal','Choose a time'],store)
  const [dir]=r.packets
  assert.deepEqual(await readdir(join(dir,'A')),['390-1.png'])
  const task=await readFile(join(dir,'task.txt'),'utf8')
  assert.doesNotMatch(task,/127\.0|B\//)
  await writeFile(join(dir,'ballot.json'),JSON.stringify({check:'tie',rating:3,keep:'Large name',reason:'Fits the bill',test:null}))
  const d=await invoke(['decide',r.id],store)
  assert.deepEqual(d.ratings,[3])
  assert.deepEqual(d.inspect,[])
  assert.equal(d.leave,1)
})

test('a storyboard fits three directions, two decisions and an opening on desktop and phone',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'triptych.html')
  const concepts=['stamp','coil','flip'],scenes=['first','second','cover']
  const html=concepts.flatMap((idea,i)=>scenes.map((scene,j)=>
    `<main data-idea="${idea}" data-scene="${scene}" style="height:100vh;background:rgb(${i*90+30},${j*90+30},64)"></main>`))
  await writeFile(file,'<!doctype html><meta name=viewport content="width=device-width"><style>body{margin:0}</style>'+html.join(''))
  const run=(...args)=>invoke(['review',file,'--mobile','--ideas',...args],store)
  const result=await run()
  assert.equal(result.visits,2)
  assert.equal(result.rows.length,9)
  const {width,height}=await sharp(result.board).metadata()
  assert.ok(width>1500&&width<=1600&&height<950)
  const quick=await run('--fields','board')
  assert.deepEqual(await readFile(quick.board),await readFile(result.board))
  for(const [index,r] of result.rows.entries()){
    const i=index%3,j=Math.floor(index/3)
    assert.equal(r.idea,concepts[i])
    assert.equal(r.scene,scenes[j])
    const pos={left:Math.round(width*(i+.3)/3),top:Math.round(height*(j+.5)/3),width:1,height:1}
    const [red,green]=await sharp(result.board).extract(pos).raw().toBuffer()
    assert.ok(Math.abs(red-(i*90+30))<10&&Math.abs(green-(j*90+30))<10)
  }
  const r=await run('--panel','1','--goal','Choose a print')
  assert.deepEqual(r.scenes,scenes)
  assert.equal(r.visits,2)
  for(const name of 'ABC')for(const w of [390,1440])
    assert.equal((await sharp(join(r.packets[0],name,w+'-3.png')).metadata()).width,w)
})

test('compare a cut and a restyle blind after one real action per width',async t=>{
  const {store,close}=await workbench()
  let visits=0,actions=0
  const server=createServer((req,res)=>{
    if(req.url==='/act'){actions++;return res.writeHead(200).end('ok')}
    if(req.url!=='/')return res.writeHead(204).end()
    visits++
    res.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html>
      <meta name="viewport" content="width=device-width">
      <style>body{margin:0}aside{height:140px;background:red}main{height:1050px;background:blue}</style>
      <button onclick="fetch('/act');this.remove();document.querySelector('aside').hidden=false">Choose</button>
      <aside hidden class="private"></aside><main></main>`)
  }).listen(0,'127.0.0.1')
  t.after(async()=>{server.close();await close()})
  await once(server,'listening')
  const url=':'+server.address().port
  const flow=join(store.home,'actions.json')
  const run=(...args)=>invoke(['review',url,'--panel','3','--mobile','--full','--goal','Choose a colour','--flow',flow,...args],store)
  const css='secret=aside{background:lime}'
  await writeFile(flow,JSON.stringify([{download:'button'}]))
  await assert.rejects(run('--try',css),/downloads/)
  await writeFile(flow,JSON.stringify([{route:'/'},{click:'button',capture:false}]))
  await assert.rejects(run('--try',css),/final step/)
  await writeFile(flow,JSON.stringify([{route:'/'},{click:'button'}]))
  await assert.rejects(run('--cut','.private','--try',css,'--try','a=main{display:none}'),/up to two/)
  assert.equal(visits,0)
  const result=await run('--try',css,'--cut','.private')
  assert.equal(result.visits,2)
  assert.equal(visits,2)
  assert.equal(actions,2)
  const record=JSON.parse(await readFile(join(result.packets[0],'../record.json')))
  assert.deepEqual(record.inputs,['original','cut 1','secret'])
  assert.equal(record.sketches,undefined)
  assert.equal(record.edits,true)
  for(const [i,folder] of result.packets.entries()){
    const task=await readFile(join(folder,'task.txt'),'utf8')
    assert.match(task,/same moment/)
    // The entire 1190px page should be visible on the board at 516px across.
    assert.ok((await sharp(join(folder,'1440.webp')).metadata()).height>440)
    assert.doesNotMatch(task,/secret|private|develop|original.*cut/)
    for(const [j,l] of [...'ABC'].entries()){
      const index=record.key[i].order[j]
      const files=await readdir(join(folder,l))
      assert.deepEqual(files.sort(),['1440-1.png','390-1.png'])
      for(const file of files){
        const image=sharp(join(folder,l,file))
        assert.equal((await image.metadata()).height,index===1?1050:1190)
        const pixel=await image.extract({left:20,top:10,width:1,height:1}).removeAlpha().raw().toBuffer()
        assert.deepEqual([...pixel],[[255,0,0],[0,0,255],[0,255,0]][index])
      }
    }
  }
})

test('a two-way trial hides private CSS and identical treatments require a tie',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const file=join(store.home,'drawing.html')
  await writeFile(file,'<!doctype html><p>Art</p>')
  const r=await invoke(['review',file,'--widths','510','--try','covert=.absent{color:red}','--panel','1','--goal','Read the drawing'],store)
  const [folder]=r.packets
  assert.doesNotMatch(await readFile(join(folder,'task.txt'),'utf8'),/covert|drawing\.html|develop|complete sites/)
  await writeFile(join(folder,'ballot.json'),JSON.stringify({pick:'A',A:[4,4,4,4,4],B:[1,1,1,1,1],because:'composition',cost:'contrast',check:'tie'}))
  const d=await invoke(['decide',r.id],store)
  assert.equal(d.excluded,1)
  assert.equal(d.preferred,null)
  assert.deepEqual(d.inputs,['original','covert'])
})

test('compare a kept drawing to real actions in sketch order, including skipped steps',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  let visits=0
  const server=createServer((req,res)=>{
    if(req.url!=='/')return res.writeHead(204).end()
    visits++
    res.setHeader('content-type','text/html')
    res.end('<meta name="viewport" content="width=device-width"><style>body{background:#184}</style><button onclick="document.body.style.background=\'#d21\'">Select</button>')
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const file=join(store.home,'studies.html')
  const run=(...args)=>invoke(['review',...args,'--widths','390','--mobile'],store)
  const scenes=['result','start']
  const markup=['circle','line'].flatMap(name=>scenes.map(scene=>
    `<main data-idea="${name}" data-scene="${scene}">${name} ${scene}</main>`))
  await writeFile(file,'<meta name="viewport" content="width=device-width">'+markup.join(''))
  const kept=await run(file,'--keep','line')
  const check=(sketch,steps,...args)=>run(sketch,':'+server.address().port,'--ideas','--flow',JSON.stringify(steps),...args)
  const steps=[{route:'/',label:'start'},{hover:'button',capture:false},{click:'button',label:'result'}]
  await assert.rejects(check(kept.kept,steps.slice(0,1)),/matching captured/)
  await assert.rejects(check(file,[steps[0],steps[0]]),/once/)
  assert.equal(visits,0)
  const d=await check(kept.kept,steps)
  assert.equal(d.visits,2)
  assert.ok(d.rows.every(r=>r.views[0].phone===true))
  assert.deepEqual(d.rows.map(r=>[r.idea,r.scene,r.views[0].step]),[
    ['line','result',undefined],['current','result',3],['line','start',undefined],['current','start',1]])
  const point=path=>sharp(path).extract({left:200,top:400,width:1,height:1}).raw().toBuffer()
  assert.equal((await point(d.rows[1].views[0].image))[0],221)
  assert.equal((await point(d.rows[3].views[0].image))[0],17)
  const panel=await check(file,steps,'--goal','Choose a shape','--panel','1')
  assert.equal(visits,2)
  assert.equal(panel.visits,2)
  assert.deepEqual(panel.scenes,scenes)
  const [dir]=panel.packets
  const record=JSON.parse(await readFile(join(dir,'../record.json')))
  assert.deepEqual(record.inputs,['circle','line','current'])
  const letter='ABC'[record.key[0].order.indexOf(2)]
  assert.equal((await point(join(dir,letter,'390-1.png')))[0],221)
  assert.doesNotMatch(await readFile(join(dir,'task.txt'),'utf8'),/studies\.html|current|circle|start/)
})

test('reload compares real downloaded pixels including a change confined to a single mark',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const first=Buffer.alloc(40*30*4,255),second=Buffer.from(first)
  second[(17*40+24)*4]=12
  const png=async buf=>(await sharp(buf,{raw:{width:40,height:30,channels:4}}).png().toBuffer()).toString('base64')
  const images=await Promise.all([first,second].map(png))
  const server=createServer((req,res)=>{
    if(req.url!=='/')return res.writeHead(204).end()
    res.setHeader('content-type','text/html')
    res.end(`<a download="a.png">Download</a><script>
      const i=performance.getEntriesByType("navigation")[0].type==="reload"?1:0
      document.querySelector('a').href='data:image/png;base64,'+${JSON.stringify(images)}[i]
    </script>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const run=flow=>invoke(['review',':'+server.address().port,'--widths','390','--flow',flow],store)
  await assert.rejects(run('[{"reload":"yes"}]'),/action/)
  await assert.rejects(run('[{"reload":true,"click":"a"}]'),/action/)
  await assert.rejects(run('[{"reload":true}'),/Malformed/)
  const print={download:'a'},reload={reload:true,capture:false}
  const d=await run(JSON.stringify([print,reload,print,reload,print]))
  const files=d.sources.map(s=>s.views[0].download)
  assert.deepEqual(files[1].pixels,{fromStep:1,width:40,height:30,changed:1,bounds:[24,17,1,1]})
  assert.deepEqual(files[2].pixels,{fromStep:3,width:40,height:30,changed:0})
  assert.deepEqual(d.changes,[
    {width:390,fromStep:1,step:3,changed:1,bounds:[24,17,1,1]},
    {width:390,fromStep:3,step:5,changed:0}
  ])
})

test('a small change at an export edge gets a before and after crop on the sheet',async t=>{
  const {outputs}=await import('../src/design/handoff.js')
  const {store,close}=await workbench()
  t.after(close)
  const make=width=>sharp({create:{width,height:340,channels:3,background:'white'}})
  const first=join(store.home,'first.png'),last=join(store.home,'last.png')
  await make(940).png().toFile(first)
  const mark=await sharp({create:{width:36,height:40,channels:3,background:'black'}}).png().toBuffer()
  await make(940).composite([{input:mark,left:904,top:300}]).png().toFile(last)
  const item=(image,step)=>({tile:{image:first,label:'390'},view:{width:390,download:{image,step,format:'png',width:940,height:340}}})
  const r=await outputs([[item(first,2),item(last,5)]],store.home)
  assert.deepEqual(r.changes,[{width:390,fromStep:2,step:5,changed:1440,bounds:[904,300,36,40]}])
  const {data,info}=await sharp(r.downloads).greyscale().raw().toBuffer({resolveWithObject:true})
  const sample=x=>data[(info.height-32)*info.width+x]
  assert.ok(sample(632)>240&&sample(1286)<10)
  const dir=join(store.home,'single')
  await mkdir(dir)
  const single=await outputs([[item(last,1)]],dir)
  assert.equal(single.changes,undefined)
})

test('film keeps a real transition frame, even if the final view returns to the start',async t=>{
  const {choose,film}=await import('../src/design/gesture.js')
  const {store,close}=await workbench()
  t.after(close)
  const solid=background=>sharp({create:{width:70,height:40,channels:3,background}}).png().toBuffer()
  const [first,a,b,near,last]=await Promise.all(['black','#222','#878787','#f8f8f8','white'].map(solid))
  const samples=[first,a,b,near,last].map((buf,i)=>({time:i*80,buf}))
  assert.equal(await choose({first,samples:[samples[0],...samples.slice(3)]},last),undefined)
  assert.equal((await choose({first,samples},first)).middle,last)
  const gesture=await choose({first,samples},last)
  assert.equal(gesture.middle,b)
  const tile={image:last,label:'2 / 390'},view={motion:{}}
  assert.equal(await film([[{tile,view}]],store.home),undefined)
  const out=await film([[{tile,view,gesture}]],store.home)
  assert.equal(view.motion.sampleMs,160)
  assert.equal((await sharp(out).metadata()).format,'webp')
})

test('board-only journeys keep action order and write just the same sheet',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  let clicks=0
  const server=createServer((req,res)=>{
    if(req.url==='/chosen')clicks++
    if(req.url!=='/')return res.writeHead(204).end()
    res.writeHead(200,{'content-type':'text/html'})
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
      <button onclick="fetch('/chosen');this.remove();document.body.style.background='navy'">Change</button>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const run=(...args)=>invoke(['review',':'+server.address().port,'--mobile','--widths','390',...args],store)
  const flow=['--flow','[{"route":"/"},{"click":"button"}]']
  const fast=await run(...flow,'--fields','board')
  assert.equal(clicks,1)
  assert.deepEqual(await readdir(dirname(fast.board)),['board.webp'])
  const full=await run(...flow,'--fields','board,id')
  assert.equal(clicks,2)
  assert.match(full.id,/^t-/)
  assert.deepEqual(await readFile(fast.board),await readFile(full.board))
  await assert.rejects(run('--route','https://example.org','--fields','board'),/local origin/)
})

test('an explicit scroll shows the answer without another selection or moving the pointer',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const server=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/html'}).end(`<!doctype html>
      <meta name="viewport" content="width=device-width">
      <title>Ready</title>
      <button onclick="document.title+='!'">Choose</button>
      <div style="height:1400px"></div>
      <article style="margin-left:80px;height:160px" onpointerenter="document.title='hovered'">Your picture</article>
      <div style="height:900px"></div>`)
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const args=['review',':'+server.address().port,'--widths','390','--mobile','--track','answer=article']
  const run=steps=>invoke([...args,'--flow',JSON.stringify(steps)],store)
  await assert.rejects(run([{scroll:true}]),/action/)
  await assert.rejects(run([{scroll:'article',click:'button'}]),/action/)
  const {sources}=await run([{click:'button'},{scroll:'article'}])
  const [a,b]=sources.map(s=>s.views[0])
  assert.equal(a.offset,0)
  assert.equal(a.tracks.answer.outside,1)
  assert.equal(b.tracks.answer.full,1)
  assert.ok(b.offset>600)
  assert.equal(b.title,'Ready!')
})

test('a fully visible preview tolerates separate position and height rounding at the edge',async t=>{
  const {outputs}=await import('../src/design/handoff.js')
  const {store,close}=await workbench()
  t.after(close)
  const image=await sharp({create:{width:390,height:844,channels:3,background:'white'}}).png().toBuffer()
  const path=join(store.home,'download.png')
  await writeFile(path,image)
  const tile={image,width:390,height:844,label:'2 / 390'}
  const view={tracks:{preview:{total:1,firstFull:[17,496,356,349]}},download:{image:path,format:'png',width:390,height:844}}
  await outputs([[{tile,view}]],store.home)
  assert.equal(view.download.preview.width,356)
  assert.equal(view.download.preview.height,348)
  assert.equal(view.download.preview.aspectChange,true)
  assert.match(view.warnings.join(' '),/356×348.*390×844.*different proportions/)
  const dest=join(store.home,'covered')
  await mkdir(dest)
  view.tracks.preview.paintUncertain=1
  view.warnings=[]
  await outputs([[{tile,view}]],dest)
  assert.match(view.download.preview.skipped,/cover/)
  const page=join(store.home,'page')
  await mkdir(page)
  view.full=join(store.home,'full.png')
  view.fullHeight=1240
  await sharp({create:{width:390,height:view.fullHeight,channels:3,background:'navy'}}).png().toFile(view.full)
  view.tracks.preview={total:1,documentBox:[10,910,130,281]}
  await outputs([[{tile,view}]],page)
  assert.equal(view.download.preview.pageCrop,true)
  assert.match(view.download.preview.skipped,/fully visible/)
  assert.equal(view.download.preview.aspectChange,undefined)
  assert.match(view.warnings.join(' '),/page crop/)
  view.tracks.preview.documentBox[1]=1100
  const clipped=join(store.home,'partial')
  await mkdir(clipped)
  await outputs([[{tile,view}]],clipped)
  assert.equal(view.download.preview.pageCrop,undefined)
})

test('a late gesture keeps recent compositor frames and bounds the rolling window',async()=>{
  const {watch}=await import('../src/design/gesture.js')
  const cdp=new EventEmitter()
  const send=i=>cdp.emit('Page.screencastFrame',{metadata:{timestamp:Date.now()/1000+i/10},
    sessionId:i,data:Buffer.from([i]).toString('base64')})
  cdp.send=async method=>{if(method==='Page.startScreencast')send(0)}
  cdp.detach=async()=>{}
  const stop=await watch({context:()=>({newCDPSession:async()=>cdp})},600)
  for(let i=1;i<=28;i++)send(i)
  const {first,samples}=await stop()
  assert.equal(cdp.listenerCount('Page.screencastFrame'),0)
  assert.equal(first[0],0)
  assert.equal(samples.length,14)
  assert.equal(samples.at(-1).buf[0],28)
})
