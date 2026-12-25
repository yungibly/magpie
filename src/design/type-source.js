import {read} from './tracing.js'
import {bounds,textLines} from './tracing-geometry.js'
import {across} from './frames.js'
import {screenshot,parseWidths} from './library.js'

// The source supplies an amount of space, never a font or words. Start at
// the largest display line and grow through adjacent lines on the same scale.
// In particular don't turn a line in each corner into one huge text box.
export function displayBlock(lines,sx=1,sy=1) {
  const area=l=>(l.r-l.l)*(l.b-l.t)
  const order=lines.filter(l=>l.em*sy>=20&&(l.r-l.l)>=.45*l.em)
    .sort((a,b)=>b.em*Math.sqrt(area(b))-a.em*Math.sqrt(area(a)))
  if(!order.length)return null
  const [lead,...rest]=order, {em}=lead
  const group=new Set([lead])
  for(const p of group){
    for(const q of rest){
      if(group.has(q)||Math.abs(q.em-em)>.14*em)continue
      const dy=Math.max(p.t,q.t)-Math.min(p.b,q.b)
      const dx=Math.max(p.l,q.l)-Math.min(p.r,q.r)
      if(dy<em*.8&&dx<(dy<0?em:0))group.add(q)
    }
  }
  const bands=[]
  for(const l of [...group].sort((a,b)=>a.t-b.t)){
    const prev=bands.at(-1)
    if(prev&&l.t<prev.b-.15*em){
      prev.l=Math.min(prev.l,l.l)
      prev.r=Math.max(prev.r,l.r)
      prev.b=Math.max(prev.b,l.b)
    }else bands.push({...l})
  }
  const x=Math.min(...bands.map(v=>v.l)),y=bands[0].t
  const r=Math.max(...bands.map(v=>v.r)),b=bands.at(-1).b
  const rect=[x*sx,y*sy,(r-x)*sx,(b-y)*sy].map(Math.round)
  if(rect[2]<96||rect[3]<12||bands.length>8)return null
  return {rect,px:Math.round(em*sy),lines:bands.map(v=>
    [(v.l-x)*sx,(v.t-y)*sy,(v.r-v.l)*sx,(v.b-v.t)*sy].map(Math.round))}
}

export async function fromStudy(lib,id,f) {
  if(f.heights)throw Error('Omit the study to set text box heights manually.')
  const study=await lib.get(id)
  const widths=parseWidths(f.widths??[study.width,...(study.responsive||[]).map(v=>v.width)].join(','))
  if(widths.length>3)throw Error('Select up to three captured viewport widths with --widths.')
  const source=await across(widths,async viewport=>{
    const name=id+':'+viewport, frame=await lib.get(name)
    if(frame.capture&&['collapsed','moved','reflow','missed'].some(k=>frame.capture[k]))
      throw Error(name+' changed during capture. Inspect it before using another stop.')
    const raster=await read({...frame,image:await screenshot(lib,name,frame)})
    const block=displayBlock(textLines(raster,bounds(frame,raster)),viewport/raster.width,frame.height/raster.height)
    if(!block)throw Error('Cannot isolate display lettering at '+name+'. Omit the study and set --widths and --heights directly.')
    return {viewport,...block,image:frame.imagePath,warnings:(frame.warnings||[]).filter(s=>!s.startsWith('Background images, gradients'))}
  })
  const series=fn=>source.map(fn).join(',')
  return {source,flags:{...f,fromSource:true,widths:series(s=>s.rect[2]),
    heights:series(s=>Math.max(20,Math.min(1600,Math.round(s.rect[3]+s.px*.22)))),
    lines:f.lines??series(s=>Math.min(4,s.lines.length))}}
}
