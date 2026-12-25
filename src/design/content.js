// Read short labels throughout a trusted local page, including below the fold.
// Keep their text only for the cross-width join. Persist counts and selector hints.
export function labels() {
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  const rows=[],shape=new Map()
  const hint=el=>{
    if(shape.has(el))return shape.get(el)
    const name=[...el.classList].find(s=>/^[a-z][\w-]{1,50}$/i.test(s)&&!/^is-|^(active|visible|selected)$/.test(s))
    const tag=el.localName+(name?'.'+name:'')
    shape.set(el,tag)
    return tag
  }
  for(let n=0;n<6000;n++){
    const node=walker.nextNode()
    if(!node)return {rows}
    const el=node.parentElement
    if(!el||node.length>512||el.isContentEditable)continue
    const word=node.data.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
    if(!word||word.length>96||!/\p{L}|\p{N}/u.test(word))continue
    if(el.closest('script,style,template,noscript,textarea,select,[hidden],[inert]'))continue
    if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const box=el.getBoundingClientRect()
    if(box.width<=1||box.height<=1)continue
    const path=[hint(el)]
    for(let p=el.parentElement;p&&p!==document.body&&path.length<3;p=p.parentElement){
      if(path[0].includes('.'))break
      path.unshift(hint(p))
    }
    rows.push([path.join(' > '),word])
  }
  return {rows,incomplete:true}
}

export function omissions(wide,narrow) {
  if(!wide||!narrow||wide.incomplete||narrow.incomplete)return []
  const present=new Set(narrow.rows.map(([,word])=>word))
  const groups=new Map()
  for(const [selector,word] of wide.rows) {
    if(!groups.has(selector))groups.set(selector,new Set())
    groups.get(selector).add(word)
  }
  const signals=[]
  for(const [selector,words] of groups) {
    if(words.size<2)continue
    const count=[...words].filter(w=>!present.has(w)).length
    if(count>=2&&count>=words.size/2)signals.push({selector,count,total:words.size})
  }
  return signals.sort((a,b)=>b.count-a.count)
}
