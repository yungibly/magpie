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
  const {url,goal='',theme='light',scope='body',cases=[],candidates=[],bindings={}}=options
  const target=localURL(url)
  if(typeof goal!=='string'||goal.length>2000) throw Error('Use a goal up to 2000 characters.')
  if(!['light','dark'].includes(theme)) throw Error('Use a light or dark theme.')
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
  return {target,scope,theme,bindings,cases,widths,extra,candidates,goal:goal.trim()}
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
  const {target,scope,theme,bindings,cases}=config
  const job=await setup(browser,target,width,scope,theme)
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
      for(const [name,pin] of Object.entries(pins)){
        const from=base.pins[name].state,to=pin.state
        if(from!=='hidden'&&to==='hidden') checks[0].regressions.push({kind:'target-hidden',el:name})
        // Text can remain in the document after a bound action leaves the
        // viewport. Guard widths have no ballot image to reveal this loss.
        else if((from==='in frame'||from==='partial')&&['above','below','unmeasured'].includes(to)){
          const kind=to==='unmeasured'?'target-unmeasured':'target-out-of-frame'
          checks[0].regressions.push({kind,el:name,from,to})
        }
      }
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

// Produce an unmarked picture and a low-pass grayscale thumbnail. A row
// always has a single scale. Labels are short generated codes, never HTML.
export async function board(browser,rows,dir) {
  const page=await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
  try {
    const data=rows.map(row=>row.map(({width,height,label,image,crop})=>({width,height,label,crop,src:imageURI(image)})))
    const results=await page.evaluate(async rows=>{
      for(const row of rows) await Promise.all(row.map(async item=>{
        const im=new Image()
        im.src=item.src
        await im.decode()
        item.image=im
      }))
      function compose(small){
        const canvas=document.createElement('canvas'),c=canvas.getContext('2d')
        const pad=small?12:16,title=small?23:28
        const plans=rows.map(row=>{
          const max=small?900:1680
          const factor=Math.min(1,(max-pad*(row.length+1))/row.reduce((n,t)=>n+t.width,0),
            (small?168:720)/Math.max(...row.map(t=>t.height)))
          const items=row.map(t=>({...t,w:Math.max(1,Math.round(t.width*factor)),h:Math.max(1,Math.round(t.height*factor))}))
          return {items,width:items.reduce((n,t)=>n+t.w+pad,pad),height:title+Math.max(...items.map(t=>t.h))+pad}
        })
        canvas.width=Math.max(...plans.map(p=>p.width))
        canvas.height=plans.reduce((n,p)=>n+p.height,pad)
        c.fillStyle='#717171'
        c.fillRect(0,0,canvas.width,canvas.height)
        c.font='bold '+(small?14:17)+'px monospace'
        c.fillStyle='white'
        c.imageSmoothingQuality='high'
        let y=pad
        for(const plan of plans){
          let x=Math.floor((canvas.width-plan.width)/2)+pad
          for(const t of plan.items) {
            c.fillText(t.label,x,y+title-8)
            c.save()
            c.beginPath()
            c.rect(x,y+title,t.w,t.h)
            c.clip()
            if(small)c.filter='grayscale(100%) blur(1.8px)'
            if(t.crop)c.drawImage(t.image,...t.crop,x,y+title,t.w,t.h)
            else c.drawImage(t.image,x,y+title,t.w,t.h)
            c.restore()
            x+=t.w+pad
          }
          y+=plan.height
        }
        return canvas.toDataURL('image/webp',.94).split(',')[1]
      }
      return {glance:compose(true),board:compose(false)}
    },data)
    const paths={}
    for(const [key,data] of Object.entries(results)){
      const bytes=Buffer.from(data,'base64')
      if(!bytes.length) throw Error('Could not render the comparison.')
      await save(paths[key]=join(dir,key+'.webp'),bytes)
    }
    return paths
  } finally{await page.close()}
}
