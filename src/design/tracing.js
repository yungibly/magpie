import sharp from 'sharp'
import {labelSvg, MAX, opaqueGrid} from '../core/image.js'
import {paintField} from './model/attention-field.js'
import {describeAttention} from './model/attention.js'
import {distribution,shift} from './model/contrast-shift.js'
import {bounds, textLines, edges, panels, mask} from './tracing-geometry.js'

const {min,max,round,ceil,floor}=Math
const raw=(width,height,channels=3)=>({width,height,channels})
const fill={fit:'fill'}

// One bounded decode for the geometry, colour sketch and contrast study.
// Restrict the input formats before letting sharp inspect a saved capture.
export async function read({width,height,image}) {
  if (!Buffer.isBuffer(image) || image.length>64*1024*1024 ||
      !(image.toString('hex',0,3)==='ffd8ff' || image.toString('hex',0,8)==='89504e470d0a1a0a' ||
        image.toString('latin1',0,4)==='RIFF' && image.toString('latin1',8,12)==='WEBP'))
    throw Error('Expected a PNG, JPEG or WebP screenshot.')
  const decoder=sharp(image,{limitInputPixels:16_000_000})
  const meta=await decoder.metadata()
  if (!['png','jpeg','webp'].includes(meta.format) || meta.width!==width || meta.height!==height || meta.pages>1)
    throw Error('Screenshot dimensions must match the viewport.')
  const step=max(4,max(width,height)/184)
  const W=4*ceil(width/step), H=4*ceil(height/step)
  const data=await decoder.flatten({background:'#fff'}).resize(W,H,{...fill,kernel:'linear'}).ensureAlpha().raw().toBuffer()
  return {data,width:W,height:H}
}

// The plan shows departures from the most common remaining colour, so
// light objects on a dark page read as readily as dark objects on white.
async function silhouettes(input,u,v,w,h) {
  const small=await input.blur(1.1).raw().toBuffer()
  const bins=new Uint16Array(4096)
  let dominant=0
  for (let i=0; i<small.length; i+=4) {
    if (small[i+3]<32) continue
    const bin=(small[i]>>4)*256+(small[i+1]>>4)*16+(small[i+2]>>4)
    if (++bins[bin]>bins[dominant]) dominant=bin
  }
  const paper=[dominant>>8,(dominant>>4)&15,dominant&15].map(n=>n*16+8)
  const shape=Buffer.alloc(u*v)
  for (let i=0; i<small.length; i+=4) {
    if (small[i+3]<24) continue
    shape[i/4]=round(Math.sqrt(paper.reduce((sum,c,k)=>sum+(c-small[i+k])**2,0)/3))
  }
  const coverage=await sharp(shape,{raw:raw(u,v,1)}).resize(w,h,fill).greyscale().raw().toBuffer()
  const plan=Buffer.alloc(w*h*3)
  for (let i=0; i<w*h; i++) {
    const n=(coverage[i]>=19)+(coverage[i]>=62)+(coverage[i]>=126)
    plan[3*i]=255-n*44
    plan[3*i+1]=255-n*42
    plan[3*i+2]=255-n*39
  }
  return plan
}

async function study(frame,w,h) {
  const {width,height}=frame, raster=await read(frame)
  const {data,width:W,height:H}=raster
  // Measure on the original paint, never on the diagrams or DOM counts.
  const field=paintField(raster)
  const {composition:c}=describeAttention(field,raster,{width,height,boxes:[],targets:{}})
  const regions=bounds(frame,raster)
  const lines=textLines(raster,regions), images=panels(raster,regions)
  const x=edges(raster,lines,true), y=edges(raster,lines,false)
  const area=p=>(p.r-p.l)*(p.b-p.t)
  const main=lines.sort((a,b)=>area(b)-area(a))[0]
  const pct=n=>n==null?null:round(n*100)
  const report={quiet:pct(c.quiet), left:pct(c.left), top:pct(c.top), peak:c.hotspot, clear:c.clear,
    x:x.ticks.map(i=>round(i*width/W)), y:y.ticks.map(i=>round(i*height/H)),
    line:main?[main.l*width/W,main.t*height/H,(main.r-main.l)*width/W,(main.b-main.t)*height/H].map(round):null}

  // Project the same viewport twice, at exactly the same scale. Use a
  // fixed low pass independent of the number of sheets being compared.
  const unit=max(W,H)/40, u=max(1,round(W/unit)), v=max(1,round(H/unit))
  const reduce=()=>sharp(data,{raw:raw(W,H,4)}).resize(u,v,{...fill,kernel:'linear'})
  const wash=await reduce().removeAlpha().blur(1.15).raw().toBuffer()
  mask(raster,images,lines)
  const [color,plan]=await Promise.all([
    sharp(wash,{raw:raw(u,v)}).resize(w,h,fill).raw().toBuffer(),
    silhouettes(reduce(),u,v,w,h)
  ])
  function rect(l,t,r,b,col) {
    const left=min(w-1,round(l*w/W)), right=min(w,max(left+1,round(r*w/W)))
    const top=min(h-1,round(t*h/H)), bottom=min(h,max(top+1,round(b*h/H)))
    for (let j=top; j<bottom; j++) plan.fill(col,(j*w+left)*3,(j*w+right)*3)
  }
  const picture=Buffer.from([151,158,167]), surface=Buffer.from([211,213,217]), rule=Buffer.from([105,108,114])
  for (const {l,t,r,b,role} of images.sort((a,b)=>area(b)-area(a)))
    rect(l,t,r,b,['image','video','canvas'].includes(role)?picture:surface)
  for (const {i,start,end} of x.rules) rect(i,start,i,end,rule)
  for (const {i,start,end} of y.rules) rect(start,i,end,i,rule)
  for (const {l,t,r,b,em,density} of lines) {
    if ((r-l)*w/W<4) continue
    const dy=(b+t)/2, half=min(b-t,.65*em)/2
    rect(l,dy-half,r,dy+half,Buffer.from([230,max(44,115-200*density),52]))
  }
  return {report,color,plan,w,h,field:frame.kind&&frame.kind!=='reference'?distribution(field):null}
}

const key='Colour wash + grey shapes, estimated type in red. Ticks mark x/y alignments. Quiet area and left/top shares of contrast in %. Contrast peak [x,y], largest line and clear area [x,y,w,h] in viewport px.'
const gap=16, gutter=8, title=30, background='#202123'

function place(layers,{report,color,plan,w,h},{width,height,label},tile,edge,top,pair) {
  const left=edge+floor((tile-(pair?2*w+gutter:w))/2)
  const x=left+(pair?w+gutter:0), y=top+title+(pair?0:h+gutter)
  const text=String(label).replace(/[\u0000-\u001f]/g,' '), limit=floor(tile/10)-(tile>275?15:6)
  const name=text.length>limit?text.slice(0,limit-1)+'…':text
  const caption=[name,width+' px',...(tile>275?[report.quiet+'% quiet']:[])].join('\u00a0\u00a0·\u00a0\u00a0')
  layers.push({input:labelSvg(caption,tile,{height:title,px:13,bg:background,fg:'#f8f7f2'}),left:edge,top})
  layers.push({input:color,raw:raw(w,h),left,top:top+title})
  layers.push({input:plan,raw:raw(w,h),left:x,top:y})
  const mark=(left,top,w,h)=>layers.push({input:Buffer.alloc(w*h*3,199),raw:raw(w,h),left,top})
  for (const pos of report.x) mark(x+round(pos*w/width),y+h+2,1,5)
  for (const pos of report.y) mark(x+w+2,y+round(pos*h/height),5,1)
}

export async function tracing(rows) {
  if (!Array.isArray(rows) || !rows.length || rows.some(row=>!Array.isArray(row)||!row.length) ||
      rows.reduce((n,row)=>n+row.length,0)>16) throw Error('Expected rows of up to sixteen viewport frames.')

  // Group equal widths on the sheet, preserve the caller's order in JSON.
  const widths=new Map(), reports=rows.map(()=>[])
  for (const [i,row] of rows.entries()) for (const [j,frame] of row.entries()) {
    const {width,height,boxes}=frame
    if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=16384) ||
      width*height>16_000_000 || !Array.isArray(boxes) || boxes.length>240)
      throw Error('Expected bounded viewport samples.')
    if (!widths.has(width)) widths.set(width,[])
    widths.get(width).push({i,j,frame})
  }

  const cols=min(8,max(...Array.from(widths.values(),row=>row.length)))
  const tile=min(490,floor((MAX-gap*(cols+1))/cols)), width=tile*cols+(cols+1)*gap
  const layers=[],shifts=[]
  let top=0
  for (const [size,items] of widths) {
    let first,original
    const high=max(...items.map(({frame})=>frame.height)), pair=size<high*.85
    const factor=min(1,(pair?(tile-gutter)/2:tile)/size,(pair?510:306)/high)
    const fit=n=>max(1,round(n*factor))
    for (let k=0; k<items.length; k+=cols) {
      const group=items.slice(k,k+cols)
      for (let start=0; start<group.length; start+=3) {
        const batch=group.slice(start,start+3)
        const prepared=await Promise.all(batch.map(({frame:f})=>study(f,fit(size),fit(f.height))))
        for (const [index,{i,j,frame}] of batch.entries()) {
          reports[i][j]=prepared[index].report
          const compare=source=>shifts.push({width:size,from:source.frame.label,to:frame.label,contrast:shift(source.field,prepared[index].field)})
          if(first&&frame.kind&&frame.kind!=='reference'&&frame.height===first.frame.height)compare(first)
          if(frame.kind==='draft'){
            original={frame,field:prepared[index].field}
            first??=original
          } else if(frame.kind==='style'&&original&&original!==first&&frame.height===original.frame.height)compare(original)
          place(layers,prepared[index],frame,tile,gap+(start+index)*(tile+gap),top,pair)
        }
      }
      top+=title+(pair?fit(high):2*fit(high)+gutter)+gap
    }
  }
  const board=await opaqueGrid({width,height:top,background},layers)
  const image=await board.webp({quality:93,effort:1}).toBuffer()
  return {image,rows:reports,key,...(shifts.length&&{shifts})}
}
