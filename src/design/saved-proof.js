import {lstat,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {readRecord,across} from './frames.js'
import {parseWidths} from './library.js'
import {localURL} from './prove.js'
import {collectProof,proofScenes} from './proof.js'
import {fit} from './handoff.js'

const name=path=>typeof path==='string'?path.split(/[\\/]/).at(-1):''

// Paths in tour.json may belong to another machine. Only the step number
// survives. Rebuild every filename inside this project's saved tour.
async function local(lib,id,kind){
  const root=join(lib.root,'reviews'),dir=join(root,id)
  for(const path of [root,dir])if(!await lstat(path).then(s=>s.isDirectory(),()=>false))
    throw Error('No local '+kind+' '+id+' in this project.')
  return dir
}

async function tour(lib,id){
  if(typeof id!=='string'||!/^t-[a-zA-Z0-9]{6}$/.test(id))throw Error('Use --against with a saved tour ID such as t-ABCDEF.')
  const dir=await local(lib,id,'tour')
  const record=await readRecord(join(dir,'tour.json')).catch(()=>null)
  const sources=record?.sources,first=sources?.[0]?.views
  if(record?.format!=='magpie/tour@1'||record.id!==id||!Array.isArray(sources)||sources.length>8||
    !Array.isArray(first)||first.length>6||first.length*sources.length>24)
    throw Error('Invalid saved tour '+id+'.')
  const sizes=parseWidths(first.map(v=>v?.width)),mobile=first.some(v=>v.phone===true)
  let previous=0
  for(const source of sources){
    const views=source?.views
    const step=Number(/-([1-9]\d?)\.png$/.exec(name(views?.[0]?.image))?.[1])
    if(!Array.isArray(views)||views.length!==sizes.length||!(step>previous&&step<=24))
      throw Error('Inconsistent steps in saved tour '+id+'.')
    previous=step
    for(const [i,width] of sizes.entries()){
      const v=views[i],stem=width+'-'+step,download=v?.download
      if(v?.width!==width||v.height!==(width<=500?844:900)||(v.phone??false)!==(mobile&&width<768)||
        name(v.image)!==stem+'.png'||!!download!==!!views[0].download||
        download!==undefined&&(download?.step!==step||name(download.image)!==stem+'-export.png')||
        v.warnings!==undefined&&(!Array.isArray(v.warnings)||v.warnings.some(w=>typeof w!=='string')))
        throw Error('Inconsistent saved frame '+stem+'.png.')
    }
    source.step=step
  }
  return {dir,sources,sizes,mobile}
}

async function frame(dir,{step,views},width,slot=step){
  const {height,phone,download,warnings=[]}=views.find(v=>v.width===width)
  const file=width+'-'+slot+(download?'-export.png':'.png'),path=join(dir,file)
  const info=await lstat(path).catch(()=>null)
  if(!info?.isFile()||info.size>16000000)throw Error('Expected a local PNG up to 16 MB for '+file+'.')
  const image=await readFile(path)
  if(image.length<33||image.toString('hex',0,8)!=='89504e470d0a1a0a')throw Error('Invalid saved PNG '+file+'.')
  const w=image.readUInt32BE(16),h=image.readUInt32BE(20)
  if(download?(!w||!h||w>1800||h>1800):w!==width||h!==height)
    throw Error('Invalid PNG dimensions for '+file+'.')
  return {width,height,image:download?await fit(image,width,height):image,view:{step,...(phone&&{phone})},warnings}
}

export async function savedProof(lib,[file],options,connect){
  if(/^(?:v-[a-z0-9]{6}(:\d+)?|t-[a-z0-9]{6})$/i.test(file)){
    const {variation,compareStored}=await import('./stored.js')
    async function read(id){
      const choice=/^(v-[A-Za-z0-9]{6}):([1-9]\d?)$/.exec(id)
      if(choice)return variation(await local(lib,choice[1],'study'),choice[1],Number(choice[2]))
      if(/^v-/.test(id))throw Error('Add the alternative number to the study ID, e.g. v-ABCDEF:2.')
      const t=await tour(lib,id)
      return {...t,sources:t.sources.map(({id,step,views})=>({id,step,views}))}
    }
    return compareStored(file,options,read,frame)
  }
  if(options.pair)throw Error('Use --pair here with two saved records.')
  const {dir,sources,sizes,mobile}=await tour(lib,options.against)
  const widths=options.widths===undefined?sizes:parseWidths(options.widths)
  if(widths.some(w=>!sizes.includes(w)))throw Error('Choose saved widths from --widths '+sizes.join(',')+'.')
  if(options.mobile!==undefined&&options.mobile!==mobile&&widths.some(w=>w<768))
    throw Error('Phone mode differs from this tour. Omit --mobile or --no-mobile to match it.')
  const target=localURL(file)
  if(target.protocol!=='file:'||!/\.html?$/i.test(target.pathname)||!(await lstat(target)).isFile())
    throw Error('Use --against with a local HTML sketch.')
  const sketch=await collectProof(lib,[file],{...options,widths,mobile,ref:[],follow:true,png:true},connect)
  const {scenes}=proofScenes(sketch),used=new Set(),rows=[]
  for(const scene of scenes){
    const matches=sources.filter((s,i)=>s.id===scene||scene==='shot-'+(i+1))
    if(matches.length!==1)throw Error((matches.length?'Ambiguous':'Unknown')+' data-scene="'+scene+
      '". Use a unique saved label or capture number, e.g. shot-1.')
    const [source]=matches
    if(used.has(source))throw Error('Use each saved capture only once. Check data-scene="'+scene+'".')
    used.add(source)
    rows.push(...sketch.rows.filter(([v])=>v.scene===scene))
    rows.push(await across(widths,async w=>({
      kind:'saved',label:'saved / '+scene,idea:options.against,scene,...await frame(dir,source,w)
    })))
  }
  return {rows,visits:sketch.visits}
}
