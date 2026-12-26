import sharp from 'sharp'
import {labelSvg,MAX,opaqueGrid} from '../core/image.js'
import {across} from './frames.js'

// One coordinate system per row. Resize directly into raw RGB tiles. A PNG
// encode and decode per thumbnail used to cost more than the final board.
export async function contact(rows,proof=false,full=false) {
  if(rows.reduce((n,s)=>n+s.views.length,0)>(full||proof?24:16))throw Error('Choose up to 16 frames for --board.')
  const gap=10,title=26,tiles=[]
  let width=0,top=gap
  const limit=proof?Math.min(680,2400/rows.length-title-gap):690
  for(const s of rows) {
    const label=[s.id,...s.take].join('   ')
    const count=proof?s.views.length:3
    for(let i=0;i<s.views.length;i+=count) {
      const group=s.views.slice(i,i+count)
      const dims=group.map(v=>v.patch?.slice(2)||[v.width,v.height])
      if(!dims.flat().every(n=>Number.isInteger(n)&&n>0&&n<=16384))throw Error('Invalid frame dimensions.')
      const scale=Math.min(1,(MAX-(group.length+1)*gap)/dims.reduce((n,[w])=>n+w,0),
        limit/Math.max(...dims.map(([,h])=>h)))
      let left=gap,height=0
      for(const [index,v] of group.entries()) {
        const w=Math.max(1,Math.floor(dims[index][0]*scale)), h=Math.max(1,Math.round(dims[index][1]*scale))
        const missing=proof&&v.warnings?.find(s=>/^Missing (font|stylesheet|image)\./.test(s))
        const alert=missing||v.capture?.recovery
        const prefix=missing?'Missing '+missing.split(/[. ]/)[1]+' · ':alert?'Provisional · ':''
        tiles.push({dims:dims[index],label:prefix+v.width+'   '+(s.scene?v.label:label),alert,image:v.image,left,top,w,h})
        left+=w+gap
        height=Math.max(height,h)
      }
      top+=height+title+gap
      width=Math.max(width,left)
    }
  }
  const background=proof?'#252526':'#555'
  const groups=await across(tiles,async ({dims,label,alert,image,left,top,w,h})=>{
    const source=sharp(image,{limitInputPixels:16000000})
    const meta=await source.metadata()
    if(!['jpeg','png','webp'].includes(meta.format)||meta.width!==dims[0]||meta.height!==dims[1])
      throw Error('Frame dimensions do not match the measurements.')
    const input=await source.resize(w,h,{fit:'fill'}).flatten({background:'#fff'}).toColourspace('srgb').raw().toBuffer()
    return [{input:labelSvg(label,w,{bg:alert?'#923117':'#222',px:14}),left,top},
      {input,raw:{width:w,height:h,channels:3},left,top:top+title}]
  })
  const output=await opaqueGrid({width,height:top,background},groups.flat())
  return (proof?output.webp({quality:93,effort:1}):output.ensureAlpha().png({compressionLevel:3})).toBuffer()
}
