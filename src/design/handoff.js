import {join} from 'node:path'
import {readFile} from 'node:fs/promises'
import sharp from 'sharp'
import {sheet} from '../core/image.js'
import {save} from './frames.js'

// Never navigate to an exported file or serve it as a document. SVG is
// decoded as an image in a separate offline context with no project state.
async function vector(browser,bytes){
  const page=await browser.newPage({offline:true,acceptDownloads:false,serviceWorkers:'block'})
  try{
    await page.route('**/*',r=>r.abort())
    const result=await page.evaluate(async base64=>{
      const image=new Image()
      image.src='data:image/svg+xml;base64,'+base64
      await image.decode()
      const {naturalWidth:width,naturalHeight:height}=image
      if(!width||!height)throw Error('Missing SVG dimensions.')
      const surface=document.createElement('canvas'),scale=1800/Math.max(width,height)
      surface.width=Math.max(1,Math.round(width*scale))
      surface.height=Math.max(1,Math.round(height*scale))
      surface.getContext('2d').drawImage(image,0,0,surface.width,surface.height)
      return {width,height,data:surface.toDataURL().split(',')[1]}
    },bytes.toString('base64'))
    return {format:'svg',width:result.width,height:result.height,png:Buffer.from(result.data,'base64')}
  }finally{await page.close().catch(()=>{})}
}

async function decode(browser,bytes){
  if(/^(?:\s*<\?xml[^>]*\?>)?\s*<svg[\s>]/i.test(bytes.toString('utf8',0,512)))return vector(browser,bytes)
  const start=bytes.toString('hex',0,8)
  if(!start.startsWith('ffd8ff')&&start!=='89504e470d0a1a0a'&&
    !(start.startsWith('52494646')&&bytes.toString('ascii',8,12)==='WEBP'))
    throw Error('Expected a JPEG, PNG, WebP or self-contained SVG download.')
  const image=sharp(bytes,{limitInputPixels:36000000})
  const {width,height,format,pages}=await image.metadata()
  if((pages||1)>1||!['png','jpeg','webp'].includes(format))throw Error('Use a still image.')
  const png=await image.rotate().resize(1800,1800,{fit:'inside',withoutEnlargement:true}).png({compressionLevel:2}).toBuffer()
  return {width,height,format,png}
}

export async function receive(page,click,origin){
  const [file]=await Promise.all([page.waitForEvent('download',{timeout:8000}),click()])
  const timer=setTimeout(()=>file.cancel().catch(()=>{}),10000)
  try{
    const url=new URL(file.url())
    if(url.protocol!=='data:'&&url.origin!==origin)throw Error('Use a download from this local build.')
    const stream=await file.createReadStream(),chunks=[]
    let bytes=0
    for await(const part of stream){
      bytes+=part.length
      if(bytes>12*1024**2)throw Error('Use an image download up to 12 MiB.')
      chunks.push(part)
    }
    if(!bytes)throw Error('Empty download.')
    const decoded=await decode(page.context().browser(),Buffer.concat(chunks))
    return {...decoded,bytes}
  }finally{
    clearTimeout(timer)
    await file.cancel().catch(()=>{})
    await file.delete().catch(()=>{})
  }
}

export const fit=(png,width,height)=>sharp(png).resize(width,height,{fit:'contain',background:'white'})
  .flatten({background:'white'}).png({compressionLevel:2}).toBuffer()

// Compare the normalized previews. SVG, EXIF and very large bitmaps can
// have different source dimensions. Never stretch one proof to fit another.
export async function changes(a,b,onChange){
  const size=png=>[png.readUInt32BE(16),png.readUInt32BE(20)]
  const [w,h]=size(a),[width,height]=size(b)
  if(w!==width||h!==height)return {sizeChanged:true,from:[w,h],to:[width,height]}
  if(a.equals(b))return {width,height,changed:0}
  const rgba=png=>sharp(png).ensureAlpha().raw().toBuffer()
  const [first,last]=await Promise.all([rgba(a),rgba(b)])
  let changed=0,left=w,top=h,right=0,bottom=0
  for(let i=0;i<w*h;i++){
    if(first.readUInt32LE(i*4)===last.readUInt32LE(i*4))continue
    changed++
    const x=i%w,y=(i/w)|0
    if(x<left)left=x
    if(x>right)right=x
    if(top===h)top=y
    bottom=y
  }
  if(!changed)return {width,height,changed}
  const bounds=[left,top,right-left+1,bottom-top+1]
  if(onChange)await onChange(first,last,{width,height,channels:4},bounds)
  return {width,height,changed,bounds}
}

// When a whole print has to shrink to fit the sheet, a lost accent can
// disappear. Read the same small region of both decoded images at 1:1.
async function detail(first,last,raw,[x,y,w,h]){
  if((raw.width<=642&&raw.height<=680)||w>520||h>144)return []
  const width=Math.min(640,raw.width),height=Math.min(224,raw.height)
  const start=(x,w,size,edge)=>Math.max(0,Math.min(edge-size,x-Math.floor((size-w)/2)))
  const box={left:start(x,w,width,raw.width),top:start(y,h,height,raw.height),width,height}
  return Promise.all([first,last].map(buf=>sharp(buf,{raw}).extract(box).png().toBuffer()))
}

// Compare the rendered element and the download at a common width.
// A full-size export beside a whole phone can disguise unreadably small type.
async function comparePreview(tile,view,t,maxCell){
  const file=view.download
  const skip=skipped=>{file.preview={skipped}}
  const reason=t.total!==1||!t.firstFull?'Choose one fully visible preview.':
    t.paintUncertain?'Other layers may cover the preview.':null
  // Keep the failed visibility check. A crop of the recorded page can
  // still show framing and typography, including whatever covers them.
  const full=reason&&view.full&&t.total===1&&t.documentBox
  if(reason&&!full)return skip(reason)
  const source=full?view.full:tile.image,limit=full?view.fullHeight:tile.height
  // The tracker rounds position and extent independently. A fully visible
  // element at the bottom edge can add up to one pixel past the viewport.
  const [left,top,wantedW,wantedH]=full||t.firstFull
  const width=Math.min(wantedW,tile.width-left),height=Math.min(wantedH,limit-top)
  if(view.mismatched||t.scale||left<0||top<0||width<1||height<1||width<wantedW-1||height<wantedH-1)
    return skip('Preview coordinates do not match the viewport.')
  const {width:w,height:h}=await sharp(file.image).metadata()
  const size=Math.floor(Math.min(636,width,maxCell*width/height,maxCell*w/h))
  if(!size)return skip('The preview and export do not fit together.')
  const label=tile.label+'px · '+width+'×'+height+(full?' page crop · check layers':' preview')
  const [preview,print]=await Promise.all([
    sharp(source).extract({left,top,width,height}).resize(size).png().toBuffer(),
    sharp(file.image).resize(size).png().toBuffer()
  ])
  file.preview={width,height,shownWidth:size}
  if(full){
    file.preview.skipped=reason
    file.preview.pageCrop=true
    view.warnings.push(reason+' Showing the page crop for visual inspection only.')
  }
  // Compare actual aspect ratios. Tiny previews can differ by a whole
  // CSS pixel through rounding. A wrapped or angled object may be deliberate.
  const stretch=width*h/(height*w)
  const mismatch=Math.min(width,height,w,h)>=32&&Math.max(stretch,1/stretch)>1.08
  if(mismatch){
    file.preview.aspectChange=true
    view.warnings??=[]
    view.warnings.push('Preview '+width+'×'+height+' and file '+w+'×'+h+' have different proportions. Check crops, type and placement in downloads.')
  }
  const note=mismatch?'different proportions':'both shown at '+size+'px'
  return [{buf:preview,label},{buf:print,label:w+'×'+h+' export · '+note}]
}

export async function outputs(rows,dir){
  const items=[],comparisons=[]
  let details=0
  const slots=rows.flat().reduce((n,{view:v})=>n+(v.download?(v.tracks?.preview?2:1):0),0)
  const maxCell=Math.min(680,Math.floor(14200/slots))
  for(const row of rows){
    const files=row.filter(v=>v.view.download)
    let previous
    for(const {view,tile} of files){
      const file=view.download
      let crops=[]
      if(files.length>1){
        const png=await readFile(file.image)
        if(previous){
          const {step:fromStep}=previous
          // Bound the total sheet height even on long journeys.
          const zoom=slots<=14&&details<6?async(...args)=>{crops=await detail(...args)}:undefined
          const diff=await changes(previous.png,png,zoom)
          file.pixels={fromStep,...diff}
          const {width,height,...result}=diff
          comparisons.push({width:view.width,fromStep,step:file.step,...result})
        }
        previous={step:file.step,png}
      }
      const p=file.pixels
      const note=p?' · '+(p.sizeChanged?'size changed':p.changed+' pixels changed'):''
      items.push({buf:tile.image,label:tile.label+'px · page'},
        {buf:file.image,label:file.format+(file.format==='svg'?'':' · '+file.width+'×'+file.height)+' · export'+note})
      if(crops.length){
        details++
        items.push(...crops.map((buf,i)=>({buf,label:view.width+'px · step '+(i?file.step:p.fromStep)+' · print detail'})))
      }
      if(view.tracks?.preview){
        const pair=await comparePreview(tile,view,view.tracks.preview,maxCell)
        if(pair)items.push(...pair)
        else view.warnings.push('Could not compare the preview. '+file.preview.skipped)
      }
    }
  }
  const path=join(dir,'downloads.webp')
  await save(path,await sheet(items,{width:1320,maxCell,bg:'#eee',webp:{quality:94,effort:1}}))
  return {downloads:path,...(comparisons.length&&{changes:comparisons})}
}
