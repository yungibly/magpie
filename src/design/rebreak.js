import {rhythm} from './rhythm.js'

// A floated initial can make an otherwise straight paragraph fail a simple
// word-width model. Ask the actual typesetter. Never export the text.
export async function rebreak(page,options,original) {
  const candidates=original.signals.filter(s=>s.role==='body'&&s.lines>=3&&s.lines<=18&&
    !s.forced&&!s.partial&&!s.script&&!s.complex&&s.rect[2]>=160&&s.words.at(-1)===1&&
    s.chars.at(-1)<=10&&s.shape.at(-1)/Math.max(...s.shape)<.21&&s.chars.reduce((n,k)=>n+k,0)>=52).slice(0,3)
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
  },{scope:options.scope,selectors:candidates.map(s=>s.selector)})
  try{
    for(const [i,s] of candidates.entries()){
      const widths=[.5,1,1.5].map(em=>Math.round(s.rect[2]-s.size*em)).filter(w=>w>=s.rect[2]*.87)
      let best
      for(const value of ['text-wrap:pretty',...widths.map(n=>'max-inline-size:'+n+'px')]){
        if(!await trial.evaluate((t,v)=>t.apply(v),{i,value}))continue
        const check=await rhythm(page,options)
        const alt=check.signals.find(t=>t.id===s.id&&t.selector===s.selector)
        if(!alt||alt.lines!==s.lines||alt.words.at(-1)<2||alt.partial||Math.abs(alt.rect[3]-s.rect[3])>1||
          alt.chars.reduce((n,k)=>n+k,0)!==s.chars.reduce((n,k)=>n+k,0)) continue
        const fill=alt.shape.at(-1)/Math.max(...alt.shape)
        if(fill<.24)continue
        best={value,fill,words:alt.words.at(-1),shape:alt.shape}
        if(fill>.35)break
      }
      if(best){
        original.findings=original.findings.filter(f=>f.id!==s.id||f.kind!=='copy-tail')
        original.findings.unshift({kind:'isolated-ending',id:s.id,selector:s.selector,role:s.role,rect:s.rect,related:[],
          reason:'One word on the last line ('+Math.round(s.shape.at(-1))+'px).',
          fix:'Tested '+best.value+' here. The last line has '+best.words+' words at the same line count and height. Recheck surrounding alignment and other widths.',
          evidence:{shape:s.shape,trial:best}})
      }
    }
  }finally{
    await trial.evaluate(t=>t.stop())
    await trial.dispose()
  }
}
