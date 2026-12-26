import {join} from 'node:path'
import {observePage} from './capture.js'
import {installTrace} from './trace-probe.js'
import {installPeel,hitStack} from './peel-probe.js'
import {paintDelta} from './paint-delta.js'
import {save,persist,newRun,board,across} from './frames.js'

import {effects,effectBrief,compareEffects,validateEffect} from './model/effect.js'
import {localURL} from './prove.js'
const pause=ms=>new Promise(done=>setTimeout(done,ms))

async function experiment({page,cdp,sample},options) {
  const {selector,at,requested,scroll}=options
  const {frameTree}=await cdp.send('Page.getFrameTree')
  const {executionContextId:contextId}=await cdp.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id})
  const evalHere=async expression=>{
    const {result,exceptionDetails}=await cdp.send('Runtime.evaluate',{contextId,expression,awaitPromise:true,returnByValue:true})
    if(exceptionDetails) throw Error(exceptionDetails.exception?.description?.split('\n')[0].replace(/^Error: /,'')||'Unable to test this layer.')
    return result.value
  }
  if(scroll!=null) {
    await evalHere('scrollTo({top:'+scroll+',behavior:"instant"})')
    await pause(250)
  }
  const choice=at?await evalHere('('+hitStack+')('+JSON.stringify(at)+','+JSON.stringify(options.depth)+')'):{}
  if(choice.reason) throw Error(choice.reason)
  const {stack,depth,grouped}=choice
  const result=await evalHere('('+installTrace+')('+JSON.stringify({selector:choice.selector||selector})+')')
  if(!result.anchor) throw Error('Choose one visible element. Anchor '+result.reason+'. Try --at X,Y on the original viewport.')
  if(selector&&scroll==null){
    const moved=await evalHere('(()=>{const e=probe.node("t1"),r=e.getBoundingClientRect();if(r.top>=innerHeight||r.bottom<=0){e.scrollIntoView({block:"center",behavior:"instant"});return true}})()')
    if(moved) await pause(250)
  }
  const view=await evalHere('probe.view(false)')
  if(view.status!=='ok'||!view.inViewport) throw Error('Target is hidden or outside the viewport. Try --at X,Y on the visible artwork.')
  const warnings=sample.warnings.filter(w=>/loading|blank|content was/.test(w))
  if(!view.settled)warnings.push('Layout was still changing. Check the replay.')
  // Stop page callbacks only after hydration and selection. Virtual time
  // suspension also stops some compositor frames and can deadlock a shot.
  await cdp.send('Emulation.setScriptExecutionDisabled',{value:true}).catch(()=>warnings.push('Scripted motion could not be paused.'))
  const {plans,surroundings,offset,limited}=await evalHere('('+installPeel+')('+JSON.stringify(requested)+','+JSON.stringify(options.near)+')')
  if(!plans.length) throw Error('No visible paint rectangle found.')
  if(limited&&!requested&&!options.near)warnings.push('Auto inspected the first 36 descendants only.')
  const shot=async()=>Buffer.from((await cdp.send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true})).data,'base64')
  const frames=[]
  let before=await shot()
  for(const [index,plan] of plans.entries()) {
    const {altered,moved}=await evalHere('experiment.mute('+index+')')
    const without=await shot()
    const shifted=await evalHere('experiment.check()')
    const restoredMoved=await evalHere('experiment.undo()')
    const after=await shot()
    frames.push({plan,altered,before,without,after,moved:moved||shifted||restoredMoved})
    before=after
  }
  const {target,media}=view
  return {frames,offset,surroundings,target,media,warnings,stack,depth,grouped,host:new URL(page.url()).hostname}
}

function crop([x,y,w,h],width,height){
  const pad=Math.max(36,Math.min(96,.18*Math.max(w,h)))
  const l=Math.max(0,Math.floor(x-pad)),t=Math.max(0,Math.floor(y-pad))
  return [l,t,Math.min(width,Math.ceil(x+w+pad))-l,Math.min(height,Math.ceil(y+h+pad))-t]
}

export async function peel(lib,opts,{browser}){
  const {url,selector,width=1440,theme='light',waitMs=0,scroll,near}=opts
  const at=typeof opts.at==='string'?opts.at.split(',').map(s=>s.trim()?Number(s):NaN):opts.at
  const height=width<=500?844:900
  const requested=opts.effects?.split(',')
  if(near!==undefined&&(!near.trim()||near.length>512||requested||opts.against))
    throw Error('Use --near CSS with two visible layers. Omit --effects and --against.')
  if(!url||!!selector===!!at)throw Error('Use a target with either --at X,Y or --selector CSS.')
  if(opts.depth!=null&&(!at||!Number.isInteger(opts.depth)||opts.depth<0||opts.depth>=24)) throw Error('Use --depth 0 to 23 with --at.')
  if(at&&(at.length!==2||at.some((v,i)=>!Number.isFinite(v)||v<0||v>=(i?height:width))))throw Error('Choose a point in the viewport.')
  if(scroll!=null&&(!Number.isInteger(scroll)||scroll<0||scroll>100000))throw Error('Choose a scroll offset from 0 to 100000 CSS pixels.')
  if(requested&&(requested.some(s=>!effects.includes(s))||requested.length>5||new Set(requested).size!==requested.length))
    throw Error('Choose up to five different effects from '+effects.join(', ')+'.')
  if(opts.against!==undefined)validateEffect(opts.against)
  if(opts.css!==undefined){
    localURL(url)
    if(!opts.css.trim()||/@import\b/i.test(opts.css))throw Error('Choose a self-contained local CSS trial.')
  }
  const {frames,...info}=await observePage({url,width,height,theme,waitMs,css:opts.css},
    page=>experiment(page,{selector,at,requested,scroll,depth:opts.depth,near}),{browser,focused:true})
  const {dir,id}=await newRun(lib,'p')
  const rows=[]
  const masks=[]
  const original=join(dir,'original.png')
  await save(original,frames[0].before)
  const tests=await across(frames,async({plan,altered,before,without,after,moved})=>{
    const {effect,rect}=plan
    // Outer shadows can lie entirely beyond the border box. Measure those
    // on a bounded, padded region and keep the actual layout rect as well.
    const sampleRect=effect==='shadow'?crop(rect,width,height):rect
    const {report,map,mask}=await paintDelta({before,without,after,rect:sampleRect,mask:!!near})
    if(sampleRect!==rect)report.sampleRect=sampleRect
    if(moved||!altered){
      report.state='unresolved'
      delete report.deltaOK
      delete report.footprint
      report.colors=[]
      report.contrast=null
      report.limits.unshift(moved?'Geometry changed. This does not isolate paint.':'Override did not change the computed property. Choose a different effect or descendant.')
    }
    const file=join(dir,plan.neighbor?'neighbor':effect)
    const images={muted:file+'.png',map:file+'.webp',restored:after.equals(frames[0].before)?original:file+'-restored.png'}
    await Promise.all([save(images.muted,without),save(images.map,map),images.restored!==original&&save(images.restored,after)])
    const region=crop(rect,width,height)
    const tile=(label,image)=>({label,image,width:region[2],height:region[3],crop:region})
    const i=frames.findIndex(f=>f.plan===plan)
    masks[i]=mask
    rows[i]=[tile('Original',before),tile(plan.neighbor?'Without neighbor':'Without '+effect,without),tile('Change',map)]
    return {...plan,...report,...images}
  },2)
  let clearance
  if(near) {
    const {separation}=await import('./separation.js')
    clearance=separation({width,height,tests,masks})
    for(const sample of clearance.samples){
      if(sample.gap==null)continue
      const [x,y]=sample.from,[u,v]=sample.to
      const region=crop([Math.min(x,u)-42,Math.min(y,v)-42,Math.abs(u-x)+85,Math.abs(v-y)+85],width,height)
      const tile=(label,image)=>({label,image,width:region[2],height:region[3],crop:region})
      rows.push([tile('Gap at '+sample.threshold+' · '+sample.gap+'px',frames[0].before),
        tile('Without subject',frames[0].without),tile('Without neighbor',frames[1].without)])
    }
  }
  const paths=await board(browser,rows,dir)
  const report={format:'magpie/peel@1',id,width,height,...info,original,tests,board:paths.board,path:join(dir,'peel.json')}
  if(clearance)report.clearance=clearance
  if(opts.against){
    report.comparison=compareEffects(opts.against,effectBrief(report))
    if(at)report.comparison.warnings.push('A point can hit a different layer after layout changes. Verify the subject or use --selector.')
  }
  await persist(report.path,report)
  return report
}
export function describePeel(r) {
  const lines=[r.host+' · '+r.width+'×'+r.height+' · '+r.target.role+' · '+r.target.w+'×'+r.target.h]
  if(r.stack)lines.push('Stack · '+r.stack.slice(0,10).map(i=>i.depth+' '+i.role+(i.depth===r.depth?'*':'')+(i.hit?' (hit)':'')).join('  ')+(r.grouped?' · grouped with parent':''))
  for(const t of r.tests){
    const pair=t.colors?.[0]
    lines.push([t.neighbor?'neighbor':t.effect+(t.index?' on descendant '+t.index:''),t.state,
      t.state==='observed'?t.changed+'px affected · '+Math.round(t.coverage*100)+(t.sampleRect?'% inside padded region':'% inside box')+' · '+t.outside+'px beyond':null,
      t.deltaOK?'median ΔEOK '+t.deltaOK.median:null,
      pair?pair.before+' over '+pair.without:null,t.state==='unresolved'?t.limits[0]:null].filter(Boolean).join(' · '))
  }
  if(r.clearance)lines.push(...r.clearance.summary)
  if(r.comparison){
    lines.push(...r.comparison.warnings)
    for(const c of r.comparison.results)lines.push(c.effect+' · '+(c.state==='measured'?
      (c.factor??'?')+'× reference strength · center shift '+c.shift.join(', ')+' · '+Math.round(100*c.redistributed)+'% redistributed':
      'unknown · reference '+c.source+' · target '+c.target))
  }
  return [...lines,...r.warnings,'Gold marks changes. Cyan marks replay drift. Color pairs describe composite pixels.',r.board,r.path,r.out].filter(Boolean).join('\n')
}
