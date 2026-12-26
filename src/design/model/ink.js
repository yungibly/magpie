// Drawing primitives. Copy this module with your site, no runtime dependency.
// const d=stroke([[10,60,0],[80,30,1],[140,55,.6],[200,10,0]],{width:27})
// Set the SVG path's d attribute or ctx.fill(new Path2D(d)). Work in drawing units.
// Coordinates are [x,y,pressure]. Pressure is optional, 1 means full width.
// A curve can also be a function of t from 0 to 1.

function random(seed){
  let n=seed>>>0
  return ()=>((n=(Math.imul(1664525,n)+1013904223)>>>0)/4294967296-.5)
}

function span(v,max){
  if(!Number.isInteger(v)||v<1||v>max)throw Error('Expected a count from 1 to '+max)
  return v
}

function point(p){
  const [x,y,pressure=1]=p
  if(![x,y,pressure].every(Number.isFinite))throw Error('Expected [x,y,pressure] with finite coordinates.')
  return [x,y,Math.max(0,pressure)]
}

// Interpolate anchors with matching tangents. A flat section retains its
// pressure. Pressure cannot overshoot either of the neighbouring anchors.
function sampler(curve){
  if(typeof curve==='function')return t=>point(curve(t))
  if(!Array.isArray(curve)||curve.length<2)throw Error('Use two or more points or a function.')
  const p=curve.map(point).filter(([x,y],i,list)=>{
    const next=list[i+1]
    return !next||next[0]!==x||next[1]!==y
  })
  const n=p.length-1
  if(!n)return ()=>p[0]
  return t=>{
    const i=Math.min(n-1,Math.floor(t*n)),u=t*n-i
    const a=p[Math.max(i-1,0)],b=p[i],c=p[i+1],d=p[Math.min(n,i+2)]
    const h=u*u*(3-2*u)
    const at=k=>b[k]+(c[k]-b[k])*h+u*(1-u)*((1-u)*(c[k]-a[k])-u*(d[k]-b[k]))/2
    return [at(0),at(1),b[2]+(c[2]-b[2])*h]
  }
}

// Reparameterise by distance. Spacing and dry brush marks stay consistent
// through changes in speed, including repeated points.
function along(curve,count){
  const sample=sampler(curve)
  const n=Math.max(96,2*count,Array.isArray(curve)?curve.length*6:0)
  const samples=[sample(0)],lens=[0]
  for(let i=1;i<=n;i++){
    const p=sample(i/n),[x,y]=samples.at(-1)
    const d=Math.hypot(p[0]-x,p[1]-y)
    if(d>1e-8){samples.push(p);lens.push(lens.at(-1)+d)}
  }
  if(samples.length===1)return []
  const result=[]
  for(let i=0,j=1;i<=count;i++){
    const s=i/count*lens.at(-1)
    while(j+1<lens.length&&lens[j]<s)j++
    const a=samples[j-1],b=samples[j]
    const u=(s-lens[j-1])/(lens[j]-lens[j-1])
    const [x,y,p]=a.map((v,k)=>v+(b[k]-v)*u)
    const before=samples[Math.max(0,j-2)],after=samples[Math.min(samples.length-1,j+1)]
    const angle=Math.atan2(after[1]-before[1],after[0]-before[0])
    result.push({x,y,p,angle,t:i/count})
  }
  return result
}

// Place original motifs at equal distances along a line. Angle is in radians.
// for(const {x,y,angle} of follow(points,7)){ /* position a mark */ }
export function follow(curve,count){
  span(count,4096)
  return count===1?along(curve,2).slice(1,2):along(curve,count-1)
}

// rough moves the edge in drawing units. dry from 0 to 1 splits the nib
// into fine bristles. Keep the seed fixed when animating the same stroke.
export function stroke(curve,{width=10,rough=0,dry=0,seed=1,steps=64}={}){
  if(![width,rough,dry].every(Number.isFinite)||width<=0||rough<0||dry<0||dry>1)
    throw Error('Use positive width, nonnegative roughness and dry from 0 to 1.')
  const points=along(curve,span(steps,1024))
  if(!points.length)return ''
  const rand=random(seed)
  const round=n=>Math.round(100*n)/100
  const path=(lo,hi,start,end)=>{
    const a=[],b=[]
    let drift=0
    for(let i=start;i<=end;i++){
      const {x,y,p,angle}=points[i],w=width*p
      const dx=-Math.sin(angle),dy=Math.cos(angle)
      drift=.75*drift+rand()
      const move=rough*drift*Math.min(1,p)
      const jitter=Math.min(rough,(hi-lo)*w*.72)
      const mark=v=>{
        const z=move+w*v+jitter*rand()
        return round(x+z*dx)+' '+round(y+z*dy)
      }
      a.push(mark(lo))
      b.push(mark(hi))
    }
    return 'M'+a.join(' ')+' '+b.reverse().join(' ')+'Z'
  }
  if(!dry)return path(-.5,.5,0,steps)
  let d=''
  const n=Math.max(5,Math.min(25,Math.ceil(width*.75)))
  for(let i=0;i<n;i++){
    const fringe=Math.abs((i+.5)/n-.5)*2
    const trim=()=>Math.floor((rand()+.5)*dry*(.04+.4*fringe**3)*steps)
    const loss=dry*(.18+fringe**3*.32+(rand()+.5)*.32)
    d+=path(i/n-.5,(i+1-loss)/n-.5,trim(),steps-trim())
  }
  return d
}

// Map a field of engraved lines. u runs along one line, v crosses the field.
// hatch((u,v)=>[u*160, v*90+12*Math.sin(5*u),Math.sin(Math.PI*u)],{lines:18,width:3})
export function hatch(map,{lines=16,width=1,steps=32,seed=1,...options}={}){
  span(lines,256)
  let d=''
  for(let i=0;i<lines;i++)
    d+=stroke(t=>map(t,(i+.5)/lines),{width,steps,seed:seed+7919*i,...options})
  return d
}
