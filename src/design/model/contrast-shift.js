// Compare where contrast is distributed, independently of its total energy.
// Soft boundaries keep a tiny movement across a grid line from counting as
// a jump to the next tile. This can't tell what the subject is.
export function distribution({heat,w,h}) {
  const cells=new Float64Array(64),regions=new Float64Array(9)
  let total=0
  const clamp=i=>Math.max(0,Math.min(7,i))
  for(let i=0;i<heat.length;i++){
    const v=heat[i]
    if(!(v>0))continue
    total+=v
    const x=(i%w+.5)/w,y=(Math.floor(i/w)+.5)/h
    regions[Math.floor(y*3)*3+Math.floor(x*3)]+=v
    const u=x*8-.5,t=y*8-.5,l=Math.floor(u),r=Math.floor(t)
    const a=clamp(r)*8,b=clamp(r+1)*8,f=u-l,g=t-r
    cells[a+clamp(l)]+=v*(1-f)*(1-g)
    cells[a+clamp(l+1)]+=v*f*(1-g)
    cells[b+clamp(l)]+=v*(1-f)*g
    cells[b+clamp(l+1)]+=v*f*g
  }
  if(total<1e-6)return null
  return {cells:cells.map(v=>v/total),regions:regions.map(v=>v/total)}
}

const zones=['upper left','upper centre','upper right','middle left','centre','middle right','lower left','lower centre','lower right']
export function shift(a,b) {
  if(!a||!b)return null
  const overlap=Math.round(100*a.cells.reduce((n,v,i)=>n+Math.min(v,b.cells[i]),0))
  const changes=b.regions.map((v,i)=>Math.round(100*(v-a.regions[i])))
  const point=value=>({region:zones[changes.indexOf(value)],points:value})
  const loss=Math.min(...changes),gain=Math.max(...changes)
  return {overlap,...(loss<0&&gain>0&&{less:point(loss),more:point(gain)})}
}

export function describeShift({width,from,to,contrast}){
  const label=width+'px · '+from+' → '+to+' · '
  if(!contrast)return label+'too little contrast to compare'
  const {overlap,less,more}=contrast
  return label+overlap+'% contrast overlap'+(less?' · '+less.region+' '+less.points+' pp · '+more.region+' +'+more.points+' pp':'')
}
