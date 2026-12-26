// A plate can include a dark binding, a printed border and scattered notes.
// Sample well into the margins and take the lighter side of their median.
function stock(data,w,h){
  const hist=[0,1,2].map(()=>new Uint32Array(256))
  const step=Math.ceil(Math.min(w,h)/140),inset=Math.floor(Math.min(w,h)*.02)
  let count=0
  for(let y=inset;y<h-inset;y+=step)for(let x=inset;x<w-inset;x+=step){
    if(x>.15*w&&x<.85*w&&y>.15*h&&y<.85*h)continue
    const i=4*(y*w+x)
    if(data[i+3]<240)continue
    count++
    for(let c=0;c<3;c++)hist[c][data[i+c]]++
  }
  if(!count)return null
  const color=hist.map(a=>{
    let i=255,s=0
    while(i>0&&(s+=a[i])<count*.4)i--
    return i
  })
  return color[1]>=145?color:null
}

const candidate=1,seen=2,ink=3,wash=4,fringe=5

// Estimate shadows in small tiles, using samples close to the paper's
// hue. A change of hue still registers if the pigment is as pale as paper.
function tones(data,w,h,[red,green,blue],mask){
  const tone=new Uint8ClampedArray(mask.length)
  for(let y=0;y<h;y+=32)for(let x=0;x<w;x+=32){
    const endX=Math.min(w,x+32),endY=Math.min(h,y+32)
    let sum=0,count=0
    for(let ty=y;ty<endY;ty+=4)for(let tx=x;tx<endX;tx+=4){
      const i=4*(ty*w+tx),r=red-data[i],g=green-data[i+1],b=blue-data[i+2]
      if(g<36&&Math.max(r,g,b)-Math.min(r,g,b)<10){
        sum+=g
        count++
      }
    }
    const shadow=count<8?0:Math.max(0,sum/count-4)
    for(let ty=y;ty<endY;ty++){
      let i=4*(ty*w+x),p=(ty+1)*(w+2)+x+1
      for(let tx=x;tx<endX;tx++,p++,i+=4){
        if(!data[i+3])continue
        const r=red-data[i],g=green-data[i+1],b=blue-data[i+2]
        tone[p]=Math.max((r+g+g+b)/4-shadow,Math.max(r,g,b)-Math.min(r,g,b))
        if(tone[p]>=16)mask[p]=candidate
      }
    }
  }
  return tone
}

// Choose by connected ink inside the margins, then keep the whole stroke
// out to its tips. Allow diagonal lines and one faint pixel between marks.
// The one-pixel gutter on all four sides stops runs wrapping to a new row.
function principal(mask,tone,queue,w,h){
  const step=w+2,n=mask.length
  let best=0,start=0,end=0,next=0
  for(let p=step;p<n-step;p++)if(mask[p]===candidate){
    const first=next
    let weight=0
    queue[next++]=p
    mask[p]=seen
    for(let i=first;i<next;i++){
      const a=queue[i],x=a%step
      if(x>w*.08&&x<w*.92&&a>n*.08&&a<n*.92)weight++
      for(let j=a-step;j<=a+step;j+=step)for(let k=j-1;k<=j+1;k++){
        const bridge=!mask[k]&&tone[k]>=9&&mask[2*k-a]===candidate
        if(mask[k]!==candidate&&!bridge)continue
        mask[k]=seen
        queue[next++]=k
      }
    }
    if(weight>best){
      start=first;end=next
      best=weight
    }
  }
  if(best<Math.max(4,w*h*.0005))return null
  let left=w,top=h,right=-1,bottom=-1
  for(let i=start;i<end;i++){
    const a=queue[i],x=a%step-1,y=Math.floor(a/step)-1
    left=Math.min(left,x);top=Math.min(top,y)
    right=Math.max(right,x);bottom=Math.max(bottom,y)
  }
  left=Math.max(0,left-1);top=Math.max(0,top-1)
  const width=Math.min(w,right+2)-left,height=Math.min(h,bottom+2)-top
  mask.fill(0)
  for(let y=top;y<top+height;y++){
    const row=(y+1)*step+left+1
    mask.fill(candidate,row,row+width)
  }
  for(let i=start;i<end;i++)mask[queue[i]]=ink
  return {left,top,width,height}
}

// Preserve stippling and light washes enclosed by ink. Leave larger
// areas of clean stock (e.g. gaps between stems) open to the new ground.
function highlights(mask,tone,queue,step){
  const speck=Math.max(6,mask.length*.00006)
  for(let p=0;p<mask.length;p++)if(mask[p]===candidate){
    queue[0]=p
    mask[p]=seen
    let count=1,sum=0,rim=0,edge=false
    for(let i=0;i<count;i++){
      const a=queue[i]
      sum+=tone[a]
      for(let j=0;j<4;j++){
        const k=a+(j<2?1:step)*(j%2?-1:1)
        if(mask[k]===ink)rim++
        else if(!mask[k])edge=true
        if(mask[k]===candidate){
          mask[k]=seen
          queue[count++]=k
        }
      }
    }
    // Pale hatch marks have a long ink perimeter for the area they enclose.
    if(!edge&&(count<speck||sum+rim>=count*8||rim>count*.72)){
      for(let i=0;i<count;i++)mask[queue[i]]=wash
    }
  }
}

// Only soften faint colour bleeding out along an exposed edge. Limit
// travel through faint pixels so a pale illustration keeps its interior.
function soften(mask,tone,queue,step){
  let end=0
  for(let p=0;p<mask.length;p++)if(mask[p]===ink&&
     (mask[p-step]<=seen||mask[p+step]<=seen||mask[p-1]<=seen||mask[p+1]<=seen)){
    mask[p]=fringe
    queue[end++]=p
  }
  for(let i=0,d=1;d<7&&i<end;d++){
    const stop=end
    for(;i<stop;i++){
      const a=queue[i]
      if(tone[a]>=36)continue
      for(let j=a-step;j<=a+step;j+=step)for(let k=j-1;k<=j+1;k++)if(mask[k]===ink&&tone[k]<36){
        mask[k]=fringe
        queue[end++]=k
      }
    }
  }
}

export function paper(data,w,h){
  const ground=stock(data,w,h)
  if(!ground)return null
  const step=w+2,mask=new Uint8Array((h+2)*step),queue=new Uint32Array(w*h)
  const tone=tones(data,w,h,ground,mask)
  const box=principal(mask,tone,queue,w,h)
  if(!box)return null
  highlights(mask,tone,queue,step)
  soften(mask,tone,queue,step)
  const {left,top,width,height}=box
  const crop=Buffer.alloc(width*height*4)
  for(let y=top,i=0;y<top+height;y++)for(let x=left,p=(y+1)*step+x+1;x<left+width;x++,i+=4,p++){
    if(mask[p]<=seen)continue
    const j=4*(y*w+x)
    let a=1
    if(mask[p]===fringe){
      const peak=Math.max(56,tone[p-step],tone[p+step],tone[p-1],tone[p+1])
      a=Math.max(0,Math.min(1,(tone[p]-15)/(peak-15)))
    }
    if(a===1){
      crop[i]=data[j];crop[i+1]=data[j+1];crop[i+2]=data[j+2];crop[i+3]=data[j+3]
    }else if(a>0){
      crop[i+3]=Math.round(data[j+3]*a)
      for(let c=0;c<3;c++)crop[i+c]=Math.round(Math.max(0,Math.min(255,(data[j+c]-ground[c]*(1-a))/a)))
    }
  }
  return {data:crop,...box,ground}
}
