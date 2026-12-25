// Use names chosen by the reviewer. Pairing never creates a new finding or score.
export function validatePairs(pairs=[],bindings={}) {
  if(!Array.isArray(pairs)||pairs.length>6) throw Error('Use up to six --pair options.')
  const seen=new Set()
  return pairs.map(value=>{
    const parts=typeof value==='string'?value.split(','):value
    if(!Array.isArray(parts)||parts.length!==2||!parts.every(s=>typeof s==='string'))
      throw Error('Use --pair total,review with two bound names.')
    const names=parts.map(s=>s.trim())
    if(names[0]===names[1]||names.some(k=>!/^[a-z][\w-]{0,31}$/i.test(k)||k in Object.prototype||!Object.hasOwn(bindings,k)))
      throw Error('Each --pair needs two different names from --bind, e.g. --pair total,review.')
    const key=[...names].sort().join(',')
    if(seen.has(key)) throw Error('Use each pair only once.')
    seen.add(key)
    return names
  })
}

// Runs synchronously after capture. Live ranges follow sticky ancestors without
// resuming the application clock. No strings from the page leave this function.
function probe({scope,bindings,pairs}) {
  const root=document.querySelector(scope)
  const visibility={opacityProperty:true,visibilityProperty:true}
  const doc=document.scrollingElement
  const locked=s=>s==='hidden'||s==='clip'
  const overflow=getComputedStyle(document.documentElement).overflowY
  const pageScroll=!locked(overflow)&&!(overflow==='visible'&&locked(getComputedStyle(document.body).overflowY))
  const viewport={left:0,top:0,right:innerWidth,bottom:innerHeight}
  const round=Math.round
  const union=rs=>({
    left:Math.min(...rs.map(r=>r.left)),right:Math.max(...rs.map(r=>r.right)),
    top:Math.min(...rs.map(r=>r.top)),bottom:Math.max(...rs.map(r=>r.bottom))
  })
  const fits=(r,p)=>(!p.x||r.left>=p.left-.5&&r.right<=p.right+.5)&&
    (!p.y||r.top>=p.top-.5&&r.bottom<=p.bottom+.5)
  function box(el) {
    if(el===doc)return {...viewport,x:true,y:true}
    const r=el.getBoundingClientRect(),s=getComputedStyle(el)
    const top=r.top+el.clientTop,left=r.left+el.clientLeft
    return {left,top,right:left+el.clientWidth,bottom:top+el.clientHeight,
      x:s.overflowX!=='visible',y:s.overflowY!=='visible'}
  }

  // A grid cell can touch the button next door while its words sit at the
  // opposite end. Use text fragments, whole controls and media, then a box
  // only for roles without such content. This also handles display:contents.
  function readRole(name) {
    const selector=bindings[name]
    const el=root.matches(selector)?root:root.querySelector(selector)
    const sources=[],clips=new Set()
    let moving=false,complex=false,count=0
    function add(node,parent) {
      const ancestors=[]
      for(let p=parent;p&&p!==doc;p=p.parentElement) {
        const s=getComputedStyle(p)
        if(s.position==='sticky'||s.position==='fixed')moving=true
        if(s.display!=='contents'&&(s.overflowX!=='visible'||s.overflowY!=='visible')){
          clips.add(p)
          ancestors.push(p)
        }
      }
      sources.push({node,ancestors})
    }
    function visit(n) {
      if(++count>512){complex=true;return}
      if(n.nodeType===3&&n.data.trim()){
        if(getComputedStyle(n.parentElement).visibility!=='visible')return
        let parent=n.parentElement
        while(parent&&getComputedStyle(parent).display==='contents')parent=parent.parentElement
        if(!parent?.checkVisibility(visibility))return
        const range=document.createRange()
        range.selectNodeContents(n)
        add(range,n.parentElement)
      }
      if(n.nodeType!==1)return
      const style=getComputedStyle(n),group=style.display==='contents'
      if(!group&&!n.checkVisibility(visibility))return
      if(style.position==='sticky'||style.position==='fixed')moving=true
      if(!group&&n.matches('button,input,textarea,select,a[href],[role="button"],img,svg,canvas,video,iframe')){
        add(n,n.parentElement)
        return
      }
      for(const child of n.childNodes){
        visit(child)
        if(complex)return
      }
    }
    if(el) {
      visit(el)
      if(!sources.length&&el.checkVisibility(visibility))add(el,el.parentElement)
    }
    function fragments(){
      const out=[]
      for(const {node,ancestors} of sources){
        for(const r of node.getClientRects())if(r.width&&r.height){
          if(out.length>=128){complex=true;return []}
          out.push({r,ancestors})
        }
      }
      return out
    }
    const initial=fragments()
    return {el,clips,moving,fragments,issue:complex?'too large':!initial.length?'hidden':null}
  }
  const roles=new Map([...new Set(pairs.flat())].map(name=>[name,readRole(name)]))
  return pairs.map(names=>{
    const pair=names.map(n=>roles.get(n))
    const issues=pair.flatMap((r,i)=>r.issue?[names[i]+' '+r.issue]:[])
    if(issues.length)return {names,issues,first:false,together:null}
    const moving=names.filter(n=>roles.get(n).moving)
    const contains=pair.findIndex((r,i)=>r.el.contains(pair[1-i].el))
    const clips=[...new Set(pair.flatMap(r=>[...r.clips]))]
    const ports=clips.filter(p=>/^(auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY)&&p.scrollHeight>p.clientHeight)
    ports.sort((a,b)=>a===b?0:a.contains(b)?1:b.contains(a)?-1:0)
    const nested=ports.length
    if(pageScroll&&doc.scrollHeight>innerHeight)ports.push(doc)
    const start=ports.map(p=>({top:p.scrollTop,left:p.scrollLeft,behavior:'instant'}))
    const parts=()=>pair.map(r=>r.fragments())
    function measure(groups) {
      const areas=new Map(clips.map(el=>[el,box(el)]))
      const bounds=groups.map(g=>union(g.map(f=>f.r)))
      const states=bounds.map((r,i)=>{
        if(r.top>=innerHeight)return 'below'
        if(r.bottom<=0)return 'above'
        if(!fits(r,box(doc)))return 'partial'
        return groups[i].some(f=>f.ancestors.some(p=>!fits(f.r,areas.get(p))))?'clipped':'fits'
      })
      const [a,b]=bounds
      let gap=Infinity,dx,dy,overlap=false
      for(const {r:l} of groups[0])for(const {r:r} of groups[1]){
        const x=Math.max(l.left-r.right,r.left-l.right),y=Math.max(l.top-r.bottom,r.top-l.bottom)
        if(x<0&&y<0)overlap=true
        const dist=Math.hypot(Math.max(0,x),Math.max(0,y))
        if(dist<gap){gap=dist;dx=Math.max(0,x);dy=Math.max(0,y)}
      }
      const cx=(b.left+b.right-a.left-a.right)/2,cy=(b.top+b.bottom-a.top-a.bottom)/2
      const all=union(bounds)
      const aligned=['left','right','top','bottom'].filter(k=>Math.abs(a[k]-b[k])<=1)
      if(Math.abs(cx)<=1)aligned.push('center x')
      if(Math.abs(cy)<=1)aligned.push('center y')
      return {y:scrollY,...(nested&&{inner:ports.slice(0,nested).map(p=>p.scrollTop)}),states,
        bounds:bounds.map(r=>[r.left,r.top,r.right-r.left,r.bottom-r.top].map(round)),
        gap:round(gap),dx:round(dx),dy:round(dy),overlap,aligned,
        centers:[round(cx),round(cy)],widthPercent:round(100*Math.abs(cx)/innerWidth),
        span:[round(all.right-all.left),round(all.bottom-all.top)]}
    }
    const joint=m=>m.states.every(s=>s==='fits')
    const initial=measure(parts()),first=joint(initial)
    let after=null,samples=1
    const excess=Math.max(0,initial.span[1]-innerHeight)
    const split=excess>0&&!moving.length&&!nested
    // Try the nearest feasible scroll, midpoint and both limits. A sticky
    // element may change the feasible interval, so also try each role alone.
    // Only count positions reread in the browser, including any snap effects.
    function explore(i,groups) {
      if(i===ports.length) {
        const m=measure(groups)
        if(!joint(m))return
        if(first&&m.gap===initial.gap&&m.centers.every((v,j)=>v===initial.centers[j]))return
        if(!after||after.overlap&&!m.overlap)after=m
        return
      }
      const p=ports[i],area=box(p),origin=start[i].top
      const rects=groups.map(g=>g.filter(f=>p===doc||f.ancestors.includes(p)).map(f=>f.r))
      const max=p.scrollHeight-p.clientHeight
      const values=new Set()
      function candidates(rs) {
        if(!rs.length)return
        const r=union(rs),lo=origin+r.bottom-area.bottom,hi=origin+r.top-area.top
        for(const y of [Math.min(hi,Math.max(lo,origin)),(lo+hi)/2,lo,hi])
          values.add(Math.min(max,Math.max(0,round(y))))
      }
      candidates(rects.flat())
      if(moving.length){rects.forEach(candidates);values.add(0);values.add(max)}
      values.add(origin)
      try {
        for(const y of values){
          if(samples>=48||after&&!after.overlap)break
          if(y!==p.scrollTop)p.scrollTo({...start[i],top:y})
          const next=parts()
          samples++
          if(next.every(g=>g.length&&g.every(f=>p!==doc&&!f.ancestors.includes(p)||fits(f.r,area))))explore(i+1,next)
        }
      } finally {
        if(p.scrollTop!==origin||p.scrollLeft!==start[i].left)p.scrollTo(start[i])
      }
    }
    if(ports.length&&(!first||moving.length)&&!split)explore(0,parts())
    const together=first||!!after||(!split&&ports.length?null:false)
    return {names,first,together,initial,after,moving,nested,samples,...(split&&{excess}),
      ...(contains>=0&&{contains:names[contains]})}
  })
}

function summary(pair) {
  const {names,first,initial,after,issues,contains,excess,nested}=pair
  const prefix=names.join(' + ')+' · '
  if(issues)return prefix+issues.join(', ')
  const m=after&&!first?after:initial
  const where=after&&['y='+after.y,nested?'inner y='+after.inner.join('/'):''].filter(Boolean).join(', ')
  const missing=initial.states.flatMap((s,i)=>s==='fits'?[]:[names[i]+' '+s]).join(', ')
  const fit=first?'both fit on first screen':after?'both fit after scrolling to '+where:
    excess?'span exceeds screen height by '+excess+'px':missing+' on first screen, no shared view found'+(nested?' with inner scrolling':'')
  const [x,y]=m.centers
  const direction=[m.dy?(y<0?'above':'below'):'',m.dx?(x<0?'left':'right'):''].filter(Boolean).join(' and ')
  const relation=contains?contains+' contains '+names.find(n=>n!==contains):m.overlap?'bounds overlap':
    direction?names[1]+' '+direction+', '+m.gap+'px gap':'edges touch'
  const edge=m.aligned[0]
  const alignment=edge==='center x'?'horizontal centers align':edge==='center y'?'vertical centers align':
    edge?edge+' edges align':''
  const across=m.dx?m.widthPercent+'% of width between centers':''
  const change=first&&after?(after.overlap?'bounds overlap':'gap '+after.gap+'px')+' at '+where:
    after&&initial.gap!==after.gap?'initial gap '+initial.gap+'px':''
  return prefix+[fit,relation,alignment,across,change].filter(Boolean).join(' · ')
}

export async function readPairs(page,scope,bindings,validatedPairs) {
  if(!validatedPairs?.length)return []
  const rows=await page.evaluate(probe,{scope,bindings,pairs:validatedPairs})
  return rows.map(row=>({...row,summary:summary(row)}))
}
