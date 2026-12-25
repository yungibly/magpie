import sharp from 'sharp'
import {labelSvg} from '../core/image.js'

// Keep each row at a common scale. A phone is not a separate oversized column.
export async function contact(rows) {
  if(rows.reduce((n,s)=>n+s.views.length,0)>16)throw Error('Choose up to 16 frames for --board.')
  const parts=[],gap=10
  let width=0,top=gap
  for(const s of rows) {
    const label=[s.id,...s.take].join('   ')
    for(let i=0;i<s.views.length;i+=3) {
      const group=s.views.slice(i,i+3)
      const dims=group.map(v=>v.patch?.slice(2)||[v.width,v.height])
      const scale=Math.min(1,(1600-(group.length+1)*gap)/dims.reduce((n,[w])=>n+w,0),
        690/Math.max(...dims.map(([,h])=>h)))
      let left=gap,height=0
      for(const [index,v] of group.entries()) {
        const w=Math.max(1,Math.round(dims[index][0]*scale)), h=Math.max(1,Math.round(dims[index][1]*scale))
        const title=v.width+'   '+label
        parts.push({input:labelSvg(title,w,{bg:'#222',px:14}),left,top})
        const input=await sharp(v.image,{limitInputPixels:16000000}).resize(w,h,{fit:'fill'}).png().toBuffer()
        parts.push({input,left,top:top+26})
        left+=w+gap
        height=Math.max(height,h)
      }
      top+=height+26+gap
      width=Math.max(width,left)
    }
  }
  return sharp({create:{width,height:top,channels:3,background:'#555'}}).composite(parts).png().toBuffer()
}
