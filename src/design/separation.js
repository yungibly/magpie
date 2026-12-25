import {nearestInk} from './model/clearance.js'

const round=x=>Math.round(x*100)/100
export function separation({width,height,tests,masks}) {
  const [a,b]=tests.map(t=>t.rect)
  const x=Math.max(0,b[0]-a[0]-a[2],a[0]-b[0]-b[2])
  const y=Math.max(0,b[1]-a[1]-a[3],a[1]-b[1]-b[3])
  const boxGap=round(Math.hypot(x,y))
  const partial=[a,b].some(([x,y,w,h])=>x<0||y<0||x+w>width||y+h>height)
  const summary=['Layout box gap '+boxGap+'px. Distances below use visible changes in this viewport.']
  if(partial)summary.push('At least one box is clipped by the viewport. Offscreen pixels were excluded.')
  const samples=[]
  const report={boxGap,partial,summary,samples}
  if(tests.some((t,i)=>t.state!=='observed'||!masks[i]||t.unstable)){
    summary.push('Unknown separation. Both layers need a visible change and a stable replay.')
    return report
  }
  for(const threshold of [8,48]){
    const hit=nearestInk(masks[0],masks[1],width,height,threshold)
    const text='At ≥'+threshold+' channel levels · '
    if(!hit){
      samples.push({threshold,gap:null})
      summary.push(text+'no measurable pair.')
      continue
    }
    const gap=round(hit.gap)
    samples.push({threshold,...hit,gap})
    summary.push(text+gap+'px apart at '+hit.from.join(',')+' and '+hit.to.join(',')+
      (hit.overlap?' · '+hit.overlap+' shared pixels':''))
  }
  return report
}
