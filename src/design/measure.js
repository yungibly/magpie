// This closure stays in one disposable local page for the whole experiment.
// A WeakMap distinguishes a moved box from an impostor at the same position.
import {extract} from './model/extract.js'
import {added,wraps} from './prove.js'

function instrument({scope,selectors,cases,apply,collect,viewport}) {
  const unique=selector=>{
    const nodes=document.querySelectorAll(selector)
    if(nodes.length!==1) throw Error('Selector '+selector+' matched '+nodes.length+' elements. Choose exactly one.')
    return nodes[0]
  }
  const root=unique(scope)
  const ids=new WeakMap(),originals=new Map()
  let uid=0
  const identity=node=>{
    if(!ids.has(node)) ids.set(node,++uid)
    return ids.get(node)
  }
  const scoped=selector=>{
    const nodes=Array.from(root.querySelectorAll(selector))
    if(root.matches(selector)) nodes.unshift(root)
    if(nodes.length!==1) throw Error('Selector '+selector+' matched '+nodes.length+' elements within '+scope+'. Choose exactly one.')
    return nodes[0]
  }
  const roles=Object.entries(selectors).map(([name,s])=>[name,scoped(s)])
  if(new Set(roles.map(r=>r[1])).size!==roles.length) throw Error('Each role must point to a different element.')
  const scenarios=cases.map(c=>{
    const edits=Object.entries(c.text).map(([selector,value])=>{
      const el=scoped(selector)
      if(el.children.length||el.childNodes.length!==1||el.firstChild.nodeType!==3||
        /^(script|style|title|textarea|template|noscript)$/i.test(el.localName)) throw Error('Stress selector '+selector+' needs one plain text node.')
      const child=el.firstChild
      originals.set(child,child.data)
      return [child,value]
    })
    return {name:c.name,edits}
  })
  const texts=[]
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT)
  for(let n; (n=walker.nextNode())&&texts.length<500;) {
    if(n.data.trim()&&!/^(script|style|title|textarea|template|noscript)$/i.test(n.parentElement?.localName)) texts.push(n)
  }
  const range=document.createRange()
  const visibility={opacityProperty:true,visibilityProperty:true}
  // A display:contents wrapper contributes no box to the paint tree. The
  // children (including raw text) can still be the entire user-visible list.
  function contentsRect(el) {
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,count=0
    function add(r){
      if(!r.width||!r.height)return
      count++
      left=Math.min(left,r.left);top=Math.min(top,r.top)
      right=Math.max(right,r.right);bottom=Math.max(bottom,r.bottom)
    }
    function visit(parent){
      for(const n of parent.childNodes){
        if(n.nodeType===1){
          if(getComputedStyle(n).display==='contents')visit(n)
          else if(n.checkVisibility(visibility))add(n.getBoundingClientRect())
        }else if(n.nodeType===3&&n.data.trim()&&visible(n,new Map(),new Set())){
          range.selectNodeContents(n)
          for(const r of range.getClientRects())add(r)
        }
      }
    }
    visit(el)
    return count?{left,top,width:right-left,height:bottom-top,count}:{left:0,top:0,width:0,height:0,count}
  }
  function visible(n,clipping,risks) {
    const el=n.parentElement
    if(!el?.isConnected) return false
    const paint=getComputedStyle(el)
    if(paint.display==='contents'){
      if(paint.visibility!=='visible') return false
      let p=el.parentElement
      while(p&&getComputedStyle(p).display==='contents')p=p.parentElement
      if(!p?.checkVisibility(visibility))return false
    }else if(!el.checkVisibility(visibility)) return false
    if(/rgba\(.*,\s*0\)$/.test(paint.webkitTextFillColor)&&paint.backgroundClip!=='text') return false
    let left=0,top=-scrollY,right=innerWidth,bottom=document.scrollingElement.scrollHeight-scrollY
    // A nonempty Range can be wholly inside a collapsed overflow:hidden
    // ancestor. Count fragments only where they can actually be seen.
    for(let p=el;p;p=p.parentElement) {
      let clip=clipping.get(p)
      if(!clip) {
        const s=getComputedStyle(p)
        const fixed=s.position==='fixed'
        const x=['hidden','clip'].includes(s.overflowX), y=['hidden','clip'].includes(s.overflowY)
        const r=(x||y)?p.getBoundingClientRect():null
        const mask=s.clipPath!=='none'||s.maskImage!=='none'||s.clip!=='auto'
        const risk=mask?[identity(p),s.clipPath,s.clip,s.maskImage].join('/'):null
        clip={fixed,x,y,r,risk}
        clipping.set(p,clip)
      }
      const {fixed,x,y,r,risk}=clip
      if(risk) risks.add(risk)
      if(fixed){top=Math.max(top,0);bottom=Math.min(bottom,innerHeight)}
      if(x){left=Math.max(left,r.left);right=Math.min(right,r.right)}
      if(y){top=Math.max(top,r.top);bottom=Math.min(bottom,r.bottom)}
    }
    if(right<=left||bottom<=top) return false
    range.selectNodeContents(n)
    return Array.from(range.getClientRects()).some(r=>
      Math.min(r.right,right)-Math.max(r.left,left)>=1&&Math.min(r.bottom,bottom)-Math.max(r.top,top)>=1)
  }
  // A control can keep its text and layout box under an overlay. Check the
  // center and four inset points without clicking or changing focus.
  function reachable(control,x,y,w,h) {
    const left=Math.max(x,0),top=Math.max(y,0)
    const width=Math.min(x+w,innerWidth)-left,height=Math.min(y+h,innerHeight)-top
    return [[.5,.5],[.2,.2],[.8,.2],[.2,.8],[.8,.8]].some(([u,v])=>
      control.contains(document.elementFromPoint(left+width*u,top+height*v)))
  }
  function measurePin(el) {
    const style=getComputedStyle(el)
    const group=style.display==='contents'
    const {left,top,width:w,height:h,count}=group?contentsRect(el):el.getBoundingClientRect()
    const hidden=!w||!h||!group&&!el.checkVisibility(visibility)
    const state=hidden?'hidden':top>=innerHeight?'below':top+h<=0?'above':
      left>=innerWidth||left+w<=0?'unmeasured':
      left<-.5||top<-.5||left+w>innerWidth+.5||top+h>innerHeight+.5?'partial':'in frame'
    const p={state,rect:[left,top,w,h].map(Math.round),size:parseFloat(style.fontSize),...(group&&{fragments:count})}
    if(state==='in frame'||state==='partial') {
      const control=el.closest('button,a[href],input,select,textarea,summary,label,[onclick],[tabindex],'+
        '[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="radio"],[role="switch"]')
      if(control) p.reachable=reachable(control,left,top,w,h)
    }
    return p
  }
  function measure(css) {
    const probe=apply(css,true)
    const clipping=new Map(),risks=new Set()
    probe.visible=texts.filter(n=>visible(n,clipping,risks)).map(identity)
    // Do not export any stylesheet text or mask URLs from the local page.
    probe.clipping=[...risks].map(token=>maskId(token))
    if(viewport) probe.pins=Object.fromEntries(roles.map(([name,el])=>[name,measurePin(el)]))
    return probe
  }
  const masks=new Map()
  function maskId(value) {
    if(!masks.has(value)) masks.set(value,masks.size+1)
    return masks.get(value)
  }
  return css=>{
    const stressed=[]
    for(const {name,edits} of scenarios) {
      try {
        for(const [node,value] of edits) node.data=value
        stressed.push({name,probe:measure(css)})
      }finally{for(const [node] of edits) node.data=originals.get(node)}
    }
    const primary=measure(css)
    const base={probes:[{name:'base',probe:primary},...stressed]}
    if(!root.isConnected||unique(scope)!==root) return {...base,error:'The scoped node was replaced.'}
    const bindings={},nodes={},pin=new Map(roles.map(([k,v])=>[v,k]))
    const bottom=Math.max(innerHeight,Math.ceil(root.getBoundingClientRect().bottom+scrollY))
    try {
      // Review maps page coordinates to the exact screenshot. Include the
      // surroundings of a scoped section so competitors outside it still count.
      const windowBox=viewport?{selector:'body',minY:scrollY,maxHeight:scrollY+innerHeight}:
        {selector:scope,maxHeight:Math.min(12000,bottom)}
      const {boxes,width,height,warnings}=collect({...windowBox,retain:pin,onBox(el,id){
        nodes[id]=identity(el)
        if(pin.has(el)) bindings[pin.get(el)]=id
      }})
      const lost=roles.map(r=>r[0]).filter(k=>!bindings[k]||!boxes.some(b=>b.id===bindings[k]))
      if(lost.length&&!viewport) return {...base,error:'Unmeasurable pinned role '+lost.join(', ')+'.'}
      for(const b of boxes) {
        delete b.href
        if(viewport) b.y-=scrollY
      }
      if(viewport){
        base.offset=scrollY
        base.pageHeight=document.documentElement.scrollHeight
        base.pins=primary.pins
        for(const [name,p] of Object.entries(base.pins)){
          p.id=bindings[name]||null
          if(!p.fragments&&lost.includes(name)&&['partial','in frame'].includes(p.state))p.state='unmeasured'
        }
      }
      return {...base,sample:{boxes,width,height:viewport?innerHeight:height,warnings},bindings,nodes}
    }catch(e){return {...base,error:e.message}}
  }
}

export async function instrumentJob(job,{scope,bindings,cases,viewport=false}) {
  const collect=await job.page.evaluateHandle('('+extract+')')
  const measure=await job.page.evaluateHandle(instrument,{scope,selectors:bindings,cases,apply:job.run,collect,viewport}).catch(e=>{
    const message=e.message.split('\n')[0].replace(/^page\.evaluateHandle: (Error: )?/,'')
    throw Error(job.width+'px · '+message+(message.includes('matched 0 elements')?' If content appears late, retry with --wait MS.':''))
  })
  return async css=>{
    const result=await measure.evaluate((fn,text)=>fn(text),css)
    return result
  }
}

export function guard({name,probe},baseline) {
  const before=baseline?.probe||probe
  const findings=probe.findings
  const regressions=added(before.findings,findings)
  const seen=new Set(probe.visible)
  const missing=before.visible.filter(id=>!seen.has(id))
  if(missing.length) regressions.push({kind:'text-disappeared',nodes:missing})
  // Compare each stress case to its own baseline, including unseen widths.
  for(const [el,pin] of Object.entries(probe.pins||{})){
    const previous=before.pins[el],from=previous.state,to=pin.state
    if(from!=='hidden'&&to==='hidden') regressions.push({kind:'target-hidden',el})
    else if((from==='in frame'||from==='partial')&&['above','below','unmeasured'].includes(to)){
      const kind=to==='unmeasured'?'target-unmeasured':'target-out-of-frame'
      regressions.push({kind,el,from,to})
    }else if(previous.reachable&&pin.reachable===false) regressions.push({kind:'target-blocked',el})
    else if(from==='in frame'&&to==='partial') regressions.push({kind:'target-partial',el,from,to})
  }
  if(probe.clipping.some(id=>!before.clipping.includes(id))) regressions.push({kind:'text-clip-unverified'})
  if(before.focus?.foreground&&!probe.focus?.foreground) regressions.push({kind:'focus-unmeasurable'})
  if((probe.ellipsis||0)>(before.ellipsis||0)) regressions.push({kind:'additional-ellipsis'})
  return {name,findings,regressions,wraps:wraps(before.lines,probe.lines),reading:probe.reading,
    ...(probe.focus?{focus:probe.focus}:{}),lines:probe.lines,visible:probe.visible}
}
