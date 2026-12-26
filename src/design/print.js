import {join,parse,resolve} from 'node:path'
import {mkdir,readFile,lstat} from 'node:fs/promises'
import sharp from 'sharp'
import {labelSvg,opaqueGrid} from '../core/image.js'
import {across,newRun,persist,save} from './frames.js'
import {lift,separate,light} from './model/plates.js'
import {paper} from './model/paper.js'

export function rgb(s){
  if(!/^#?(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(s))throw Error('Use a hex colour such as #153073.')
  const code=s.replace('#','')
  return (code.length===3?code.replace(/./g,c=>c+c):code).match(/../g).map(c=>parseInt(c,16))
}

export async function input(file){
  const size=await lstat(file).catch(()=>null)
  if(!size?.isFile()||size.size>24*1024**2)throw Error('Use local image files up to 24 MiB each.')
  return readFile(file)
}

async function source(buf){
  if(!(buf.toString('hex',0,8)==='89504e470d0a1a0a'||buf.toString('hex',0,3)==='ffd8ff'||
      (buf.toString('latin1',0,4)==='RIFF'&&buf.toString('latin1',8,12)==='WEBP')))
    throw Error('Use a JPEG, PNG or WebP.')
  const decoder=sharp(buf,{limitInputPixels:36e6})
  const meta=await decoder.metadata()
  if((meta.pages||1)>1||!['jpeg','png','webp'].includes(meta.format))
    throw Error('Use a still JPEG, PNG or WebP.')
  const {data,info:{width,height}}=await decoder.rotate().resize(1800,1800,{fit:'inside',withoutEnlargement:true})
    .toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  if(width<4||height<4)throw Error('Choose an image at least four pixels across on both axes.')
  return {data,width,height,jpeg:meta.format==='jpeg'}
}
const cell=328,row=334,pad=10
const raster=({data,width,height})=>sharp(data,{raw:{width,height,channels:4}})

export async function printArt(lib,files,{ground='auto',ink='#152237',out,fields,compose,svg,buffers}){
  if(files.length<1||files.length>8)throw Error('Choose one to eight local files after --art.')
  const color=rgb(ink)
  if(out!==undefined&&(!out.trim()||await lstat(resolve(out)).catch(()=>null)))throw Error('Use a new directory for --out.')
  if(!['keep','auto','paper'].includes(ground))ground=rgb(ground)
  const {dir,id}=await newRun(lib,'a')
  const dest=out===undefined?dir:resolve(out)
  const board=join(dir,'proof.webp'),path=join(dir,'art.json')
  const preview=light(color)>150?'#26303d':'#f4ebdc'
  const quick=out===undefined&&fields?.trim()==='board'
  const tiles=[],items=[],exports=[]
  for(const [index,file] of files.entries()){
    const src=await source(buffers?.[index]??await input(file))
    const cut=ground==='paper'?paper(src.data,src.width,src.height):lift(src.data,src.width,src.height,ground,src.jpeg)
    const subject=cut||src
    const {left=0,top=0,width,height}=subject
    const reverse=cut?.ground&&light(cut.ground)<122
    const {wash,screen,solid,mark,hatch}=svg?await (await import('./model/relief.js')).relief(subject,color,reverse):
      separate(subject,color,reverse)
    const name=(index+1)+'-'+(parse(file).name.replace(/[^\w-]+/g,'-').slice(0,38)||'art')
    const columns=[['source',src],['cut',subject],...svg?[['mark',mark],['hatch',hatch]]:
      [['ink',{data:wash,width,height}],['screen',{data:screen,width,height}]]]
    // Complete one source before decoding the next. Two columns at a
    // time overlap the ink encodes while bounding active image buffers.
    const plates=await across([...columns.entries()],async ([col,[kind,image]])=>{
      const x=pad+col*cell,y=pad+index*row
      const title=!image?'No contours':col===0?name:col===1&&!cut?'Full frame':kind==='screen'&&solid?'Solid ink':kind
      tiles.push({input:labelSvg(title,cell-pad),left:x,top:y})
      if(!image)return
      const vector=svg&&col>=2
      const {data,info}=await (vector?sharp(image):raster(image)).resize(cell-pad,row-26-pad,{fit:'inside'})
        .flatten({background:col>=2?preview:col? '#c8c5b8':'#eee'}).raw().toBuffer({resolveWithObject:true})
      tiles.push({input:data,raw:{width:info.width,height:info.height,channels:3},left:x+Math.floor((cell-pad-info.width)/2),
        top:y+26+Math.floor((row-26-pad-info.height)/2)})
      if(quick||svg&&col<2||!col||kind==='cut'&&!cut&&!compose||kind==='screen'&&solid)return
      const asset=kind==='cut'&&!cut?'photo':kind,key=name+'-'+asset+(vector?'.svg':'.webp')
      const imageBytes=vector?image:await raster(image).webp(col===1?{quality:92,effort:1}:{lossless:true,quality:8,effort:0}).toBuffer()
      const path=join(dest,key)
      if(out===undefined)await save(path,imageBytes)
      else exports.push([path,imageBytes])
      return [asset,path]
    },2)
    const outputs=Object.fromEntries(plates.filter(Boolean))
    items.push({name,file,source:[src.width,src.height],crop:[left,top,width,height],ground:cut?.ground||null,
      reverse:!!reverse,solid,outputs})
  }
  const grid=await opaqueGrid({width:pad+4*cell,height:pad+items.length*row,background:'#242426'},tiles)
  await save(board,await grid.webp({quality:93,effort:1}).toBuffer())
  if(quick)return {report:{board},summary:board}
  if(out!==undefined){
    // Finish all processing before exporting. Never replace an existing directory.
    await mkdir(dest,{mode:0o700}).catch(e=>{throw Error('Use a new directory under an existing parent for --out ('+e.code+').')})
    for(const [file,bytes] of exports)await save(file,bytes)
  }
  const limit=svg?'Inspect fine detail and detached shapes. To recolour, change fill on the SVG.':
    'Compare edges and detail against source. Similar colours can lose detail. Use --ground keep for the full frame.'
  const report={format:'magpie/art@1',id,board,ink:color,items,path,limit}
  await persist(path,report)
  const summary=[board,...items.map(i=>i.name+' · '+i.crop[2]+'×'+i.crop[3]+' · '+
    Object.keys(i.outputs).join(', ')+(i.reverse?' · reversed light on dark':'')),
    (svg?'SVG files  ':'WebP files  ')+dest,limit,path].join('\n')
  return {report,summary}
}
