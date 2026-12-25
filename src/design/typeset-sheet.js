// All columns keep the same scale. Paint at the measured sizes before
// reducing the sheet, so a thumbnail won't trigger a different optical cut.
export function sheet({rows,boxes,dark}) {
  const canvas=document.createElement('canvas'),tile=document.createElement('canvas')
  const c=canvas.getContext('2d'),pen=tile.getContext('2d')
  const gap=42,margin=36
  const heights=rows.map(row=>Math.max(48,...row.views.map((v,i)=>boxes[i].height||v.height||0)))
  const sum=values=>values.reduce((a,b)=>a+b,0)
  const scale=Math.min(1,1500/sum(boxes.map(b=>b.width)),5200/sum(heights))
  let x=margin
  const cols=boxes.map(box=>{
    const w=Math.round(box.width*scale)
    const col={...box,w,x}
    x+=Math.max(130,w)+gap
    return col
  })
  canvas.width=Math.max(440,x-gap+margin)
  const reference=boxes[0].stencil?Math.ceil(Math.max(...boxes.map(b=>b.height))*scale)+62:0
  canvas.height=120+reference+sum(heights.map(h=>Math.ceil(h*scale)+92))
  c.imageSmoothingQuality='high'
  const right=canvas.width-margin
  const [paper,ink,mute,line,accent]=dark?['#171818','#f6f5ef','#aeaead','#444443','#93b7ff']:
    ['#faf9f6','#191a19','#626761','#cccfc9','#1851d5']
  function rule(x,y,w,h,color=line){
    c.fillStyle=color
    c.fillRect(x,y,w,h)
  }
  function label(value,x,y,font,color=ink,width=canvas.width){
    c.font=font
    c.fillStyle=color
    let s=String(value)
    if(c.measureText(s).width>width){
      while(s&&c.measureText(s+'…').width>width)s=s.slice(0,-1)
      s+='…'
    }
    c.fillText(s,x,y)
    return c.measureText(s).width
  }
  const mono='13px monospace',bold='bold 16px Arial, sans-serif',small='12px monospace'
  rule(0,0,canvas.width,canvas.height,paper)
  const wordmark=label('Magpie',margin,40,'bold italic 26px Georgia, serif')
  label('TYPE SPECIMEN',margin+wordmark+17,39,mono,accent)
  c.textAlign='right'
  label(rows.length+' SET'+(rows.length===1?'':'S')+'   /   '+Math.round(scale*100)+'%',right,39,small,mute)
  c.textAlign='left'
  rule(margin,58,right-margin,2,ink)
  for(const {x,w,width,height,limit} of cols) {
    const size=width+(height?' × '+height:'')+' px'
    const n=label(size,x,87,bold)
    if(w>n+100)label('≤ '+limit+' line'+(limit===1?'':'s'),x+n+16,86,mono,mute)
  }
  let y=105
  if(reference){
    rule(margin,y,right-margin,1)
    label('ESTIMATED SOURCE INK',margin,y+24,mono,mute)
    for(const col of cols)for(const [l,t,w,h] of col.stencil)
      rule(col.x+l*scale,y+38+t*scale,w*scale,Math.max(1,h*scale-1),mute)
    y+=reference
  }
  for(const [index,row] of rows.entries()){
    const h=Math.ceil(heights[index]*scale)
    rule(margin,y,right-margin,1)
    rule(margin,y,20,2,accent)
    label(row.id,margin,y+28,'bold 16px monospace',accent)
    const n=label(row.font,margin+28,y+28,bold,ink,canvas.width-275)
    label((row.fixed?'fixed':row.weight)+'   /   '+row.track+' em',margin+42+n,y+28,mono,mute,right-margin-42-n)
    if(canvas.width>670){
      c.textAlign='right'
      label(row.fallback?'CHECK GLYPHS':row.fluid?'FLUID   /   5 WIDTHS':'',right,y+28,small,accent)
      c.textAlign='left'
    }
    y+=46
    for(const [i,v] of row.views.entries()){
      const {x,w,height}=cols[i]
      if(!v.size){label('No fit',x,y+24,bold,mute);continue}
      tile.width=v.width
      tile.height=v.height
      pen.fillStyle=ink
      v.paint(pen)
      const th=Math.round(v.height*scale)
      const frame=Math.round((height||v.height)*scale)
      const top=y+Math.floor((h-frame)/2)
      c.drawImage(tile,x,top,w,th)
      for(const at of [x-9,x+w+8]){
        rule(at,top,1,Math.min(frame,10))
        rule(at,top+frame-Math.min(frame,10),1,Math.min(frame,10))
      }
      const n=label(v.size+' / '+v.leading+' px',x,y+h+25,mono,accent)
      if(w>n+136)label('INK '+v.ink[2]+' × '+v.ink[3],x+n+18,y+h+25,small,mute)
      delete v.paint
    }
    y+=h+46
  }
  return {specimens:rows,image:canvas.toDataURL('image/png').split(',')[1]}
}
