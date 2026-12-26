// Local display text only. Compare neighbouring ink profiles at the glyph
// origins measured by Range. Box intersections alone misread pairs like AV.
// Nothing read from the actual words leaves the page.
export function joins(sample){
  const elements=new Map()
  const frame=sample((el,id)=>elements.set(id,el))
  const candidates=frame.boxes.filter(({style:s})=>s.chars>1&&s.size>=36&&s.tracking<=-.025)
    .sort((a,b)=>b.style.size-a.style.size)
  if(!candidates.length)return frame
  const canvas=document.createElement('canvas')
  canvas.width=120
  canvas.height=112
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)return frame
  const range=document.createRange()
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
    const result={start,end,advance:ctx.measureText(ch).width}
    cache.set(key,result)
    return result
  }
  let checked=0,count=0
  for(const box of candidates.slice(0,6)){
    const el=elements.get(box.id)
    if(!el)continue
    const s=getComputedStyle(el),size=parseFloat(s.fontSize)
    if(s.direction!=='ltr'||s.writingMode!=='horizontal-tb'||s.fontVariationSettings!=='normal'||
       s.fontStretch!=='100%'||s.transform!=='none'||s.fontStyle!=='normal')continue
    ctx.font=s.fontWeight+' 80px '+s.fontFamily
    for(const node of el.childNodes){
      if(node.nodeType!==3)continue
      let prev
      const raw=node.data.slice(0,64)
      const str=s.textTransform==='uppercase'?raw.toUpperCase():s.textTransform==='lowercase'?raw.toLowerCase():raw
      if(str.length!==raw.length)continue
      for(let i=0;i<str.length&&checked<120;i++){
        const ch=str[i]
        if(!/^[A-Za-z0-9]$/.test(ch)){prev=null;continue}
        checked++
        const glyph=profile(ch)
        if(!glyph)break
        range.setStart(node,i)
        range.setEnd(node,i+1)
        const {left,top,width}=range.getBoundingClientRect()
        const scale=80/size
        // Skip obvious shaping, transformed runs and line changes.
        if(prev&&left>prev.left&&Math.abs(top-prev.top)<1&&
          Math.abs(prev.width*scale-80*box.style.tracking-prev.glyph.advance)<12){
          const advance=(left-prev.left)*scale
          let rows=0
          for(let y=0;y<112;y++)if(prev.glyph.end[y]-glyph.start[y]-advance>=1.25)rows++
          if(rows>=2)count++
        }
        prev={left,top,width,glyph}
      }
    }
  }
  if(count>=2)frame.warnings.push('Display letters may join in '+count+' places. Inspect the word at full size and try looser tracking if it is hard to read.')
  return frame
}
