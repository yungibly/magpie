// Local display text only. Compare neighbouring ink profiles at the glyph
// origins measured by Range. Box intersections alone misread pairs like AV.
// Return pixels and measurements only. Never include words in a report.
export function joins(sample,edges){
  const elements=new Map()
  const frame=sample((el,id)=>elements.set(id,el))
  if(edges)edges(frame,elements)
  const candidates=frame.boxes.filter(({style:s})=>s.chars&&s.size>=36)
    .sort((a,b)=>b.style.size-a.style.size)
  if(!candidates.length)return frame
  // Only rasterise loose tracking if two visible text fragments in the same
  // title could meet. A wrap, a br and sibling spans all give us real rects.
  const range=document.createRange(),runs=[],fragments=[]
  for(const box of candidates.slice(0,12)){
    const el=elements.get(box.id)
    if(!el)continue
    const s=getComputedStyle(el),size=parseFloat(s.fontSize)
    if(s.direction!=='ltr'||s.writingMode!=='horizontal-tb'||s.fontVariationSettings!=='normal'||
       s.fontStretch!=='100%'||s.transform!=='none'||!['normal','italic'].includes(s.fontStyle))continue
    const title=el.closest('h1,h2,h3,h4,h5,h6,[role=heading]')||el.closest(':not(span,b,strong,i,em,mark)')||el
    const tracking=box.style.tracking,tight=box.style.chars>1&&tracking<=-.025&&s.fontStyle==='normal'
    const font=s.fontStyle+' '+s.fontWeight+' 80px '+s.fontFamily
    for(let node=el.firstChild,n=0;node&&n++<32&&runs.length<64;node=node.nextSibling){
      if(node.nodeType!==3)continue
      const raw=node.data.slice(0,64)
      const str=s.textTransform==='uppercase'?raw.toUpperCase():s.textTransform==='lowercase'?raw.toLowerCase():raw
      if(str.length!==raw.length||!/[A-Za-z0-9]/.test(str))continue
      const run={node,str,size,font,title,tracking,tight}
      runs.push(run)
      if(fragments.length>=64)continue
      range.setStart(node,0)
      range.setEnd(node,str.length)
      for(const rect of range.getClientRects()){
        if(fragments.length>=64)break
        if(!rect.width||rect.bottom<=0||rect.top>=innerHeight||rect.right<=0||rect.left>=innerWidth)continue
        for(const {run:other,rect:r} of fragments){
          if(title===other.title&&size===other.size&&Math.abs(rect.top-r.top)>1&&
            rect.top<r.bottom&&rect.bottom>r.top&&rect.left<r.right&&rect.right>r.left)run.stack=other.stack=true
        }
        fragments.push({run,rect})
      }
    }
  }
  if(!runs.some(r=>r.tight||r.stack))return frame
  const canvas=document.createElement('canvas')
  canvas.width=120
  canvas.height=112
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)return frame
  const cache=new Map()
  function profile(ch) {
    const key=ctx.font+'/'+ch
    if(cache.has(key))return cache.get(key)
    if(cache.size>=60)return
    ctx.clearRect(0,0,120,112)
    ctx.fillText(ch,16,82)
    const data=ctx.getImageData(0,0,120,112).data
    const start=new Int16Array(112).fill(240),end=new Int16Array(112).fill(-240)
    for(let y=0,i=3;y<112;y++)for(let x=0;x<120;x++,i+=4)if(data[i]>=128){
      start[y]=Math.min(start[y],x)
      end[y]=x+1
    }
    const {width:advance,fontBoundingBoxAscent:ascent,fontBoundingBoxDescent:descent}=ctx.measureText(ch)
    const result={start,end,advance,ascent,height:ascent+descent,data}
    cache.set(key,result)
    return result
  }
  // Align the two 80px masks by baseline. Require several shared opaque
  // pixels on consecutive rows, not just intersecting glyph bounds.
  function overlap(a,b,dx,dy){
    let rows=0
    for(let y=Math.max(0,dy);y<Math.min(112,112+dy);y++){
      const stop=Math.min(a.end[y],b.end[y-dy]+dx)
      let shared=0
      for(let x=Math.max(a.start[y],b.start[y-dy]+dx);x<stop&&shared<3;x++){
        const i=4*(120*y+x)+3
        if(a.data[i]>=128&&b.data[i-4*(120*dy+dx)]>=128)shared++
      }
      rows=shared>=3?rows+1:0
      if(rows>=2)return true
    }
    return false
  }
  // Keep a single hard case per axis. The masks stay in the page. No
  // content, selectors or edits are needed to make a spacing proof.
  const pairs={}
  function keep(axis,a,b,dx,dy){
    let moved=0
    const vertical=axis==='lines',step=Math.sign(vertical?dy:dx)
    while(moved<40&&overlap(a.glyph,b.glyph,dx+(vertical?0:step*moved),dy+(vertical?step*moved:0)))moved++
    if(!moved||moved>=40||pairs[axis]?.moved>=moved)return
    pairs[axis]={a,b,dx,dy,moved}
  }
  function specimen([axis,{a,b,dx,dy,moved}]){
    const c=document.createElement('canvas')
    const add=moved+3,vertical=axis==='lines'
    const delta=add*Math.sign(vertical?dy:dx)
    const w=120+Math.abs(dx)+(vertical?0:add),h=112+Math.abs(dy)+(vertical?add:0)
    c.width=2*w;c.height=h
    const pen=c.getContext('2d')
    if(!pen)return
    const data=pen.createImageData(c.width,h)
    for(const n of [0,1]){
      const x=dx+(vertical?0:n*delta),y=dy+(vertical?n*delta:0)
      const x0=n*w+Math.max(0,-x),y0=Math.max(0,-y)
      for(const [i,mask] of [a.glyph,b.glyph].entries()){
        for(let v=0;v<112;v++)for(let u=mask.start[v];u<mask.end[v];u++){
          const alpha=mask.data[4*(120*v+u)+3]
          if(alpha<32)continue
          const k=4*((y0+v+i*y)*c.width+x0+u+i*x)
          const both=data.data[k+3]>120&&alpha>120
          data.data.set(both?[232,48,9,255]:[25,34,44,alpha],k)
        }
      }
    }
    pen.putImageData(data,0,0)
    const x=(a.left+b.left)/2+a.size/4,y=(a.top+b.top+a.size)/2
    return {axis,at:[Math.round(x),Math.round(y)],add:add/80,png:c.toDataURL().split(',')[1]}
  }
  let checked=0,count=0,crossings=0
  const letters=[]
  for(const {node,str,size,font,title,tracking,tight,stack} of runs){
    if(!tight&&!stack)continue
    ctx.font=font
    const scale=80/size
    let prev
    for(let i=0;i<str.length&&checked<120;i++){
      const ch=str[i]
      if(!/^[A-Za-z0-9]$/.test(ch)){prev=null;continue}
      checked++
      const glyph=profile(ch)
      if(!glyph)break
      range.setStart(node,i)
      range.setEnd(node,i+1)
      const {left,top,width,height,right,bottom}=range.getBoundingClientRect()
      // Skip obvious shaping, transformed runs and line changes.
      if(tight&&prev&&left>prev.left&&Math.abs(top-prev.top)<1&&prev.matches){
        const advance=(left-prev.left)*scale
        let rows=0
        for(let y=0;y<112;y++)if(prev.glyph.end[y]-glyph.start[y]-advance>=1.25)rows++
        if(rows>=2){
          count++
          keep('letters',prev,{left,top,glyph},Math.round(advance),0)
        }
      }
      const matches=Math.abs(width*scale-80*tracking-glyph.advance)<12
      prev={left,top,glyph,size,title,matches}
      if(!stack||!matches||Math.abs(height*scale-glyph.height)>4||
         right<=0||left>=innerWidth||bottom<=0||top>=innerHeight)continue
      for(const a of letters){
        if(a.title!==title||a.size!==size)continue
        const dx=Math.round((left-a.left)*scale)
        const dy=Math.round((top-a.top)*scale+glyph.ascent-a.glyph.ascent)
        if(Math.abs(dx)<120&&Math.abs(dy)>4&&Math.abs(dy)<112&&overlap(a.glyph,glyph,dx,dy)){
          crossings++
          keep('lines',a,prev,dx,dy)
        }
      }
      letters.push(prev)
    }
  }
  if(count<2)delete pairs.letters
  if(pairs.lines||pairs.letters)frame.spacing=[...(frame.spacing||[]),...Object.entries(pairs).map(specimen).filter(Boolean)]
  if(count>=2)frame.warnings.push('Display letters may join in '+count+' places. Inspect the word at full size and try looser tracking if it is hard to read.')
  if(crossings)frame.warnings.push('Display letters may overlap across lines in '+crossings+(crossings===1?' place.':' places.')+' Inspect the line spacing at full size.')
  return frame
}
