// Text can run straight through the edge of a smaller object before it
// ever reaches the edge of the viewport. Keep local measurements only.
export function localEdges(frame,elements){
  const boxes=new Map(frame.boxes.map(b=>[b.id,b]))
  const found=new Map(),range=document.createRange()
  let checked=0
  for(const b of frame.boxes){
    if(!b.style.chars||b.style.size<12||checked>=96)continue
    const el=elements.get(b.id)
    if(!el||!(el instanceof HTMLElement))continue
    const owners=[]
    for(let box=b;box&&box.role!=='page';box=boxes.get(box.parent)){
      const s=box.style
      if(box.w<30||box.h<12||box.w>innerWidth-3)continue
      if(!s.fill&&!s.border&&!s.shadow&&box.role!=='button')continue
      const parent=elements.get(box.id)
      if(!parent)continue
      owners.push({box,parent})
      if(owners.length>=5)break
    }
    if(!owners.length)continue
    const valid=[]
    for(let p=el;p&&p!==document.body;p=p.parentElement){
      const s=getComputedStyle(p)
      if(s.writingMode!=='horizontal-tb'||s.transform!=='none'||['scroll','auto'].includes(s.overflowX)||
         s.textOverflow==='ellipsis'||s.webkitLineClamp!=='none'||s.clipPath!=='none')break
      const owner=owners.find(o=>o.parent===p)
      if(owner&&!['inline','contents'].includes(s.display))valid.push(owner.box)
      if(p===owners.at(-1).parent||['absolute','fixed'].includes(s.position))break
    }
    if(!valid.length)continue
    for(let node=el.firstChild,n=0;node&&n++<32&&checked<96;node=node.nextSibling){
      if(node.nodeType!==3||node.data.length>1024||!node.data.trim())continue
      checked++
      range.setStart(node,node.data.search(/\S/))
      range.setEnd(node,node.data.trimEnd().length)
      for(const r of Array.from(range.getClientRects()).slice(0,12)){
        if(r.bottom<=0||r.top>=innerHeight||r.width<1||r.height<1)continue
        for(const owner of valid){
          const l=owner.x,right=l+owner.w
          if(r.right<=l||r.left>=right)continue
          const left=l-r.left>r.right-right
          const excess=left?l-r.left:r.right-right
          const edge=left?l:right
          if(edge<1||edge>innerWidth-1||excess<Math.max(4,b.style.size*.075))continue
          if(!found.has(owner.id)||found.get(owner.id).px<excess)
            found.set(owner.id,{axis:'edge',side:left?'left':'right',px:Math.round(excess),
              role:owner.role,at:[Math.round(edge),Math.round((r.top+r.bottom)/2)]})
          break
        }
      }
    }
  }
  if(found.size){
    const hits=[...found.values()].sort((a,b)=>b.px-a.px).slice(0,3)
    for(const {px,side,at} of hits)
      frame.warnings.push('Text may cross a '+side+' edge by '+px+'px near '+at.join(',')+'. Check the crop or clipping.')
    frame.spacing=hits
  }

  // A filled control can just graze the subject while its layout box
  // overlaps by dozens of pixels. Look across each edge for the first
  // painted row. Hit testing accounts for ancestor clips and clip-path.
  const controls=frame.boxes.filter(b=>['button','link'].includes(b.role)&&b.style.fill&&
    b.w>=40&&b.w<=460&&b.h>=30&&b.h<=100).slice(0,10)
  if(!controls.length)return
  const hits=[]
  let budget=12
  for(const item of frame.boxes){
    if(item.w<90||item.h<90||!['image','canvas'].includes(item.role))continue
    const art=elements.get(item.id)
    if(!(art instanceof HTMLCanvasElement||art instanceof HTMLImageElement))continue
    const r=art.getBoundingClientRect(),s=getComputedStyle(art)
    if(s.objectFit!=='fill'||item.style.border||item.style.pad||s.pointerEvents==='none')continue
    let aligned=true
    for(let p=art;p;p=p.parentElement){
      const cs=getComputedStyle(p)
      if(cs.rotate!=='none'||cs.scale.includes('-')){aligned=false;break}
      if(cs.transform==='none')continue
      const m=new DOMMatrix(cs.transform)
      if(!m.is2D||m.b||m.c||m.a<=0||m.d<=0){aligned=false;break}
    }
    if(!aligned)continue
    for(const {id} of controls){
      const el=elements.get(id)
      if(!el||el.contains(art)||hits.length>=3||!budget)continue
      const a=el.getBoundingClientRect()
      if(a.width>460||a.height>100||a.right<r.left-4||a.left>r.right+4||a.bottom<r.top-4||a.top>r.bottom+4)continue
      budget--
      const left=Math.floor(a.x)-5,top=Math.floor(a.y)-5
      const sample=document.createElement('canvas')
      sample.width=Math.ceil(a.width)+11
      sample.height=Math.ceil(a.height)+11
      const ctx=sample.getContext('2d',{willReadFrequently:true})
      let pixels
      try{
        ctx.drawImage(art,r.x-left,r.y-top,r.width,r.height)
        pixels=ctx.getImageData(0,0,sample.width,sample.height).data
      }catch{continue}
      const ink=(x,y)=>pixels[4*((y-top)*sample.width+x-left)+3]>=128&&
        document.elementsFromPoint(x+.5,y+.5).includes(art)
      // Ignore broad overlays. Probe the straight part of each edge
      // and require an exposed control immediately inside it.
      const cx=a.left+a.width/2,cy=a.top+a.height/2
      if(ink(Math.floor(cx),Math.floor(cy)))continue
      let best
      for(const [side,h,sign] of [['bottom',true,1],['top',true,-1],['right',false,1],['left',false,-1]]){
        const edge=Math.round(a[side])-(sign<0?1:0)
        for(const u of [0,-.16,.16,-.32,.32]){
          const col=Math.floor(h?cx+a.width*u:cy+a.height*u)
          const at=d=>h?[col,edge+sign*d]:[edge+sign*d,col]
          const [x,y]=at(-11)
          if(!document.elementsFromPoint(x+.5,y+.5).includes(el)||ink(x,y))continue
          for(let d=-7;d<=3;d++)if(ink(...at(d))){
            if(!best||best.px>d)best={axis:'art',side,px:d,at:at(0)}
            break
          }
        }
      }
      if(best)hits.push(best)
    }
  }
  if(hits.length){
    for(const {at,side} of hits)
      frame.warnings.push('Artwork may touch the '+side+' of a control near '+at.join(',')+'. Check the detail.')
    frame.spacing=[...(frame.spacing||[]),...hits]
  }
}
