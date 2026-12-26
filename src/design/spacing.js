import {join} from 'node:path'
import sharp from 'sharp'
import {sheet} from '../core/image.js'
import {save} from './frames.js'

// Keep the original pixels beside the two measured glyphs. The second
// setting is a spacing experiment, not a prediction of CSS line breaking.
export async function proofSpacing(rows,dir){
  const seen=new Set(),tiles=[]
  const origin=(x,span,extent)=>Math.max(0,Math.min(extent-span,Math.round(x-span/2)))
  for(const [i,row] of rows.entries())for(const view of row.views){
    const {spacing,width,height,image}=view
    if(!spacing)continue
    for(const pair of spacing){
      const {png,axis,at:[x,y],add}=pair
      delete pair.png
      const boundary=axis==='edge'||axis==='art'
      const key=boundary?[axis,width,x,y,pair.side,pair.px].join(','):png
      if(seen.has(key)||tiles.length>=18||!key)continue
      seen.add(key)
      const w=Math.min(344,width),h=Math.min(218,height)
      const left=origin(x,w,width),top=origin(y,h,height)
      const crop=await sharp(image).extract({left,top,width:w,height:h}).png().toBuffer()
      const label=(i+1)+' / '+width+'px · x'+left+' y'+top
      if(boundary){
        const x0=origin(x,164,width),y0=origin(y,106,height)
        const detail=await sharp(image).extract({left:x0,top:y0,width:164,height:106})
          .resize(328,212).png().toBuffer()
        const flat=['top','bottom'].includes(pair.side)
        const input={create:{width:flat?328:2,height:flat?2:212,channels:4,background:'#e9370e'}}
        const line={input,top:flat?Math.min(210,Math.max(0,2*(y-y0))):0,left:flat?0:Math.min(326,Math.max(0,2*(x-x0)))}
        const marked=await sharp(detail).composite([line]).png().toBuffer()
        const note=axis==='edge'?pair.px+'px beyond':(pair.px<0?-pair.px+'px under':pair.px+'px apart')
        tiles.push({label,buf:crop},{label:'Detail at 2×',buf:detail},
          {label:pair.side+' edge · '+note,buf:marked})
        continue
      }
      const mask=sharp(Buffer.from(png,'base64'),{limitInputPixels:160000})
      const {data,info}=await mask.ensureAlpha().raw().toBuffer({resolveWithObject:true})
      const span=info.width/2
      let l=span,t=info.height,r=0,b=0
      for(let y=0,k=3;y<info.height;y++)for(let x=0;x<info.width;x++,k+=4){
        if(data[k]<32)continue
        l=Math.min(l,x%span);t=Math.min(t,y)
        r=Math.max(r,x%span);b=Math.max(b,y)
      }
      if(r<l||b<t)continue
      const sample=n=>mask.clone().extract({left:n*span+l,top:t,width:r-l+1,height:b-t+1})
        .resize(320,200,{fit:'contain',background:'#fff'}).flatten({background:'#fff'}).png().toBuffer()
      const delta=Number(add.toFixed(3))
      tiles.push({label,buf:crop},
        {label:'Shared ink in red',buf:await sample(0)},
        {label:'Try +'+delta+'em between '+axis,buf:await sample(1)})
    }
  }
  if(!tiles.length)return
  const path=join(dir,'spacing.webp')
  await save(path,await sheet(tiles,{cols:3,width:1100,bg:'#ffffff',webp:{quality:95,effort:1}}))
  return path
}
