import {join} from 'node:path'
import sharp from 'sharp'
import {sheet} from '../core/image.js'
import {save} from './frames.js'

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
export async function details(rows,dir) {
  const groups=new Map(),visits=[]
  let skipped=0
  for(let step=0;step<rows[0].length;step++)for(const list of rows){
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
    if(boxes.length)visits.push({tile,boxes})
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
  for(const {tile:{image,width,height,label},boxes} of visits){
    if(!boxes.some(item=>kept.has(item)))continue
    const rgb=await sharp(image).removeAlpha().toColourspace('srgb').raw().toBuffer()
    for(const item of boxes){
      if(!kept.has(item))continue
      const {name,t,box}=item
      const region=context(box,width,height)
      const {data:buf,info:thumb}=await sharp(rgb,{raw:{width,height,channels:3}})
        .extract(region)
        .resize({width:cell,height:tall,fit:'inside',withoutEnlargement:true})
        .png({compressionLevel:1}).toBuffer({resolveWithObject:true})
      const scale=Math.min(1,cell/region.width,tall/region.height)
      const caption=[name,parseInt(label,10)+' / '+width+'px',box[2]+'×'+box[3],
        t.firstFull?'':'partial',scale<1?Math.floor(100*scale)+'%':''].filter(Boolean).join('  ·  ')
      item.cell={buf,thumb,label:caption}
    }
  }
  const items=[...kept].map(item=>item.cell)
  const cols=Math.min(2,items.length)
  const file=join(dir,'details.webp')
  await save(file,await sheet(items,{cols,width:cell*cols+12*(cols+1),maxCell:tall,bg:'#27282b',webp:{lossless:true,effort:1}}))
  return {file,skipped}
}
