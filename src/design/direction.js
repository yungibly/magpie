import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {readdir, lstat} from 'node:fs/promises'
import {parseWidths,safeId,screenshot} from './library.js'
import {across,folder,readRecord,persist} from './frames.js'

const facets=['type','layout','media','palette']
const time = value => {
  if(value!==undefined && !/^\d{1,5}$/.test(value))throw Error('--wait takes milliseconds.')
  const ms=Number(value||0)
  if(ms>10000)throw Error('Wait up to 10000 ms.')
  return ms
}
const useful = notes => [...new Set(notes.filter(s=>!s.startsWith('Background images, gradients')))]
const heightAt = w => w<=500?844:900

// Immutable captures can be remixed hundreds of times. Hash both inputs so
// replacing a frame on disk never silently reuses its old measurements.
async function measured(lib,sample,ref) {
  const pixels=await screenshot(lib,ref,sample)
  const id=createHash('sha256').update('structure-v1').update(pixels)
    .update(JSON.stringify([sample.width,sample.height,sample.boxes])).digest('hex')
  const path=join(await folder(lib.root,'analysis'),id+'.json')
  const hit=await readRecord(path,65536).catch(()=>null)
  if(hit?.width===sample.width && hit?.height===sample.height && hit.layout && hit.media && hit.palette)
    return hit
  const {structure}=await import('./model/structure.js')
  const result=await structure(sample,pixels)
  await persist(path,result).catch(e=>{if(e.code!=='EEXIST')throw e})
  return result
}

export async function reference(lib,ctx,connect) {
  const {args:[url],flags:f}=ctx
  if(!url) {
    if(f.as)throw Error('Provide a URL to save a reference.')
    const studies=(await readdir(lib.sources,{withFileTypes:true})).filter(s=>s.isDirectory()&&safeId(s.name)).map(s=>s.name).sort()
    return {studies}
  }
  if(f.as===undefined){
    if(/[./:]/.test(url))throw Error('Use magpie reference URL --as NAME.')
    return direction(lib,ctx)
  }
  if(!safeId(f.as))throw Error('Use --as with 1–64 letters, digits, underscores or dashes.')
  if(await lstat(join(lib.sources,f.as)).catch(()=>null))throw Error('This reference exists. Choose a new name.')
  const widths=parseWidths(f.widths),waitMs=time(f.wait)
  const {observePage}=await import('./capture.js')
  const shared=await connect()
  const samples=await across(widths,width=>observePage({url,width,height:heightAt(width),theme:f.theme,waitMs},null,shared),2)
  await lib.put(f.as,samples)
  return direction(lib,{args:[f.as],flags:f})
}

export async function direction(lib,{args,flags:f}) {
  const choices=new Map()
  for(const id of args) choices.set(id,facets)
  for(const pair of f.take||[]) {
    const [key,id,...extra]=pair.split('=')
    if(!facets.includes(key)||!safeId(id)||extra.length)throw Error('Use --take '+facets.join('|')+'=NAME.')
    choices.set(id,[...new Set([...(choices.get(id)||[]),key])])
  }
  if(!choices.size||choices.size>8)throw Error('Choose 1–8 references. Run magpie reference to list studies.')
  const sources=[]
  for(const [id,take] of choices) {
    if(!safeId(id))throw Error('Expected a saved reference name.')
    const main=await lib.get(id)
    const widths=parseWidths(f.widths??[main.width,...(main.responsive||[]).map(r=>r.width)].join(','))
    const views=await across(widths,async w=>{
      const ref=id+':'+w
      const sample=await lib.get(ref)
      const frame=await measured(lib,sample,ref)
      return {width:w,height:frame.height,image:sample.imagePath,...Object.fromEntries(take.map(k=>[k,frame[k]])),warnings:useful(sample.warnings||[])}
    },2)
    sources.push({id,take,views})
  }
  return {format:'magpie/direction@1',goal:f.goal,sources,
    limit:'Estimated contrast and flat regions describe a frame. Overlays, offscreen crops and animation can change which elements actually show.'}
}

export async function tour(lib,{args:[url],flags:f},connect) {
  const {journey}=await import('./journey.js')
  return journey(lib,{url,...f,waitMs:time(f.wait)},await connect())
}

function describeFrame(v) {
  const {type:t,layout:l,media,palette}=v
  const lines=[v.width+'×'+v.height+'   '+v.image]
  if (t) {
    lines.push('  Type   '+t.px+'px '+t.face+' '+t.weight+' · '+t.leading+' line · '+t.tracking+'em · '+t.id+' at '+t.rect+
      (t.pieces>1?' · '+t.pieces+' boxes at this size':'')+(t.ratio?' · '+t.ratio+'× smaller-text median':''))
    if(t.headingPx)lines.push('  Largest heading is only '+t.headingPx+'px. Check the lettering in the image.')
  } else if(t===null)lines.push('  No measurable text in the frame. Check the artwork.')
  if(l)lines.push('  Space  '+l.quiet+'% low detail · largest quiet rectangle in % ['+(l.open||'none')+'] · contrast top/middle/bottom '+(l.contrastByThird?.join('/')||'none')+
    (l.layers.length?' · '+l.layers.map(b=>b.role+' '+b.id+' '+b.percent+'%'+(b.uncertain?'?':'')).join(', '):''))
  if(media) lines.push('  Media  '+(media.map(b=>b.role+' '+b.id+' ['+b.rect+'] '+b.percent+'%'+(b.bounds?' cropped from ['+b.bounds+']':'')).join(' · ')||'No large media element. Check the background.'))
  if(palette)lines.push('  Paint  '+palette.map(c=>c.hex+' '+c.percent+'%').join(' · '))
  if(v.findings?.length)lines.push('  Check  '+v.findings.map(i=>i.kind+' '+(i.el||'')).join(' · '))
  return [...lines,...v.warnings.map(s=>'  ! '+s)].join('\n')
}

export function describe(result) {
  if(result.studies)return result.studies.join('\n')||'No studies. Use magpie reference URL --as NAME.'
  return [result.goal,result.board,result.glance,...result.sources.flatMap(s=>['\n'+s.id,...s.views.map(describeFrame)]),
    ...(result.observations||[]),result.limit,result.path].filter(Boolean).join('\n')
}
