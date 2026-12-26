// Fit the outside contour of a live title to the silhouette of a photograph.
// With the text at the start of a row, slide the photo back until the first
// occupied pixels would meet. The other three directions use the same solve.
const rows=128
const max=Math.max,min=Math.min
function profile(block,horizontal,flip,depth,origin,span){
  const end=new Float32Array(rows).fill(-Infinity)
  for(const part of block){
    const {x,y,w,h,edge}=part
    for(let k=0;k<edge.length;k+=2){
      const a=x+edge[k]*w,b=y+edge[k+1]*h
      const slot=Math.floor(rows*(origin+span*(horizontal?b:a)))
      const d=depth*(horizontal?a:b)
      const v=flip?depth-d:d
      for(let j=max(0,slot-1);j<=min(rows-1,slot+1);j++)if(v>end[j])end[j]=v
    }
  }
  return end
}

// Just the first and last visible sample along each row and column matter.
export function contour(data,threshold=85){
  const edge=[]
  for(let y=0;y<rows;y++){
    let l=rows,r=-1,t=rows,b=-1
    for(let x=0;x<rows;x++){
      if(data[y*rows+x]>=threshold){l=min(l,x);r=x}
      if(data[x*rows+y]>=threshold){t=min(t,x);b=x}
    }
    if(r>=0)edge.push(l/rows,(y+.5)/rows,(r+1)/rows,(y+.5)/rows)
    if(b>=0)edge.push((y+.5)/rows,t/rows,(y+.5)/rows,(b+1)/rows)
  }
  return edge
}

export function fit(image,lines,stats,w,h,display){
  const horizontal=w>=h
  const length=horizontal?w:h,height=horizontal?h:w
  const block=lines.map(s=>({s,...stats[s]}))
  const width=max(...block.map(b=>b.w)),gap=.1*max(...block.map(b=>b.h))
  const total=block.reduce((n,b)=>n+b.h+gap,-gap)
  const margin=.05*min(w,h)
  const limit=(x,y)=>min((length-2*margin)/(horizontal?x:y),(height-2*margin)/(horizontal?y:x))
  const photoSize=limit(image.w,image.h),typeSize=limit(width,total)
  if(!image.edgePoints?.length||block.some(b=>!b.edge.length))return
  // Award scale on both sides. Charge for lost edges, detached parts of
  // a picture, and large gaps. The display centre is a cue, never a lock.
  const [left,above,right,below]=image.clip
  let best
  for(const flip of [false,true]){
    let top=0
    const parts=block.map(b=>{
      const part={x:flip?1-b.w/width:0,y:top/total,w:b.w/width,h:b.h/total,edge:b.edge}
      top+=b.h+gap
      return part
    })
    const photos=[]
    for(const size of [1.14,height/(height-2*margin),1.06,1,.92,.83,.74,.65,.56]){
      const s=size*photoSize,span=s*(horizontal?image.h:image.w)
      const depth=s*(horizontal?image.w:image.h)
      for(const place of [.5,0,1]){
        const origin=(height-span)*place
        const edge=profile([{edge:image.edgePoints,x:0,y:0,w:1,h:1}],horizontal,!flip,depth,origin/height,span/height)
        photos.push({span,origin,depth,edge,s,size})
      }
    }
    for(let j=20;j>=6;j--){
      const size=j/20,s=size*typeSize
      const depth=(horizontal?width:total)*s,span=(horizontal?total:width)*s
      for(const align of [0,.5,1]){
        const origin=margin+(height-2*margin-span)*align
        const edge=profile(parts,horizontal,flip,depth,origin/height,span/height)
        for(const p of photos){
          let contact=0
          for(let i=0;i<rows;i++)contact=max(contact,edge[i]+p.edge[i])
          if(!contact)continue
          const across=contact+margin*1.53
          if(across>length+p.depth*.09)continue
          const bleed=max(0,across-length+margin)
          const gap=max(0,length-across-margin)
          const free=gap*.43
          const dock=horizontal?(flip?left:right):(flip?above:below)
          const t=flip?length-depth-margin-free:margin+free
          const pad=dock?min(0,margin-bleed):margin-bleed+free
          const u=flip?pad:length-p.depth-pad
          const x=horizontal?t:origin,y=horizontal?origin:t
          const px=horizontal?u:p.origin,py=horizontal?p.origin:u
          const aim=display?Math.hypot((x+width*s/2)/w-display[0],(y+total*s/2)/h-display[1]):flip?.4:0
          const lost=Number(left&&px>.5)+Number(above&&py>.5)+
            Number(right&&px+image.w*p.s<w-.5)+Number(below&&py+image.h*p.s<h-.5)
          const score=-lost*.85+Math.log(size)+Math.log(p.size)-.75*bleed/p.depth-.9*max(0,p.size-1)-
            gap/length*.62-aim*.42-Math.abs((origin+span*.5+p.origin+p.span*.5)/height-1)*.28
          if(!best||score>best.score)best={score,
            title:parts.map((b,i)=>({s:block[i].s,x:x+width*b.x*s,y:y+total*b.y*s,w:width*b.w*s,h:total*b.h*s})),
            photo:{x:px,y:py,w:image.w*p.s,h:image.h*p.s}}
        }
      }
    }
  }
  return best
}
