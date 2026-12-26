import {join} from 'node:path'
import {camera} from './viewport.js'
import {contact} from './board.js'
import {save} from './frames.js'

// Last exposure in a disposable local page. Let normal flow reclaim space.
// No copy or selectors leave it.
function reduce(){
  const action='a[href],button,[role=button],[role=link]'
  const groups=new Map(),range=document.createRange()
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT)
  const media='img,canvas,video,picture,iframe,form,input,select,textarea'
  const visible=r=>r.width>1&&r.height>1&&r.left<innerWidth&&r.top<innerHeight&&r.bottom>0&&r.right>0
  let n=0
  for(let t=walker.nextNode();t;t=walker.nextNode()){
    if(++n>3000||groups.size>180)return
    const el=t.parentElement
    if(!(el instanceof HTMLElement)||!t.data.trim()||el.closest('script,style,noscript,form,label,dialog,table,[contenteditable],[aria-live]'))continue
    range.selectNodeContents(t)
    if(!visible(range.getBoundingClientRect())||!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const link=el.closest(action)
    const group=link||el.closest('h1,h2,h3,h4,h5,h6,[role=heading],p,figcaption')||el
    const row=groups.get(group)||{group,link,words:0,size:0}
    row.words+=t.data.trim().split(/\s+/u).length
    row.size=Math.max(row.size,parseFloat(getComputedStyle(el).fontSize))
    groups.set(group,row)
  }
  const items=[...groups.values()]
  const title=items.filter(r=>!r.link).sort((a,b)=>b.size-a.size)[0]
  const actions=items.filter(r=>r.link)
  const area=({group})=>{
    const r=group.getBoundingClientRect()
    return Math.min(320,r.width)*Math.min(80,r.height)*(group.closest('main')?2:1)
  }
  const home=actions.find(({link})=>link.localName==='a'&&link.closest('header,nav')&&
    link.origin===location.origin&&['/','/index.html'].includes(link.pathname))||
    items.find(({group,words})=>words<=4&&group.matches('header :is(b,strong,em)'))
  const primary=actions.filter(r=>r!==home).sort((a,b)=>area(b)-area(a))[0]
  if(!title||title.size<24)return
  const hidden=items.filter(({group})=>group!==document.body&&!group.contains(title.group)&&
    !group.contains(home?.group??null)&&!group.contains(primary?.group??null)&&!group.querySelector(media)&&
    ![...group.querySelectorAll('svg')].some(e=>e.getBoundingClientRect().width>64))
  if(!hidden.length)return
  // Remove an empty caption backing together with its last line. Keep
  // drawings, photos, form elements and unmeasured siblings untouched.
  const remove=new Set(hidden.map(r=>r.group))
  for(const el of remove){
    const p=el.parentElement
    if(p?.matches('div,span,aside,figcaption,nav')&&Array.from(p.childNodes).every(n=>
      n.nodeType===3?!n.data.trim():remove.has(n))&&getComputedStyle(p).backgroundImage==='none')remove.add(p)
  }
  const total=rs=>rs.reduce((n,r)=>n+r.words,0)
  for(const group of remove){
    group.style.setProperty('transition','none','important')
    group.style.setProperty('display','none','important')
  }
  const words=total(items)
  return {words,actions:actions.length,kept:words-total(hidden),remaining:actions.length-hidden.filter(r=>r.link).length}
}

export async function exposure(page){
  const counts=await page.evaluate(reduce)
  if(counts)return {...counts,image:await camera(page)(null,true)}
}

export async function focusSheet(frames,dir){
  const rows=[],counts=[]
  for(const {label,width,height,image,exposure:f} of frames){
    if(!f)continue
    const {image:reduced,...data}=f
    counts.push({label,width,...data})
    const caption=(words,n)=>words+' words · '+n+' action'+(n===1?'':'s')
    const pair=[{image,label:label+'   '+caption(f.words,f.actions)},
      {image:reduced,label:'Study   '+caption(f.kept,f.remaining)}]
    rows.push({take:[],scene:true,views:pair.map(v=>({...v,width,height}))})
  }
  if(!rows.length)return
  const focus=join(dir,'focus.webp')
  await save(focus,await contact(rows,true))
  return {focus,counts,focusNote:'Left is yours. Right removes supporting copy and secondary actions for one picture. Compare the focus, then restore what the visitor needs. Counts cover sampled HTML words and labelled actions only.'}
}

