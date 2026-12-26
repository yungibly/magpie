import {lstat} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {commonWidths} from './common-widths.js'
import {localURL} from './prove.js'
import {fixtureOrigin,openFile} from './local-file.js'
import {pageReady,prepareViewport} from './capture.js'
import {across,newRun,persist,save} from './frames.js'
import {contact} from './board.js'
import {camera} from './viewport.js'

function axis(spec,flag) {
  const [key,list,...more]=spec.split('=')
  const values=list?.split(',')||[]
  if(more.length||!/^[a-z][a-z0-9-]{0,23}$/.test(key)||key in Object.prototype||
    values.length<2||values.length>6||new Set(values).size!==values.length||
    values.some(v=>v.length>24||!/^(\w[\w-]*|[+-]?(?:\d+|\d*\.\d+))$/.test(v)))
    throw Error('Use --'+flag+' name=a,b with a lowercase name and 2–6 distinct short labels or numbers.')
  return {key,values}
}

// Install CSS hooks as the parser creates the root. Even the first inline
// script can use location.search, without needing a Magpie runtime.
function markRoot({origin,values}) {
  if(window!==top||location.origin!==origin)return
  const mark=()=>{
    for(const [name,value] of Object.entries(values))
      document.documentElement.setAttribute('data-'+name,value)
  }
  if(document.documentElement)return mark()
  const observer=new MutationObserver(()=>{
    if(document.documentElement){observer.disconnect();mark()}
  })
  observer.observe(document,{childList:true})
}

// Colour changes can move most contrast while leaving the exact same
// two-column idea in place. Compare the painted text range, not its
// full-width heading block. Keep no strings from the page.
function measure(compare){
  const result={overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    visible:Math.round(visualViewport.width)}
  if(!compare)return result
  const range=document.createRange()
  function largest(selector,text){
    let best,area=innerWidth*innerHeight*(text ? .018 : .06)
    for(const el of Array.from(document.querySelectorAll(selector)).slice(0,80)){
      if(!el.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
      if(text)range.selectNodeContents(el)
      const r=text?range.getBoundingClientRect():el.getBoundingClientRect()
      const x=Math.max(0,r.x),y=Math.max(0,r.y)
      const w=Math.min(r.right,innerWidth)-x,h=Math.min(r.bottom,innerHeight)-y
      if(w<=0||h<=0||w*h<=area)continue
      area=w*h
      best=[x,y,w,h]
    }
    return best
  }
  const type=largest('h1,h2,[role=heading]',true),art=largest('img,canvas,svg,video',false)
  if(!type||!art)return result
  const [x,y,w,h]=type,[a,b,c,d]=art
  const relation=x+w<=a?'left of':a+c<=x?'right of':y+h<=b?'above':b+d<=y?'below':null
  if(relation)result.layout={relation,type:type.map(Math.round),art:art.map(Math.round)}
  return result
}

function repeated(variants,widths,step){
  const first=variants.filter((_,i)=>i%step===0).map(v=>v.states[0].views)
  const matches=(a,b)=>a?.relation&&a.relation===b?.relation&&['art','type'].every(key=>
    a[key].every((n,i)=>Math.abs(n-b[key][i])<=(i%2?Math.max(a[key][3],b[key][3]):Math.max(a[key][2],b[key][2]))*.36))
  const notes=[]
  for(let i=1;i<first.length;i++)for(let j=0;j<i;j++){
    if(!first[i].every((v,k)=>matches(v.layout,first[j][k].layout)))continue
    const where=first[i].map((v,k)=>v.layout.relation+' the image at '+widths[k]+'px').join(', ')
    notes.push((j*step+1)+' and '+(i*step+1)+' keep the same split. The heading stays '+where+'. For a different idea, try composing the name and subject as one gesture.')
  }
  return notes
}

// Each cell gets fresh storage and a real page load, including canvas draws,
// media queries and scripts that measure their container just once.
async function capture(browser,file,{width,state:{query},edit,compare},{mobile,waitMs}) {
  const height=width<=500?844:900,phone=!!mobile&&width<768
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,
    isMobile:phone,hasTouch:phone,offline:true,serviceWorkers:'block',acceptDownloads:false,reducedMotion:'reduce'})
  const warnings=new Set()
  try {
    const context=page.context()
    context.on('page',tab=>{if(tab!==page)tab.close().catch(()=>{})})
    // openFile's page route takes precedence for assets inside the sketch.
    await context.route('**/*',route=>{
      warnings.add('Blocked external request')
      return route.abort()
    })
    await context.routeWebSocket('**/*',ws=>ws.close())
    page.on('pageerror',()=>warnings.add('Page script error'))
    page.on('response',r=>{
      if(r.status()>=400)warnings.add('Missing '+r.request().resourceType()+'. Keep assets in the sketch folder or below it.')
    })
    await prepareViewport(page)
    await page.addInitScript(markRoot,{origin:fixtureOrigin,values:Object.fromEntries(new URLSearchParams(query))})
    const res=await openFile(page,file,{waitUntil:'domcontentloaded',timeout:15000},query)
    if(!res?.ok())throw Error('Cannot open the sketch.')
    if(waitMs)await page.waitForTimeout(waitMs)
    if(!await page.evaluate(pageReady,height))warnings.add('Page still changing')
    const {overflow,visible,layout}=await page.evaluate(measure,compare)
    if(phone&&visible!==width)warnings.add(visible+'px visible. Check viewport metadata.')
    if(overflow>0)warnings.add(overflow+'px horizontal overflow')
    const image=await camera(page)(null,true)
    const url=new URL(page.url())
    if(url.origin!==fixtureOrigin||url.pathname!==new URL(res.url()).pathname)throw Error('The sketch navigated away.')
    if(url.search!==query)warnings.add('Page changed the query')
    const exposure=edit?await (await import('./focus.js')).exposure(page):null
    return {width,height,phone,image,warnings:[...warnings],exposure,...(layout&&{layout})}
  } catch(e) {
    throw Error(query+' at '+width+'px · '+e.message.split('\n')[0])
  } finally {await page.close().catch(()=>{})}
}

// Equal-sized rows keep the last alternative from getting more room.
// Never break a group of visitor choices across rows.
function rows(variants,widths) {
  const count=variants[0].states.length,size=count*widths.length
  const wide=Math.max(...widths)
  let perRow=Math.min(variants.length,Math.floor(6/size))
  while(perRow>1&&variants.length%perRow)perRow--
  const columns=perRow?perRow*size:count
  const cells=variants.flatMap(v=>widths.flatMap((_,i)=>v.states.map(s=>({
    // The short ID refers to the same recipe on a narrow phone tile.
    ...s.views[i],label:widths[i]===wide?s.label+'   '+Object.values(v.values).join(' / '):s.label.split(' ')[0]
  }))))
  return Array.from({length:cells.length/columns},(_,i)=>({
    scene:true,take:[],views:cells.slice(i*columns,(i+1)*columns)
  }))
}

export async function variations(lib,file,flags,connect) {
  const {vary,states,waitMs=0,ref=[]}=flags
  if(ref.length>2||new Set(ref).size!==ref.length)throw Error('Use one or two distinct saved studies with --vary.')
  const widths=await commonWidths(lib,flags,{preferDefaults:true})
  if(!vary?.length||vary.length>2)throw Error('Choose one or two --vary settings.')
  if(!Number.isInteger(waitMs)||waitMs<0||waitMs>10000)throw Error('Use --wait from 0 to 10000 ms.')
  const axes=vary.map(v=>axis(v,'vary')),choice=states===undefined?null:axis(states,'states')
  const keys=axes.map(a=>a.key)
  if(choice)keys.push(choice.key)
  if(new Set(keys).size!==keys.length)throw Error('Give each --vary and --states setting a distinct name.')
  const count=axes.reduce((n,a)=>n*a.values.length,widths.length*(choice?.values.length??1))
  if(count>24)throw Error('Choose up to 24 frames including all settings, states and widths.')
  const url=localURL(file)
  if(url.protocol!=='file:'||!/\.html?$/i.test(url.pathname)||url.search||url.hash||
    !(await lstat(fileURLToPath(url))).isFile())throw Error('Use --vary with a local HTML sketch.')

  const combinations=axes.reduce((sets,{key,values})=>
    sets.flatMap(set=>values.map(value=>({...set,[key]:value}))),[{}])
  const variants=combinations.map((values,i)=>({
    values,states:(choice?.values??[null]).map((value,j)=>{
      const label=String(i+1)+(choice?String.fromCharCode(65+j)+' '+value:'')
      const query='?'+new URLSearchParams(choice?{...values,[choice.key]:value}:values)
      return {label,query,views:[]}
    })
  }))
  const edit=flags.edit&&flags.fields!=='board'
  const step=axes[1]?.values.length||1
  const jobs=variants.flatMap((v,i)=>v.states.flatMap((state,j)=>{
    const first=!j&&i%step===0
    return widths.map(width=>({state,width,edit:edit&&first,compare:first&&(!!edit||!!ref.length)}))
  }))
  if(jobs.filter(j=>j.edit).length>12)throw Error('Use --edit on up to 12 first settings including widths.')
  // Keep source captures outside the sketch, including its JS context.
  const lineup=ref.length?await (await import('./lineup.js')).prepare(lib,ref,widths,axes):null
  const {browser}=await connect()
  const frames=await across(jobs,job=>capture(browser,url.href,job,flags))
  for(const [i,job] of jobs.entries()){
    const view=frames[i]
    const first=frames.findIndex(other=>other.width===view.width&&other.image.equals(view.image))
    if(first<i)view.warnings.push('Same image as '+jobs[first].state.label)
    job.state.views.push(view)
  }

  const {id,dir}=await newRun(lib,'v')
  const board=join(dir,'variations.webp'),path=join(dir,'variations.json')
  const [sheet,comparison,focus]=await Promise.all([
    contact(rows(variants,widths),true),
    lineup?.(variants,dir),
    edit&&(await import('./focus.js')).focusSheet(frames.map((f,i)=>({...f,label:jobs[i].state.label})),dir)
  ])
  await save(board,sheet)
  const warnings=comparison?.warnings||[]
  warnings.push(...repeated(variants,widths,step))
  for(const [i,job] of jobs.entries()){
    const view=frames[i],image=join(dir,view.width+'-'+(i+1)+'.png')
    await save(image,view.image)
    delete view.exposure
    view.image=image
    for(const note of view.warnings)warnings.push(job.state.label+' · '+view.width+'px · '+note)
  }
  const result={format:'magpie/variations@1',id,board,path,visits:count,variants,warnings,...comparison,...focus}
  await persist(path,result)
  const summary=[id+'   '+board,...(focus?[focus.focus,focus.focusNote]:[]),...(comparison?['Beside the studies   '+comparison.lineup,comparison.note]:[]),...variants.flatMap(v=>v.states.map(s=>s.label+'   '+s.query)),...warnings,path].join('\n')
  return {...result,summary}
}
