import {join} from 'node:path'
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

export async function outputs(rows,dir){
  const items=[]
  for(const row of rows)for(const {view,tile} of row){
    const file=view.download
    if(!file)continue
    items.push({buf:tile.image,label:tile.label+'px · page'},
      {buf:file.image,label:file.format+(file.format==='svg'?'':' · '+file.width+'×'+file.height)+' · export'})
  }
  const path=join(dir,'downloads.webp')
  await save(path,await sheet(items,{width:1320,maxCell:Math.min(680,Math.floor(14800/items.length*2)),bg:'#eee',webp:{quality:94,effort:1}}))
  return path
}
