import {join,resolve} from 'node:path'
import {lstat,mkdir} from 'node:fs/promises'
import sharp from 'sharp'
import {sheet} from '../core/image.js'
import {save,persist,newRun} from './frames.js'
import {readFaces,loadFaces} from './typeset.js'
import {rgb} from './print.js'
import {light} from './model/plates.js'
import {normalized,liveType} from './model/live-type.js'
import {envelope,between} from './model/envelope.js'
import {outlines,simplify} from './model/relief.js'

// Shape the whole phrase in Chromium. This keeps the font's kerning and
// ligatures. Only the ink goes into the drawing, never the font itself.
function paint({text,weight,track}){
  const c=document.createElement('canvas'),ctx=c.getContext('2d')
  function set(size){
    ctx.font=weight+' '+size+'px Specimen0'
    ctx.letterSpacing=track*size+'px'
    return ctx.measureText(text)
  }
  const width=m=>m.actualBoundingBoxLeft+m.actualBoundingBoxRight
  const height=m=>m.actualBoundingBoxAscent+m.actualBoundingBoxDescent
  const trial=set(200)
  const size=Math.floor(Math.min(520,200*1760/width(trial),200*560/height(trial)))
  if(!(size>=72))throw Error('Use a shorter title for detailed outlines.')
  const m=set(size)
  if(!(width(m)>0&&height(m)>0)||width(m)>1920||height(m)>640)throw Error('Choose visible lettering.')
  c.width=Math.ceil(width(m))+12
  c.height=Math.ceil(height(m))+12
  set(size)
  ctx.fillText(text,6+m.actualBoundingBoxLeft,6+m.actualBoundingBoxAscent)
  return c.toDataURL().split(',')[1]
}

const treatments={
  flat:(x,y)=>y,
  arch:(x,y)=>y*(1-.38*Math.sin(Math.PI*x))+.55*(1-Math.sin(Math.PI*x)),
  wave:(x,y)=>y+.36*Math.sin(Math.PI*2*x),
  waist:(x,y)=>(y-.5)*(1-.46*Math.sin(Math.PI*x))+.5
}

function draw(loops,width,height,bend,ink){
  // Short names need less curvature to keep counters and accents readable.
  const strength=Math.min(1,width/(5*height))
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
  const segments=[]
  for(const points of loops){
    let path='',prevX=0,prevY=0
    for(const [x,y] of points){
      const u=Math.round(x*4),v=Math.round(4*(y+strength*(height*bend(x/width,y/height)-y)))
      left=Math.min(left,u);right=Math.max(right,u);top=Math.min(top,v);bottom=Math.max(bottom,v)
      if(!path)path='M'+u+' '+v+'l'
      else path+=(u>=prevX?' ':'')+(u-prevX)+(v>=prevY?' ':'')+(v-prevY)
      prevX=u;prevY=v
    }
    segments.push(path+'z')
  }
  const viewBox=[left-2,top-2,right-left+4,bottom-top+4]
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}" fill="${ink}"><path fill-rule="evenodd" d="${segments.join('')}"/></svg>`)
}

// Sample a little way along long strokes. A straight bar across a word
// follows the warp too, even when the outline has vertices only at its ends.
async function drawings(png,ink,shapes,live){
  const {data,info:{width,height}}=await sharp(png).extractChannel(3).raw().toBuffer({resolveWithObject:true})
  const field=Float32Array.from(data,v=>v-127.5)
  for(let i=0;i<field.length;i++){
    if(field[i]>0&&(i<width||i>=field.length-width||i%width===0||i%width===width-1))
      throw Error('Lettering reached the edge. Try less tracking or a shorter title.')
  }
  const loops=[]
  for(const line of outlines(field,width)){
    const points=simplify(line,.34)
    if(points.length<3)continue
    const path=[]
    for(const [i,[x,y]] of points.entries()){
      const [u,v]=points[(i+1)%points.length]
      const n=live?Math.max(1,Math.ceil(Math.max(128*Math.abs(x-u)/width,24*Math.abs(y-v)/height))):
        Math.max(1,Math.ceil(Math.abs(x-u)*(shapes?256:64)/width))
      for(let k=0;k<n;k++)path.push([x+(u-x)*k/n,y+(v-y)*k/n])
    }
    loops.push(path)
  }
  if(!loops.length)throw Error('No visible letter contours.')
  if(live)live.push(normalized(loops))
  if(shapes)return shapes.map((pair,i)=>['shape-'+(i+1),between(pair,loops,ink)])
  return Object.entries(treatments).map(([name,bend])=>[name,draw(loops,width,height,bend,ink)])
}

export async function lettering(lib,f,connect){
  const copy=f.type.map(t=>t.trim()),weight=f.weights??'800',tracks=f.tracks??'0'
  if(f.shape?.length>4)throw Error('Use up to four --shape pairs.')
  if(copy.length>4||copy.some(t=>!t||t.length>42||/[\x00-\x1f]/.test(t))||f.font?.length!==1)
    throw Error('Use one local --font and up to four single-line titles of at most 42 characters.')
  if(!/^\d{1,4}$/.test(weight)||+weight<1||+weight>1000||!/^-?(?:\d+|\d*\.\d+)$/.test(tracks)||+tracks<-.12||+tracks>.25)
    throw Error('Use one --weights value from 1 to 1000 and one --tracks value from -.12 to .25.')
  if(f.out!==undefined&&(!f.out.trim()||await lstat(resolve(f.out)).catch(()=>null)))throw Error('Use a new directory for --out.')
  const color=rgb(f.ink??'#141C2A'),ink='#'+Buffer.from(color).toString('hex')
  const choice=/^(.+\.(?:otf|ttf|woff2))#(\d+)$/i.exec(f.font[0])
  if(choice&&f.weights!==undefined)throw Error('A display cut includes its weight. Omit --weights or use the original font file.')
  const faces=await readFaces(choice?[choice[1]]:f.font)
  const page=await (await connect()).browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
  const warnings=[],tiles=[],files=[],live=f.live?[]:null
  try{
    const shapes=f.shape&&await page.evaluate(envelope,f.shape)
    const [face]=await loadFaces(page,faces,{copy,weights:[choice?400:+weight]},warnings)
    if(face.missing.some(row=>row.length))throw Error('Choose a font that covers all the lettering.')
    let value=face.weights[0]
    if(choice){
      const {cuts}=await import('./display.js')
      const cut=cuts(face,choice[1],+tracks)[Number(choice[2])-1]
      if(!cut)throw Error('No such display cut. Check the path and # number on the folder sheet.')
      value=cut.weight
      if(cut.settings)await page.evaluate(settings=>{
        const [font]=document.fonts
        font.variationSettings=settings
      },cut.settings)
    }
    for(const [i,text] of copy.entries()){
      const data=await page.evaluate(paint,{text,weight:value,track:+tracks})
      const set=await drawings(Buffer.from(data,'base64'),ink,shapes,live)
      for(const [key,svg] of set){
        const name=(i+1)+'-'+key
        if(!live||f.svg)files.push([name+'.svg',svg])
        tiles.push({buf:await sharp(svg).resize(670,200,{fit:'inside'}).extend({top:14,bottom:14,left:14,right:14,background:'#0000'}).png().toBuffer(),label:name})
      }
    }
  }finally{await page.close().catch(()=>{})}
  const {dir,id}=await newRun(lib,'a')
  const board=join(dir,'lettering.webp'),path=join(dir,'lettering.json')
  const dest=f.out??dir
  await save(board,await sheet(tiles,{cols:2,width:1460,bg:light(color)>155?'#18191b':'#f5f0e5',webp:{quality:95,effort:1}}))
  if(f.out!==undefined)await mkdir(dest,{mode:0o700}).catch(()=>{throw Error('Use a new directory under an existing parent for --out.')})
  const outputs=[]
  const write=f.out||f.fields?.trim()!=='board'
  const module=live&&write?join(dest,'lettering.js'):null
  if(module)await save(module,liveType(live))
  if(write)for(const [name,svg] of files){
    const file=join(dest,name)
    await save(file,svg)
    outputs.push(file)
  }
  const limit='Approximate outlines for short display text. Inspect counters, spacing and fine strokes. Keep real text accessible and check the font licence.'
  const result={format:'magpie/lettering@1',id,board,outputs,warnings,path,limit,...(live&&{module,aspect:live.map(o=>o.aspect)})}
  await persist(path,result)
  const summary=[board]
  if(module)summary.push(module,'Use lettering((u,v)=>[x,y]) with evenodd fill in an SVG path or a Path2D.')
  if(files.length&&write)summary.push('SVG files  '+dest)
  return {...result,summary:[...summary,...warnings,limit,path].join('\n')}
}
