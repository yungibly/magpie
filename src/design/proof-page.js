// One isolated local tab, one original and several independent restyles.
// Keep strings, selectors for individual controls and page URLs out of the
// record. The screenshot itself is private and may contain sensitive content.
export function makeProof(extract, scope, keepPosition=false, joins, edges) {
  const original = [...document.adoptedStyleSheets]
  const css = new CSSStyleSheet(), still = new CSSStyleSheet()
  still.replaceSync('*,*::before,*::after{transition:none!important;animation-play-state:paused!important;caret-color:transparent!important;scroll-behavior:auto!important}')
  document.adoptedStyleSheets = [...original,css,still]
  for (const anim of document.getAnimations()) try { anim.pause() } catch {}
  for (const video of document.querySelectorAll('video')) video.pause()

  const controls = 'a[href],button,input,select,textarea,summary,label,[tabindex]:not([tabindex="-1"]),[role=button],[role=link],[contenteditable]'
  const guard = controls+',header,footer,nav,form,dialog,details,figure,table,output,time,address,small,abbr,svg,canvas,h1,h2,h3,h4,h5,h6,[role],[aria-live],[aria-label],[aria-hidden],[onclick]'
  const within = el => {
    const r = el.getBoundingClientRect()
    return r.width>1 && r.height>1 && r.right>0 && r.left<innerWidth &&
      r.bottom>0 && r.top<innerHeight && el.checkVisibility({opacityProperty:true,visibilityProperty:true})
  }
  const hint = el => {
    const name = [...el.classList].find(c=>/^[a-z][\w-]{1,42}$/i.test(c))
    return el.localName+(name?'.'+name:'')
  }
  const focus = scope ? document.querySelector(scope) : document.body
  if (!focus) throw Error('Scope matched no element.')
  const start=keepPosition?scrollY:0
  function align() {
    const top=focus===document.body?start:focus.getBoundingClientRect().top+scrollY
    scrollTo({top,behavior:'instant'})
  }
  const nodes = () => {
    const walker=document.createTreeWalker(focus,NodeFilter.SHOW_ELEMENT), visible=[]
    let count=0
    for(let el=focus;el&&count++<5000;el=walker.nextNode())
      if (el instanceof HTMLElement && within(el)) visible.push(el)
    return visible
  }
  const norm = el => el.innerText?.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ')
  const hints = list => [...new Set(list.map(hint))].slice(0,6)

  // Offer a counterfactual, never delete copy from a project. Only target
  // plain small labels. Never infer from brevity alone that text is redundant.
  function shortlist(visible) {
    const labels=[], trim=[], candidates=[]
    for (const el of visible) {
      if (el===document.body) continue
      const style=getComputedStyle(el)
      // Rule lines, media crops and the affordances on controls have jobs
      // of their own. Test only frames enclosing other content.
      if (el.childElementCount && el.matches('section,aside,article,div,li,ul,ol') &&
          !el.closest(guard) && !el.onclick && style.cursor!=='pointer' &&
          style.backgroundImage==='none' && el.querySelector('p,h1,h2,h3,h4,h5,h6,span,div') &&
          (style.boxShadow!=='none' || ['Top','Right','Bottom','Left'].every(s=>
            parseFloat(style['border'+s+'Width'])>0))) trim.push(el)
      if (el.childElementCount || !el.firstChild) continue
      const text=norm(el)
      if (!text || text.length>100) continue
      if (el.closest(guard) || el.id || el.onclick || style.cursor==='pointer' ||
        el.hasAttribute('title') || parseFloat(style.fontSize)>17 ||
        text.length>48 || !/\p{L}/u.test(text) || /[\p{N}\p{Sc}@%]/u.test(text)) continue
      const next=el.nextElementSibling
      const introduces=next?.matches('h1,h2,h3,[role=heading]') &&
        parseFloat(getComputedStyle(next).fontSize)>=parseFloat(style.fontSize)*1.5
      if (style.backgroundImage==='none' && el.matches('span,p,div') &&
        ['::before','::after'].every(p=>['none','normal'].includes(getComputedStyle(el,p).content)))
        candidates.push({el,text,introduces})
    }
    const groups=new Map(), echoes=[]
    for (const {el,text,introduces} of candidates) {
      if(!groups.has(text))groups.set(text,[])
      groups.get(text).push({el,introduces})
    }
    for(const group of groups.values()) {
      if(group.length>1)echoes.push(...group.map(v=>v.el))
      // Repetition alone could be availability per product, a location,
      // or pricing terms. Only audition small labels introducing headings.
      for(const {el,introduces} of group.slice(group.length>1?1:0))if(introduces)labels.push(el)
    }
    return {labels,trim,echoes:hints(echoes)}
  }

  let base, inventory
  // Report visible links to the same destination without returning URLs.
  function sharedLinks(items) {
    const links=new Map()
    for(const el of items) {
      if(!(el instanceof HTMLAnchorElement)||!/^https?:$/.test(el.protocol)||
         !el.getAttribute('href')||el.getAttribute('href')==='#'||el.hasAttribute('download'))continue
      if(!links.has(el.href))links.set(el.href,[])
      links.get(el.href).push(el)
    }
    return [...links.values()].filter(g=>g.length>1).slice(0,6)
      .map(group=>({count:group.length,at:hints(group)}))
  }
  const changes=new Map()
  const set = (el,prop,value) => {
    if(!changes.has(el)) changes.set(el,el.getAttribute('style'))
    el.style.setProperty(prop,value,'important')
  }
  function prepare({kind,value,label,idea=label,scene}) {
    for (const [el,attr] of changes) {
      if(attr===null) el.removeAttribute('style')
      else el.setAttribute('style',attr)
    }
    changes.clear()
    if(kind==='draft'){
      document.documentElement.dataset.idea=idea
      if(scene)document.documentElement.dataset.scene=scene
      for(const el of document.body.querySelectorAll('[data-idea]'))
        if(el.dataset.idea!==idea||scene&&el.dataset.scene!==scene)set(el,'display','none')
      base=undefined
      align()
      return {}
    }
    css.replaceSync(kind==='style'?value:'')
    if (kind==='style' && !css.cssRules.length) throw Error('No CSS rules in alternative.')
    let targets=[]
    if (kind==='cut') {
      targets=[...document.querySelectorAll(value)]
      if (!targets.length) throw Error('Cut selector matched no element.')
      if (targets.some(n=>n===focus||n.contains(focus))) throw Error('Cannot remove the entire proof scope.')
      if (scope && targets.some(n=>!focus.contains(n))) throw Error('Cut matched outside the scope.')
    }
    if (kind==='edit') {
      targets=inventory.labels
      for (const el of inventory.trim) {
        set(el,'box-shadow','none')
        set(el,'border-color','transparent')
        set(el,'border-radius','0')
      }
    }
    if (targets.length>1000) throw Error('Choose a more specific cut.')
    const present=targets.filter(within)
    for (const el of targets) set(el,'display','none')
    align()
    return {hidden:present.length, ...(present.length && {removed:hints(present)}),
      ...(kind==='cut'&&{matched:targets.length}),
      ...(kind==='edit' && {simplified:inventory.trim.length,frames:hints(inventory.trim)})}
  }
  function read(first) {
    if (!focus.isConnected) throw Error('The proof scope was replaced.')
    align()
    const y=scrollY, visible=nodes()
    if (first) inventory=shortlist(visible)
    // In a custom choice the whole picture may be a label for a 1px
    // native input. Use the input as identity across all of its labels.
    const actions=new Set()
    for(const el of visible){
      if(el instanceof HTMLLabelElement){
        const input=el.control
        if(input?.matches('input:is([type=radio],[type=checkbox]):enabled') &&
           !el.closest('[inert]') && !input.closest('[inert]') &&
           getComputedStyle(el).pointerEvents!=='none') actions.add(input)
      }else if(el.matches(controls)) actions.add(el)
    }
    const items=[...actions]
    const sample=joins(onBox=>extract({minY:y,maxHeight:y+innerHeight,onBox}),edges)
    for (const box of sample.boxes) {
      box.y-=y
      delete box.href
    }
    const broken=visible.filter(n=>n instanceof HTMLImageElement && !n.naturalWidth).length
    const anchors=visible.filter(el=>el.matches('h1,h2,h3,[role=heading],main a[href],main button,main img'))
    const top=el=>Math.round(el.getBoundingClientRect().top)
    base??={actions,height:sample.pageHeight,top:new Map(anchors.map(el=>[el,top(el)]))}
    const lost=[...base.actions].filter(el=>!actions.has(el))
    const added=items.filter(el=>!base.actions.has(el))
    const moved=anchors.filter(el=>base.top.has(el)).map(el=>({
      at:hint(el),from:base.top.get(el),to:top(el)
    })).filter(v=>Math.abs(v.to-v.from)>=8).sort((a,b)=>Math.abs(b.to-b.from)-Math.abs(a.to-a.from))[0]
    return {boxes:sample.boxes,spacing:sample.spacing,typeWarnings:sample.warnings.filter(s=>s.startsWith('Display letters')||s.startsWith('Text may cross')||s.startsWith('Artwork may touch')), pageHeight:sample.pageHeight, offset:y, controls:items.length,
      ...(!first && {heightChange:sample.pageHeight-base.height,moved,gained:added.length}),
      ...(added.length && {entered:hints(added)}),
      destinations:sharedLinks(items),
      lost:lost.length, ...(lost.length && {missing:hints(lost)}),
      overflow:Math.max(0,document.documentElement.scrollWidth-document.documentElement.clientWidth),
      broken, viewport:innerWidth, visibleWidth:Math.round(window.visualViewport?.width||innerWidth),
      ...(first && {echoes:inventory.echoes}),
      limited:sample.warnings.some(s=>/limit|kept /i.test(s))}
  }
  align()
  return {prepare,read}
}
