import sharp from 'sharp'
import {join} from 'node:path'
import {save} from './frames.js'
import {structure} from './model/structure.js'
import {screenshot} from './library.js'

// Percentages describe a patch of a particular viewport. They need not track
// the same element after a reflow. For a precise pick, use a single width.
export function crops(options,choices) {
  const out=new Map()
  for(const item of options) {
    const [name,bounds='',...extra]=item.split('=')
    const values=bounds.split(',').map(s=>s.trim()?Number(s):NaN)
    const [x,y,w,h]=values
    if(!choices.has(name)||out.has(name)||extra.length||values.length!==4||!values.every(Number.isFinite)||
       x<0||y<0||w<=0||h<=0||x+w>100||y+h>100)
      throw Error('Use --crop NAME=x,y,width,height once per chosen source, in percentages inside the viewport.')
    out.set(name,values)
  }
  return out
}

export async function region(lib,sample,ref,[x,y,w,h],dir) {
  const px=n=>Math.round(sample.width*n/100),py=n=>Math.round(sample.height*n/100)
  const left=px(x),top=py(y),width=px(x+w)-left,height=py(y+h)-top
  if(width<16||height<16)throw Error('Choose a patch at least 16px on each side.')
  const image=await screenshot(lib,ref,sample)
  const pixels=await sharp(image,{limitInputPixels:16000000}).extract({left,top,width,height}).png().toBuffer()
  const boxes=[]
  for(const b of sample.boxes) {
    const l=Math.max(0,b.x-left),r=Math.min(width,b.x+b.w-left)
    const t=Math.max(0,b.y-top),d=Math.min(height,b.y+b.h-top)
    if(r-l<1||d-t<1)continue
    const [a,c,bw,bh]=b.frameRect||[b.x,b.y,b.w,b.h]
    boxes.push({...b,x:l,y:t,w:r-l,h:d-t,frameRect:[a-left,c-top,bw,bh]})
  }
  const path=join(dir,ref.replace(':','-')+'.png')
  await save(path,pixels)
  const frame=await structure({width,height,boxes},pixels)
  return {frame,patch:[left,top,width,height],image:path}
}
