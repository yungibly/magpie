import sharp from 'sharp'
import {paintField} from './attention-field.js'
import {describeAttention} from './attention.js'

const round = x => Math.round(x*10)/10
const pct = (n,total) => round(100*n/total)
const rect = b => [b.x,b.y,b.w,b.h].map(Math.round)
const area = b => b.w*b.h

// Largest uninterrupted rectangle of low local variation, in viewport percent.
// Retain its location as well as its area. This can be sky, or part of a wall.
export function quietRect({quiet,w,h}) {
  const heights = new Uint32Array(w)
  const lefts = new Uint32Array(w), levels = new Uint32Array(w)
  let largest = 0, region = null
  for(let y=0;y<h;y++) {
    let depth=0
    for(let x=0;x<=w;x++) {
      const v = x===w ? 0 : heights[x] = quiet[y*w+x] ? heights[x]+1 : 0
      let left=x
      while(depth && levels[depth-1]>v) {
        const height=levels[--depth]
        left=lefts[depth]
        const cells=height*(x-left)
        if(cells>largest) {
          largest=cells
          region=[pct(left,w),pct(y-height+1,h),pct(x-left,w),pct(height,h)]
        }
      }
      if(v && (!depth || levels[depth-1]<v)) {
        lefts[depth]=left
        levels[depth++]=v
      }
    }
  }
  return region
}

// Summarise painted colours, including canvas, imagery and pseudo-elements.
// Merge near buckets before ranking so one gradient cannot take every slot.
function pigments({data,width,height}) {
  // Three bits per channel give at most 512 buckets. Preserve first-pixel
  // order separately so ties still break in the same order as on the page.
  const bins=new Array(512), used=[]
  for(let y=0,i=0;y<height;y++) {
    for(let x=0;x<width;x++,i+=4) {
      const r=data[i],g=data[i+1],b=data[i+2]
      const key=(r>>5)*64+(g>>5)*8+(b>>5)
      let bin=bins[key]
      if(!bin) {
        bins[key]=bin={n:0,r:0,g:0,b:0,x:0,y:0}
        used.push(bin)
      }
      bin.n++; bin.r+=r; bin.g+=g; bin.b+=b
      bin.x+=x; bin.y+=y
    }
  }
  const colors=[]
  const rgb=a=>[a.r,a.g,a.b].map(x=>Math.round(x/a.n))
  for(const item of used.sort((a,b)=>b.n-a.n)){
    const [r,g,b]=rgb(item)
    const match=colors.find(c=>Math.hypot(Math.round(c.r/c.n)-r,Math.round(c.g/c.n)-g,Math.round(c.b/c.n)-b)<45)
    if(match)for(const k in match)match[k]+=item[k]
    else colors.push(item)
  }
  return colors.sort((a,b)=>b.n-a.n).slice(0,5).map(c=>({
    hex:'#'+rgb(c).map(v=>v.toString(16).padStart(2,'0')).join(''),
    percent:pct(c.n,width*height),center:[pct(c.x/c.n,width),pct(c.y/c.n,height)]
  }))
}

// Find display lettering even when split across several inline or absolutely
// positioned pieces. Do not silently substitute a large media box for text.
function typeScale(boxes) {
  const words=boxes.filter(b=>b.style.chars>0 && b.style.size>0)
  const order=words.sort((a,b)=>b.style.size-a.style.size || area(b)-area(a))
  const lead=order[0]
  if(!lead)return null
  const {size,tracking,leading,family,weight,face}=lead.style
  const peers=words.filter(b=>Math.abs(b.style.size-size)<.5)
  const sizes=words.filter(b=>b!==lead && b.style.size<=size*.8).map(b=>b.style.size).sort((a,b)=>a-b)
  const typical=sizes[Math.floor(sizes.length/2)]
  const heading=order.find(b=>b.role==='heading')
  return {id:lead.id,role:lead.role,px:size,rect:rect(lead),family,face,weight,tracking,leading,
    pieces:peers.length,typical,ratio:typical?round(size/typical):null,
    ...(heading && heading.style.size<size*.8 && {headingPx:heading.style.size})}
}

export async function structure(sample,image) {
  const {width,height,boxes}=sample
  if(![width,height].every(x=>Number.isInteger(x)&&x>0&&x<=16384)||width*height>16000000||boxes.length>240)
    throw Error('Expected a viewport frame.')
  const cell=Math.max(4,width/320,height/320)
  const w=4*Math.ceil(width/cell),h=4*Math.ceil(height/cell)
  const source=sharp(image,{limitInputPixels:16000000})
  const info=await source.metadata()
  if(info.width!==width||info.height!==height)throw Error('Frame dimensions do not match the measurements.')
  const data=await source.resize(w,h,{fit:'fill'}).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  const raster={width:w,height:h,data}
  const field=paintField(raster)
  const {composition,leaders}=describeAttention(field,raster,{...sample,targets:{}})
  const pictures=boxes.filter(b=>['image','video','canvas','frame'].includes(b.role)&&area(b)>.01*width*height)
    .sort((a,b)=>area(b)-area(a)).filter((b,i,all)=>!all.slice(0,i).some(p=>rect(p).join()===rect(b).join()))
  const type=typeScale(boxes)
  const media=pictures.slice(0,3).map(b=>({id:b.id,role:b.role,rect:rect(b),percent:pct(area(b),width*height),
    ...(b.frameRect?.some((value,k)=>Math.abs(value-rect(b)[k])>1) && {bounds:b.frameRect.map(Math.round)})}))
  const bands=[0,0,0]
  for(let i=0;i<field.energy.length;i++)bands[Math.floor(i*3/field.energy.length)]+=field.energy[i]
  const total=bands.reduce((a,b)=>a+b,0)
  const layout={contrastByThird:total?bands.map(b=>pct(b,total)):null,
    quiet:pct(composition.quiet,1),open:quietRect(field),hotspot:composition.hotspot,
    layers:leaders.slice(0,3).map(({role,id,share,uncertain})=>({role,id,percent:pct(share,1),uncertain}))}
  return {width,height,type,media,layout,palette:pigments(raster)}
}
