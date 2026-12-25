// The trusted target and the image compositor never share a context.
import {mkdir,mkdtemp,writeFile,lstat,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {setup,localURL} from './prove.js'
import {instrumentJob,guard} from './measure.js'
import {validateCases} from './library.js'
import {safeId} from './library.js'
import {parseWidths} from './library.js'

export const save=(path,data)=>writeFile(path,data,{flag:'wx',mode:0o600})
export const persist=(path,data)=>save(path,JSON.stringify(data,null,2)+'\n')
export async function folder(root,kind) {
  const dir=join(root,kind)
  await mkdir(dir,{recursive:true,mode:0o700})
  if(!(await lstat(dir)).isDirectory()) throw Error('Expected a local '+kind+' directory.')
  return dir
}
export async function newRun(lib,kind) {
  const dir=await mkdtemp(join(await folder(lib.root,'reviews'),kind+'-'))
  return {dir,id:dir.split(/[\\/]/).at(-1)}
}
export async function readRecord(path,max=2000000) {
  const info=await lstat(path)
  if(!info.isFile()||info.size>max) throw Error('Invalid local record.')
  return JSON.parse(await readFile(path,'utf8'))
}
export function targets(values=[]) {
  const pairs=values.map(v=>{
    const i=v.indexOf('='),name=v.slice(0,i),selector=v.slice(i+1)
    if(i<1||!/^[a-z][\w-]{0,31}$/i.test(name)||name in Object.prototype||!selector.trim()||selector.length>256)
      throw Error('Use --bind name=selector, e.g. --bind "price=.total".')
    return [name,selector]
  })
  if(pairs.length>8||new Set(pairs.map(([key])=>key)).size!==pairs.length) throw Error('Choose up to eight distinct target names in reading order.')
  return Object.fromEntries(pairs)
}

export function validate(options) {
  const {url,goal='',theme='light',scope='body',cases=[],candidates=[],bindings={},waitMs=0}=options
  const target=localURL(url)
  if(typeof goal!=='string'||goal.length>2000) throw Error('Use a goal up to 2000 characters.')
  if(!['light','dark'].includes(theme)) throw Error('Use a light or dark theme.')
  if(!Number.isInteger(waitMs)||waitMs<0||waitMs>10000) throw Error('Use --wait with 0–10000 milliseconds.')
  if(!scope?.trim()||scope.length>512) throw Error('Use a non-empty scope up to 512 characters.')
  targets(Object.entries(bindings).map(([k,v])=>k+'='+v))
  validateCases(cases)
  const widths=parseWidths(options.widths)
  const extra=(options.guard?.length?parseWidths(options.guard):[]).filter(w=>!widths.includes(w))
  if(widths.length+extra.length>8) throw Error('Use up to eight measured and guard widths combined.')
  const names=new Set(['baseline'])
  for(const {name,css} of candidates) {
    if(!safeId(name)||names.has(name)||!css?.trim()||css.length>100000||/@import\b/i.test(css))
      throw Error('Each trial needs a unique name and 1–100000 characters of self-contained CSS without @import.')
    names.add(name)
  }
  return {target,scope,theme,bindings,cases,widths,extra,candidates,waitMs,goal:goal.trim()}
}

async function prepare(job,scope,css) {
  // Allow newly requested faces and lazy images to load, even though the
  // application clock is paused. Use a wall-clock deadline outside the page.
  const pending=job.page.evaluate(async ({apply,css,scope})=>{
    apply(css,false)
    const el=document.querySelector(scope)
    const move=()=>scrollTo({left:0,top:el===document.body?0:Math.round(el.getBoundingClientRect().top+scrollY),behavior:'instant'})
    move()
    const visible=[...document.images].filter(i=>{
      const r=i.getBoundingClientRect()
      return r.width&&r.height&&r.bottom>0&&r.top<innerHeight&&r.left<innerWidth&&r.right>0
    })
    await Promise.all([document.fonts.ready,...visible.filter(i=>!i.complete).map(i=>i.decode().catch(()=>{}))])
    move()
    return visible.every(i=>i.complete&&i.naturalWidth)
  },{apply:job.run,css,scope})
  let timer
  try{return await Promise.race([pending,new Promise(done=>{timer=setTimeout(()=>done(false),1800)})])}
  finally{clearTimeout(timer)}
}

// Each width owns its page. Keep a stable identity for checking disappeared
// text in a trial, including offscreen and stressed content.
export async function captureWidth(browser,config,width,consume) {
  const {target,scope,theme,bindings,cases,waitMs}=config
  const job=await setup(browser,target,width,scope,theme,waitMs)
  try {
    const take=await instrumentJob(job,{scope,bindings,cases,viewport:true})
    let base
    const read=async(css='',shot=true)=>{
      const settled=await prepare(job,scope,css)
      const data=await take(css)
      if(data.error) throw Error(width+'px · '+data.error)
      base??=data
      const checks=data.probes.map((entry,i)=>{
        const {visible,lines,...rest}=guard(entry,base.probes[i])
        return rest
      })
      const warnings=[]
      if(!job.ready||!settled) warnings.push('Page, fonts or visible images were not ready. Check the original.')
      if(data.probes[0].probe.reading.omitted) warnings.push('Line checks sampled the first 300 text elements.')
      const {sample,pins,offset,pageHeight}=data
      // Unchanged loading indicators are still a reason to withhold a decision.
      if(checks[0].findings.some(({kind,at:[x,y,w,h]})=>kind==='loading'&&x<width&&x+w>0&&y<offset+job.height&&y+h>offset))
        warnings.push('A loading indicator is still visible. Retry with --wait MS before judging this frame.')
      return {width,height:job.height,checks,warnings,pins,sample,offset,pageHeight,
        ...(shot?{image:await job.page.screenshot({type:'png',timeout:8000})}:{})}
    }
    return await consume(read,job.page)
  } finally {await job.page.close().catch(()=>{})}
}
export async function across(items,fn,slots=3) {
  const replies=[]
  for(let i=0;i<items.length;i+=slots) {
    const batch=await Promise.allSettled(items.slice(i,i+slots).map(fn))
    const failed=batch.find(r=>r.status==='rejected')
    if(failed) throw failed.reason
    replies.push(...batch.map(r=>r.value))
  }
  return replies
}
export const imageURI=image=>'data:image/'+(image[0]===137?'png':'webp')+';base64,'+image.toString('base64')

// Subpixel corner rasterization can change a single channel by 1 on
// an otherwise static replay. Retain the count and test actual amplitude.
export async function drift(browser,a,b) {
  if (a.equals(b)) return {pixels:0,max:0}
  const page=await browser.newPage({offline:true,serviceWorkers:'block'})
  try {
    return await page.evaluate(async uris=>{
      const [aa,bb]=await Promise.all(uris.map(async src=>{
        const img=new Image()
        img.src=src
        await img.decode()
        const c=document.createElement('canvas')
        c.width=img.naturalWidth
        c.height=img.naturalHeight
        const ctx=c.getContext('2d')
        ctx.drawImage(img,0,0)
        return ctx.getImageData(0,0,c.width,c.height).data
      }))
      let pixels=0,max=0
      for(let i=0;i<aa.length;i+=4) {
        const d=Math.max(Math.abs(aa[i]-bb[i]),Math.abs(aa[i+1]-bb[i+1]),Math.abs(aa[i+2]-bb[i+2]))
        if(d) pixels++
        max=Math.max(max,d)
      }
      return {pixels,max}
    },[imageURI(a),imageURI(b)])
  }finally{await page.close()}
}

// Keep one scale per row, even when phone and desktop are shown together.
function boardLayout(rows,small) {
  const pad=small?12:16,title=small?23:28,max=small?900:1680
  const groups=rows.map(row=>{
    const factor=Math.min(1,(max-pad*(row.length+1))/row.reduce((n,t)=>n+t.width,0),
      Math.min(small?168:720,Math.floor(16360/rows.length)-pad-title)/Math.max(...row.map(t=>t.height)))
    const items=row.map(t=>({width:Math.max(1,Math.round(t.width*factor)),height:Math.max(1,Math.round(t.height*factor))}))
    return {items,width:items.reduce((n,t)=>n+t.width+pad,pad),height:title+Math.max(...items.map(t=>t.height))+pad}
  })
  const width=Math.max(...groups.map(g=>g.width))
  const labels=[],tiles=[]
  let top=pad
  for(const [row,group] of groups.entries()) {
    labels.push(top)
    let left=Math.floor((width-group.width)/2)+pad
    for(const item of group.items){
      tiles.push({...item,row,left,top:top+title})
      left+=item.width+pad
    }
    top+=group.height
  }
  const channels=small?1:3
  const data=Buffer.alloc(width*top*channels,0x71)
  // Opaque, disjoint rectangles need no alpha compositing. Copy each one
  // into place as soon as it is ready so only a few decoded tiles are live.
  function place(i,input) {
    const tile=tiles[i],stride=tile.width*channels
    for(let y=0;y<tile.height;y++)
      input.copy(data,((tile.top+y)*width+tile.left)*channels,y*stride,(y+1)*stride)
  }
  return {width,height:top,channels,data,tiles,place,labels,title,font:small?14:17}
}

async function renderBoard(sharp,frames,{width,height,channels,data,tiles,labels,title,font},path) {
  // Render all label strips together without allocating a full-page overlay.
  const text=tiles.map(({left,row},i)=>{
    const label=frames[i].label.replace(/[&<>]/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[s]))
    return `<text x="${left}" y="${(row+1)*title-8}">${label}</text>`
  })
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${labels.length*title}">
    <rect width="100%" height="100%" fill="#717171"/>
    <g fill="white" font-family="monospace" font-size="${font}" font-weight="bold" xml:space="preserve">${text.join('')}</g></svg>`
  const strip=await sharp(Buffer.from(svg)).removeAlpha().greyscale(channels===1).raw().toBuffer()
  const length=width*title*channels
  labels.forEach((top,i)=>strip.copy(data,top*width*channels,i*length,(i+1)*length))
  const bytes=await sharp(data,{raw:{width,height,channels}}).webp({quality:94,effort:1}).toBuffer()
  await save(path,bytes)
}

// Decode each PNG or WebP once, locally. The low-pass glance can use the
// already reduced colour tiles instead of loading the full screenshots again.
export async function board(_browser,rows,dir) {
  const {default:sharp}=await import('sharp')
  const big=boardLayout(rows,false),small=boardLayout(rows,true)
  const frames=rows.flat()
  // CSS grayscale(100%) weights sRGB channels directly. A conversion to
  // linear-light gray would brighten saturated areas in the glance.
  const luma=[.2126,.7152,.0722]
  await across([...frames.entries()],async([i,{image,crop}])=>{
    if(!Buffer.isBuffer(image)||!(image.toString('hex',0,8)==='89504e470d0a1a0a'||
      image.toString('latin1',0,4)==='RIFF'&&image.toString('latin1',8,12)==='WEBP'))
      throw Error('Expected a PNG or WebP screenshot buffer.')
    const source=sharp(image,{limitInputPixels:16000000})
    if(crop) {
      const [left,top,width,height]=crop
      source.extract({left,top,width,height})
    }
    const {width,height}=big.tiles[i]
    const pixels=await source.resize(width,height,{fit:'fill',kernel:'mitchell'})
      .flatten({background:'#717171'}).toColourspace('srgb').raw().toBuffer()
    big.place(i,pixels)
    const t=small.tiles[i]
    const preview=await sharp(pixels,{raw:{width,height,channels:3}})
      .resize(t.width,t.height,{fit:'fill'}).recomb([luma,luma,luma]).blur(1.8).extractChannel(0).raw().toBuffer()
    small.place(i,preview)
  })
  const paths={glance:join(dir,'glance.webp'),board:join(dir,'board.webp')}
  await Promise.all([renderBoard(sharp,frames,small,paths.glance),renderBoard(sharp,frames,big,paths.board)])
  return paths
}
