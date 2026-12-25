import {join} from 'node:path'
import {screenshot} from './library.js'
import {parseWidths} from './library.js'
import {readRhythm,analyseRhythm} from './rhythm.js'
import {rebreak} from './rebreak.js'
import {attentionBatch} from './attention.js'
import {save,persist,newRun,validate,board,captureWidth,across} from './frames.js'
import {recall} from './compare.js'
import {critique} from './model/critique.js'

async function offline(lib,opts) {
  const {ref}=opts
  if(opts.pairs?.length)throw Error('Use --pair on a local page with bound selectors.')
  if(opts.url||opts.scope||opts.candidates?.length||opts.cases?.length||opts.theme) throw Error('Use --ref alone for a saved frame. CSS and stress tests require a local target.')
  const fixed=/[:#]/.test(ref)
  if(fixed&&opts.widths) throw Error('Choose --widths with an unqualified study or select a single saved frame.')
  const main=await lib.get(ref)
  const widths=opts.widths?parseWidths(opts.widths):fixed?[main.width]:[main.width,...(main.responsive||[]).map(r=>r.width)]
  if(widths.length>1&&Object.keys(opts.bindings).length) throw Error('Box IDs are frame-specific. Bind one saved width at a time.')
  return across(widths,async width=>{
    const source=fixed?ref:ref+':'+width
    const [sample,copy]=await Promise.all([lib.get(source),screenshot(lib,source)])
    const roles=Object.keys(opts.bindings).length?opts.bindings:sample.boxId?{subject:sample.boxId}:{}
    const pins={},warnings=[...(sample.warnings||[])]
    for(const [name,id] of Object.entries(roles)){
      const b=sample.boxes.find(b=>b.id===id)
      if(!b) throw Error('Bind a visible box ID from '+source+', e.g. --bind title=e12.')
      const measured=Array.isArray(b.frameRect)&&b.frameRect.length===4&&b.frameRect.every(Number.isFinite)
      const rect=measured?b.frameRect:[b.x,b.y,b.w,b.h]
      const [x,y,w,h]=rect
      const cropped=x<-.5||y<-.5||x+w>width+.5||y+h>sample.height+.5
      // Older studies retain only the visible rectangle. Avoid inventing
      // dimensions for the missing portion or treating a slice as complete.
      const uncertain=!measured&&b.role!=='page'&&(x<=0||y<=0||x+w>=width-.01||y+h>=sample.height-.01)
      if(uncertain) warnings.push(name+' touches a saved frame edge. Only visible bounds were recorded. Capture again to check for clipping.')
      pins[name]={id,state:cropped||uncertain?'partial':'in frame',size:b.style.size,rect:rect.map(Math.round),...(uncertain&&{uncertain:true})}
    }
    return {sample,source,width,height:sample.height,pins,image:copy,
      warnings,checks:[{name:'base',findings:sample.findings||[],regressions:[]}],pageHeight:sample.pageHeight}
  })
}
async function local(browser,options) {
  const cfg=validate(options)
  const pairs=options.pairs?.length?await import('./pairs.js'):null
  const chosen=pairs?.validatePairs(options.pairs,cfg.bindings)
  if(cfg.candidates.length>1) throw Error('Review one CSS file or use compare.')
  return across(cfg.widths,width=>captureWidth(browser,cfg,width,async(read,page)=>{
    const trial=cfg.candidates[0]
    if(trial) await read('',false)
    const data=await read(trial?.css)
    const layout={scope:cfg.scope,bindings:cfg.bindings,viewport:!options.full}
    const measured=await page.evaluate(readRhythm,layout)
    const type=analyseRhythm(measured)
    if(options.full&&data.pageHeight>data.height){
      const max=Math.min(12000,Math.floor(12000000/data.width))
      if(data.pageHeight>max)data.warnings.push('Full-page capture stopped at '+max+'px.')
      data.fullImage=await page.screenshot({type:'png',fullPage:true,clip:{x:0,y:0,width:data.width,height:Math.min(max,data.pageHeight)},timeout:10000})
    }
    await rebreak(page,layout,type,measured.peers)
    if(chosen) data.pairs=await pairs.readPairs(page,cfg.scope,cfg.bindings,chosen)
    data.warnings.push(...type.warnings,...data.sample.warnings.filter(w=>!w.includes('excluded from colour')))
    return {...data,type}
  }))
}

export async function review(lib,options,{browser}) {
  const memory=options.recall?await recall(lib,options.recall):undefined
  const goal=options.goal?.trim()||memory?.goal
  const items=options.ref?await offline(lib,options):await local(browser,options)
  const {dir,id}=await newRun(lib,'r')
  const rows=[]
  for(const item of items) {
    const row=rows.at(-1)
    const tile={...item,label:String(item.width)}
    if(row&&row.length<3&&row.reduce((s,t)=>s+t.width,0)+item.width<=2048) row.push(tile)
    else rows.push([tile])
  }
  const batch=await attentionBatch(browser)
  try {
    const [paths,views]=await Promise.all([board(browser,rows,dir),across(items,async item=>{
      const {sample,image,fullImage,...view}=item
      const targets=Object.fromEntries(Object.entries(view.pins).map(([key,p])=>[key,p.id||'missing']))
      const {report,map}=await batch.attention({sample,image,targets,map:options.map})
      const file=join(dir,String(item.width))
      view.image=file+(options.ref?'.webp':'.png')
      await save(view.image,image)
      if(fullImage) await save(view.full=file+'-full.png',fullImage)
      if(map) await save(view.map=file+'-contrast.webp',map)
      view.paint=report
      return view
    })])
    const result={format:'magpie/review@1',id,goal,memory,path:join(dir,'review.json'),...paths,
      order:Object.keys(items[0].pins),views,review:critique(views)}
    await persist(result.path,result)
    return result
  } finally{await batch.close()}
}
