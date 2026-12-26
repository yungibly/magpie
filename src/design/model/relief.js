import sharp from 'sharp'
import {separate} from './plates.js'

// Trace one ink field. A directed edge belongs to exactly one circuit.
// A one-cell paper border closes contours touching the source boundary.
export function outlines(values,stride){
  const next=new Int32Array(values.length*2)
  for(let i=0;i<values.length-stride-1;i++){
    const a=values[i]>0,b=values[i+1]>0,c=values[i+stride+1]>0,d=values[i+stride]>0
    if(a===b&&b===c&&c===d)continue
    const top=2*i,left=top+1,right=left+2,bottom=top+2*stride
    if(a&&!b)next[top]=!d?left:!c?bottom:right
    if(b&&!c)next[right]=!a?top:!d?left:bottom
    if(c&&!d)next[bottom]=!b?right:!a?top:left
    if(d&&!a)next[left]=!c?bottom:!b?right:top
  }
  const loops=[]
  for(let start=0;start<next.length;start++){
    if(!next[start])continue
    let id=start
    const points=[]
    do{
      const i=id>>1,vertical=id&1
      const t=values[i]/(values[i]-values[i+(vertical?stride:1)])
      points.push([i%stride-.5+(vertical?0:t),Math.floor(i/stride)-.5+(vertical?t:0)])
      const to=next[id]
      next[id]=0
      id=to
    }while(id!==start)
    if(points.length>5)loops.push(points)
  }
  return loops
}

// Split each contour at its greatest deviation to subpixel precision.
export function simplify(points,tolerance){
  const end=points.length
  points.push(points[0])
  const work=[0,end],keep=new Uint8Array(end+1)
  keep[0]=1
  while(work.length){
    const b=work.pop(),a=work.pop()
    const [x,y]=points[a],dx=points[b][0]-x,dy=points[b][1]-y
    const len=dx*dx+dy*dy
    let far,maximum=tolerance*tolerance
    for(let i=a+1;i<b;i++){
      const u=points[i][0]-x,v=points[i][1]-y
      const t=len?Math.max(0,Math.min(1,(u*dx+v*dy)/len)):0
      const d=(u-t*dx)**2+(v-t*dy)**2
      if(d>maximum){maximum=d;far=i}
    }
    if(far){
      keep[far]=1
      work.push(a,far,far,b)
    }
  }
  points.pop()
  return points.filter((_,i)=>keep[i])
}

function draw(data,width,height,ink,hatch){
  const stride=width+2,field=new Float32Array((height+2)*stride).fill(-.5)
  for(let y=0,n=0;y<height;y++)for(let x=0;x<width;x++,n++){
    const k=data[n]/255
    let cut=.46
    if(hatch){
      // A triangular carrier gives each midtone a proportional stroke
      // width. Let the underlying relief bend the lines. Reduce their
      // amplitude near a strong detail so it can cross several strokes.
      const t=x*.35+y*.94+13*Math.sin(x/95+y/260)+.006*hatch[n]
      const f=t/5.6
      const depth=.95-.64*Math.min(1,Math.abs(k-hatch[n]/255)*2.5)
      cut=.5+depth*(Math.abs(f-Math.floor(f)-.5)*2-.5)
    }
    field[(y+1)*stride+x+1]=k-cut
  }
  const loops=outlines(field,stride)
  const paths=[]
  for(const points of loops){
    const poly=simplify(points,hatch?.6:.82)
    if(poly.length<3)continue
    if(!hatch){
      const coord=([x,y])=>Math.round(x*4)+' '+Math.round(y*4)
      // Preserve long straight edges. Rounding to their midpoints would
      // turn a rectangle into an oval.
      const pieces=[]
      let start
      for(const [i,[x,y]] of poly.entries()){
        const [u,v]=poly[(i+1)%poly.length]
        const t=Math.min(.5,2/Math.hypot(u-x,v-y))
        const exit=coord([x+(u-x)*t,y+(v-y)*t])
        pieces.push('Q'+coord([x,y])+' '+exit)
        start=t<.5?coord([u+(x-u)*t,v+(y-v)*t]):exit
        if(t<.5)pieces.push('L'+start)
      }
      paths.push('M'+start+pieces.join('')+'z')
      continue
    }
    let px=0,py=0
    let val=''
    for(const [u,v] of poly){
      const x=Math.round(u*4),y=Math.round(v*4)
      if(val)val+=(x-px>=0?' ':'')+(x-px)+(y-py>=0?' ':'')+(y-py)
      else val='M'+x+' '+y+'l'
      px=x;py=y
    }
    paths.push(val+'z')
  }
  if(!paths.length)return null
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${4*width} ${4*height}" fill="${ink}"><path fill-rule="evenodd" d="${paths.join('')}"/></svg>`)
}

// Work at a fixed plate resolution. Keep saturated fabric and near-neutral
// texture against a dark ground, then steepen edges before cutting the paths.
export async function relief(subject,color,reverse){
  const {data,info:{width,height}}=await sharp(subject.data,{raw:{width:subject.width,height:subject.height,channels:4}})
    .resize(490,490,{fit:'inside'}).raw().toBuffer({resolveWithObject:true})
  const {wash,solid}=separate({data,width,height},color,reverse,true)
  const field=Buffer.alloc(width*height),alpha=Buffer.allocUnsafe(field.length)
  const bg=subject.ground
  for(let k=0,i=0;k<field.length;k++,i+=4){
    alpha[k]=data[i+3]
    let amount=wash[i+3]
    if(reverse&&!solid){
      const r=data[i]-bg[0],g=data[i+1]-bg[1],b=data[i+2]-bg[2]
      const chroma=Math.max(r,g,b)-Math.min(r,g,b)
      const contrast=Math.max(Math.abs(r),Math.abs(g),Math.abs(b))
      const tone=Math.max(0,chroma-30)*1.8+contrast
      const neutral=Math.max(0,1-chroma/14)
      amount=Math.min(255,.68*amount+data[i+3]/255*(.59*tone+65*neutral))
    }
    field[k]=amount
  }
  const blur=(src,sigma)=>sharp(src,{raw:{width,height,channels:1}}).blur(sigma).greyscale().raw().toBuffer()
  const [low,tone,rim]=await Promise.all([blur(field,4),blur(field,1.07),blur(alpha,2.2)])
  for(let k=0;k<field.length;k++){
    const detail=field[k]-low[k]
    const shadow=reverse&&!solid?.75*low[k]*(1-low[k]/255):0
    // Preserve the inside edge of pale silhouettes and open holes. A
    // constant translucent ground has no edge. Keep the line screen
    // independent of the harder sharpening used for the solid mark.
    const edge=alpha[k]-rim[k]>58
    const shade=.58*tone[k]+.18*alpha[k]+.76*(tone[k]-low[k])+.21*(field[k]-tone[k])
    tone[k]=solid?field[k]:edge?alpha[k]:Math.max(0,Math.min(alpha[k],shade))
    field[k]=Math.max(0,Math.min(255,field[k]+.95*detail-shadow))
  }
  const ink='#'+Buffer.from(color).toString('hex')
  const mark=draw(await blur(field,.75),width,height,ink,false)
  const hatch=draw(tone,width,height,ink,low)
  if(!mark&&!hatch)throw Error('No printable contours. Try a tighter crop or more contrast.')
  return {mark,hatch,solid}
}
