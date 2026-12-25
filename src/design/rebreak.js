import {readRhythm} from './rhythm.js'

const sum=a=>a.reduce((n,k)=>n+k,0)
const tail=s=>s.shape.at(-1)/Math.max(...s.shape)
const isolated=s=>s.lines>=3&&s.words.at(-1)===1&&s.chars.at(-1)<=10&&tail(s)<.21
const balance='text-wrap: balance'
const widths=shape=>shape.map(Math.round).join('/')+'px'
const widest=shape=>Math.round(Math.max(...shape))

// A floated initial can make an otherwise straight paragraph fail a simple
// word-width model. Ask the actual typesetter. Never export the text.
export async function rebreak(page,options,original,peers=[]) {
  const copy=original.signals.filter((s,i)=>s.role==='body'&&s.lines>=2&&s.lines<=18&&
    !s.forced&&!s.partial&&!s.script&&!s.complex&&!s.splitWord&&s.rect[2]>=160&&sum(s.chars)>=52&&
    !peers[i]?.minor&&!peers[i]?.locked&&!peers[i]?.balanced)
  // Even a two- or three-word phrase can leave most of a line empty.
  // Try one short block per view without displacing isolated words.
  const candidates=copy.filter(isolated).slice(0,3)
  if(!candidates.length){
    const short=copy.find(s=>s.lines<=4&&s.words.at(-1)<=3&&tail(s)<1/3&&
      !original.findings.some(f=>f.id===s.id&&f.kind!=='copy-tail'))
    if(short)candidates.push(short)
  }
  if(!candidates.length)return
  const trial=await page.evaluateHandle(({scope,selectors})=>{
    const root=document.querySelector(scope)
    const nodes=selectors.map(s=>s===':scope'?root:root.querySelector(s))
    const sheet=new CSSStyleSheet()
    function absolute(n){
      const path=[]
      for(let p=n;p.parentElement;p=p.parentElement)path.unshift(':nth-child('+(Array.prototype.indexOf.call(p.parentElement.children,p)+1)+')')
      return [':root',...path].join('>')
    }
    const paths=nodes.map(n=>n&&absolute(n))
    document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
    return {
      apply:({i,value})=>{
        if(!paths[i]||document.querySelector(paths[i])!==nodes[i])return false
        sheet.replaceSync(paths[i]+'{'+value+'!important}')
        return true
      },
      stop:()=>{document.adoptedStyleSheets=document.adoptedStyleSheets.filter(s=>s!==sheet)}
    }
  },{scope:options.scope??'body',selectors:candidates.map(s=>s.selector)})
  try{
    for(const [i,s] of candidates.entries()){
      const values=s.lines<=4?[balance]:[]
      if(isolated(s)){
        const sizes=[.5,1,1.5].map(em=>Math.round(s.rect[2]-s.size*em)).filter(w=>w>=s.rect[2]*.87)
        values.push('text-wrap:pretty',...sizes.map(n=>'max-inline-size:'+n+'px'))
      }
      let best
      for(const value of values){
        if(!await trial.evaluate((t,v)=>t.apply(v),{i,value}))continue
        const check=await page.evaluate(readRhythm,{...options,only:s.selector})
        const alt=check.signals.find(t=>t.id===s.id&&t.selector===s.selector)
        if(!alt||alt.lines!==s.lines||alt.words.at(-1)<2||alt.partial||alt.splitWord||alt.collision||alt.complex||
          Math.abs(alt.rect[3]-s.rect[3])>1||sum(alt.chars)!==sum(s.chars)||sum(alt.words)!==sum(s.words))continue
        // Don't move the short line into the middle or resize a fitted box.
        if(value===balance&&(Math.min(...alt.shape)<Math.max(...alt.shape)*2/3||widest(alt.shape)>=widest(s.shape)||
          alt.rect.some((n,j)=>Math.abs(n-s.rect[j])>.5)))continue
        const fill=tail(alt)
        if(fill<.24)continue
        best={value,fill,words:alt.words.at(-1),shape:alt.shape}
        if(fill>.35)break
      }
      if(best){
        original.findings=original.findings.filter(f=>f.id!==s.id||f.kind!=='copy-tail')
        const one=s.words.at(-1)===1,balanced=best.value===balance
        original.findings.unshift({kind:one?'isolated-ending':'copy-tail',id:s.id,selector:s.selector,role:s.role,rect:s.rect,related:[],
          reason:balanced?(one?'One word':s.words.at(-1)+' words')+' on the last line. Line widths '+widths(s.shape)+'.':
            'One word on the last line ('+Math.round(s.shape.at(-1))+'px).',
          fix:balanced?'Tested '+balance+' here. Lines measure '+widths(best.shape)+' in the same box. The widest line is '+
            (widest(s.shape)-widest(best.shape))+'px shorter.':
            'Tested '+best.value+' here. The last line has '+best.words+' words at the same line count and height. Recheck surrounding alignment and other widths.',
          evidence:{shape:s.shape,trial:best}})
      }
    }
  }finally{
    await trial.evaluate(t=>t.stop())
    await trial.dispose()
  }
}
