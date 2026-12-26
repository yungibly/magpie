const percent=x=>x==null?'?':Math.round(100*x)+'%'
const xy=r=>r?.slice(0,2).map(Math.round).join(',')
const visible=pin=>pin?.state==='in frame'||pin?.state==='partial'
export function critique(views) {
  const evidence=[]
  for(const v of views){
    const {width,paint,pins,type}=v
    const add=(priority,code,where,why,probe)=>evidence.push({priority,width,code,where,why,probe})
    for(const c of v.checks) for(const issue of c.regressions)
      add(0,issue.kind,issue.el||xy(issue.at),c.name+' · newly flagged after the CSS change.','Check the content before judging finish.')
    for(const [i,[name,p]] of Object.entries(pins).entries()){
      if(!visible(p)) add(i===0?1:4,'out-of-frame',name,
        name+' is '+p.state+' at '+xy(p.rect)+'.',
        'Does the task require this now? Compare a tighter sequence with a deliberate cue to continue.')
      else if(p.state==='partial'&&p.rect[1]+p.rect[3]>v.height&&p.rect[3]<=v.height)
        add(3,'cut',name,(p.rect[1]+p.rect[3]-v.height)+'px of '+name+' extends below the viewport.',
          'Check whether this invites a scroll or hides the decision.')
    }
    for(const f of paint.findings){
      if(!visible(pins[f.target])) continue
      if(pins[f.target].fragments&&f.code==='missing-target'){
        add(5,'fragmented',f.target,'The wrapper uses display:contents. The children supply its bounds.','Pin a child for contrast attribution.')
        continue
      }
      const other=paint.leaders.find(l=>l.id===f.competitor)
      const intended=f.competitor&&Object.keys(pins).find(name=>pins[name].id===f.competitor)
      const probe=intended?'Does '+intended+' clarify '+f.target+' or distract from it? Check the relationship before muting either.':
        f.code==='competing-emphasis'?'Check the thumbnail. If the competing region distracts from '+f.target+', try moving them into a deliberate sequence.':f.try
      add(f.code==='shared-paint'?4:2,f.code,f.target+(other?' vs '+xy(other.rect):''),f.why,probe)
    }
    for(const f of type?.findings||[]) add(f.role==='title'||f.role==='action'?2:4,f.kind,f.role+' at '+xy(f.rect),f.reason,f.fix)
    const overlaps=new Set()
    for(const c of v.checks) for(const f of c.findings) {
      if(c.regressions.includes(f))continue
      if(v.source&&f.at&&(f.at[1]>=v.height||f.at[1]+f.at[3]<=0||f.at[0]>=v.width))continue
      if(f.kind==='img-stretched'){
        add(5,f.kind,f.el||xy(f.at),c.name+' · the image box and natural proportions differ.',
          'Compare the visible subject with its source. An SVG can preserve its shape inside that box.')
        continue
      }
      if(v.source&&f.kind==='text-overlap'){
        if(overlaps.has(c.name))continue
        overlaps.add(c.name)
        add(5,'layers',xy(f.at),'Text layers intersect. This can be intentional.',
          'Inspect the original. Probe the stack with peel before inferring a collision.')
        continue
      }
      add(/overflow|clip|overlap/.test(f.kind)?1:5,f.kind,f.el||xy(f.at),
        c.name+' · '+f.kind+(f.ratio?' ('+f.ratio+'×)':'')+'.','Verify against the rendered background and intentional overlaps.')
    }
  }
  if(views.length>1) {
    for(const name of Object.keys(views[0].pins)){
      const pins=views.filter(v=>visible(v.pins[name])&&v.paint.targets[name]?.share>0)
      pins.sort((a,b)=>b.paint.targets[name].share-a.paint.targets[name].share)
      const high=pins[0],low=pins.at(-1)
      if(!high||high===low) continue
      const max=high.paint.targets[name],min=low.paint.targets[name]
      if(!max.uncertain&&!min.uncertain&&max.share>=.12&&max.share>min.share*2.5)
        evidence.push({priority:2,width:low.width,code:'emphasis-shift',where:name,
          why:name+' holds '+percent(max.share)+' of the contrast at '+high.width+'px, '+percent(min.share)+' here.',
          probe:'Check both views at thumbnail size. Does the new order still lead to the same task?'})
    }
  }
  const seen=new Set(),others=[],primary=[]
  for(const item of evidence.sort((a,b)=>a.priority-b.priority)){
    if(seen.has(item.code)) others.push(item)
    else primary.push(item)
    seen.add(item.code)
  }
  return [...primary,...others].map(({priority,...rest})=>rest)
}

export function compactReview(report,limit=4) {
  const {review,views,...head}=report
  return {...head,views:views.map(({width,height,offset,pageHeight,source,image,full,map,pins,pairs,paint,warnings,type})=>{
    const {composition,leaders,targets,limits}=paint
    const lines=type?.signals.filter(s=>s.binding||s.bound||s.role==='title').slice(0,4).map(({role,binding,rect,shape,size,leading})=>({role,binding,at:rect.slice(0,2),shape,size,leading}))
    return {width,height,source,image,full,map,offset,pageHeight,pins,pairs,lines,
      contrast:{hotspot:composition.hotspot,alternate:composition.alternate,unassigned:composition.unassigned,quiet:composition.quiet,
        leaders:leaders.slice(0,3).map(({id,role,at,share,uncertain})=>({id,role,at,share,uncertain})),
        targets:Object.fromEntries(Object.entries(targets).map(([k,{rank,share,uncertain}])=>[k,{rank,share,uncertain}]))},
      warnings:[...new Set([...warnings,...limits.slice(1)])]}
  }),review:review.slice(0,limit),more:Math.max(0,review.length-limit),
    limit:'Contrast is a visual cue. It cannot measure gaze, meaning or preference.',
    next:'Open glance, then board. Name the first read. Try two different ways to do the task, then challenge the preferred one with magpie compare.'}
}

export function describeReview(report){
  const {order,goal,views,memory,review,more}=report
  const lines=[goal,order.length?'Intended read · '+order.join(' → '):null,report.glance,report.board]
  for(const v of views) {
    const {leaders,hotspot,alternate,targets,quiet}=v.contrast
    lines.push('',v.width+'×'+v.height+(v.offset?' at scroll '+v.offset:'')+' · quiet '+percent(quiet)+' · strongest patch '+(xy(hotspot)||'unknown')+
        (alternate?' · near-equal patch '+xy(alternate.at)+' ('+percent(alternate.relative)+')':''),
      leaders.map(l=>l.role+' '+l.id+' '+percent(l.share)+' at '+xy(l.at)+(l.uncertain?'?':'')).join('   '),
      Object.entries(v.pins).map(([k,p])=>k+' '+p.state+' '+percent(targets[k]?.share)+' at '+xy(p.rect)).join('   '))
    for(const t of v.lines||[]) lines.push((t.binding||t.role)+' '+t.size+'px · line widths '+t.shape.slice(0,8).map(Math.round).join('/'))
    for(const pair of v.pairs||[]) lines.push(pair.summary)
    lines.push(...v.warnings,v.image,v.map,v.full)
    if(v.pageHeight>v.height&&!v.full&&!v.source)lines.push('Page continues to '+v.pageHeight+'px. Use review --full for the rest.')
  }
  lines.push('',report.limit)
  for(const f of review) lines.push([f.width+'px',f.code==='img-stretched'?'image fit':f.code,f.where].filter(Boolean).join(' · ')+'   '+f.why+' '+f.probe)
  if(more) lines.push(more+' more observations in the report.')
  if(memory) {
    lines.push('Previous decision · '+memory.goal+' ('+memory.status+')')
    for(const v of memory.judgments) lines.push(v.width+'px · '+v.because+' Cost · '+v.cost)
  }
  lines.push(report.next,report.path)
  return lines.filter(s=>s!=null).join('\n')
}
