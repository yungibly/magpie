import {join} from 'node:path'
import {across,save} from './frames.js'
import {contact} from './board.js'
import {reference} from './proof.js'
import {read} from './tracing.js'
import {paintField} from './model/attention-field.js'
import {distribution,shift} from './model/contrast-shift.js'

// Compare a single compositional decision at one consistent scale.
// Later axes and the visitor choice stay fixed at their first setting.
export async function prepare(lib,refs,widths,[primary,secondary]){
  const ids=primary.values.map((_,i)=>i*(secondary?.values.length||1))
  if((refs.length+ids.length)*widths.length>24)
    throw Error('Pick fewer widths for a lineup of up to 24 frames.')
  const originals=[],warnings=[]
  for(const ref of refs){
    const group=await across(widths,w=>reference(lib,ref,w))
    for(const v of group)for(const note of v.warnings)warnings.push(ref+' · '+v.width+'px · '+note)
    originals.push(group)
  }
  return async (variants,dir)=>{
    const rows=[],changes=[]
    for(const [j,w] of widths.entries()){
      const views=ids.map(i=>({
        ...variants[i].states[0].views[j],label:(i+1)+'   '+variants[i].values[primary.key]
      }))
      const samples=await across(views,async v=>distribution(paintField(await read(v))))
      for(let n=1;n<ids.length;n++)for(let k=0;k<n;k++){
        const contrast=shift(samples[k],samples[n])
        changes.push({width:w,from:ids[k]+1,to:ids[n]+1,contrast})
      }
      rows.push({scene:true,take:[],views:[...originals.map(list=>list[j]),...views]})
    }
    const lineup=join(dir,'lineup.webp')
    await save(lineup,await contact(rows,true))
    for(const {from,to,width} of changes){
      if(width!==widths[0])continue
      const pair=changes.filter(c=>c.from===from&&c.to===to)
      if(pair.every(c=>c.contrast?.overlap>=85))warnings.push(from+' and '+to+' put contrast in much the same places. If exploring new compositions, try moving a major part or changing its role.')
    }
    const note='First choice, varying '+primary.key+' only. Compare the relationships at each width. Contrast overlap measures position. Judge quality from the drawings.'
    return {lineup,changes,note,references:refs,warnings}
  }
}
