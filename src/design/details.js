import {join} from 'node:path'
import sharp from 'sharp'
import {sheet} from '../core/image.js'
import {save} from './frames.js'
import {describeTracks,matchingArea,pixelNote,clipNote} from './track.js'

// A small caption can disappear on a board of entire pages. Keep the first
// complete example of each group with its immediate neighbours, in pixels
// from the original viewport. A partial example is the fallback.
const cell=540, tall=440
function context([x,y,w,h],width,height){
  const span=(a,n,limit,min)=>{
    const size=Math.min(limit,Math.max(min,n+36))
    const from=Math.min(limit-size,Math.max(0,Math.round(a+n/2-size/2)))
    return [from,size]
  }
  const [left,cw]=span(x,w,width,480),[top,ch]=span(y,h,height,158)
  return {left,top,width:cw,height:ch}
}

// Compare the box itself at device resolution. Surrounding labels, thumbnail
// resampling and the encoding of the screenshot are irrelevant.
function identical(a,b,width,[left,top,right,bottom]){
  const bytes=(right-left)*3
  for(let y=top;y<bottom;y++){
    const start=(y*width+left)*3,end=start+bytes
    if(a.compare(b,start,end,start,end))return false
  }
  return true
}

// Process one width at a time. Retain at most one previous decoded viewport.
async function prepare(visits,kept){
  let previous
  for(const {tile:{image,width,height,label},view,boxes} of visits){
    const items=boxes.filter(item=>kept.has(item))
    if(!items.length)continue
    const rgb=await sharp(image).removeAlpha().toColourspace('srgb').raw().toBuffer()
    const step=parseInt(label,10)
    const stable=!view.motion&&!view.broken&&!view.findings?.some(f=>f.kind==='loading')&&
      !view.warnings?.some(s=>/still changing|changed during capture/.test(s))
    const adjacent=stable&&previous&&step===previous.step+1&&view.route===previous.route&&
      width===previous.width&&height===previous.height&&view.offset===previous.offset
    const tracks=new Map()
    for(const {name,t} of items){
      const area=adjacent&&matchingArea(previous.tracks.get(name),t)
      if(area&&area[0]>=0&&area[1]>=0&&area[2]<=width&&area[3]<=height)
        t.pixels={fromStep:previous.step,identical:identical(previous.rgb,rgb,width,area)}
      tracks.set(name,t)
    }
    if(items.some(({t})=>t.pixels))view.coverage=describeTracks(view.tracks)
    previous=stable?{step,rgb,width,height,tracks,route:view.route,offset:view.offset}:null
    for(const item of items){
      const {name,t,box}=item
      const region=context(box,width,height)
      const {data:buf,info:thumb}=await sharp(rgb,{raw:{width,height,channels:3}})
        .extract(region)
        .resize({width:cell,height:tall,fit:'inside',withoutEnlargement:true})
        .raw().toBuffer({resolveWithObject:true})
      const scale=Math.min(1,cell/region.width,tall/region.height)
      const caption=[name,step+' / '+width+'px',box[2]+'×'+box[3],
        t.firstFull?'':clipNote(t),scale<1?'shown at '+Math.floor(100*scale)+'%':'',
        t.pixels&&pixelNote(t.pixels)].filter(Boolean).join('  ·  ')
      item.cell={buf,thumb,label:caption}
    }
  }
}

export async function details(rows,dir) {
  const groups=new Map(),visits=rows.map(()=>[])
  let skipped=0
  for(let step=0;step<rows[0].length;step++)for(const [i,list] of rows.entries()){
    const {view,tile}=list[step],boxes=[]
    for(const [name,t] of Object.entries(view.tracks)){
      const box=t.firstFull||t.firstPartial
      if(!box)continue
      if(t.scale||view.mismatched){skipped++;continue}
      if(!groups.has(name))groups.set(name,[])
      const item={name,t,box}
      groups.get(name).push(item)
      boxes.push(item)
    }
    if(boxes.length)visits[i].push({tile,view,boxes})
  }
  // Bound the entire sheet. A long journey must still show the last choice.
  if(!groups.size)return {skipped}
  const cap=Math.floor(48/groups.size)
  for(const items of groups.values())if(items.length>cap){
    skipped+=items.length-cap
    const start=Math.floor(cap/2)
    items.splice(start,items.length-cap)
  }
  const kept=new Set([...groups.values()].flat())
  for(const column of visits)await prepare(column,kept)
  const items=[...kept].map(item=>item.cell)
  const cols=Math.min(2,items.length)
  const file=join(dir,'details.webp')
  await save(file,await sheet(items,{cols,width:cell*cols+12*(cols+1),maxCell:tall,bg:'#27282b',webp:{lossless:true,effort:0}}))
  return {file,skipped}
}
