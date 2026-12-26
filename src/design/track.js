// Compare a single fully exposed rectangle on the same document and viewport.
// Keep fractional geometry and navigation identity out of the saved report.
const areas=new WeakMap()
export function matchingArea(a,b) {
  const before=areas.get(a),after=areas.get(b)
  if(!before||!after||before.some((v,i)=>v!==after[i]))return
  const [left,top,right,bottom]=before
  return [Math.floor(left),Math.floor(top),Math.ceil(right),Math.ceil(bottom)]
}

// One observation per frame, shared by all groups. IntersectionObserver uses
// the browser's clip chain, including nested scrollports and fixed descendants.
export async function track(page,bindings={}) {
  if(!Object.keys(bindings).length)return {}
  const {tracks,frame}=await page.evaluate(async bindings=>{
    const groups=Object.entries(bindings).map(([name,css])=>{
      try{return [name,document.querySelectorAll(css)]}
      catch{throw Error('Invalid CSS selector for --track '+name+'.')}
    })
    const limit=400, entries=new Map()
    await new Promise(resolve=>{
      const finish=()=>{clearTimeout(timer);observer.disconnect();resolve()}
      const observer=new IntersectionObserver(batch=>{
        for(const entry of batch)entries.set(entry.target,entry)
        finish()
      },{trackVisibility:true,delay:100})
      const timer=setTimeout(finish,1000)
      let any=false
      for(const [,nodes] of groups)for(let i=0;i<Math.min(limit,nodes.length);i++){
        observer.observe(nodes[i])
        any=true
      }
      if(!any)finish()
    })
    // Bounds and gaps are visual-viewport CSS pixels, also on a scaled phone.
    const {offsetLeft:x,offsetTop:y,width,height,scale}=visualViewport
    const bounds=r=>[r.left-x,r.top-y,r.width,r.height].map(Math.round)
    const controls='button,a[href],input,select,textarea,summary,label,'+
      '[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch]'
    const visibility={opacityProperty:true,visibilityProperty:true}
    const points=[[.5,.5],[.5,0],[.5,1],[0,.5],[1,.5]]
    const inset=(start,end,f)=>start+Math.min(1,(end-start)/2)+f*Math.max(0,end-start-2)
    function count(nodes,preview) {
      const total=nodes.length
      const t={total,visible:0,full:0,partial:0,hidden:0,outside:0,covered:0,unknown:0}
      if(total>limit)t.omitted=total-limit
      if(Math.abs(scale-1)>.001)t.scale=+scale.toFixed(3)
      for(let i=0;i<Math.min(limit,total);i++){
        const el=nodes[i],entry=entries.get(el)
        if(!entry||!el.isConnected){t.unknown++;continue}
        const {boundingClientRect:r,intersectionRect:a,isVisible}=entry
        if(!r.width||!r.height||!el.checkVisibility(visibility)){
          if(getComputedStyle(el).display==='contents')t.unknown++
          else t.hidden++
          continue
        }
        const left=Math.max(x,a.left),top=Math.max(y,a.top)
        const right=Math.min(x+width,a.right),bottom=Math.min(y+height,a.bottom)
        if(preview&&total===1&&scale===1&&el.getClientRects().length===1){
          let placed=true
          for(let p=el;p;p=p.parentElement)if(['sticky','fixed'].includes(getComputedStyle(p).position)){placed=false;break}
          if(placed)t.documentBox=[r.left+scrollX,r.top+scrollY,r.width,r.height].map(Math.round)
        }
        const outside=r.bottom<=y||r.top>=y+height||r.left>=x+width||r.right<=x
        if(!outside&&(right<=left||bottom<=top)){t.hidden++;continue}
        t.visible++
        if(outside){t.outside++;continue}
        const control=el.closest(controls)||(el.tabIndex>=0||el.hasAttribute('onclick')?el:null)
        const cut=left-r.left>.5||top-r.top>.5||r.right-right>.5||r.bottom-bottom>.5
        let hits=0,blocked=0,edge=bottom
        // Visibility tracking is conservative for filters, transforms and
        // translucency. Look for actual interceptors before blaming an overlap.
        if(control||!isVisible)for(const [u,v] of points) {
          const hit=document.elementFromPoint(inset(left,right,u),inset(top,bottom,v))
          if((control||el).contains(hit))hits++
          else if(hit&&!hit.contains(el)){
            blocked++
            if(v===1)for(let p=hit;p&&p!==document.body;p=p.parentElement){
              if(!['sticky','fixed'].includes(getComputedStyle(p).position))continue
              const bar=p.getBoundingClientRect()
              if(bar.left<=left&&bar.right>=right&&bar.bottom>=bottom)edge=Math.min(edge,bar.top)
              break
            }
          }
        }
        if(control) {
          t.controls=(t.controls||0)+1
          t.reachable??=0
          if(hits&&!control.matches(':disabled')&&!control.closest('[inert],[aria-disabled=true]')){
            t.reachable++
            t.firstActionable??=bounds(control.getBoundingClientRect())
          }
        }
        if(!isVisible&&blocked){
          t.occluded=(t.occluded||0)+1
          if(!hits){t.covered++;continue}
        }else if(!isVisible&&!cut){
          // Even a faint grain texture over the whole page invalidates the
          // browser's visibility guarantee. Report a fit when all five probes
          // land, keeping the uncertainty about pass-through paint explicit.
          if(hits!==points.length){t.unknown++;continue}
          t.paintUncertain=(t.paintUncertain||0)+1
        }
        if(cut||(!isVisible&&blocked)){
          t.partial++
          t.firstPartial??=bounds({left,top,width:right-left,height:bottom-top})
          // One object, one box. Report clipping separately from coverage
          // by other paint. A hit test cannot tell how opaque an overlay is.
          if(total===1&&cut&&scale===1&&isVisible&&!blocked&&el.getClientRects().length===1){
            const cropped=[r.left-left,r.top-top,right-r.right,bottom-r.bottom]
            const edges=['left','top','right','bottom'].filter((_,i)=>cropped[i]<-.5)
            t.clip={percent:+(100*(right-left)*(bottom-top)/(r.width*r.height)).toFixed(1),edges}
          }
          // Only quote an observed lower edge. More window height may not
          // help when a panel or a pinned bar sets that edge.
          const gap=Math.ceil(r.bottom-edge)
          if(left-r.left<=.5&&top-r.top<=.5&&r.right-right<=.5&&edge>r.top&&
             gap>0&&gap<(t.nextPx??Infinity)&&r.height<=edge-y+.5){
            t.nextPx=gap
            t.nextEdge=edge<bottom?'bar':bottom<y+height-.5?'clip':'window'
          }
        }else{
          t.full++
          t.firstFull??=bounds(r)
          // Half a pixel is tolerated for a fit count. Pixel equality needs
          // the whole box, including its outermost antialiased edges.
          if(total===1&&isVisible&&scale===1&&left<=r.left&&top<=r.top&&
             right>=r.right&&bottom>=r.bottom&&el.getClientRects().length===1&&
             !el.getAnimations({subtree:true}).some(a=>a.pending||a.playState==='running')){
            const now=el.getBoundingClientRect()
            if(now.left===r.left&&now.top===r.top&&now.right===r.right&&now.bottom===r.bottom)
              t.area=[r.left-x,r.top-y,r.right-x,r.bottom-y]
          }
        }
      }
      return t
    }
    return {tracks:Object.fromEntries(groups.map(([name,nodes])=>[name,count(nodes,name==='preview')])),
      frame:[performance.timeOrigin,window.navigation?.currentEntry?.id,
        visualViewport.pageLeft,visualViewport.pageTop,width,height]}
  },bindings)
  for(const t of Object.values(tracks))if(t.area){
    areas.set(t,[...t.area,...frame])
    delete t.area
  }
  return tracks
}

export const clipNote=t=>t.clip?
  t.clip.percent+'% of box in view · clipped '+t.clip.edges.join(' + '):'partial'

export function pixelNote({identical,fromStep}){
  return (identical?'same box pixels as step ':'box pixels differ from step ')+fromStep
}

export function describeTracks(result={}) {
  return Object.entries(result).map(([name,t])=>{
    if(!t.total)return name+' · no matches'
    const parts=[name,t.visible?t.full+'/'+t.visible+' full':'no confirmed boxes']
    for(const key of ['partial','covered','outside','hidden','unknown','omitted'])
      if(t[key])parts.push(t[key]+' '+key)
    if(t.clip)parts.push(clipNote(t))
    if(t.occluded>t.covered)parts.push((t.occluded-t.covered)+' partially covered')
    if(t.controls)parts.push(t.reachable+'/'+t.controls+' pointer reachable')
    if(t.nextPx)parts.push('next extends '+t.nextPx+'px past '+t.nextEdge+' edge')
    if(t.paintUncertain)parts.push('check paint on '+t.paintUncertain+' full')
    if(t.scale)parts.push('viewport scale '+t.scale)
    if(t.pixels)parts.push(pixelNote(t.pixels))
    return parts.join(' · ')
  })
}
