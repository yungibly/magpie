// Text can run straight through the edge of a smaller object before it
// ever reaches the edge of the viewport. Keep local measurements only.
export function textEdges(frame,elements){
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
}
