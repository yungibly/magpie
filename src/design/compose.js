import {basename,dirname,extname,join} from 'node:path'
import {lstat,mkdir,readFile} from 'node:fs/promises'
import sharp from 'sharp'
import {studyId,screenshot} from './library.js'
import {across,persist,save} from './frames.js'
import {readFaces,loadFaces} from './typeset.js'
import {composeArt} from './reprint.js'
import {light} from './model/plates.js'
import {contour} from './model/fit.js'
import {arrange} from './model/arrange.js'
import {choices} from './model/choices.js'
import {proof} from './proof.js'
import {read} from './tracing.js'
import {paintField} from './model/attention-field.js'

const hex=rgb=>'#'+Buffer.from(rgb).toString('hex')

// Use a populated colour bin, avoiding individual antialiased pixels.
function palette(raster){
  const buckets=new Map()
  if(raster){
    const {data}=raster
    for(let i=0;i<data.length;i+=4){
      const key=(data[i]>>5)*64+(data[i+1]>>5)*8+(data[i+2]>>5)
      if(!buckets.has(key))buckets.set(key,[0,0,0,0])
      const v=buckets.get(key)
      for(let c=0;c<3;c++)v[c]+=data[i+c]
      v[3]++
    }
  }
  const bins=[...buckets.values()].sort((a,b)=>b[3]-a[3]).slice(0,20)
    .map(([r,g,b,n])=>[r,g,b].map(v=>Math.round(v/n)))
  const ink=bins.find(b=>light(b)<80)||[29,26,28]
  const paper=bins.find(b=>light(b)>214&&Math.max(...b)-Math.min(...b)<70)||[246,241,225]
  const spread=b=>Math.max(...b)-Math.min(...b)
  const accent=bins.filter(b=>spread(b)>64).sort((a,b)=>spread(b)-spread(a))[0]||[246,73,34]
  return {ink:hex(ink),paper:hex(paper),accent:hex(accent),brightAccent:light(accent)>152}
}

// Let the study place three subjects. Measure the centre of contrast
// across the short axis of each third, separately for each orientation.
async function study(lib,refs){
  const rhythm={},rasters=new Map()
  const raster=async frame=>{
    if(!rasters.has(frame.imagePath))rasters.set(frame.imagePath,
      await read({...frame,image:await screenshot(lib,null,frame)}))
    return rasters.get(frame.imagePath)
  }
  if(!refs.length)return {colours:palette(),rhythm}
  const colours=palette(await raster(await lib.get(refs[0])))
  const sample=await lib.get(refs.at(-1))
  for(const width of [sample.width,...(sample.responsive||[]).map(s=>s.width)]){
    const frame=await lib.get(refs.at(-1)+':'+width)
    const tall=frame.height>width,key=tall?'tall':'wide'
    if(rhythm[key])continue
    const {w,h,energy}=paintField(await raster(frame))
    const offsets=[0,0,0],sums=[0,0,0]
    for(let i=0;i<energy.length;i++){
      const x=(i%w+.5)/w,y=(Math.floor(i/w)+.5)/h
      const part=Math.floor((tall?y:x)*3),v=energy[i]**2
      offsets[part]+=v*(tall?x:y)
      sums[part]+=v
    }
    const display=frame.boxes.filter(b=>b.style.chars&&b.y>=0&&b.y<frame.height)
      .sort((a,b)=>b.style.size-a.style.size)[0]
    const centre=display&&[(display.x+display.w/2)/width,(display.y+display.h/2)/frame.height]
    rhythm[key]={width,...(centre&&{display:centre}),top:!!(display&&display.y+display.h/2<frame.height*.4),
      offsets:offsets.map((n,i)=>sums[i]?Math.round(1000*n/sums[i])/1000:.5)}
  }
  return {colours,rhythm}
}

async function measure(item,fit){
  const {cut,photo,ink,screen}=item.outputs
  const [,,w,h]=item.crop
  const alpha=(path,size=64)=>sharp(path).resize(size,size,{fit:'fill'}).ensureAlpha().extractChannel(3).raw().toBuffer()
  const size=fit?128:64
  const [data,mask]=await Promise.all([alpha(ink),cut&&alpha(cut,size)])
  if(!data.some(v=>v))throw Error('An image produced no visible ink. Check its alpha channel.')
  const edge=mask&&mask.some((v,i)=>v>100&&(i<size||i>=size*(size-1)||i%size===0||i%size===size-1))
  const extent=[]
  for(const axis of [0,1]){
    const values=new Uint32Array(64)
    for(let i=0;i<data.length;i++)values[axis?i>>6:i%64]+=data[i]
    const min=values.reduce((a,b)=>a+b,0)*.018
    let lo=0,hi=63,a=0,b=0
    while(lo<12&&(a+=values[lo])<min)lo++
    while(hi>51&&(b+=values[hi])<min)hi--
    const scale=(axis?h:w)/64
    extent[axis]=lo*scale
    extent[axis+2]=(hi+1)*scale
  }
  const shape={}
  if(fit&&cut){
    shape.edgePoints=contour(mask)
    // A wire or a limb cut by the original photographer wants the real
    // frame edge. An intact wing just touching the matte does not.
    const [x,y]=item.crop
    const reaches=[x===0,y===0,x+w===item.source[0],y+h===item.source[1]]
    shape.clip=[[0,128],[0,1],[127,128],[128*127,1]].map(([start,step],k)=>{
      if(!reaches[k])return false
      for(let i=0;i<128;i++)if(mask[start+i*step]>80)return true
      return false
    })
    if(shape.clip.some(Boolean)&&item.ground)shape.back=item.ground
  }
  return {w,h,extent,edge,...shape,clear:!!cut,photo:basename(cut||photo),ink:basename(ink),screen:basename(screen||ink)}
}

async function setType(connect,faces,words,copy,weight,fit){
  const {browser}=await connect()
  const page=await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
  const warnings=[]
  let stats
  try{
    await loadFaces(page,faces,{copy,weights:[Number(weight)]},warnings)
    stats=await page.evaluate(({weight,words,fit})=>{
      const ctx=document.createElement('canvas').getContext('2d')
      ctx.font=weight+' 200px Specimen0'
      return words.map(s=>{
        const m=ctx.measureText(s),left=m.actualBoundingBoxLeft,up=m.actualBoundingBoxAscent
        const w=left+m.actualBoundingBoxRight,h=up+m.actualBoundingBoxDescent
        let edge=''
        if(fit&&w>0&&h>0){
          ctx.canvas.width=ctx.canvas.height=128
          ctx.font=weight+' 200px Specimen0'
          ctx.scale(128/w,128/h)
          ctx.fillText(s,left,up)
          const pixels=ctx.getImageData(0,0,128,128).data
          const mask=new Uint8Array(128*128)
          for(let i=0;i<mask.length;i++)mask[i]=pixels[i*4+3]
          edge=btoa(String.fromCharCode(...mask))
          ctx.resetTransform()
        }
        return [s,{left,up,w,h,advance:m.width,edge}]
      })
    },{weight,words,fit})
  }finally{await page.close().catch(()=>{})}
  if(fit)for(const [,m] of stats)m.edge=contour(Buffer.from(m.edge,'base64'),30)
  if(stats.some(([,m])=>!(m.w>0&&m.h>0&&m.advance>0)))throw Error('Choose visible lettering.')
  return {stats,warnings}
}

export async function compose(lib,args,f,connect){
  const refs=args.filter(studyId),files=args.filter(s=>!studyId(s))
  const interactive=f.type.length>1&&f.type.length===files.length
  if(refs.length>2||!files.length||files.length>(interactive?6:3)||(!interactive&&f.type.length!==1)||f.font?.length!==1)
    throw Error('Use one --font, up to two studies and one --type for 1–3 photos or one --type per photo for 2–6 choices.')
  const labels=interactive?f.type.map(s=>s.trim()):null
  if(interactive&&(new Set(labels).size!==labels.length||labels.some(s=>!s||s.length>40||/[\x00-\x1f|]/.test(s))))
    throw Error('For choices, give each photo a distinct name on one line up to 40 characters.')
  const text=f.type[0].replace(/\\n|\r\n?/g,'\n')
  const lines=text.split(/[\n|]/).map(s=>s.trim().replace(/\s+/g,' '))
  const title=lines.join(text.includes('|')?'':' ')
  if(title.length>60||lines.length>2||lines.some(s=>!s||/[\x00-\x1f]/.test(s)))
    throw Error('Use one or two nonempty lines, up to 60 characters total.')
  const words=labels??[...new Set([...lines,title])]
  const weight=f.weights??'800'
  if(!/^\d{1,4}$/.test(weight)||weight<1||weight>1000)throw Error('Use one --weights value from 1 to 1000.')
  if(f.out!==undefined&&(!f.out.trim()||await lstat(f.out).catch(()=>null)))throw Error('Use a new directory for --out.')
  const {colours,rhythm}=await study(lib,refs),faces=await readFaces(f.font)
  // Type and photo work are independent. Settle both jobs before closing
  // the tab or returning an error, and only then prepare the output folder.
  const [{stats,warnings},report]=await across([
    ()=>setType(connect,faces,words,labels??[title],weight,files.length===1),
    ()=>composeArt(lib,files,{ink:f.ink??colours.ink,ground:f.ground})
  ],start=>start())
  const images=interactive?report.items.map(i=>({photo:basename(i.outputs.cut||i.outputs.photo),cut:!!i.outputs.cut})):await Promise.all(report.items.map(i=>measure(i,files.length===1)))
  const dir=dirname(report.path),face='display'+extname(f.font[0]).toLowerCase()
  if(f.ink){
    if(Math.abs(light(report.ink)-light(Buffer.from(colours.paper.slice(1),'hex')))<95)
      colours.paper=light(report.ink)>140?'#171619':'#f9f8ed'
    colours.ink=hex(report.ink)
  }
  const options={images,title,lines,labels,weight,face,stats:Object.fromEntries(stats),colours,rhythm,bright:light(report.ink)>152}
  const {html,ideas}=interactive?{html:choices(options)}:arrange(options)
  const sketch=join(dir,'rough.html')
  await save(join(dir,face),Buffer.from(faces[0].data,'base64'))
  await save(sketch,html)
  const sheet=await proof(lib,[sketch],{mobile:true,ideas:true,fields:'board'},connect)
  if(f.out!==undefined){
    await mkdir(f.out,{mode:0o700}).catch(()=>{throw Error('Use a new directory under an existing parent for --out.')})
    const assets=report.items.flatMap(i=>Object.values(i.outputs))
    for(const path of [sketch,join(dir,face),...assets])await save(join(f.out,basename(path)),await readFile(path))
  }
  const out=f.out?join(f.out,'rough.html'):sketch
  const result={format:'magpie/composition@1',id:report.id,board:sheet.board,art:report.board,plates:report.path,
    sketch:out,refs,colours,rhythm,...(interactive?{choices:labels}:{ideas}),warnings}
  await persist(join(dir,'composition.json'),result)
  const summary=[result.board,report.board,out,...warnings,
    interactive?'Try the words and the pictures as controls. Each study shows two starting selections.':
      'Compare '+ideas.join(', ')+' with the original. Check edges, letters and phone scale.',
    'Edit the HTML and run magpie review on it with --ideas --mobile.'].join('\n')
  return {...result,summary}
}
