import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {readFile,stat} from 'node:fs/promises'
import {join} from 'node:path'
import sharp from 'sharp'
import {privateBrowser} from '../src/core/browser.js'
import {workspace} from '../src/design/library.js'
import {typeOptions} from '../src/design/type-options.js'
import {typeset} from '../src/design/typeset.js'
import {parseArgs} from '../src/cli.js'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

function context(...args){
  const {flags}=parseArgs(args,typeOptions.flags)
  return {flags,args:flags.type||[]}
}

test('type options reject missing, remote and excessive work before opening the browser',async()=>{
  const fail=()=>assert.fail('Invalid input connected to the browser')
  const bad=(args,pattern)=>assert.rejects(typeset(null,context(...args),fail),pattern)
  const args=['--type','First line','--font','sample.ttf']
  await bad(['--font','sample.ttf'],/phrases/)
  await bad(['--type','Headline'],/--font/)
  await bad(['--type','Hello','--font','https://example.org/a.woff2'],/local/)
  await bad(['--type','One\\nTwo','--lines','1','--font','sample.ttf'],/--lines/)
  await bad([...args,'--tracks','-0.5'],/--tracks/)
  await bad([...args,'--widths','360,360'],/distinct/)
  await bad([...args,'--widths','600','--clamp'],/two/)
  await bad([...args,'--weights','200,400,800','--tracks','0,.01,.02','--type','Second'],/16 combinations/)
})

const file=[
  '/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf',
  '/usr/share/fonts/truetype/liberation2/LiberationSerif-Italic.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Italic.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  '/System/Library/Fonts/Supplemental/Times New Roman Italic.ttf',
  'C:/Windows/Fonts/timesi.ttf'
].find(existsSync)

test('direction fits original type in the ink of a saved study',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const {writeFile}=await import('node:fs/promises')
  const draft=join(store.home,'reference.html')
  await writeFile(draft,'<!doctype html><h1 style="font: bold 58px/1 sans-serif">Open late</h1>')
  const saved=await invoke(['reference',draft,'--as','late','--widths','390','--board','--fields','board'],store)
  assert.ok(existsSync(saved.board))
  const result=await invoke(['direction','late','--type','Evenings','--font',file],store)
  assert.equal(result.source[0].viewport,390)
  assert.equal(result.source[0].lines.length,1)
  const [box]=result.boxes
  assert.ok(box.width>180&&box.width<355)
  assert.equal(result.specimens[0].views[0].width,box.width)
  assert.ok(result.specimens[0].views[0].size>0)
  assert.doesNotMatch(JSON.stringify(result),/Open late/)
})

test('local type proofs preserve hard breaks, private artifacts and CSS ink margins',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const browser=await privateBrowser()
  t.after(()=>browser.close())
  const lib=await workspace(store)
  let connections=0
  const run=(...args)=>typeset(lib,context('--font','Display='+file,...args),async()=>{
    connections++
    return {browser}
  })
  const result=await run('--type','Écouter\\njoyeusement','--type','Here in the garden',
    '--tracks','-.03,0','--widths','812,329','--heights','210,132','--lines','2,3','--clamp')
  assert.equal(connections,1)
  assert.equal(browser.contexts().length,0)
  assert.equal(result.specimens.length,4)
  assert.ok(result.board.startsWith(join(lib.root,'reviews')))
  if(process.platform!=='win32')assert.equal((await stat(result.board)).mode&0o077,0)
  const image=await sharp(result.board).metadata()
  assert.equal(image.format,'png')
  assert.ok(image.width>=812+329&&image.height>=400)
  assert.doesNotMatch(JSON.stringify(result),/base64|DejaVu|LiberationSerif/)
  for(const s of result.specimens){
    assert.equal(s.fluid.checked.length,5)
    assert.equal(s.views[0].css,s.views[1].css)
    assert.deepEqual(s.views[0].lines,s.views[1].lines)
    if(s.phrase===1)assert.deepEqual(s.views[0].lines,['Écouter','joyeusement'])
    for(const [i,v] of s.views.entries()){
      assert.match(v.css,/clamp\(.*cqi/)
      assert.ok(v.size>=8&&v.height<=[210,132][i])
      const [x,y,w,h]=v.ink
      assert.ok(x>0&&y>0&&w>20&&h>20&&x+w<v.width&&y+h<v.height)
    }
  }

  // Replay the returned declaration on a fresh DOM element. Inspect actual
  // screenshot pixels outside the box to catch overhanging accents or tails.
  const page=await browser.newPage({offline:true,viewport:{width:900,height:300}})
  await page.evaluate(async data=>{
    const font=new FontFace('Display',Uint8Array.from(atob(data),s=>s.charCodeAt(0)))
    document.fonts.add(await font.load())
    document.body.style.cssText='margin:24px;container-type:inline-size'
  },await readFile(file,'base64'))
  const specimen=result.specimens[0]
  for(const view of specimen.views){
    const box=await page.evaluate(({width,lines,css})=>{
      const el=document.createElement('div')
      document.body.style.width=width+'px'
      document.body.replaceChildren(el)
      el.style.cssText=css
      el.textContent=lines.join('\n')
      return {width:el.scrollWidth,height:Math.ceil(el.getBoundingClientRect().height)}
    },view)
    assert.deepEqual(box,{width:view.width,height:view.height})
    const pixels=await sharp(await page.screenshot()).greyscale().raw().toBuffer()
    const bounds=[900,300,-1,-1]
    for(let k=0;k<pixels.length;k++)if(pixels[k]<250){
      const x=k%900-24,y=Math.floor(k/900)-24
      bounds[0]=Math.min(bounds[0],x)
      bounds[1]=Math.min(bounds[1],y)
      bounds[2]=Math.max(bounds[2],x)
      bounds[3]=Math.max(bounds[3],y)
    }
    const [x,y,r,b]=bounds
    assert.ok(x>=0&&y>=0&&r<view.width&&b<view.height)
    assert.ok([x,y,r-x+1,b-y+1].every((v,i)=>Math.abs(v-view.ink[i])<=2))
  }
  await page.close()
  const wrapped=await run('--type','A place to grow','--widths','820,310','--lines','1,2','--weights','400,600')
  assert.equal(wrapped.specimens.length,1)
  assert.equal(wrapped.specimens[0].fixed,true)
  assert.deepEqual(wrapped.specimens[0].views.map(v=>v.lines.length),[1,2])
  assert.ok(wrapped.warnings.some(w=>w.includes('fixed cut')))
  const tiny=await run('--type','abcdefghijklmnopqrstuvwxyz','--widths','96','--lines','1','--theme','dark')
  assert.equal(tiny.specimens[0].views[0].css,undefined)
  assert.ok(tiny.warnings.some(w=>w.includes('no fit')))
})

test('colour, rhythm, local type and photos produce an editable sketch for a second pass',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const {writeFile}=await import('node:fs/promises')
  const source=join(store.home,'study.html'),photo=join(store.home,'red & gold.png')
  await writeFile(source,'<!doctype html><style>body{background:#ffda00}</style><h1>Do not export this phrase</h1>')
  const args=['direction','sample','--type','Ink|well & <test>','--art',photo,'--font',file]
  await invoke(['reference',source,'--as','sample'],store)
  await sharp({create:{width:100,height:180,channels:3,background:'#550077'}}).png().toFile(photo)
  const out=join(store.home,'editions')
  const r=await invoke([...args,'--out',out,'--ink','#012'],store)
  assert.equal(r.colours.ink,'#001122')
  assert.deepEqual(Object.keys(r.rhythm).sort(),['tall','wide'])
  assert.equal(r.rhythm.wide.width,1440)
  assert.equal(r.rhythm.tall.width,390)
  assert.equal(r.sketch,join(out,'rough.html'))
  const html=await readFile(r.sketch,'utf8')
  assert.doesNotMatch(html,/Do not export|<test>|[&] gold|undefined|NaN|Infinity/)
  assert.match(html,/Inkwell &amp; &lt;test&gt;/)
  assert.match(html,/#001122/)
  const [red,green,blue]=Buffer.from(r.colours.accent.slice(1),'hex')
  assert.ok(red>230&&green>185&&blue<35)
  assert.ok(html.includes(r.colours.accent))
  const again=await invoke(['review',r.sketch,'--ideas','--mobile'],store)
  assert.deepEqual(again.rows.map(r=>r.label),['cross','arc','sequence'])
  assert.equal(again.visits,2)
  assert.deepEqual(await readFile(r.board),await readFile(again.board))
  await assert.rejects(invoke([...args,'--out',out],store),/new directory/)
  await assert.rejects(invoke([...args,'--type','extra'],store),/one --type/)
  await assert.rejects(invoke([...args,'--weights','400,700'],store),/one --weights/)
})

test('direction pairs photographs and measured names as editable keyboard and touch controls',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const names=['Pear & <fig>','Apple','Apricot']
  const photos=await Promise.all(names.map(async (_,i)=>{
    const path=join(store.home,'picture'+i+'.png')
    await sharp({create:{width:120,height:120,channels:3,background:['#510','#002','#ddd'][i]}}).png().toFile(path)
    return path
  }))
  const args=['direction','--art',...photos,'--font',file]
  await assert.rejects(invoke([...args,'--type','one','--type','two'],store),/per photo/)
  await assert.rejects(invoke([...args,'--type','one','--type','one','--type','two'],store),/distinct/)
  const r=await invoke([...args,...names.flatMap(name=>['--type',name]),'--out',join(store.home,'options')],store)
  assert.deepEqual(r.choices,names)
  const html=await readFile(r.sketch,'utf8')
  assert.doesNotMatch(html,/<fig>|undefined|NaN|Infinity|<script/i)
  const kept=await invoke(['review',r.sketch,'--keep','spread','--mobile'],store)
  assert.equal(kept.visits,2)
  assert.deepEqual(kept.rows.map(r=>r.label),['index / first','spread / first','index / last','spread / last'])
  assert.deepEqual(kept.rows.flatMap(r=>r.views.map(v=>v.controls)),Array(8).fill(3))
  assert.deepEqual(await readFile(kept.board),await readFile(r.board))
  const {openFile}=await import('../src/design/local-file.js')
  const browser=await privateBrowser()
  t.after(()=>browser.close())
  for(const width of [1440,320]){
    const page=await browser.newPage({viewport:{width,height:800},hasTouch:true,reducedMotion:'reduce'})
    await openFile(page,r.sketch)
    for(const layout of ['index','spread']){
      const region=page.locator('.'+layout).first()
      const options=region.locator('label')
      const value=()=>region.locator('input:checked').inputValue()
      assert.equal(await value(),'1')
      assert.deepEqual(await region.locator('span').allTextContents(),names)
      await options.nth(1).tap({timeout:3000})
      assert.equal(await value(),'2')
      await options.nth(1).locator('input').focus()
      await page.keyboard.press('ArrowRight')
      assert.equal(await value(),'3')
      assert.equal(await region.locator('input:checked ~ img').evaluate(el=>el.naturalWidth),120)
    }
    await page.close()
  }
})

test('draw short words in a local face as self-contained one-ink illustrations',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const output=join(store.home,'logos')
  const args=['direction','--font',file,'--type','O','--type','For Kit','--svg','--ink','#b20','--tracks=-.01']
  const r=await invoke([...args,'--out',output],store)
  assert.equal(r.outputs.length,8)
  assert.equal(r.outputs[0],join(output,'1-flat.svg'))
  for(const path of r.outputs){
    const source=await readFile(path,'utf8')
    assert.match(source,/^<svg [^>]* fill="#bb2200"><path fill-rule="evenodd" d="M[-0-9 Mlz]+"\/><\/svg>$/)
    assert.doesNotMatch(source,/For Kit|font|<image|NaN|undefined/)
    const ink=await sharp(path).resize({width:178}).ensureAlpha().extractChannel(3).raw().toBuffer()
    assert.ok(ink.some(v=>v>170))
    assert.ok(ink.some(v=>!v))
  }
  const ring=await sharp(r.outputs[0]).resize(150,150,{fit:'fill'}).ensureAlpha().raw().toBuffer()
  assert.equal(ring[4*(75*150+75)+3],0)
  assert.equal(new Set(await Promise.all(r.outputs.slice(4).map(p=>readFile(p,'utf8')))).size,4)
  await assert.rejects(invoke([...args,'--out',output],store),/new directory/)
  await assert.rejects(invoke([...args,'--type','One\nTwo'],store),/single-line/)
  await assert.rejects(invoke([...args,'--font',file],store),/one local/)
  await assert.rejects(invoke([...args,'--widths','390'],store),/--widths/)
  await assert.rejects(invoke([...args,'--weights','400,600'],store),/one --weights/)
})

test('a photograph can enter the empty corner of a letter without meeting its ink',async()=>{
  const {fit,contour}=await import('../src/design/model/fit.js')
  const full=contour(Buffer.alloc(128**2,255))
  const image={w:800,h:670,edgePoints:full,clip:[false,false,false,false]}
  const shape=Buffer.alloc(128**2)
  for(let i=0;i<shape.length;i++)if(i%128<35||(i>>7)<35)shape[i]=255
  const place=edge=>fit(image,['L'],{L:{edge,w:700,h:620}},1440,900,[.2,.2])
  const square=place(full)
  assert.ok(square.photo.x>square.title[0].x+square.title[0].w)
  const {photo:p,title:[t]}=place(contour(shape))
  assert.ok(p.x<t.x+t.w&&p.y<t.y+t.h)
  assert.ok(p.x>t.x+t.w*35/128&&p.y>t.y+t.h*35/128)
  assert.equal(place([]),undefined)
})

test('one isolated subject gets a live contour study with a separate phone composition',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const art=join(store.home,'study.png')
  await sharp(Buffer.from('<svg width="400" height="300"><ellipse cx="200" cy="125" rx="186" ry="112" fill="#791328"/></svg>')).png().toFile(art)
  const args=['direction','--art',art,'--font',file,'--type','New\\nMoon']
  const r=await invoke(args,store)
  assert.deepEqual(r.ideas,['cross','arc','fit'])
  const html=(await readFile(r.sketch,'utf8')).split('data-idea="fit"')[1]
  assert.equal(html.match(/<text /g).length,4)
  assert.match(html,/New<\/text>/)
  assert.match(html,/Moon<\/text>/)
  assert.doesNotMatch(html,/Infinity|NaN|undefined/)
  const kept=await invoke(['review',r.sketch,'--keep','fit','--mobile'],store)
  assert.equal(kept.visits,2)
})

test('one word follows the space between two drawn edges, in the coordinates of the scene',{skip:!file},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const args=['direction','--font',file,'--type','Floating','--svg']
  const run=(...shapes)=>invoke([...args,...shapes.flatMap(d=>['--shape',d])],store)
  const r=await run('M20 10\nh400 / M20\r\n80h400','M20 40 Q220 -40 420 40 / M20 115 Q220 35 420 115')
  assert.equal(r.outputs.length,2)
  const [a,b]=await Promise.all(r.outputs.map(f=>readFile(f,'utf8')))
  assert.match(a,/viewBox="19\.99 9\.99 400\.02 70\.02"/)
  assert.match(b,/viewBox="19\.99 -0\.01 400\.02 115\.02"/)
  const path=svg=>svg.match(/ d="([^"]+)"/)[1]
  assert.notEqual(path(a),path(b))
  assert.equal(path(a).replace(/[-.0-9]+/g,'x'),path(b).replace(/[-.0-9]+/g,'x'))
  assert.doesNotMatch(b,/NaN|undefined|font|text|<image/)
  await assert.rejects(invoke(['direction','--shape','abc'],store),/--type, --font and --svg/)
  await assert.rejects(run('M20 10h400'),/slash/)
  await assert.rejects(run('M0 0 L400 60 / M0 60 L400 0'),/fold/)
  await assert.rejects(run('M0 0 Q2 3 / M0 5h10'),/open SVG/)
  await assert.rejects(run('M0 0h200 / <svg/>'),/slash/)
  await assert.rejects(run('M0 0h200 / M0 5h0'),/units long/)
  await assert.rejects(run('','','','',''),/four/)
})
