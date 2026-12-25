import {parseWidths,studyId} from './library.js'

// Sheets show every shared capture. Tours keep their usual viewport order
// and number of visits whenever all references support the default pair.
export async function commonWidths(lib,{ref=[],widths},{preferDefaults=false}={}) {
  const requested=parseWidths(widths)
  if(!ref.length)return requested
  if(ref.some(id=>!studyId(id)))throw Error('Use a reference name or NAME@35.')
  const lists=await Promise.all(ref.map(async id=>{
    const sample=await lib.get(id)
    return parseWidths([sample.width,...(sample.responsive||[]).map(r=>r.width)])
  }))
  const shared=lists[0].filter(w=>lists.every(list=>list.includes(w)))
  if(!shared.length){
    const available=ref.map((id,i)=>id+' has '+lists[i].join('px, ')+'px').join('. ')
    throw Error('Choose references that share a captured width. '+available+'.')
  }
  const missing=requested.find(w=>!shared.includes(w))
  if(widths!==undefined){
    if(missing){
      const id=ref[lists.findIndex(list=>!list.includes(missing))]
      throw Error(id+' has no '+missing+'px frame. Use the available widths with --widths '+shared.join(',')+'.')
    }
    return requested
  }
  return preferDefaults&&!missing?requested:shared
}
