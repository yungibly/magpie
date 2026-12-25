// Installed in an isolated world for one disposable, guarded browser visit.
export function installPeel(requested,near) {
  const subject=probe.node('t1')
  const sheet=new CSSStyleSheet()
  document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
  const reset='*,*::before,*::after{transition:none!important;animation-play-state:paused!important;caret-color:transparent!important}'
  sheet.replaceSync(reset)
  for(const a of document.getAnimations()) try {a.pause()} catch {}
  for(const v of document.querySelectorAll('video')) v.pause()
  const effects={
    layer:{opacity:'0'},
    ink:{'-webkit-text-fill-color':'transparent','-webkit-text-stroke-color':'transparent','text-shadow':'none','text-decoration-color':'transparent'},
    background:{'background-image':'none','background-color':'transparent'},
    blend:{'mix-blend-mode':'normal','background-blend-mode':'normal'},
    shadow:{'box-shadow':'none','text-shadow':'none'},
    filter:{filter:'none','backdrop-filter':'none'},
    mask:{'mask-image':'none','clip-path':'none'},
    border:{'border-color':'transparent','outline-color':'transparent'},
    before:{opacity:'0'},after:{opacity:'0'}
  }
  function inspect(el) {
    const s=getComputedStyle(el),active=[],style={}
    function add(name,property) {
      if(!active.includes(name))active.push(name)
      const value=s.getPropertyValue(property)
      style[property]=/url\(|image-set\(|cross-fade\(|paint\(|element\(|["'\\]/i.test(value)?'image or external resource':value.slice(0,400)
    }
    for(const [kind,names] of Object.entries(effects)){
      if(kind==='layer'||kind==='ink'||kind==='border') continue
      if(kind==='before'||kind==='after'){
        const p=getComputedStyle(el,'::'+kind)
        if(!['none','normal'].includes(p.content)&&p.display!=='none'&&+p.opacity) active.push(kind)
        continue
      }
      for(const [k,v] of Object.entries(names)){
        const value=s.getPropertyValue(k)
        if(value&&value!==v&&!(k==='background-color'&&value==='rgba(0, 0, 0, 0)'))add(kind,k)
      }
    }
    if(Array.from(el.childNodes).some(n=>n.nodeType===3&&n.data.trim())) add('ink','-webkit-text-fill-color')
    if(parseFloat(s.borderWidth)>0) add('border','border-color')
    if(s.backgroundClip==='text') style['background-clip']='text'
    if(s.opacity!=='1') style.opacity=s.opacity
    if(s.isolation!=='auto') style.isolation=s.isolation
    if(s.transform!=='none') style.transform=s.transform
    return {active,style}
  }
  function path(el){
    const parts=[]
    for(let n=el;n?.parentElement;n=n.parentElement){
      if(parts.length>70) throw Error('Element nesting exceeds the paint limit.')
      parts.unshift(':nth-child('+(Array.prototype.indexOf.call(n.parentElement.children,n)+1)+')')
    }
    return [':root',...parts].join(' > ')
  }
  const rect=el=>{
    const r=el.getBoundingClientRect()
    return [r.x,r.y,r.width,r.height].map(x=>Math.round(x*100)/100)
  }
  const nodes=[subject,...Array.from(subject.querySelectorAll('*')).slice(0,36)]
  if(near){
    const matches=document.querySelectorAll(near)
    if(matches.length!==1)throw Error('Choose one neighboring element with --near.')
    const other=matches[0]
    if(other.contains(subject)||subject.contains(other))throw Error('Choose two independent layers. One must not contain the other.')
    nodes.push(other)
  }
  const facts=nodes.map(inspect)
  const plans=[]
  const choose=(index,effect)=>{
    if(plans.some(p=>p.index===index&&p.effect===effect))return
    const r=rect(nodes[index])
    if(!r[2]||!r[3]||r[0]>=innerWidth||r[1]>=innerHeight||r[0]+r[2]<=0||r[1]+r[3]<=0)return
    plans.push({effect,index,rect:r,style:facts[index].style})
  }
  if(near){
    choose(0,'layer')
    choose(nodes.length-1,'layer')
    if(plans.length!==2)throw Error('Both layers must be in the same viewport.')
    plans[1].neighbor=true
  }else if(requested){
    for(const name of requested)choose(0,name)
  }else{
    choose(0,'layer')
    for(const name of ['blend','filter','mask','before','after','background','shadow','ink','border']){
      const i=facts.findIndex(f=>f.active.includes(name))
      if(i>=0&&plans.length<4)choose(i,name)
    }
  }
  const geometry=()=>JSON.stringify([scrollX,scrollY,document.documentElement.scrollHeight,...nodes.map(rect)])
  const initial=geometry()
  function check(){
    return !nodes.every(n=>n.isConnected)||geometry()!==initial
  }
  const undo=()=>{sheet.replaceSync(reset);return check()}
  function mute(i){
    const {index,effect}=plans[i],el=nodes[index]
    const selector=path(el)
    if(!el.isConnected||document.querySelector(selector)!==el) throw Error('Selected element was replaced.')
    const part=(effect==='before'||effect==='after')?'::'+effect:''
    const read=()=>{
      const s=getComputedStyle(el,part||null)
      return Object.keys(effects[effect]).map(k=>s.getPropertyValue(k))
    }
    const prev=read()
    const rules=Object.entries(effects[effect]).map(([k,v])=>k+':'+v+'!important').join(';')
    sheet.replaceSync(reset+selector+part+'{'+rules+'}')
    const values=read()
    const altered=values.some((v,j)=>prev[j]!==v)
    return {altered,moved:check()}
  }
  globalThis.experiment={mute,undo,check}
  return {plans,offset:scrollY,limited:subject.querySelectorAll('*').length>36,
    surroundings:[subject.parentElement,subject.parentElement?.parentElement].filter(Boolean).map(el=>({rect:rect(el),style:inspect(el).style}))}
}

// A full-card anchor is often the event target even when a picture, a canvas
// or a duplicate heading does the painting. Include pointer-transparent
// siblings in paint order. This proposes a subject, not proof of visibility.
export function hitStack(at,depth) {
  const pointer=document.elementFromPoint(...at)
  const extra=new CSSStyleSheet()
  extra.replaceSync('*{pointer-events:auto!important}')
  let stack
  try {
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,extra]
    stack=document.elementsFromPoint(...at)
  }finally{document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==extra)}
  const items=[]
  for(const el of stack.slice(0,64)) {
    if(el===document.body||el===document.documentElement)continue
    const e=el.closest('svg')||el
    if(items.some(n=>n.e===e)||!e.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const s=getComputedStyle(e),r=e.getBoundingClientRect()
    const rect=[r.x,r.y,r.width,r.height].map(Math.round)
    const media=e.matches('canvas,video,img,svg,iframe')
    const gradient=s.backgroundImage.includes('gradient(')
    const text=Array.from(e.childNodes).some(n=>{
      if(n.nodeType!==3||!n.data.trim())return false
      const range=document.createRange()
      range.selectNodeContents(n)
      return Array.from(range.getClientRects()).some(b=>b.left<=at[0]&&b.right>=at[0]&&b.top<=at[1]&&b.bottom>=at[1])
    })
    const role=media?e.localName:text?'text':gradient?'gradient':s.backgroundImage!=='none'?'image':
      s.backgroundColor!=='rgba(0, 0, 0, 0)'?'surface':e.matches('a,button')?'control':'box'
    items.push({e,role,rect,hit:pointer===e})
    if(items.length===24)break
  }
  const ix=items.findIndex(n=>!['box','control'].includes(n.role))
  const index=depth??(ix<0?0:ix)
  const item=items[index]
  if(!item)return {reason:'No visible layer at this point or depth.'}
  const e=depth==null&&item.role==='text'?item.e.closest('h1,h2,h3,h4,h5,h6,[role=heading],p,button')||item.e:item.e
  let path=''
  for(let p=e;p?.parentElement;p=p.parentElement)
    path=' > :nth-child('+(Array.prototype.indexOf.call(p.parentElement.children,p)+1)+')'+path
  const selector=':root'+path
  if(document.querySelector(selector)!==e)return {reason:'No unique light DOM path for this layer.'}
  return {selector,stack:items.map(({e,...n},i)=>({...n,depth:i})),depth:index,grouped:e!==item.e}
}
