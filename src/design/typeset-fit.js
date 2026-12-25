// Runs once in the offline page. Keep measurements, pixels and the sheet on
// the same font stack. Only the winning settings and a flattened PNG leave it.
export function fit({copy,boxes,fonts,tracks,max,clamp,dark}) {
  const frame=document.createElement('div'),block=document.createElement('div')
  document.body.replaceChildren(frame)
  frame.style.containerType='inline-size'
  frame.append(block)
  const canvas=document.createElement('canvas')
  const pen=canvas.getContext('2d',{willReadFrequently:true})
  const rows=[]
  const round=n=>Math.round(n*100)/100
  const css=(font,weight,track,size,leading,pad)=>
    'font:'+weight+' '+size+'/'+leading+' "'+font+'";font-synthesis:none;font-kerning:normal;letter-spacing:'+track+
    'em;white-space:pre;padding:'+pad.map(v=>typeof v==='number'?v+'px':v).join(' ')+';'

  // Enumerate only cuts at spaces. Every newline is a required cut.
  function cuts(text,limit,prefix=[],out=[]) {
    for(let i=0;i<=text.length;i++){
      if(i===text.length)out.push([...prefix,text])
      else if(text[i]===' '||text[i]==='\n'){
        if(prefix.length+1<limit)cuts(text.slice(i+1),limit,[...prefix,text.slice(0,i)],out)
        if(text[i]==='\n')break
      }
    }
    return out
  }

  // Read painted pixels on all sides of the box, including overhangs. Keep
  // the empty perimeter so a clipped stencil can't masquerade as a fit.
  function ink(width,height,paint) {
    canvas.width=width+16
    canvas.height=height+16
    pen.translate(8,8)
    paint(pen)
    const {data}=pen.getImageData(0,0,canvas.width,canvas.height)
    let left=width,top=height,right=-1,bottom=-1
    for(let y=-8,k=3;y<height+8;y++)for(let x=-8;x<width+8;x++,k+=4){
      if(!data[k])continue
      if(x<left)left=x
      if(x>right)right=x
      if(y<top)top=y
      bottom=y
    }
    if(left<1||top<1||right>=width-1||bottom>=height-1||right<0)return
    return [left,top,right-left+1,bottom-top+1]
  }

  for(const {family,name,weights,range,missing} of fonts)for(const weight of weights)for(const track of tracks){
    function set(c,size) {
      c.font=weight+' '+size+'px '+family
      c.letterSpacing=track*size+'px'
      c.fontKerning='normal'
    }
    const cache=new Map()
    function metrics(lines,size) {
      return lines.map(text=>{
        const key=size+' '+text
        if(!cache.has(key)){
          set(pen,size)
          cache.set(key,pen.measureText(text))
        }
        return cache.get(key)
      })
    }
    function measure(lines,size) {
      const m=metrics(lines,size)
      // Keep a gap between actual descenders and the next line's accents.
      const leading=Math.ceil(Math.max(.92*size,...m.slice(1).map((v,i)=>
        m[i].actualBoundingBoxDescent+v.actualBoundingBoxAscent+Math.max(2,.075*size))))
      const base=(leading+m[0].fontBoundingBoxAscent-m[0].fontBoundingBoxDescent)/2
      const pad=[Math.max(0,Math.ceil(m[0].actualBoundingBoxAscent-base)+2),1,
        Math.max(0,Math.ceil(m.at(-1).actualBoundingBoxDescent+base-leading)+2),
        Math.max(1,...m.map(v=>Math.ceil(v.actualBoundingBoxLeft)+1))]
      const spans=m.map(v=>Math.max(v.actualBoundingBoxRight,v.width))
      const widest=Math.max(...spans),width=widest+pad[3]+1,height=leading*m.length+pad[0]+pad[2]
      const balance=Math.min(...spans)/Math.max(1,widest)
      const dangling=lines.slice(0,-1).some(line=>/ \S$/u.test(line))
      const quality=1-.11*(1-balance)-.01*(lines.length-1)-(balance<.34 ? .06 : 0)-(dangling ? .02 : 0)
      return {size,width,height,lines,leading,pad,quality}
    }
    function fits({width,height},box) {
      return width<=box.width&&height<=(box.height??2048)
    }
    function search(lines,box) {
      let lo=8*4,hi=max*4,best
      while(lo<=hi){
        const mid=(lo+hi)>>1
        const m=measure(lines,mid/4)
        if(fits(m,box)){best=m;lo=mid+1}
        else hi=mid-1
      }
      return best
    }

    // Chromium lays out the same CSS the caller gets. Mark the baselines
    // explicitly because half-leading, hinting and fallback can move them.
    function confirm({lines,size,leading,pad},box,fluid) {
      const style=font=>css(font,weight,track,fluid?.size??size+'px',fluid?.leading??leading+'px',fluid?.pad??pad)
      frame.style.width=box.width+'px'
      block.style.cssText=style(family)+'width:max-content'
      block.replaceChildren()
      const markers=lines.map((line,i)=>{
        const mark=document.createElement('span')
        mark.style.display='inline-block'
        block.append(i?'\n':'',mark,line)
        return mark
      })
      const rect=block.getBoundingClientRect(),height=Math.ceil(rect.height)
      if(!fits({width:rect.width,height},box))return
      const used=getComputedStyle(block)
      size=parseFloat(used.fontSize)
      leading=parseFloat(used.lineHeight)
      const x=parseFloat(used.paddingLeft),y=markers.map(m=>m.getBoundingClientRect().top-rect.top)
      const m=metrics(lines,size)
      if(m.some((v,i)=>i&&y[i]-y[i-1]-v.actualBoundingBoxAscent-m[i-1].actualBoundingBoxDescent<1))return
      function paint(c){
        set(c,size)
        lines.forEach((line,i)=>c.fillText(line,x,y[i]))
      }
      const bounds=ink(Math.floor(box.width),height,paint)
      if(bounds)return {width:box.width,height,size:round(size),leading:round(leading),lines,ink:bounds,css:style(name),paint}
    }

    // The input dimensions are text boxes. Interpolate in cqi, never vw.
    // Use one line height and proportional insets, then test actual browser
    // interpolation including fractional pixel rounding and optical sizing.
    function interpolate(ends) {
      const [a,b]=boxes
      const leading=Math.ceil(100*Math.max(...ends.map(e=>e.leading/e.size)))/100
      const pad=ends[0].pad.map((v,i)=>{
        const largest=Math.max(v,ends[1].pad[i])
        if(largest<=1)return largest
        return Math.ceil(1000*Math.max(...ends.map(e=>e.pad[i]/e.size)))/1000+'em'
      })
      for(let shrink=0;shrink<=8;shrink++){
        const [p,q]=ends.map(e=>Math.floor(e.size*(100-shrink)/25)/4)
        if(Math.min(p,q)<8)break
        const slope=(q-p)/(b.width-a.width),offset=Number((p-slope*a.width).toFixed(3))
        const size=p===q?p+'px':'clamp('+Math.min(p,q)+'px, '+Number((100*slope).toFixed(4))+
          'cqi '+(offset<0?'- ':'+ ')+Math.abs(offset)+'px, '+Math.max(p,q)+'px)'
        const fluid={size,leading,pad}
        const tests=[]
        for(const t of [0,.25,.5,.75,1]){
          const width=round(a.width+(b.width-a.width)*t)
          const height=a.height&&Math.round(a.height+(b.height-a.height)*t)
          const view=confirm(ends[0],{width,height},fluid)
          if(!view)break
          tests.push(view)
        }
        if(tests.length===5)return {views:[tests[0],tests[4]],fluid:{size,checked:tests.map(v=>v.width)}}
      }
    }

    for(const [index,text] of copy.entries()){
      const limit=Math.max(...boxes.map(b=>b.limit))
      const candidates=cuts(text,limit).map(lines=>measure(lines,Math.min(max,80)))
      // Estimate at display scale first. Re-shape contenders at actual sizes
      // instead of assuming a variable font scales linearly.
      const selected=new Set()
      for(const box of boxes){
        for(let n=1;n<=box.limit;n++){
          const rank=m=>m.quality*Math.min(max,m.size*box.width/m.width,m.size*(box.height??Infinity)/m.height)
          const best=candidates.filter(m=>m.lines.length===n).sort((a,b)=>rank(b)-rank(a)).slice(0,2)
          best.forEach(m=>selected.add(m.lines))
        }
      }
      const attempts=Array.from(selected,lines=>boxes.map(b=>lines.length<=b.limit?search(lines,b):null))
      const score=v=>v?v.size*v.quality:0
      let result
      if(clamp){
        const joint=pair=>score(pair[0])*score(pair[1])
        const winner=attempts.sort((a,b)=>joint(b)-joint(a))[0]
        if(joint(winner))result=interpolate(winner)
      }
      const views=result?.views??boxes.map((box,i)=>{
        const choices=attempts.map(a=>a[i]).filter(Boolean).sort((a,b)=>score(b)-score(a))
        for(const choice of choices){
          const view=confirm(choice,box)??(choice.size>=8.5&&confirm(measure(choice.lines,choice.size-.5),box))
          if(view)return view
        }
        return {width:box.width}
      })
      rows.push({id:String.fromCharCode(65+rows.length),font:name,weight,...(range?.length===1&&{fixed:true}),track,phrase:index+1,
        ...(missing[index].length&&{fallback:missing[index]}),views,...(result&&{fluid:result.fluid})})
    }
  }
  return {rows,boxes,dark}
}
