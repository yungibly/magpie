import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {readdir, lstat,rename} from 'node:fs/promises'
import {parseWidths,safeId,studyId,screenshot} from './library.js'
import {across,folder,readRecord,persist,newRun,save} from './frames.js'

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
async function measured(lib,sample,pixels) {
  const id=createHash('sha256').update('structure-v4').update(pixels)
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

// Saved views are immutable. Key the sheet by the actual input bytes,
// order, dimensions and labels so repeated consultations reuse one file.
// Cropped regions and live builds get fresh output directories.
async function cachedSheet(lib,rows,hashes) {
  const key=rows.map(({id,take,views})=>[id,take,views.map(v=>[v.width,v.height,hashes.get(v.image),...(v.capture?.recovery?[true]:[])])])
  const digest=createHash('sha256').update(JSON.stringify(['contact-v2',key])).digest('hex')
  const dir=await folder(lib.root,'analysis')
  const path=join(dir,digest+'.png')
  const found=await lstat(path).catch(()=>null)
  if(found?.isFile()&&found.size>0)return path
  if(found)throw Error('Invalid cached sheet.')
  const {contact}=await import('./board.js')
  const tmp=join(dir,'.'+randomUUID())
  await save(tmp,await contact(rows))
  await rename(tmp,path)
  return path
}

export async function reference(lib,ctx,connect) {
  const {args:[url],flags:f}=ctx
  if(f.wheel!==undefined&&(!f.as||!f.stops||f.early||!/^\d{2,5}$/.test(f.wheel)||+f.wheel<100||+f.wheel>16000))
    throw Error('Use --wheel 100–16000 with --as and --stops, without --early.')
  if(f.early&&(!f.as||!f.stops||f.stops.includes(',')))throw Error('Use --early on a fresh reference with one --stops percentage.')
  if(!url) {
    if(f.as)throw Error('Provide a URL to save a reference.')
    const studies=(await readdir(lib.sources,{withFileTypes:true})).filter(s=>s.isDirectory()&&safeId(s.name)).map(s=>s.name).sort()
    return {studies}
  }
  if(f.as===undefined){
    const pair=/^([^:]+):(\d{3,4})$/.exec(url)
    if(pair&&studyId(pair[1])){
      if(f.widths!==undefined)throw Error('Choose one width in the name or use --widths.')
      return direction(lib,{args:[pair[1]],flags:{...f,widths:pair[2]}})
    }
    if(/[./:]/.test(url))throw Error('Use magpie reference URL --as NAME.')
    const study=await lib.get(url)
    return direction(lib,{...ctx,args:[url,...(study.stops||[]).map(s=>url+'@'+s)]})
  }
  if(!safeId(f.as))throw Error('Use --as with 1–64 letters, digits, underscores or dashes.')
  if(await lstat(join(lib.sources,f.as)).catch(()=>null))throw Error('This reference exists. Choose a new name.')
  const widths=parseWidths(f.widths),waitMs=time(f.wait)
  const stops=f.stops===undefined?[]:f.stops.split(',').map(Number)
  if(stops.length>4||stops.some((n,i)=>!Number.isInteger(n)||n<1||n>100||i&&n<=stops[i-1])||widths.length*(stops.length+1)>16)
    throw Error('Use up to four increasing scroll percentages between 1 and 100, up to 16 frames overall.')
  const {observePage}=await import('./capture.js')
  const shared=await connect()
  const samples=await across(widths,width=>observePage({url,width,height:heightAt(width),theme:f.theme,waitMs,stops,early:f.early,crops:f.crops,
    wheel:f.wheel===undefined?undefined:+f.wheel},null,shared),2)
  await lib.put(f.as,samples)
  return direction(lib,{args:[f.as,...stops.map(s=>f.as+'@'+s)],flags:f})
}

export async function direction(lib,{args,flags:f}) {
  const choices=new Map()
  for(const id of args) choices.set(id,facets)
  for(const pair of f.take||[]) {
    const [key,id,...extra]=pair.split('=')
    if(!facets.includes(key)||!studyId(id)||extra.length)throw Error('Use --take '+facets.join('|')+'=NAME.')
    choices.set(id,[...new Set([...(choices.get(id)||[]),key])])
  }
  if(!choices.size||choices.size>8)throw Error('Choose 1–8 references. Run magpie reference to list studies.')
  if(f.crop&&f.against)throw Error('Compare whole frames with --against, or omit it to inspect a cropped region.')
  const cutting=f.crop?await import('./region.js'):null
  const regions=cutting?.crops(f.crop,choices)
  const output=(regions||f.board&&f.against)?await newRun(lib,'d'):null
  const hashes=new Map()
  // A caller fetching images will not read the contrast map or palette.
  // Keep every immutable capture so a later direction can measure it.
  const imagesOnly=!f.against&&f.fields&&f.fields.split(',').every(k=>
    /^(?:format|goal|board|limit|sources\.(?:\*|\d+)\.(?:id|take|views\.(?:\*|\d+)\.(?:width|height|image|warnings)))$/.test(k))
  const sources=[]
  for(const [id,take] of choices) {
    if(!studyId(id))throw Error('Expected a saved reference name.')
    const main=await lib.get(id)
    const widths=parseWidths(f.widths??[main.width,...(main.responsive||[]).map(r=>r.width)].join(','))
    const views=await across(widths,async w=>{
      const ref=id+':'+w
      const sample=await lib.get(ref)
      const piece=regions?.has(id)?await cutting.region(lib,sample,ref,regions.get(id),output.dir):null
      const pixels=piece?null:await screenshot(lib,ref,sample)
      if(f.board&&!output)hashes.set(sample.imagePath,createHash('sha256').update(pixels).digest('hex'))
      const frame=piece?.frame||(imagesOnly?{}:await measured(lib,sample,pixels))
      return {width:w,height:sample.height,image:piece?.image||sample.imagePath,patch:piece?.patch,offset:sample.offset,requestedY:sample.requestedY,capture:sample.capture,
        ...(sample.hasSettled&&{settledImage:sample.settledPath}),
        ...(!piece&&take.includes('media')&&sample.crops?{crops:sample.crops}:{}),
        ...Object.fromEntries(take.map(k=>[k,frame[k]])),warnings:useful(sample.warnings||[])}
    },2)
    sources.push({id,take,views})
  }
  let board
  const challenge=f.against?await (await import('./transfer.js')).compareDirection(lib,sources,f.against):{}
  if(f.board&&!output) board=await cachedSheet(lib,sources,hashes)
  else if(f.board) {
    const {contact}=await import('./board.js')
    const {dir}=output
    const rows=challenge.target?[...sources,challenge.target]:sources
    await save(board=join(dir,'board.png'),await contact(rows))
  }
  return {format:'magpie/direction@1',goal:f.goal,sources,board,...challenge,
    limit:'Estimated contrast and flat regions describe a frame. Transparent pixels are shown over white. Overlays, offscreen crops and animation can change which elements actually show.'}
}

export async function tour(lib,{args:[url],flags:f},connect) {
  const {journey}=await import('./journey.js')
  return journey(lib,{url,...f,waitMs:time(f.wait)},await connect())
}

const finding=f=>f.kind==='img-stretched'?'image fit (verify by eye)':f.kind
function describeFrame(v,short,tour) {
  const {type:t,layout:l,media,palette}=v
  const travel=v.capture?.travel
  const motion=travel?.kind==='wheel'?' · wheel input '+travel.sent+'px':
    travel?.kind==='panel'?' · panel '+travel.actual+'px':''
  if(short) {
    const metrics=tour?[]:[
      t?t.px+'px '+t.face+(t.ratio?' '+t.ratio+'×':''):t===null?'no measured type':null,
      l&&l.quiet+'% quiet',media?.[0]&&media[0].role+' '+media[0].percent+'%',
      palette?.slice(0,3).map(p=>p.hex).join(' '),v.patch&&'patch '+v.patch]
    const row=[v.width+'px'+(v.offset?' +'+v.offset:'')+motion,...metrics,
      l?.alternate&&'similar peaks at '+l.hotspot+' & '+l.alternate.at,
      v.findings?.length&&[...new Set(v.findings.map(finding))].join(', ')]
    const details=[...(v.coverage||[]),v.cropSheet,v.settledImage&&'  Collapsed view  '+v.settledImage,
      ...(v.crops||[]).filter(c=>c.inView||c.visible&&(c.visible[2]<100||c.visible[3]<100))
        .map(c=>'  '+c.selector+' · visible source % ['+c.visible+']'+
          (c.inView?' · in viewport after clipping ≈ ['+c.inView+']':'')),
      ...v.warnings.map(s=>'  ! '+s)].filter(Boolean)
    if(tour&&!v.offset&&!row.slice(1).some(Boolean)&&!details.length)return ''
    return ['  '+row.filter(Boolean).join(' · '),...details].join('\n')
  }
  const lines=[v.width+'×'+v.height+(v.patch?' patch ['+v.patch+']':'')+(v.offset!==undefined?' at '+v.offset+'px':'')+
    (v.requestedY!==undefined?' (requested '+v.requestedY+'px)':'')+motion+'   '+v.image]
  if(v.settledImage)lines.push('  Collapsed view  '+v.settledImage)
  if (t) {
    lines.push('  Type   '+t.px+'px '+t.face+' '+t.weight+' · '+t.leading+' line · '+t.tracking+'em · '+t.id+' at '+t.rect+
      (t.pieces>1?' · '+t.pieces+' boxes at this size':'')+(t.ratio?' · '+t.ratio+'× smaller-text median':''))
    if(t.block)lines.push('  Inside '+t.block.role+' '+t.block.id+' at '+t.block.rect)
    if(t.headingPx)lines.push('  Largest heading is only '+t.headingPx+'px. Check the lettering in the image.')
  } else if(t===null)lines.push('  No measurable text in the frame. Check the artwork.')
  if(l)lines.push('  Space  '+l.quiet+'% low detail · largest quiet rectangle in % ['+(l.open||'none')+'] · contrast top/middle/bottom '+(l.contrastByThird?.join('/')||'none')+
    (l.layers.length?' · '+l.layers.map(b=>b.role+' '+b.id+' '+b.percent+'%'+(b.uncertain?'?':'')).join(', '):''))
  if(l?.alternate) lines.push('  Similar contrast peaks at '+l.hotspot+' and '+l.alternate.at+' ('+Math.round(l.alternate.relative*100)+'%). Check both.')
  if(media) lines.push('  Media  '+(media.map(b=>b.role+' '+b.id+' ['+b.rect+'] '+b.percent+'%'+(b.bounds?' cropped from ['+b.bounds+']':'')).join(' · ')||'No large media element. Check the background.'))
  if(palette)lines.push('  Paint  '+palette.map(c=>c.hex+' '+c.percent+'%').join(' · '))
  if(v.coverage)lines.push(...v.coverage.map(s=>'  Track  '+s))
  if(v.cropSheet)lines.push('  Crops  '+v.cropSheet)
  for(const [i,c] of (v.crops||[]).entries()){
    if(c.visible?.[2]===100&&c.visible[3]===100)continue
    lines.push('  Image  '+(i+1)+' · '+c.selector+' · '+c.fit+' '+c.position+' · '+
      (c.visible?'visible source % ['+c.visible+']':'unknown crop'))
  }
  if(v.findings?.length)lines.push('  Check  '+v.findings.map(i=>finding(i)+' '+(i.el||'')).join(' · '))
  return [...lines,...v.warnings.map(s=>'  ! '+s)].join('\n')
}

export function describe(result) {
  if(result.board&&!result.sources)return result.board
  if(result.studies)return result.studies.join('\n')||'No studies. Use magpie reference URL --as NAME.'
  const tour=result.format==='magpie/tour@1'
  return [result.id,result.goal,result.board,result.glance,result.map,result.key,result.pages!==result.board&&result.pages&&'Pages  '+result.pages,
    result.art&&'Source and actual views  '+result.art,
    result.details&&'Tracked details  '+result.details,
    result.film&&'Before, during and after  '+result.film,
    result.downloads&&'Pages and downloads  '+result.downloads,
    result.fullDir&&'Full PNGs for match  '+result.fullDir,
    tour&&result.sources[0].views.map(v=>v.width+'px'+(v.phone?' touch':'')).join(' · '),
    ...result.sources.flatMap(s=>[(tour?'':'\n')+s.id,...s.views.map(v=>{
      const p=v.download?.pixels
      const note=p?' · export preview vs step '+p.fromStep+' · '+(p.sizeChanged?'different dimensions':p.changed+' pixels changed'):''
      return describeFrame(v,!!result.board,tour)+note
    })]),
    result.board&&(result.path?'The saved report contains full measurements and image paths.':
      'Use direction with --json for full measurements and image paths.'),
    ...(result.observations||[]),result.limit,result.path].filter(Boolean).join('\n')
}
