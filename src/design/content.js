// Read short labels throughout a trusted local page, including below the fold.
// Keep text and destinations only for the comparisons. Persist counts and hints.
export function labels() {
  if(!document.body)return {rows:[],links:[],incomplete:true}
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  const rows=[],shape=new Map(),elements=new Map(),range=document.createRange()
  const links=new Map()
  const hint=el=>{
    if(shape.has(el))return shape.get(el)
    const name=[...el.classList].find(s=>/^[a-z][\w-]{1,50}$/i.test(s)&&!/^is-|^(active|visible|selected)$/.test(s))
    const tag=el.localName+(name?'.'+name:'')
    shape.set(el,tag)
    return tag
  }
  for(let n=0;n<6000;n++){
    const node=walker.nextNode()
    if(!node)return {rows,links:[...links.values()]}
    const el=node.parentElement
    if(!el||node.length>512||el.isContentEditable)continue
    const word=node.data.normalize('NFKC').replace(/\s+/g,'').toLowerCase()
    if(!word||word.length>96||!/\p{L}|\p{N}/u.test(word))continue
    if(el.closest('script,style,template,noscript,textarea,select,[hidden],[inert]'))continue
    if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    // The parent can keep a large icon even after its label shrinks to zero.
    range.selectNodeContents(node)
    const box=range.getBoundingClientRect()
    if(box.width<=1||box.height<=1)continue
    const path=[hint(el)]
    for(let p=el.parentElement;p&&p!==document.body&&path.length<3;p=p.parentElement){
      if(path.length>1&&path[0].includes('.'))break
      path.unshift(hint(p))
    }
    if(!elements.has(el))elements.set(el,elements.size)
    rows.push([path.join(' > '),word,elements.get(el)])
    const a=el.closest('a[href]')
    if(!a||a.origin!==location.origin||a.href.length>2048||a.getAttribute('href').startsWith('#')||
       a.closest('nav,footer,[role=navigation]'))continue
    if(!links.has(a)&&links.size<200)links.set(a,{url:a.href,selector:hint(a),title:''})
    const heading=el.closest('h1,h2,h3,h4,h5,h6,[role=heading]')
    const link=links.get(a)
    if(link&&heading&&link.title.length<160)link.title+=word
  }
  return {rows,links:[],incomplete:true}
}

export function omissions(wide,narrow) {
  if(!wide||!narrow||wide.incomplete||narrow.incomplete)return []
  const present=new Set(narrow.rows.map(([,word])=>word))
  const groups=new Map()
  for(const [selector,word,element] of wide.rows) {
    if(!groups.has(selector))groups.set(selector,{words:new Set(),missing:new Set()})
    const group=groups.get(selector)
    group.words.add(word)
    if(!present.has(word))group.missing.add(element)
  }
  const signals=[]
  for(const [selector,{words,missing}] of groups) {
    // Two lines of a single address do not establish a pattern.
    if(words.size<2||missing.size<2)continue
    const count=[...words].filter(w=>!present.has(w)).length
    if(count>=2&&count>=words.size/2)signals.push({selector,count,total:words.size})
  }
  return signals.sort((a,b)=>b.count-a.count)
}

// Compare links already seen by the visitor. Do not fetch their destinations.
// A descriptive headline might be outside a button or split across spans.
export function unnamedLinks(entries) {
  const index=new Map()
  for(const [i,{copy,view}] of entries.entries())for(const {url,title} of copy.links){
    if(title.length<4||title.length>160)continue
    if(!index.has(url))index.set(url,{title,route:view.route,sourceStep:i+1})
    else if(index.get(url).title!==title)index.get(url).ambiguous=true
  }
  return entries.map(({copy,view})=>{
    const text=copy.rows.map(row=>row[1]).join('')
    const seen=new Set(),signals=[]
    for(const {selector,url} of copy.links){
      const other=index.get(url)
      if(!other||other.ambiguous||other.route===view.route||seen.has(url)||text.includes(other.title))continue
      signals.push({selector,sourceStep:other.sourceStep})
      seen.add(url)
    }
    return signals
  })
}
