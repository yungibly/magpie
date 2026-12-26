import {join} from 'node:path'
import sharp from 'sharp'
import {parseWidths,screenshot} from './library.js'
import {newRun,save} from './frames.js'
import {groupOf} from './model/group.js'

const round=n=>Math.round(100*n)/100
const rect=b=>[b.x,b.y,b.w,b.h]
const contains=(b,x,y)=>x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h
const priority=b=>b.style?.chars||['button','heading','link','input','image','canvas','video'].includes(b.role)?1:0

// An offline frame knows the visible rectangles, not the browser's hit
// target. Keep overlapping alternatives inspectable by their original IDs.
function pick(point,{width,height,boxes},data) {
  const id=/^e\d+$/.test(point)
  const chosen=id&&boxes.find(b=>b.id===point)
  if(id&&!chosen)throw Error('Unknown box '+point+' in this frame.')
  const xy=id?[chosen.x+chosen.w/2,chosen.y+chosen.h/2]:point.split(',').map(n=>n.trim()?Number(n):NaN)
  const [x,y]=xy.map(Math.floor)
  if(xy.length!==2||!xy.every(Number.isFinite)||x<0||y<0||x>=width||y>=height)
    throw Error('Choose --at X,Y in the original '+width+'×'+height+' frame or --at e12.')
  const matches=boxes.filter(b=>b.role!=='page'&&contains(b,...xy))
    .sort((a,b)=>priority(b)-priority(a)||a.w*a.h-b.w*b.h)
  const group=groupOf(matches,matches[0])
  const b=chosen||group, i=3*(y*width+x)
  const pixel='#'+data.toString('hex',i,i+3)
  const result={at:[x,y],pixel}
  if(!b)return result
  const others=matches.filter(m=>m!==b)
  const fragment=chosen&&!chosen.style?.chars
    ?boxes.find(m=>m.parent===chosen.id&&m.style?.chars&&m.role===chosen.role&&contains(m,...xy))||chosen
    :chosen||matches[0]
  const {size,face,weight,tracking,leading,ink}=fragment.style||{}
  const {fill,background,radius}=b.style||{}
  return {...result,id:b.id,role:b.role,rect:rect(b),bounds:b.frameRect,
    ...(fragment!==b&&{fragment:fragment.id}),
    ...(fragment.style?.chars&&{type:{size,face,weight,tracking,leading,ink}}),
    ...(fill&&{background}),...(radius&&{radius}),
    alternatives:others.slice(0,8).map(m=>m.id),more:Math.max(0,others.length-8)}
}

function between(a,b) {
  if(!a.rect||!b.rect)return null
  const [x,y,w,h]=a.rect,[u,v,r,s]=b.rect
  const gap=(a,b,w,h)=>round(Math.max(0,b-a-w,a-b-h))
  const dx=gap(x,u,w,r),dy=gap(y,v,h,s)
  const edges={left:u-x,centerX:u+r/2-x-w/2,right:u+r-x-w,top:v-y,centerY:v+s/2-y-h/2,bottom:v+s-y-h}
  const aligned=Object.keys(edges).filter(k=>Math.abs(edges[k])<=1)
  return {from:a.id,to:b.id,gap:[dx,dy],aligned,
    ...(a.type?.size&&b.type?.size&&{sizeRatio:round(a.type.size/b.type.size)})}
}

// No page strings enter this SVG. The marker is outside the sampled pixel.
// Keep the unmarked frame at native size alongside its overlay.
async function mark(data,width,height,points) {
  const drawings=points.map(({at:[x,y],rect},i)=>{
    const color=['#ff5834','#00d9ff','#ffcf23','#bd76ff'][i%4]
    const l=Math.min(width-12,Math.max(12,x+16)),t=Math.min(height-12,Math.max(12,y-16))
    const shape=rect?`<rect x="${rect[0]}" y="${rect[1]}" width="${rect[2]}" height="${rect[3]}"/>`:''
    const path=shape+`<circle cx="${x+.5}" cy="${y+.5}" r="5"/>`
    return `<g fill="none" stroke="#191919" stroke-width="3">${path}</g>
      <g fill="none" stroke="${color}" stroke-width="1.6">${path}</g>
      <circle cx="${l}" cy="${t}" r="10" fill="${color}" stroke="#191919"/>
      <text x="${l}" y="${t+4}" fill="#141414" font-family="sans-serif" font-weight="bold" font-size="12" text-anchor="middle">${i+1}</text>`
  })
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${drawings.join('')}</svg>`
  return sharp(data,{raw:{width,height,channels:3}}).composite([{input:Buffer.from(svg)}]).png({compressionLevel:3}).toBuffer()
}

export async function inspect(lib,name,{at,board,widths}) {
  if(at.length>8)throw Error('Choose up to eight points in one frame.')
  const sizes=widths===undefined?[]:parseWidths(widths)
  if(sizes.length>1||sizes.length&&name.includes(':'))throw Error('Choose one saved width, e.g. print:390.')
  const ref=sizes.length?name+':'+sizes[0]:name
  const sample=await lib.get(ref)
  const {width,height,boxes,imagePath:image,offset}=sample
  if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=16384)||width*height>16000000||boxes.length>240||
    boxes.some(b=>!rect(b).every(Number.isFinite)||b.w<=0||b.h<=0))
    throw Error('Invalid study geometry.')
  const src=sharp(await screenshot(lib,ref,sample),{limitInputPixels:16000000})
  const meta=await src.metadata()
  if(meta.width!==width||meta.height!==height||meta.pages>1||meta.format!=='webp')throw Error('Invalid saved WebP frame.')
  const data=await src.flatten({background:'#fff'}).toColourspace('srgb').raw().toBuffer()
  const points=at.map(p=>pick(p,sample,data))
  const gaps=points.slice(1).map((p,i)=>between(points[i],p))
  const limit='Visible rectangles in the saved frame. Overlaps can hide a box. Sampled pixels include compression and blending.'
  const result={format:'magpie/points@1',ref,width,height,offset,image,points,gaps,warnings:sample.warnings||[],limit}
  if(board) {
    const {dir}=await newRun(lib,'picks')
    await save(result.board=join(dir,'points.png'),await mark(data,width,height,points))
  }
  return result
}

export function describePoints(r) {
  return [r.board,r.image,...r.points.flatMap((p,i)=>{
    const g=r.gaps[i-1], t=p.type
    return [g&&'  gap x,y '+g.gap+'px'+(g.aligned.length?' · shared '+g.aligned.join(', '):'')+
      (g.sizeRatio?' · type '+g.sizeRatio+'×':''),
      [i+1+'  '+p.at,p.pixel,p.id?p.id+' '+p.role+' ['+p.rect+']':'no measured box',
        t&&t.size+'px '+t.face+' '+t.weight,
        p.alternatives?.length&&'also '+p.alternatives.join(' ')].filter(Boolean).join(' · ')]
  }),...r.warnings,r.limit].filter(Boolean).join('\n')
}
