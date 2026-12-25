import {join,basename} from 'node:path'
import {readRecord} from './frames.js'

// Compare a chosen reference relationship to a rendered state, never to a
// target score. Source and build can legitimately have different purposes.
const round = n => Math.round(n*10)/10
const rectArea = r => r ? round(r[2]*r[3]/100) : 0
const fields = {
  type:[
    ['display to secondary type','×',v=>v.type?.ratio],
    ['display size / width','%',v=>v.type&&round(100*v.type.px/v.width)]
  ],
  layout:[
    ['low detail','%',v=>v.layout.quiet],
    ['largest quiet area','%',v=>rectArea(v.layout.open)],
    ['contrast in bottom third','%',v=>v.layout.contrastByThird?.[2]]
  ],
  media:[
    ['largest media box','%',v=>v.media[0]?.percent],
    ['top of that box','%',v=>v.media.length?round(100*v.media[0].rect[1]/v.height):null],
    ['source retained in largest image','%',v=>v.crops?.[0]?.visible?rectArea(v.crops[0].visible):null,true]
  ],
  palette:[
    ['dominant colour coverage','%',v=>v.palette[0]?.percent],
    ['second colour coverage','%',v=>v.palette[1]?.percent]
  ]
}
export function relate(sources,target) {
  const comparisons=[]
  for(const {id,take,views} of sources){
    const widths=views.map(v=>v.width).filter(w=>target.views.some(t=>t.width===w)).sort((a,b)=>b-a)
    if(!widths.length)throw Error(id+' has no widths in common with this tour. Measure at the same widths.')
    if(views.some(v=>widths.includes(v.width)&&(v.capture?.collapsed||v.capture?.moved||v.capture?.reflow||v.capture?.missed)))
      throw Error(id+' changed during capture or missed the requested section. Inspect it with direction before choosing another frame or width.')
    for(const facet of take)for(const [name,unit,read,optional] of fields[facet]){
      const values = data=>widths.map(w=>read(data.find(v=>v.width===w))??null)
      const ref=values(views),build=values(target.views)
      if(optional&&!ref.some((v,i)=>v!=null&&build[i]!=null))continue
      const delta=a=>a.length>1 && a.at(-1)!=null && a[0]!=null ? round(a.at(-1)-a[0]) : null
      const change=[delta(ref),delta(build)]
      const threshold=unit==='×' ? .5 : 3
      const opposed=change.every(n=>n!=null && Math.abs(n)>=threshold)&&change[0]*change[1]<0
      comparisons.push({source:id,facet,name,unit,widths,ref,build,opposed})
    }
  }
  return comparisons
}

export async function compareDirection(lib,sources,id) {
  const parts=/^(t-[a-zA-Z0-9]{6})(?::([1-9]\d?))?$/.exec(id)
  if(!parts)throw Error('Use --against TOUR or TOUR:N for its Nth recorded view.')
  const [,run,n='1']=parts
  const dir=join(lib.root,'reviews',run)
  const record=await readRecord(join(dir,'tour.json'))
  const state=record.sources?.[Number(n)-1]
  if(record.id!==run||record.format!=='magpie/tour@1'||!state)throw Error('No such stop in this tour.')
  const views=state.views.map(v=>{
    const file=basename(v.image)
    if(!/^\d{3,4}-\d{1,2}\.png$/.test(file))throw Error('Invalid tour file.')
    return {...v,image:join(dir,file)}
  })
  const target={id:'build '+n,take:[],views}
  const comparisons=relate(sources,target)
  const observations=['\nCheck against '+id+' · '+state.id]
  for(const c of comparisons){
    const fmt=xs=>xs.map(v=>v===null?'?':v+c.unit).join(' → ')
    observations.push(c.source+' · '+c.widths.join('/')+'px · '+c.name+'   '+fmt(c.ref)+'    build '+fmt(c.build)+
      (c.opposed?'   opposite reflow':''))
  }
  observations.push('Opposite changes are worth inspecting. Keep a departure that helps the task.')
  return {target,comparisons,observations}
}
