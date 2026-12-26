// Pixel operations for photographic artwork. Coordinates refer to the
// oriented, web-sized source. Never infer a person or object from the scene.
const clamp=v=>Math.max(0,Math.min(1,v))
export const light=([r,g,b])=>(54*r+183*g+19*b)/256

function border(data,w,h,ground){
  const edge=[]
  for(let x=0;x<w;x++)edge.push(x,w*(h-1)+x)
  for(let y=1;y<h-1;y++)edge.push(w*y,w*y+w-1)
  const distance=(p,c)=>Math.max(Math.abs(data[4*p]-c[0]),Math.abs(data[4*p+1]-c[1]),Math.abs(data[4*p+2]-c[2]))
  let color=ground,ramp
  if(ground==='auto'){
    const counts=new Map()
    let max=0
    for(const p of edge){
      const i=4*p,key=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4)
      const n=(counts.get(key)||0)+1
      counts.set(key,n)
      if(n>max){
        max=n
        color=[key>>8,(key>>4)&15,key&15].map(v=>16*v+8)
      }
    }
    const same=edge.filter(p=>distance(p,color)<=25)
    if(same.length<edge.length*.7)return null
    color=[0,1,2].map(i=>Math.round(same.reduce((n,p)=>n+data[4*p+i],0)/same.length))
    // A smooth backdrop can brighten gradually across one edge. Accept
    // a narrow colour ramp only if it runs back into the ground at both
    // corners. A single hard transition may be the edge of a subject.
    for(const [start,step,length] of [[0,1,w],[(h-1)*w,1,w],[0,w,h],[w-1,w,h]]){
      const samples=Array.from({length:33},(_,i)=>start+step*Math.round((length-1)*i/32))
      if(length<96||distance(start,color)>12||distance(samples[32],color)>12)continue
      if(samples.some((p,i)=>i&&distance(p,data.subarray(samples[i-1]*4,samples[i-1]*4+3))>12))continue
      const ds=samples.map(p=>distance(p,color)),peak=Math.max(...ds)
      if(peak<24||peak>70||ds.filter(v=>v>peak*.45).length<9)continue
      const pos=samples[ds.indexOf(peak)]*4
      const axis=color.map((v,c)=>data[pos+c]-v)
      const length2=axis.reduce((a,b)=>a+b*b,0)
      if(!ramp||length2>ramp.length2)ramp={axis,length2}
    }
  }
  // A studio black can be a few levels away from black fabric. Let
  // measured noise on the border set the width of the transition.
  const noise=edge.map(p=>distance(p,color)).filter(v=>v<=26).sort((a,b)=>a-b)
  const floor=Math.min(12,Math.max(2,noise[Math.floor(noise.length*.93)]??8))
  return {edge,color,ramp,floor:ramp?7:floor,span:ramp?16:Math.min(36,12+2*floor)}
}

// A JPEG can ring against a hard edge even when its border is solid.
// When most of the subject is close to the backing colour, keep the
// original narrow transition to protect dark-on-dark detail.
function contrastStep(data,[r,g,b]){
  const step=4*Math.max(1,Math.floor(data.length/4/8000))
  let active=0,strong=0
  for(let i=0;i<data.length;i+=step){
    const d=Math.max(Math.abs(data[i]-r),Math.abs(data[i+1]-g),Math.abs(data[i+2]-b))
    if(d>10)active++
    if(d>95)strong++
  }
  return strong>=16&&strong*2>active
}

// Only remove colour connected to the outside, leaving enclosed highlights.
// Keep a soft transition and subtract the backing colour in the fringe.
export function lift(data,w,h,ground,jpeg=false){
  const n=w*h
  if(ground==='keep')return null
  let alpha=false
  for(let i=3;i<data.length;i+=4)if(data[i]<255){alpha=true;break}
  const match=alpha&&ground==='auto'?null:border(data,w,h,ground)
  if(!match&&!alpha)return null
  const pixels=Buffer.from(data)
  if(match){
    const {edge,color,ramp}=match
    const clean=jpeg&&ground==='auto'&&!ramp&&match.floor<7&&contrastStep(data,color)
    const floor=clean?10:match.floor
    const span=clean?26:match.span
    const seen=new Uint8Array(n),queue=new Uint32Array(n),[red,green,blue]=color
    let end=0
    function admit(p){
      if(seen[p])return
      seen[p]=1
      const k=p*4,r=data[k]-red,g=data[k+1]-green,b=data[k+2]-blue
      let d=Math.max(Math.abs(r),Math.abs(g),Math.abs(b)),s=0
      if(ramp&&d>floor){
        const [x,y,z]=ramp.axis
        s=clamp((x*r+y*g+z*b)/ramp.length2)
        d=Math.max(Math.abs(r-x*s),Math.abs(g-y*s),Math.abs(b-z*s))
      }
      const fringe=d<floor+span||!data[k+3]
      if(!fringe&&(!clean||d>=175))return
      if(fringe)queue[end++]=p
      if(d<=floor){pixels[k+3]=0;return}
      let a=clamp((d-floor)/span)
      if(clean&&d<175&&p>=w&&p<n-w&&p%w&&p%w!==w-1){
        // A sharp transition can mix the backing colour into a JPEG
        // pixel. Estimate opacity along the nearest strong colour step.
        let high=0
        for(let i=0;i<4;i++){
          const j=k+(i<2?4:4*w)*(i%2?-1:1)
          const peak=Math.max(Math.abs(data[j]-red),Math.abs(data[j+1]-green),Math.abs(data[j+2]-blue))
          if(peak>high)high=peak
        }
        if(high>95&&high-d>30)a=Math.min(a,d/high)
      }
      if(a===1&&!fringe)return
      pixels[k+3]=Math.round(data[k+3]*a)
      if(a>0&&a<1)for(let c=0;c<3;c++)
        pixels[k+c]=Math.round(255*clamp((data[k+c]-(1-a)*(color[c]+(s?s*ramp.axis[c]:0)))/(255*a)))
    }
    for(const p of edge)admit(p)
    for(let k=0;k<end;k++){
      const p=queue[k]
      if(p>=w)admit(p-w)
      if(p<n-w)admit(p+w)
      if(p%w)admit(p-1)
      if(p%w!==w-1)admit(p+1)
    }
    if(end<n*.003&&!alpha)return null
  }
  let left=w,top=h,right=-1,bottom=-1
  for(let p=0;p<n;p++)if(pixels[4*p+3]>8){
    const x=p%w,y=(p/w)|0
    if(x<left)left=x
    if(x>right)right=x
    if(y<top)top=y
    bottom=y
  }
  if(right<left)return null
  left=Math.max(0,left-1);top=Math.max(0,top-1)
  const width=Math.min(w,right+2)-left,height=Math.min(h,bottom+2)-top
  const crop=Buffer.allocUnsafe(width*height*4)
  for(let y=0;y<height;y++){
    const row=4*((top+y)*w+left)
    pixels.copy(crop,4*y*width,row,row+width*4)
  }
  return {data:crop,width,height,left,top,ground:match?.color||null}
}

// Map a rotated dot screen to fractional ink coverage. The cumulative
// histogram keeps midtones and shadows near the same value as the wash.
const ranks=new Uint16Array(1024)
const wave=Float64Array.from({length:4096},(_,i)=>255.75*Math.cos(Math.PI*i/2048))
for(let i=0;i<128;i++)for(let j=0;j<128;j++)
  ranks[Math.round(511.5+255.75*(Math.cos(Math.PI*i/64)+Math.cos(Math.PI*j/64)))]++
for(let i=1;i<1024;i++)ranks[i]+=ranks[i-1]

export function separate({data,width,height},ink,reverse,continuous=false){
  const n=width*height,gray=new Uint8Array(n),hist=new Uint32Array(256)
  let count=0
  for(let p=0;p<n;p++){
    const i=p*4
    gray[p]=(54*data[i]+183*data[i+1]+19*data[i+2])>>8
    if(data[i+3]>100){hist[gray[p]]++;count++}
  }
  let low=0,high=255,loss=0
  while(low<255&&(loss+=hist[low])<count*.025)low++
  loss=0
  while(high>0&&(loss+=hist[high])<count*.025)high--
  const solid=high-low<12
  const step=Math.max(5,Math.max(width,height)/82)
  const a=4096*Math.cos(Math.PI/8)/step,b=4096*Math.sin(Math.PI/8)/step
  const colour=Buffer.from([...ink,0])
  const wash=Buffer.allocUnsafe(n*4).fill(colour)
  if(solid){
    for(let i=3;i<wash.length;i+=4)wash[i]=data[i]
    return {wash,screen:wash,solid}
  }
  const screen=continuous?null:Buffer.allocUnsafe(n*4).fill(colour)
  const soft=Math.min(4,step/6)
  const ramp=Float64Array.from({length:256},(_,v)=>{
    const tone=clamp((v-low)/(high-low))
    return reverse?Math.sqrt(tone):1-tone
  })
  for(let y=0,p=0;y<height;y++)for(let x=0;x<width;x++,p++){
    const i=p*4+3,alpha=data[i],amount=ramp[gray[p]]
    // No dot phase is needed on paper or under a solid layer of ink.
    if(!alpha||amount===0)continue
    if(continuous){wash[i]=Math.round(amount*alpha);continue}
    if(amount===1){wash[i]=screen[i]=alpha;continue}
    const t=ranks[Math.round(511.5+wave[Math.round(x*a+y*b)&4095]+wave[Math.round(y*a-x*b)&4095])]/16384
    wash[i]=Math.round(amount*alpha)
    screen[i]=Math.round(alpha*clamp(.5+(amount-t)*soft))
  }
  return {wash,screen,solid}
}

