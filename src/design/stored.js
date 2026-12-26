import {join} from 'node:path'
import {parseWidths} from './library.js'
import {readRecord,across} from './frames.js'

// Numbering is variant, then state, then width. Do not trust image paths
// from a moved record. Reconstruct each filename from its position.
export async function variation(dir,id,pick){
  const r=await readRecord(join(dir,'variations.json')).catch(()=>null)
  const bad=()=>{throw Error('Invalid variation record '+id+'.')}
  if(r?.format!=='magpie/variations@1'||r.id!==id||!Array.isArray(r.variants)||!r.variants.length)bad()
  const variants=r.variants,first=variants[0]?.states
  if(!Array.isArray(first)||!first.length||!Array.isArray(first[0]?.views))bad()
  const sizes=parseWidths(first[0].views.map(v=>v?.width))
  if(sizes.length*first.length*variants.length!==r.visits||r.visits>24)bad()
  if(!variants[pick-1])throw Error('Choose alternative 1–'+variants.length+' of '+id+'.')
  const {states,values}=variants[pick-1]
  if(!Array.isArray(states)||states.length!==first.length||!values||typeof values!=='object'||Array.isArray(values))bad()
  const settings=Object.values(values)
  if(!settings.length||settings.length>2||settings.some(x=>typeof x!=='string'||x.length>24))bad()
  const mobile=first[0].views.some(v=>v.phone===true)
  const sources=states.map((state,i)=>{
    const {label,views}=state??{}
    const expected=String(pick)+(states.length>1?String.fromCharCode(65+i)+' ':'')
    if(typeof label!=='string'||!label.startsWith(expected)||label.length>28||
      (states.length===1?label!==expected:label===expected)||
      !Array.isArray(views)||views.length!==sizes.length)bad()
    const offset=((pick-1)*states.length+i)*sizes.length
    const slots=new Map()
    for(const [k,w] of sizes.entries()){
      const v=views[k],slot=offset+k+1
      if(v?.width!==w||v.height!==(w<=500?844:900)||v.phone!==(mobile&&w<768)||
        typeof v.image!=='string'||v.image.split(/[\\/]/).at(-1)!==w+'-'+slot+'.png'||
        !Array.isArray(v.warnings)||v.warnings.some(s=>typeof s!=='string')||v.download!==undefined)bad()
      slots.set(w,slot)
    }
    return {id:label.slice(expected.length)||'shot-1',title:label+' '+settings.join(' / '),step:i+1,views,slots}
  })
  return {dir,sizes,sources}
}

function pairs(a,b,requests){
  if(requests){
    const seen=new Set()
    return requests.map(s=>{
      const m=/^([1-9]),([1-9])$/.exec(s)
      if(!m||!a[m[1]-1]||!b[m[2]-1]||seen.has(s))
        throw Error('Use distinct --pair I,J positions starting at 1. Left has '+a.length+' stops, right has '+b.length+'.')
      seen.add(s)
      return [m[1]-1,m[2]-1]
    })
  }
  // Never silently pair the wrong visits. The shorter side may be a
  // subset of a longer tour. Repeated labels need explicit positions.
  const short=a.length<=b.length?a:b
  return short.map(({id})=>{
    const index=list=>list.findIndex(s=>s.id===id)
    if(typeof id!=='string'||!id||[a,b].some(list=>list.filter(s=>s.id===id).length!==1))
      throw Error('Match the saved labels or specify --pair 1,2 for the first left and second right capture.')
    return [index(a),index(b)]
  })
}

export async function compareStored(left,{against:right,widths,pair},read,frame){
  if(left===right)throw Error('Choose two different saved inputs.')
  const inputs=[left,right],sides=await Promise.all(inputs.map(read))
  const sizes=widths===undefined?sides[0].sizes:parseWidths(widths)
  if(sides.some(s=>sizes.some(w=>!s.sizes.includes(w))))
    throw Error('Use --widths to select sizes in both captures.')
  const matches=pairs(sides[0].sources,sides[1].sources,pair)
  if(matches.length*sizes.length>12)throw Error('Choose fewer widths or pairs for up to 24 frames.')
  const rows=[]
  for(const indices of matches){
    const scene=indices.map(i=>i+1).join(',')
    const sources=sides.map((s,i)=>s.sources[indices[i]])
    for(const width of sizes){
      const [a,b]=sources.map(s=>s.views.find(v=>v.width===width))
      if(!!a.phone!==!!b.phone)throw Error('Phone mode differs between saved views at '+width+'px.')
    }
    for(const [i,source] of sources.entries()){
      const stop=source.title||source.id||'shot-'+(indices[i]+1)
      const label='AB'[i]+' · '+stop+'   '+inputs[i]
      rows.push(await across(sizes,async w=>({
        kind:'saved',label,idea:inputs[i],scene,
        ...await frame(sides[i].dir,source,w,source.slots?.get(w))
      })))
    }
  }
  return {rows,visits:0}
}
