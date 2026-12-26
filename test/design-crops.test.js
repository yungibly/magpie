import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {statSync} from 'node:fs'
import {createServer} from 'node:http'
import sharp from 'sharp'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'
import {sourceRect} from '../src/design/crop-geometry.js'

const frame={width:200,height:200,naturalWidth:600,naturalHeight:300,fit:'cover',position:'75% 50%'}

test('cover positions the excess image along the cropped axis',()=>{
  assert.deepEqual(sourceRect(frame),[37.5,0,50,100])
  assert.deepEqual(sourceRect({...frame,naturalWidth:150,position:'50% 25%'}),[0,12.5,100,50])
})

test('contain keeps the full source and none clips at natural size',()=>{
  assert.deepEqual(sourceRect({...frame,fit:'contain'}),[0,0,100,100])
  assert.deepEqual(sourceRect({...frame,fit:'none',position:'50% 50%'}),[33.3,16.7,33.3,66.7])
})

test('pixel offsets shift the rendered image and exclude uncovered space',()=>{
  assert.deepEqual(sourceRect({...frame,position:'-40px 20px'}),[10,0,50,90])
})

test('empty frames and unavailable or invalid source dimensions have no crop',()=>{
  for(const invalid of [{width:0},{height:-1},{naturalWidth:0},{naturalHeight:NaN}])
    assert.equal(sourceRect({...frame,...invalid}),null)
})

test('tour --crops reports the visible image and writes its crop sheet',async t=>{
  const {store,close}=await workbench()
  const server=createServer((req,res)=>{
    if(req.url==='/wide.svg'){
      res.writeHead(200,{'content-type':'image/svg+xml'})
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300">
        <rect width="600" height="300" fill="gold"/><circle cx="400" cy="150" r="80"/></svg>`)
    }
    res.writeHead(200,{'content-type':'text/html'})
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>img{width:200px;height:200px;object-fit:cover;object-position:75% 50%}</style>
      <img src="/wide.svg"><img hidden src="/wide.svg">`)
  })
  t.after(async()=>{server.close();await close()})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  const result=await invoke(['tour',url,'--widths','390','--crops'],store)
  const [view]=result.sources[0].views
  assert.equal(view.crops.length,1)
  assert.deepEqual(view.crops[0].visible,[37.5,0,50,100])
  assert.match(view.crops[0].selector,/img/)
  assert.ok(statSync(view.cropSheet).isFile())
  assert.ok(statSync(result.art).isFile())
  const study=await invoke(['reference',url,'--as','center','--widths','390','--crops'],store)
  assert.deepEqual(study.sources[0].views[0].crops,view.crops)
  const offline=await invoke(['direction','--take','media=center'],store)
  assert.deepEqual(offline.sources[0].views[0].crops,view.crops)
  assert.equal(offline.sources[0].views[0].cropSheet,undefined)
  assert.equal(offline.art,undefined)
  const {comparisons}=await invoke(['direction','--take','media=center','--against',result.id],store)
  const retained=comparisons.find(c=>c.name.includes('source retained'))
  assert.deepEqual(retained.ref,[50])
  assert.deepEqual(retained.build,[50])
})

async function preview(t,script=''){
  const svg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 400">
    <rect width="400" height="400" fill="red"/>
    <rect x="400" width="200" height="400" fill="blue"/>
    <rect x="600" width="200" height="400" fill="yellow"/></svg>`)
  const png=await sharp(svg).png().toBuffer()
  const {store,close}=await workbench()
  const server=createServer((req,res)=>{
    if(req.url==='/bars.png')return res.writeHead(200,{'content-type':'image/png'}).end(png)
    if(req.url==='/bars.svg')return res.writeHead(200,{'content-type':'image/svg+xml'}).end(svg)
    res.writeHead(200,{'content-type':'text/html'})
    res.end(`<!doctype html><style>img{display:block;width:200px;height:200px;object-fit:cover;object-position:right}</style>
      <img srcset="/bars.png 2x"><img src="/bars.svg"><script>${script}</script>`)
  })
  t.after(async()=>{server.close();await close()})
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port
  const result=await invoke(['tour',url,'--widths','390','--crops'],store)
  return result.sources[0].views[0]
}

test('tour crop previews show the right half of both a 2x PNG and a viewBox-only SVG',async t=>{
  const view=await preview(t)
  assert.deepEqual(view.crops.map(c=>c.visible),[[50,0,50,100],[50,0,50,100]])
  const {data,info}=await sharp(view.cropSheet).removeAlpha().raw().toBuffer({resolveWithObject:true})
  // Sample inside the blue and yellow stripes in the right column, away from WebP edges.
  for(const [i,kind] of ['2x PNG','viewBox SVG'].entries()){
    const y=Math.floor((i+.5)*info.height/2)
    const pixel=x=>{
      const start=(y*info.width+Math.floor(x*info.width))*info.channels
      return Array.from(data.subarray(start,start+3),n=>n>127?255:0)
    }
    assert.deepEqual(pixel(.68),[0,0,255],kind+' blue stripe')
    assert.deepEqual(pixel(.81),[255,255,0],kind+' yellow stripe')
  }
})

test('tour retains the screenshot and geometry when crop sheet export fails',async t=>{
  const view=await preview(t,`HTMLCanvasElement.prototype.toDataURL=()=>{throw new Error('Export unavailable')}`)
  assert.ok(statSync(view.image).isFile())
  assert.equal(view.crops.length,2)
  assert.equal(view.cropSheet,undefined)
  assert.ok(view.warnings.some(message=>/crop sheet/i.test(message)))
})

test('the source sheet uses clipped pixels, supports masked SVG photos and merges exact repeated views',async t=>{
  const {store,close}=await workbench()
  const png=await sharp({create:{width:240,height:240,channels:3,background:'red'}}).png().toBuffer()
  let loads=0
  const server=createServer((req,res)=>{
    if(req.url==='/red.png'){
      loads++
      return res.writeHead(200,{'Content-Type':'image/png'}).end(png)
    }
    res.writeHead(200,{'Content-Type':'text/html'})
    res.end(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>body{margin:0;background:#00f}div{overflow:hidden;width:100px;height:100px}
      img{width:100px;display:block;transform:scale(2);filter:grayscale(1)}svg{display:block}</style>
      <div><img src="/red.png"></div>
      <svg width="100" height="100" viewBox="0 0 240 240">
        <defs><clipPath id="strip"><rect width="120" height="240"/></clipPath></defs>
        <image width="240" height="240" href="/red.png" clip-path="url(#strip)"/>
      </svg><button>Next</button>`)
  }).listen(0,'127.0.0.1')
  t.after(async()=>{server.close();await close()})
  await once(server,'listening')
  const path=store.file('flow.json')
  const {writeFile}=await import('node:fs/promises')
  await writeFile(path,'[{"route":"/"},{"click":"button"}]')
  const result=await invoke(['review',':'+server.address().port,'--widths','390','--flow',path,'--crops'],store)
  const view=result.sources[0].views[0]
  assert.deepEqual(view.crops[0].visible,[0,0,100,100])
  assert.deepEqual(view.crops[0].inView,[25,25,50,50])
  assert.ok(loads<=2)
  assert.doesNotMatch(JSON.stringify(result),/data:image|red\.png/)
  const {data,info}=await sharp(result.art).removeAlpha().raw().toBuffer({resolveWithObject:true})
  // One decoded source followed by two unique placements. The CSS zoom
  // still yields a 100px wide visible box. The right half of the SVG
  // must show the blue backdrop revealed by the clip path.
  assert.equal(info.width,344*3)
  assert.equal(info.height,262)
  const rgb=x=>[...data.subarray((140*info.width+x)*3,(140*info.width+x)*3+3)]
  assert.ok(rgb(172)[0]>210)
  assert.ok(Math.max(...rgb(516))-Math.min(...rgb(516))<12)
  assert.ok(rgb(835)[0]>220)
  assert.ok(rgb(885)[2]>220)
})

test('full crop reviews show the other acts below the phone fold without replaying the page',async t=>{
  const {store,close}=await workbench()
  const png=await sharp({create:{width:144,height:144,channels:3,background:'red'}}).png().toBuffer()
  let visits=0
  const server=createServer((req,res)=>{
    if(req.url==='/image.png')return res.writeHead(200,{'Content-Type':'image/png'}).end(png)
    if(req.url!=='/')return res.writeHead(204).end()
    visits++
    res.writeHead(200,{'Content-Type':'text/html'}).end(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>body{margin:0;background:blue} img{display:block;width:144px}
      article{margin-top:1360px;overflow:hidden;width:102px;height:120px}
      article img{filter:grayscale(1)}</style>
      <img src="/image.png"><article><img src="/image.png"></article>`)
  }).listen(0,'127.0.0.1')
  t.after(async()=>{server.close();await close()})
  await once(server,'listening')
  const args=['review',':'+server.address().port,'--mobile','--widths','390','--route','/','--crops']
  const first=await invoke(args,store)
  assert.equal((await sharp(first.art).metadata()).width,2*344)
  const full=await invoke([...args,'--full'],store)
  assert.equal(visits,2)
  assert.equal(full.sources[0].views[0].offset,0)
  assert.equal(full.sources[0].views[0].crops.length,1)
  assert.equal((await sharp(full.art).metadata()).width,3*344)
  const [r,g,b]=await sharp(full.art).extract({width:1,height:1,left:859,top:140}).raw().toBuffer()
  assert.ok(g>30&&Math.abs(r-g)<5&&Math.abs(g-b)<5)
})
