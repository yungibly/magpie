// Runs in a clean offline document. Keep two full-size decoded frames. At a
// scroll step, unchanged viewport paint and unchanged page paint are both
// explanations to rule out before counting a residual pixel.
export function film({width:w,height:h,mode,frames}) {
  const make=(width,height)=>Object.assign(document.createElement('canvas'),{width,height})
  const src=make(w,h).getContext('2d',{willReadFrequently:true})
  const count=frames.length,cols=Math.min(count,w<h?5:count<=6||count===9?3:4)
  const pad=14,scale=Math.min(1,480/h,(1632-pad*(cols+1))/cols/w)
  const tw=Math.round(w*scale),th=Math.round(h*scale)
  const anchor=frames[0].anchor
  const zoom=mode==='hover'&&anchor&&scale<.65&&anchor.w<tw*.8&&anchor.h<100
  const zh=zoom?Math.min(148,Math.round(anchor.h)+72):0
  const row=th+pad+34+(zoom?zh+4:0)
  const canvas=make(pad+cols*(tw+pad),pad+row*Math.ceil(count/cols))
  const ctx=canvas.getContext('2d')
  ctx.fillStyle='#13161c'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingQuality='high'
  const pct=(n,d)=>d?Math.round(n*1e6/d)/1e4:null
  const inside=(x,y,b)=>b&&x>=b.x&&x<b.x+b.w&&y>=b.y&&y<b.y+b.h
  const drift=new Uint8Array(w*h)
  let prev
  function delta(i,now) {
    const a=frames[i-1],b=frames[i],base=frames[1]
    const dx=Math.round(b.scrollX-a.scrollX),dy=Math.round(b.scrollY-a.scrollY)
    const bx=Math.round(b.scrollX-base.scrollX),by=Math.round(b.scrollY-base.scrollY)
    const panel=b.panel&&a.panel&&base.panel
    const shift=from=>Math.round(b.panel.scrollY-from.panel.scrollY+from.panel.y-b.panel.y)
    const py=panel?shift(a):0,restY=panel?shift(base):0
    const local=a.anchor?.visible&&b.anchor?.visible
    const ax=local?Math.round(b.anchor.x-a.anchor.x):0,ay=local?Math.round(b.anchor.y-a.anchor.y):0
    const tiles=new Uint32Array(48)
    let total=0,changed=0,overlap=0,residual=0,outside=0,target=0,paint=0,surface=0,area=0
    const differs=(p,q)=>Math.abs(now[p]-prev[q])>=8||Math.abs(now[p+1]-prev[q+1])>=8||Math.abs(now[p+2]-prev[q+2])>=8
    for(let y=0,t=0;y<h;y++) for(let x=0;x<w;x++,t++) {
      const p=t*4
      if(!now[p+3]||!prev[p+3]) continue
      total++
      const diff=differs(p,p)
      if(diff) changed++
      if(inside(x,y,b.canvas)) {area++; if(diff) surface++}
      if(local&&inside(x,y,b.anchor)&&inside(x-ax,y-ay,a.anchor)&&x-ax>=0&&x-ax<w&&y-ay>=0&&y-ay<h) {
        const q=p-(ay*w+ax)*4
        if(prev[q+3]) {target++; if(differs(p,q)) paint++}
      }
      const nested=panel&&inside(x,y,b.panel)
      const offset=nested?py:dy
      if(x+dx<0||x+dx>=w||y+offset<0||y+offset>=h||nested&&!inside(x+dx,y+offset,a.panel)) continue
      const q=p+(offset*w+dx)*4
      if(!prev[q+3]) continue
      overlap++
      if(!diff||q!==p&&!differs(p,q)) continue
      residual++
      tiles[Math.floor(y*6/h)*8+Math.floor(x*8/w)]++
      if(b.phase==='rest') drift[t]=1
      else {
        const shiftY=nested?restY:by
        if(!drift[t]&&!(x+bx>=0&&x+bx<w&&y+shiftY>=0&&y+shiftY<h&&drift[t+shiftY*w+bx])) outside++
      }
    }
    const tile=tiles.indexOf(Math.max(...tiles))
    return {changed,changedPct:pct(changed,total),overlap,residual:overlap?residual:null,residualPct:pct(residual,overlap),
      ...(mode!=='idle'&&i>1&&{outsideRestPct:pct(outside,overlap)}),
      ...(local&&{anchorPct:pct(paint,target)}),...(b.canvas&&{canvasPct:pct(surface,area)}),
      hot:residual?[Math.floor((tile%8+.5)*w/8),Math.floor((Math.floor(tile/8)+.5)*h/6)]:null}
  }
  globalThis.draw=async({masks,data,i})=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    if(img.naturalWidth!==w||img.naturalHeight!==h) throw Error('Unexpected compositor dimensions.')
    src.drawImage(img,0,0)
    for(const b of masks) src.clearRect(Math.floor(b.x)-2,Math.floor(b.y)-2,Math.ceil(b.w)+4,Math.ceil(b.h)+4)
    const pixels=src.getImageData(0,0,w,h).data
    const metrics=i?delta(i,pixels):null
    prev=pixels
    const f=frames[i],x=pad+(tw+pad)*(i%cols),y=pad+Math.floor(i/cols)*row
    ctx.font='bold 14px monospace'
    ctx.fillStyle=f.phase===mode?'#a1edd1':'#bac3cf'
    ctx.fillText(String(i+1).padStart(2,'0')+'  '+f.phase.toUpperCase(),x,y+21)
    ctx.textAlign='right'
    ctx.fillStyle='#f6f7fb'
    ctx.fillText(Math.round(f.ms)+'ms  '+(f.panel?'p'+Math.round(f.panel.scrollY):'y'+Math.round(f.scrollY)),x+tw,y+21,tw-86)
    ctx.textAlign='left'
    ctx.drawImage(src.canvas,x,y+34,tw,th)
    if(zoom) {
      const left=Math.max(0,Math.min(w-tw,Math.round(anchor.x+(anchor.w-tw)/2)))
      const top=Math.max(0,Math.min(h-zh,Math.round(anchor.y+(anchor.h-zh)/2)))
      ctx.drawImage(src.canvas,left,top,tw,zh,x,y+th+38,tw,zh)
    }
    return metrics
  }
  globalThis.encode=()=>canvas.toDataURL('image/webp',.94).split(',')[1]
}

export function measureMotion({mode,frames,warnings}) {
  const base=frames[mode==='idle'?0:1],end=frames.at(-1)
  const round=n=>Math.round(n*10)/10
  const delta=(a,b)=>a&&b?{x:round(b.x-a.x),y:round(b.y-a.y)}:null
  const displacement=delta(base.anchor,end.anchor)
  const pinned=[]
  const nested=frames.every(f=>f.panel)
  const y=f=>nested?f.panel.scrollY:f.scrollY
  let peak=null
  for(let i=base.n;i<frames.length;i++) {
    const a=frames[i-1],b=frames[i],p=b.pixels
    if(p.residual!=null&&(!peak||p.residual>peak.residual)) peak={frame:b.n,...p}
    if(mode!=='scroll'||!a.anchor?.visible||!b.anchor?.visible||y(b)-y(a)<=1||
        Math.abs(a.anchor.y-b.anchor.y)>1) continue
    const last=pinned.at(-1)
    if(last&&last.to===a.n&&Math.abs(last.y-b.anchor.y)<=1) {
      last.to=b.n
      last.endY=y(b)
    } else pinned.push({from:a.n,to:b.n,startY:y(a),endY:y(b),y:a.anchor.y})
  }
  if(frames.some(f=>f.pixels&&!f.pixels.overlap)) warnings.push('No comparable overlap at some steps. Reduce the distance or increase --steps.')
  const control=mode==='idle'?null:{ms:base.ms,displacement:delta(frames[0].anchor,base.anchor),pixels:base.pixels}
  if(control?.pixels.changed) warnings.push('Pixels changed before input. Later differences can include autonomous motion.')
  return {scrollY:round(end.scrollY-base.scrollY),...(nested&&{panelY:round(y(end)-y(base))}),displacement,pinned,control,peak}
}

export function describe({mode,frames,board,path,anchor,action,motion,elapsedMs,warnings}) {
  const {displacement:d,scrollY,panelY,pinned,control,peak}=motion
  const lines=[mode+' · '+frames.length+' frames in '+Math.round(frames.at(-1).ms)+'ms · 1 visit · '+elapsedMs+'ms total',
    anchor.kind+(anchor.pin?' · '+anchor.pin:'')+(d?' · Δx '+d.x+'px · Δy '+d.y+'px':' · anchor lost')+
      (mode==='scroll'?' · document Δy '+scrollY+'px':'')+(panelY!=null?' · panel Δy '+panelY+'px':'')]
  for(const p of pinned) lines.push('Held at y'+p.y+' from scroll '+p.startY+' to '+p.endY+'px · frames '+p.from+'–'+p.to)
  if(control) lines.push(control.pixels.changedPct==null?'Control unavailable':control.pixels.changedPct+'% changed at rest')
  if(peak?.residual===0) lines.push('No measured change remained after alignment.')
  else if(peak) lines.push('Frame '+peak.frame+' · '+Math.round(frames[peak.frame-1].ms-(action?.ms||0))+
    'ms after '+(action?'first input':'start')+' · '+peak.residualPct+'% changed after alignment'+
    (peak.outsideRestPct!=null?' · '+peak.outsideRestPct+'% outside resting changes':'')+
    (peak.hot?' · most near '+peak.hot.join(','):''))
  return [...lines,...warnings.map(w=>'! '+w),board,path].join('\n')
}
