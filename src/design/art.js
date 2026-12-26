import sharp from 'sharp'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {save,across} from './frames.js'

// Local tours only. Read already decoded images without requesting any URL,
// including <image> inside inline masked or filtered SVG illustrations.
// The viewport crop is taken from the screenshot, never from this canvas.
export async function subjects(draw,crops,pageHeight=0) {
  const items=[]
  const y=pageHeight?scrollY:0,end=pageHeight||innerHeight
  if(Math.abs(visualViewport.scale-1)>.001)return []
  const nodes=document.querySelectorAll('img,svg image')
  for(let i=0;i<Math.min(1600,nodes.length);i++) {
    const img=nodes[i],svg=img.ownerSVGElement
    const w=svg?img.width.baseVal.value:img.naturalWidth
    const h=svg?img.height.baseVal.value:img.naturalHeight
    if(!(w>0&&h>0)||(!svg&&!img.complete)||img.closest('defs,mask,clipPath')||
      !img.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const rect=(svg||img).getBoundingClientRect()
    const l=Math.max(0,Math.floor(rect.left)),t=Math.max(0,Math.floor(rect.top+y))
    const r=Math.min(innerWidth,Math.ceil(rect.right)),b=Math.min(end,Math.ceil(rect.bottom+y))
    if(r-l<56||b-t<56)continue
    items.push({img,clip:svg||img,kind:svg?'svg':'img',w,h})
  }
  if(!items.length)return []
  const rects=new Map()
  await new Promise(done=>{
    const io=new IntersectionObserver(entries=>{
      for(const e of entries)rects.set(e.target,e)
      finish()
    },{rootMargin:Math.ceil(y)+'px 0px '+Math.ceil(Math.max(0,end-y-innerHeight))+'px 0px'})
    function finish(){clearTimeout(timer);io.disconnect();done()}
    const timer=setTimeout(finish,800)
    for(const {clip} of items)io.observe(clip)
  })
  // For a simple positive zoom and a rectangular crop, project the
  // observer's clipped bounds back onto the fitted, pre-transform image.
  // Leave rotated, mirrored, padded and masked boxes to visual inspection.
  function project(img,b,a) {
    const rect=[b.left,b.top,b.width,b.height].map(Math.round).join()
    const matching=crops.filter(c=>c.rect.join()===rect)
    if(matching.length!==1||!matching[0].objectRect)return
    const c=matching[0], style=getComputedStyle(img)
    if(['Top','Bottom','Left','Right'].some(edge=>parseFloat(style['padding'+edge])||parseFloat(style['border'+edge+'Width'])))return
    for(let p=img;p;p=p.parentElement){
      const s=getComputedStyle(p)
      if(s.clipPath!=='none'||s.maskImage!=='none'||s.rotate!=='none'||s.perspective!=='none'||s.scale.includes('-'))return
      if(s.transform!=='none'){
        const m=new DOMMatrixReadOnly(s.transform)
        if(!m.is2D||m.b||m.c||m.a<=0||m.d<=0)return
      }
    }
    const [x,y,w,h]=c.objectRect,width=parseFloat(style.width),height=parseFloat(style.height)
    if(!(width>0&&height>0&&w>0&&h>0))return
    const pos=(p,start,span,n,offset,size)=>Math.round(1000*Math.min(1,Math.max(0,((p-start)/span*n-offset)/size)))
    const l=pos(a.left,b.left,b.width,width,x,w),r=pos(a.right,b.left,b.width,width,x,w)
    const t=pos(a.top,b.top,b.height,height,y,h),d=pos(a.bottom,b.top,b.height,height,y,h)
    const estimate=[l/10,t/10,(r-l)/10,(d-t)/10]
    if(r>l&&d>t&&c.visible&&estimate.some((v,i)=>Math.abs(v-c.visible[i])>.4))c.inView=estimate
  }
  const visible=[]
  for(const {clip,...item} of items) {
    const e=rects.get(clip)
    if(!e)continue
    const a=e.intersectionRect
    // The expanded root changes only the outer viewport. Nested clips
    // still apply. Never project viewport-fixed artwork onto the full page.
    const l=Math.max(0,Math.floor(a.left)),w=Math.min(innerWidth,Math.ceil(a.right))-l
    let page=!!pageHeight&&(a.top<0||a.bottom>innerHeight)
    if(page)for(let el=clip;el;el=el.parentElement){
      const pos=getComputedStyle(el).position
      if(pos==='fixed'||pos==='sticky'){page=false;break}
    }
    const t=Math.max(0,Math.floor(a.top+(page?y:0)))
    const h=Math.min(page?end:innerHeight,Math.ceil(a.bottom+(page?y:0)))-t
    if(w<56||h<56)continue
    if(item.kind==='img'&&a.bottom>0&&a.top<innerHeight)
      project(item.img,e.boundingClientRect,{left:a.left,right:a.right,top:Math.max(a.top,0),bottom:Math.min(innerHeight,a.bottom)})
    visible.push({...item,box:[l,t,w,h],area:w*h,page})
  }
  return visible.sort((a,b)=>Number(a.page)-Number(b.page)||b.area-a.area).slice(0,pageHeight?12:6).map(({img,area,...item})=>{
    if(draw)try{
      const canvas=document.createElement('canvas')
      const k=Math.min(1,320/item.w,220/item.h)
      canvas.width=Math.max(1,Math.round(item.w*k))
      canvas.height=Math.max(1,Math.round(item.h*k))
      const ctx=canvas.getContext('2d')
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(img,0,0,canvas.width,canvas.height)
      // Exporting a tainted canvas will fail. Omit just this image.
      item.preview=canvas.toDataURL('image/webp',.94).split(',')[1]
    }catch{}
    return item
  })
}

const digest=b=>createHash('sha256').update(b).digest('hex')
const cell=344, row=262, limit=18

// Group by identical source previews rather than selectors or file names.
// A responsive replacement with different pixels earns a separate row.
export async function artwork(rows,dir) {
  const groups=new Map()
  let skipped=0
  for(let i=0;i<rows[0].length;i++)for(const entries of rows) {
    const {art,view,tile:{image,width,height,label}}=entries[i]
    if(!art?.length)continue
    const usable=art.filter(a=>a.preview&&a.preview.length<500000)
    skipped+=art.length-usable.length
    if(!usable.length)continue
    let rgb,raw,previous
    for(const {box:[left,top,w,h],preview,kind,page} of usable) {
      if(page&&(!view.full||top+h>view.fullHeight)){skipped++;continue}
      if(!rgb||previous!==page){
        rgb=await sharp(page?view.full:image,{limitInputPixels:16000000}).removeAlpha().toColourspace('srgb').raw().toBuffer()
        raw={width,height:page?view.fullHeight:height,channels:3}
        previous=page
      }
      const key=digest(preview)
      if(!groups.has(key)){
        if(groups.size>=limit){skipped++;continue}
        groups.set(key,{buf:Buffer.from(preview,'base64'),seen:new Set(),cells:[]})
      }
      const group=groups.get(key)
      const {data:buf,info}=await sharp(rgb,{raw}).extract({left,top,width:w,height:h})
        .resize({width:320,height:220,fit:'inside',withoutEnlargement:true}).raw().toBuffer({resolveWithObject:true})
      const hash=info.width+':'+digest(buf)
      if(group.seen.has(hash))continue
      group.seen.add(hash)
      group.cells.push({buf,raw:{width:info.width,height:info.height,channels:3},
        label:'Step '+parseInt(label,10)+'   /   '+width+' px   ·   '+kind+(page?' · page':'')})
    }
  }
  if(!groups.size)return {skipped}
  const lines=[]
  for(const {buf,cells} of groups.values()){
    for(let i=0;i<cells.length;i+=4){
      if(lines.length===limit){skipped+=cells.length-i;break}
      lines.push([{buf,label:'Source'},...cells.slice(i,i+4)])
    }
  }
  const width=cell*Math.max(...lines.map(g=>g.length)),height=row*lines.length
  const text=[],layers=[]
  for(const [j,line] of lines.entries())for(const [i,{buf,raw,label}] of line.entries()){
    const left=i*cell,top=j*row
    // All headings consist of fixed words, the step index and viewport width.
    text.push(`<text x="${left+12}" y="${top+22}">${label}</text>`)
    layers.push({buf,raw,left,top})
  }
  const tiles=await across(layers,async({buf,raw,left,top})=>{
    const {width:w,height:h}=raw||await sharp(buf,{limitInputPixels:320*220}).metadata()
    if(w>320||h>220)throw Error('Invalid artwork preview.')
    return {input:buf,...(raw&&{raw}),left:left+Math.floor((cell-w)/2),top:top+30+Math.floor((220-h)/2)}
  })
  const bg=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#202123"/><rect width="${cell}" height="100%" fill="#303236"/>
    <g font-family="monospace" font-size="14" fill="#f1f1f1">${text.join('')}</g></svg>`)
  const file=join(dir,'art.webp')
  await save(file,await sharp(bg).composite(tiles).webp({quality:94,effort:1}).toBuffer())
  return {file,skipped}
}
