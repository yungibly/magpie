// Installed once in a Chromium isolated world. Handles refer to element objects,
// never CSS selectors or the ordinal IDs assigned by a separate study.
export function installTrace({selector, at, expected}) {
  const handles = new WeakMap(), nodes = new Map()
  const handle = el => {
    if (!handles.has(el)) {
      const id = 't' + (nodes.size + 1)
      handles.set(el, id)
      nodes.set(id, el)
    }
    return handles.get(el)
  }
  const round = n => Math.round(n * 100) / 100
  const px = s => s?.endsWith('px') ? round(parseFloat(s)) : undefined
  const semantic = {h1:'heading',h2:'heading',h3:'heading',h4:'heading',h5:'heading',h6:'heading',
    p:'paragraph',a:'link',button:'button',header:'header',section:'section',nav:'navigation',
    article:'card',footer:'footer',main:'main',body:'page',html:'page',form:'form',input:'input',
    textarea:'input',select:'input',img:'image',svg:'image',picture:'image',figure:'figure',
    canvas:'canvas',video:'video',iframe:'frame',li:'item',ul:'list',ol:'list',aside:'aside'}
  const roles = new Set(Object.values(semantic))
  const role = e => {
    if (roles.has(e.getAttribute('role'))) return e.getAttribute('role')
    if (Object.hasOwn(semantic, e.localName)) return semantic[e.localName]
    if (e.childElementCount === 0 && e.firstChild?.nodeType === 3) return 'text'
    return 'group'
  }
  const visible = e => {
    const r = e.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && e.checkVisibility({opacityProperty:true, visibilityProperty:true})
  }
  const mediaTags = 'img,video,canvas,svg,iframe'
  const headings = 'h1,h2,h3,h4,h5,h6,[role=heading]'
  const textRole = e => ['heading','paragraph','text','link','button'].includes(role(e))
  // A bounded equality witness stays private to the observation. No text,
  // DOM paths, page IDs or fingerprints enter the returned trace report.
  function identity(e) {
    const path = []
    for (let p=e; p?.parentElement && path.length < 48; p=p.parentElement)
      path.unshift(Array.prototype.indexOf.call(p.parentElement.children,p))
    const unique = e.id && e.id.length <= 128 && document.querySelectorAll('#'+CSS.escape(e.id)).length === 1
    const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    let text = ''
    for (let i=0; i<96 && text.length<240; i++) {
      const n = walker.nextNode()
      if (!n) break
      if (!n.parentElement.closest('script,style,noscript,textarea,input,select,form,[contenteditable]'))
        text += n.data.slice(0,240).replace(/\s+/g,'')
    }
    return { role:role(e), tag:e.localName, path, id:unique ? e.id : null,
      children:Array.from(e.children).slice(0,16).map(n => n.localName).join('/'), text:text.slice(0,240) }
  }

  function locate() {
    if (selector) {
      let matches
      try { matches = document.querySelectorAll(selector) } catch { throw Error('Invalid CSS selector.') }
      if (matches.length !== 1) return {reason:matches.length ? 'ambiguous' : 'missing'}
      return {element:matches[0]}
    }
    if (expected) {
      let element = expected.id && document.getElementById(expected.id)
      if (!element) element = expected.path.reduce((n,i) => n?.children[i],document.documentElement)
      return {element,reason:'missing'}
    }
    const hit = document.elementFromPoint(...at)
    if (!hit || hit === document.documentElement || hit === document.body) return {reason:'empty point'}
    // Feature cards often place an empty stretching anchor above the actual
    // title. Limit this exception to transparent links and one heading in its
    // own card. Keep dialogs, panels, buttons and ambiguous overlaps intact.
    const style = getComputedStyle(hit)
    if (hit.localName==='a' && style.position==='absolute' && !hit.childElementCount && !hit.textContent.trim() &&
        style.backgroundImage==='none' && style.backgroundColor==='rgba(0, 0, 0, 0)') {
      const titles = Array.from(hit.parentElement.querySelectorAll(headings)).filter(e=>{
        const r=e.getBoundingClientRect()
        return visible(e) && at[0]>=r.left && at[0]<r.right && at[1]>=r.top && at[1]<r.bottom
      })
      if (titles.length===1) return {element:titles[0],overlay:true}
    }
    // Keep an inline fragment attached to its semantic heading or control.
    return {element:hit.closest(headings+',button,a,p,svg') || hit}
  }
  const {element:target, reason,overlay} = locate()
  if (!target) return {reason}
  const anchor = identity(target)
  if (overlay) anchor.overlay=true
  handle(target)
  if (expected) {
    const uniqueID = !!expected.id && expected.id === anchor.id
    const samePath = anchor.path.join('/') === expected.path.join('/')
    const sameText = !!anchor.text && anchor.text === expected.text
    if (expected.role !== anchor.role || expected.tag !== anchor.tag ||
        (!!expected.text && !sameText) || (expected.id && !uniqueID) ||
        !(uniqueID || (samePath && sameText && anchor.children === expected.children)))
      return {reason:'identity mismatch'}
  }

  function typography(e,c,r) {
    const size = px(c.fontSize)
    const type = {size, lineHeight:px(c.lineHeight), tracking:px(c.letterSpacing) || 0,
      weight:Number(c.fontWeight), align:c.textAlign, measureEm:size ? round(r.width/size) : undefined}
    const lines = [], walker = document.createTreeWalker(e,NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let n, count = 0
    while ((n=walker.nextNode()) && ++count <= 96 && lines.length < 16) {
      if (!n.data.slice(0,512).trim() || n.parentElement.closest('script,style,textarea,select,[contenteditable]')) continue
      range.setStart(n,0)
      range.setEnd(n,Math.min(n.length,2048))
      if (n.length>2048) type.truncated = true
      for (const fragment of range.getClientRects()) {
        if (!fragment.width || !fragment.height) continue
        let line = lines.find(l => Math.abs(fragment.top - l.y) < Math.max(2,size*.35))
        if (!line) lines.push(line={x:fragment.left,y:fragment.top,right:fragment.right})
        line.x = Math.min(line.x,fragment.left)
        line.right = Math.max(line.right,fragment.right)
        if (lines.length>=16) break
      }
    }
    if (n) type.truncated = true
    if (lines.length) {
      type.lines = lines.length
      type.lineWidths = lines.sort((a,b)=>a.y-b.y).map(l=>round(l.right-l.x))
      type.lastLineFill = round(type.lineWidths.at(-1)/r.width)
    }
    return type
  }

  function media(e,c,r) {
    const tag = e.localName
    const kind = e.matches(mediaTags) ? (tag === 'img' ? 'image' : tag) :
      c.backgroundImage.includes('gradient(') ? 'gradient' : c.backgroundImage !== 'none' ? 'background' : null
    if (!kind) return
    const m = {kind, ratio:round(r.width/r.height)}
    if (tag==='img' || tag==='video' || tag==='canvas') {
      const w = tag==='img' ? e.naturalWidth : tag==='video' ? e.videoWidth : e.width
      const h = tag==='img' ? e.naturalHeight : tag==='video' ? e.videoHeight : e.height
      m.fit = c.objectFit
      if (/^[\d.%px -]{1,40}$/.test(c.objectPosition)) m.position = c.objectPosition
      m.loaded = !!(w && h)
      if (m.loaded) {
        m.sourceRatio = round(w/h)
        if (m.fit==='cover') {
          const aspect = r.width/r.height / (w/h)
          m.visibleFraction = [round(Math.min(1,aspect)),round(Math.min(1,1/aspect))]
        }
      }
    } else if (kind==='background' && /^(cover|contain)$/.test(c.backgroundSize)) m.fit = c.backgroundSize
    return m
  }

  function box(e, full=false) {
    const r=e.getBoundingClientRect(), c=getComputedStyle(e)
    const result={handle:handle(e), role:role(e), x:round(r.x+scrollX), y:round(r.y+scrollY), w:round(r.width), h:round(r.height)}
    const m=media(e,c,r)
    if (m) result.media=m
    if (textRole(e)) result.type=full ? typography(e,c,r) : {size:px(c.fontSize)}
    if (c.position==='absolute' || c.position==='fixed') result.overlay=true
    if (!full) return result
    const layout=result.layout={display:c.display}
    const sides=['Top','Right','Bottom','Left']
    for (const name of ['padding','margin']) {
      const values=sides.map(d=>px(c[name+d])||0)
      if (values.some(Boolean)) layout[name]=values
    }
    if (c.position!=='static') layout.position=c.position
    if (c.transform!=='none') layout.transformed=true
    if (c.overflowX!=='visible') layout.overflowX=c.overflowX
    if (e.clientWidth && e.scrollWidth>e.clientWidth) layout.overhang=e.scrollWidth-e.clientWidth
    if (px(c.maxWidth)!=null) layout.maxWidth=px(c.maxWidth)
    if (px(c.minWidth)) layout.minWidth=px(c.minWidth)
    if (px(c.minHeight)) layout.minHeight=px(c.minHeight)
    if (px(c.borderTopLeftRadius)) layout.radius=px(c.borderTopLeftRadius)
    if (c.display.includes('flex')) {
      layout.flow=c.flexDirection
      if (c.flexWrap!=='nowrap') layout.wrap=c.flexWrap
    }
    if (c.display.includes('grid')) {
      const tracks=[...c.gridTemplateColumns.matchAll(/([\d.]+)px/g)]
      layout.columns=tracks.length
      layout.tracks=tracks.slice(0,8).map(m=>round(+m[1]))
    }
    if (/flex|grid/.test(c.display)) {
      layout.align=c.alignItems
      layout.justify=c.justifyContent
      layout.gap=[px(c.rowGap)||0,px(c.columnGap)||0]
    }
    if (c.flexGrow!=='0' || c.flexShrink!=='1' || px(c.flexBasis)!=null)
      layout.flex={grow:+c.flexGrow,shrink:+c.flexShrink,basis:px(c.flexBasis)}
    return result
  }

  function read() {
    const dims = {width:innerWidth,height:innerHeight}
    const bad = status => ({...dims,status})
    if (!target.isConnected || target.ownerDocument!==document) return bad('detached')
    if (selector) {
      const found=locate()
      if (found.element!==target) return bad(found.reason || 'selector changed')
    }
    if (!visible(target)) return bad('hidden')
    if (role(target)!==anchor.role || (textRole(target) && identity(target).text!==anchor.text)) return bad('content changed')
    const warnings=[]
    const children=Array.from(target.children).slice(0,64).filter(visible)
    const parent=target.parentElement, ancestors=[], siblings=[]
    let branch=target
    for(let depth=0; depth<8 && branch.parentElement; depth++) {
      const p=branch.parentElement
      const peers=Array.from(p.children).slice(0,64).filter(n=>n!==branch && visible(n))
      const c=getComputedStyle(p)
      if (!siblings.length && peers.length) siblings.push(...peers)
      if (p!==parent && ancestors.length<3 && (peers.length || /flex|grid/.test(c.display) ||
        c.maxWidth!=='none' || px(c.paddingLeft) || px(c.paddingTop))) ancestors.push(p)
      if (p===document.body) break
      branch=p
    }
    const scope = target.closest('section,article,header,main') || ancestors[0] || parent || target
    const tr=target.getBoundingClientRect()
    const highlights=[]
    const prominent = Array.from(scope.querySelectorAll(headings)).slice(0,32).filter(n=>{
      if (n===target || !visible(n)) return false
      const r=n.getBoundingClientRect()
      if (role(target)==='heading' && Math.abs(tr.y-r.y)<2 && Math.abs(tr.x-r.x)<2) return false
      return n.closest('section,article,header,main')===scope || target.contains(n)
    }).sort((a,b)=>parseFloat(getComputedStyle(b).fontSize)-parseFloat(getComputedStyle(a).fontSize))[0]
    if (prominent) highlights.push(prominent)
    for (const n of Array.from(scope.querySelectorAll('button,p')).slice(0,32)) {
      if (n!==target && visible(n) && !highlights.some(h=>role(h)===role(n))) highlights.push(n)
      if (highlights.length===3) break
    }
    const candidates=new Set([target,...ancestors,...children,...siblings,
      ...Array.from(scope.querySelectorAll(mediaTags)).slice(0,72), ...Array.from(scope.querySelectorAll('div,figure')).slice(0,72)])
    const surfaces=[]
    for (const n of candidates) {
      if (!visible(n)) continue
      const r=n.getBoundingClientRect(), c=getComputedStyle(n)
      if (n!==target && (r.width*r.height<2500 || r.right<0 || r.x>innerWidth)) continue
      let m=media(n,c,r)
      if (!m && !n.childElementCount && !n.textContent.trim() && c.backgroundColor!=='rgba(0, 0, 0, 0)' &&
        ['::before','::after'].some(p=>!['none','normal'].includes(getComputedStyle(n,p).content)))
        m={kind:'generated',ratio:round(r.width/r.height)}
      if (!m) continue
      const distance=Math.max(0,r.top-tr.bottom,tr.top-r.bottom)
      if (distance>Math.max(300,innerHeight*.65)) continue
      const area=Math.min(r.width,innerWidth)*Math.min(r.height,innerHeight)
      if (surfaces.some(s=>s.m.kind===m.kind && Math.abs(s.r.x-r.x)+Math.abs(s.r.y-r.y)+Math.abs(s.r.width-r.width)+Math.abs(s.r.height-r.height)<2)) continue
      surfaces.push({n,m,r,score:area/(1+distance/100)})
    }
    const mediaBoxes=surfaces.sort((a,b)=>b.score-a.score).slice(0,3).map(s=>({...box(s.n),media:s.m}))
    const inViewport = tr.bottom>0 && tr.right>0 && tr.y<innerHeight && tr.x<innerWidth
    if (!inViewport) warnings.push('Target outside the viewport. Lazy content may be missing.')
    if (target.children.length>64 || children.length>8 || siblings.length>6) warnings.push('Limited children or sibling list.')
    return {...dims,status:'ok',inViewport,target:box(target,true),parent:parent && box(parent,true),
      ancestors:ancestors.map(n=>box(n,true)), siblings:siblings.slice(0,6).map(n=>box(n)),
      children:children.slice(0,8).map(n=>box(n)), childCount:children.length,
      highlights:highlights.map(e=>box(e,role(e)==='heading')), media:mediaBoxes,warnings}
  }

  async function view(resized) {
    const start=performance.now()
    const tick=()=>new Promise(requestAnimationFrame)
    const geometry=()=>[target,target.parentElement].filter(Boolean).flatMap(e=>{
      const r=e.getBoundingClientRect()
      return [r.x,r.y,r.width,r.height].map(round)
    }).join('/')
    let last=geometry(), since=start, settled=false
    do {
      await tick()
      const now=performance.now(), current=geometry()
      if (current!==last) { since=now; last=current }
      const pending=document.fonts.status==='loading' || target.getAnimations().some(a=>
        a.playState==='running' && a.effect?.getComputedTiming().endTime<900)
      if (!pending && now-since >= (resized && document.scripts.length ? 100 : 12)) { settled=true; break }
    } while (performance.now()-start<620)
    const data=read()
    data.settled=settled
    if (!settled && data.warnings) data.warnings.push('Layout still changing at measurement.')
    return data
  }
  globalThis.probe={view,node:id=>nodes.get(id),id:node=>handles.get(node)}
  return {anchor}
}
