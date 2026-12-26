import {dirname,join} from 'node:path'
import {lstat,readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {contact} from './board.js'
import {across,newRun,persist,save} from './frames.js'
import {safeId,screenshot} from './library.js'
import {commonWidths} from './common-widths.js'
import {fixtureOrigin,openFile} from './local-file.js'
import {pageReady,prepareViewport} from './capture.js'
import {localURL,pauseClock} from './prove.js'
import {extract} from './model/extract.js'
import {joins} from './model/joins.js'
import {localEdges} from './model/edges.js'
import {makeProof} from './proof-page.js'
import {describeShift} from './model/contrast-shift.js'

export function planProof(args,options,sizes) {
  const {ref=[],waitMs=0,theme='light',styles=[],scope,cut=[],edit}=options
  if (!args.length && !ref.length) throw Error('Provide local sketches or --ref NAME.')
  if (!['light','dark'].includes(theme) || waitMs>10000) throw Error('Use light or dark and wait up to 10000 ms.')
  if (scope!==undefined && (!args.length || !scope.trim() || scope.length>512)) throw Error('Choose a local scope up to 512 characters.')
  if (!args.length&&(options.wait!==undefined || options.theme || options.png))throw Error('Use --wait, --theme or --png with a local draft.')
  const compare=options.ideas&&args.length===2
  const variants=[]
  if (edit) variants.push({kind:'edit',label:'edit'})
  for(const [i,value] of cut.entries()) {
    if (!value.trim()||value.length>512) throw Error('Use a cut selector up to 512 characters.')
    variants.push({kind:'cut',value,label:'cut '+(i+1)})
  }
  for(const {name,css} of styles) {
    if (!safeId(name) || !css?.trim() || css.length>100000 || /@import\b/i.test(css))
      throw Error('Use named self-contained CSS up to 100000 characters.')
    variants.push({kind:'style',value:css,label:compare?'current + '+name:args.length>1?'draft '+args.length+' + '+name:name})
  }
  if (((edit||cut.length)&&args.length!==1&&!compare) || (styles.length&&!args.length))
    throw Error('For cuts and automatic edits choose one local target. Use --try with at least one draft.')
  const reserved=ref.length+(compare?1+variants.length:0)
  const ideaRows=Math.min(12,Math.floor((options.trace?16:24)/sizes.length))-reserved
  // Only scenes share a row. Individual ideas and ungrouped edits
  // must still leave room on an ordinary eight-row sheet.
  const ideaLimit=options.ideas?Math.min(options.panel?3:6,8-reserved,ideaRows):0
  if(options.ideas&&((!compare&&args.length!==1)||compare&&args[0]===args[1]||
    !compare&&variants.length||scope||ideaLimit<2))
    throw Error('Use --ideas with one sketch, optionally followed by the current page. Leave room for two ideas.')
  const rows=args.length+variants.length+ref.length
  if(rows>8||sizes.length*rows>16)throw Error('Choose up to eight rows and sixteen frames.')
  const drafts=args.map((a,i)=>({kind:'draft',target:localURL(a),label:args.length===1?'original':'draft '+(i+1)}))
  if(compare)drafts[1].label='current'
  const names=[...drafts,...variants].map(v=>v.label)
  if(new Set(names).size!==names.length)throw Error('Use different names for alternatives.')
  return {ref,variants,drafts,theme,waitMs,scope,mobile:options.mobile,ideaLimit,ideaRows}
}

// Let new fonts, responsive images and lazy media settle after reflow. A
// paused page clock must never hold the caller indefinitely.
export async function waitForProof(page) {
  let timeout
  try {
    return await Promise.race([
      page.evaluate(async()=>{
        const images=[...document.images].filter(img=>{
          const r=img.getBoundingClientRect()
          return !img.complete && r.width && r.bottom>0 && r.top<innerHeight
        })
        await Promise.all([document.fonts.ready,...images.map(img=>img.decode().catch(()=>{}))])
        return true
      }),
      new Promise(done=>{timeout=setTimeout(()=>done(false),1800)})
    ])
  } finally {clearTimeout(timeout)}
}

async function capture(browser,draft,width,plan,options) {
  const {target}=draft, {variants,theme,waitMs}=plan
  const height=width<=500?844:900
  const phone=!!plan.mobile&&width<768
  const page=await browser.newPage({viewport:{width,height},colorScheme:theme,reducedMotion:'reduce',
    isMobile:phone,hasTouch:phone,deviceScaleFactor:1,serviceWorkers:'block',acceptDownloads:false})
  try {
    const local=target.protocol==='file:', origin=local?fixtureOrigin:target.origin
    if(options.selection?.width===width){
      // Parse the original file in this still-blank tab. Never save a live
      // page snapshot, injected browser styles, form state or runtime data.
      options.selection.html=await page.evaluate(({source,name})=>{
        const doc=new DOMParser().parseFromString(source,'text/html')
        const groups=[...doc.body.querySelectorAll('[data-idea]')]
        if(!groups.some(n=>n.dataset.idea===name))throw Error('No such data-idea in the static HTML.')
        for(const n of groups)if(n.dataset.idea!==name)n.remove()
        doc.documentElement.dataset.idea=name
        return (doc.doctype?'<!doctype html>\n':'')+doc.documentElement.outerHTML+'\n'
      },options.selection)
    }
    await prepareViewport(page)
    page.setDefaultTimeout(8000)
    const errors=new Set()
    page.on('pageerror',()=>errors.add('Page script error'))
    if(plan.ideaLimit)page.on('response',r=>{
      const kind=r.request().resourceType()
      if(r.status()>=400&&['font','stylesheet','image'].includes(kind))errors.add('Missing '+kind+'. Keep sketch assets in the sketch folder or below it.')
    })
    page.context().on('page',p=>{if(p!==page)p.close().catch(()=>{})})
    await page.route('**/*',route=>{
      const req=route.request()
      return req.isNavigationRequest() && new URL(req.url()).origin!==origin ? route.abort() : route.continue()
    })
    if (variants.length||plan.ideaLimit) await page.clock.install()
    const nav={waitUntil:'domcontentloaded',timeout:15000}
    const response=local ? await openFile(page,target.href,nav) : await page.goto(target.href,nav)
    if (!response?.ok() || new URL(page.url()).origin!==origin) throw Error('Cannot open local target'+(response?' (HTTP '+response.status()+')':'')+'.')
    if (waitMs) await page.waitForTimeout(waitMs)
    if (!await page.evaluate(pageReady,height)) errors.add('Page still changing')
    return await captureProof(page,width,plan,options,draft,errors)
  } catch(error) {
    throw Error(draft.label+' at '+width+'px · '+error.message.split('\n')[0])
  } finally {await page.close().catch(()=>{})}
}


export async function startProof(page,{scope,variants},keepPosition=false) {
  if (variants.length) await pauseClock(page)
  return page.evaluateHandle(`(${makeProof})(${extract},${JSON.stringify(scope)},${keepPosition},${joins},${localEdges})`)
}

export async function captureProof(page,width,plan,options,draft,errors,frozen) {
  const {variants,ideaLimit}=plan, height=width<=500?844:900
  const origin=draft.target.protocol==='file:'?fixtureOrigin:draft.target.origin
  // All candidates in this mode are independent compositions. Comparing
  // DOM identities across them would misreport every control as lost.
  let items=[draft,...variants]
  if(ideaLimit){
    await pauseClock(page)
    const groups=await page.evaluate(()=>{
      const nodes=[...document.body.querySelectorAll('[data-idea]')]
      if(nodes.some(n=>n.parentElement.closest('[data-idea]:not(html)')))
        throw Error('Do not nest data-idea elements.')
      return nodes.map(n=>[n.dataset.idea,n.dataset.scene??null])
    })
    const names=[...new Set(groups.map(g=>g[0]))]
    const reserved=options.against??'current'
    if(options.follow&&(!names.length||names.length>2||names.includes(reserved)))
      throw Error('Compare one or two ideas with a journey. Reserve '+reserved+' for the comparison.')
    if(names.length<(options.follow?1:2)||names.length>ideaLimit||names.some(n=>!safeId(n)))
      throw Error('Mark 2 to '+ideaLimit+' ideas with short data-idea names using letters, numbers, _ or -.')
    const scenes=[...new Set(groups.map(g=>g[1]))]
    if(names.length*scenes.length>plan.ideaRows)throw Error('Too many scenes. Choose up to '+plan.ideaRows+' idea and scene pairs.')
    if(scenes.length===1&&scenes[0]===null)items=names.map(label=>({kind:'draft',label}))
    else {
      // Compare the same moments even if one idea reversed the DOM order.
      if(scenes.some(s=>!safeId(s)))throw Error('Use short data-scene names on every idea group.')
      items=scenes.flatMap(scene=>names.map(idea=>{
        if(!groups.some(([k,s])=>k===idea&&s===scene))throw Error('Include the same scenes for every idea.')
        return {kind:'draft',idea,scene,label:idea+' / '+scene}
      }))
    }
  }
  const probe=frozen?.probe||await startProof(page,plan)
  const cdp=await page.context().newCDPSession(page)
  const frames=[]
  for (const item of items) {
    const first=item.kind==='draft'||item===draft
    const effect=item===draft?{}:await probe.evaluate((p,v)=>p.prepare(v),item)
    if(item.kind==='edit'&&!effect.hidden&&!effect.simplified) {
      // Keep this column aligned if the edit has targets at another width.
      const [base]=frames, {echoes,...view}=base.view
      frames.push({...base,...item,view:{...view,...effect,unchanged:true,heightChange:0,gained:0}})
      continue
    }
    const settled=await waitForProof(page)
    if (new URL(page.url()).origin!==origin) throw Error('The target left the local site.')
    const {boxes,visibleWidth,...view}=options.quick?{}:await probe.evaluate((p,b)=>p.read(b),first)
    const reuse=first&&frozen
    const image=reuse?frozen.image:Buffer.from((await cdp.send('Page.captureScreenshot',options.png?
      {format:'png',optimizeForSpeed:true}:{format:'jpeg',quality:94,optimizeForSpeed:true})).data,'base64')
    if(options.quick){frames.push({label:item.label,scene:item.scene,width,height,image,warnings:[...errors]});continue}
    const warnings=[...errors,...(view.typeWarnings||[])]
    delete view.typeWarnings
    if (!settled) warnings.push('Media or fonts still loading')
    if (plan.mobile && width<768) {
      view.phone=true
      view.visibleWidth=visibleWidth
    }
    if (view.phone && visibleWidth!==width) {
      warnings.push(visibleWidth+'px visible on a '+width+'px device. Check scaling and viewport metadata.')
    } else if (view.viewport!==width) warnings.push('Viewport width changed')
    if (view.broken) warnings.push(view.broken+' unloaded images')
    if (view.limited) warnings.push('DOM sample truncated')
    if (view.overflow) warnings.push(view.overflow+'px overflow')
    if (view.lost) warnings.push(view.lost+' controls left view ('+view.missing.join(', ')+')')
    frames.push({label:item.label,kind:item.kind,idea:item.idea,scene:item.scene,width,height,boxes,image,path:reuse?frozen.path:undefined,warnings,view:{...view,...effect}})
  }
  if(!options.quick&&options.fields!=='board'&&!plan.scope&&variants.some(v=>v.kind==='edit')){
    await probe.evaluate(p=>p.prepare({kind:'reset'}))
    frames[0].exposure=await (await import('./focus.js')).exposure(page)
  }
  return frames
}

export async function reference(lib,name,width) {
  const id=name+':'+width
  const sample=await lib.get(id)
  const image=await screenshot(lib,id,sample)
  const {boxes,height,capture,offset,warnings}=sample
  if (boxes.length>240 || !Number.isInteger(height)|| height<1 || height>16384)throw Error('Invalid reference dimensions.')
  const messages=(warnings||[]).filter(s=>!s.startsWith('Background images, gradients'))
  if(!boxes.some(b=>b.style.chars))messages.push('No measured text. Check the picture for lettering or a transition.')
  if(capture && (capture.collapsed||capture.moved||capture.reflow||capture.missed))
    messages.push('Unstable reference. Inspect the original stop before comparing.')
  return {label:name,kind:'reference',image,width,height,boxes,path:sample.imagePath,capture,warnings:messages,view:{offset}}
}

// Character boxes are clipped and individual text nodes are capped by
// extract(). These counts are signposts, never a target for a good design.
function numbers(boxes) {
  let letters=0, display=0, rules=0
  const sizes=new Set()
  for(const b of boxes){
    const s=b.style
    if(s.chars && s.size>0){
      letters+=s.chars
      display=Math.max(display,s.size)
      sizes.add(Math.round(s.size))
    }
    if(s.border>0 || s.shadow)rules++
  }
  return {chars:letters||null,display:display?Math.round(display):null,sizes:sizes.size||null,rules}
}

export async function traceSheet(rows,dir) {
  const {tracing}=await import('./tracing.js')
  const {image,key,rows:trace,shifts}=await tracing(rows)
  const map=join(dir,'trace.webp')
  await save(map,image)
  return {map,key,trace,...(shifts&&{shifts})}
}

export async function collectProof(lib,args,options,connect) {
  const sizes=await commonWidths(lib,options)
  const plan=planProof(args,options,sizes), {ref,drafts}=plan
  if(options.selection)options.selection.width=sizes[0]
  const rows=[]
  for(const name of ref) rows.push(await across(sizes,w=>reference(lib,name,w)))
  if(drafts.length) {
    const {browser}=await connect()
    const jobs=drafts.flatMap(draft=>sizes.map(width=>({draft,width})))
    // The first draft owns the sketch groups. Only the last gets CSS
    // trials. These share their respective visits, never each other's DOM.
    const groups=await across(jobs,({draft,width})=>capture(browser,draft,width,{
      ...plan,variants:draft===drafts.at(-1)?plan.variants:[],
      ideaLimit:draft===drafts[0]?plan.ideaLimit:0
    },options),3)
    for(let i=0;i<groups.length;i+=sizes.length){
      const batch=groups.slice(i,i+sizes.length)
      if(plan.ideaLimit&&i===0&&batch.some(a=>a.length!==batch[0].length||a.some((v,j)=>v.label!==batch[0][j].label)))
        throw Error('Use the same ideas in the same order at each width.')
      if(plan.ideaLimit&&drafts.length===2&&i===0&&batch[0].some(v=>v.label==='current'))
        throw Error('Choose an idea name other than current when comparing a page.')
      for(const j of batch[0].keys())rows.push(batch.map(a=>a[j]))
    }
  }
  return {rows,visits:drafts.length*sizes.length}
}

export function proofScenes(sketch){
  const scenes=[...new Set(sketch.rows.map(([v])=>v.scene))]
  const widths=sketch.rows[0].map(v=>v.width)
  if(scenes.includes(undefined)||scenes.includes(null))throw Error('Give each idea a data-scene name matching each captured step label.')
  if(sketch.rows.length+scenes.length>12||(sketch.rows.length+scenes.length)*widths.length>24)
    throw Error('Choose at most twelve rows and 24 frames including the working site.')
  return {scenes,widths}
}

// Use the same captures for a private sheet and an anonymous panel.
export async function proofRows(lib,args,options,connect){
  if(options.against!==undefined){
    const {savedProof}=await import('./saved-proof.js')
    return savedProof(lib,args,{...options,ideas:true},connect)
  }
  return (options.flow===undefined?collectProof:follow)(lib,args,options,connect)
}

// Join the storyboard to the real actions by scene, including the actual
// downloaded file. Read the steps once. Reject mismatches before any action
// in the app and reuse the blind capture path for fresh viewport PNGs.
export async function follow(lib,[file,app],options,connect){
  const {reviewPanel}=await import('./journey.js')
  const sketch=await collectProof(lib,[file],{...options,follow:true,png:true},connect)
  const {scenes,widths}=proofScenes(sketch)
  const steps=new Map()
  const verify=plan=>{
    for(const [i,v] of plan.entries())if(v.show){
      if(steps.has(v.label)||!scenes.includes(v.label))throw Error('Use each data-scene once as a captured step label. Check step '+(i+1)+'.')
      steps.set(v.label,i+1)
    }
    if(steps.size!==scenes.length)throw Error('Give every scene a matching captured step label.')
  }
  const rows=[]
  const load=async ([dir])=>{
    for(const scene of scenes){
      rows.push(...sketch.rows.filter(([v])=>v.scene===scene))
      const step=steps.get(scene)
      rows.push(await across(widths,async width=>({
        kind:'live',label:'current / '+scene,idea:'current',scene,width,height:width<=500?844:900,
        image:await readFile(join(dir,width+'-'+step+'.png')),
        view:{step,...(options.mobile&&width<768&&{phone:true})},warnings:[]
      })))
    }
    return {}
  }
  const {warnings=[]}=await reviewPanel([app],{...options,widths:widths.join(',')},connect,load,verify)
  for(const row of rows)if(row[0].kind==='live')for(const v of row)
    v.warnings=warnings.filter(w=>w.startsWith(v.width+'px, step '+v.view.step+' · '))
  return {rows,visits:sketch.visits+widths.length}
}

export async function proof(lib,args,options,connect) {
  if(options.keep!==undefined){
    if(args.length!==1||!safeId(options.keep))throw Error('Use one local sketch and a short name with --keep.')
    const target=localURL(args[0])
    if(target.protocol!=='file:'||!/\.html?$/i.test(target.pathname))
      throw Error('Use --keep on a local HTML file.')
    const file=fileURLToPath(target),info=await lstat(file)
    const path=join(dirname(file),options.keep+'.html')
    if(!info.isFile()||info.size>2000000)throw Error('Use a local sketch up to 2 MB.')
    if(await lstat(path).catch(()=>null))throw Error('Refusing to replace an existing file with --keep.')
    options={...options,ideas:true,selection:{name:options.keep,path,source:await readFile(file,'utf8')}}
  }
  options={...options,quick:!!((options.ideas||options.against!==undefined)&&options.fields==='board'&&!options.trace&&!options.edit&&!options.selection)}
  if(options.flow!==undefined||options.against!==undefined)options.png=true
  const {rows,visits}=await proofRows(lib,args,options,connect)
  return finishProof(lib,rows,options,visits)
}

// Read across to choose a direction, down to check that it survives.
// Preserve the individual rows in the machine-readable report and panels.
function storyboard(rows){
  const board=[]
  for(const views of rows){
    const {label,scene}=views[0]
    const row=board.at(-1)
    if(scene&&row?.scene===scene&&row.views.length+views.length<=6)row.views.push(...views)
    else board.push({id:label,take:[],views:[...views],scene})
  }
  return board
}

export async function finishProof(lib,rows,options,visits) {
  const {id,dir}=await newRun(lib,'p')
  const board=join(dir,'proof.webp'), path=join(dir,'proof.json')
  const result={format:'magpie/proof@1',id,board,path,visits,rows:[]}
  if(options.selection){
    const {name,html,path}=options.selection
    if(!html||!rows.some(r=>r[0].kind==='draft'&&(r[0].idea??r[0].label)===name))
      throw Error('Choose a rendered idea from the sketch.')
    result.kept=path
  }
  const empty=rows.findIndex(row=>row[0].kind==='edit'&&row.every(v=>v.view.unchanged))
  if(empty>=0) {
    rows.splice(empty,1)
    result.note='Skipped --edit. No visible frames or introductory labels qualified at any width.'
  }
  // Both sheets read the original frames. Let the encoder work on the
  // contact sheet while the trace measures contrast and type in JS.
  const first=rows.find(r=>r.some(v=>v.exposure))
  const [sheet,trace,focus]=await Promise.all([
    contact(storyboard(rows),true),
    options.trace&&traceSheet(rows,dir),
    first&&(await import('./focus.js')).focusSheet(first,dir)
  ])
  if(focus)Object.assign(result,focus)
  if(trace)Object.assign(result,trace)
  await save(board,sheet)
  if(options.quick)return result
  const images=new Map()
  for (const [index,row] of rows.entries()) {
    const views=await across(row,async v=>{
      let image=v.path||images.get(v.image)
      if(!image) {
        image=join(dir,v.width+'-'+(index+1)+(options.png?'.png':'.jpg'))
        await save(image,v.image)
        images.set(v.image,image)
      }
      return {width:v.width,height:v.height,...(v.boxes&&numbers(v.boxes)),...v.view,image,warnings:v.warnings}
    })
    const {label,kind,idea,scene}=row[0]
    result.rows.push({label,kind,...(scene&&{idea,scene}),views})
  }
  if(result.rows.some(r=>r.views.some(v=>v.spacing)))
    result.spacing=await (await import('./spacing.js')).proofSpacing(result.rows,dir)
  result.limit='Check the pictures. DOM counts miss drawn lettering and can include hidden layers.'
  if(result.kept)await save(result.kept,options.selection.html)
  await persist(path,result)
  return result
}

export function describe(r) {
  if(!r.rows.length)return r.board
  const lines=[r.id+'   '+r.board]
  if(r.kept)lines.push('Continue in '+r.kept+' · check the standalone page after removing the other groups.')
  if(r.focus)lines.push(r.focus,r.focusNote)
  if(r.spacing)lines.push('Check display spacing  '+r.spacing)
  if(r.map)lines.push(r.map,r.key)
  if(r.note)lines.push(r.note)
  const size=v=>v.width+'px'+(v.phone?' touch':'')
  lines.push([...new Set(r.rows.flatMap(row=>row.views.map(size)))].join(' · '))
  for(const row of r.rows) {
    lines.push(row.label)
    for(const v of row.views) {
      const info=[]
      if(v.unchanged)info.push('unchanged')
      if(v.hidden)info.push('hide '+v.hidden+' ('+v.removed.join(', ')+')')
      if(v.matched>v.hidden)info.push(v.matched-v.hidden+' matched outside the visible view')
      if(v.simplified)info.push('simplify '+v.simplified+' ('+v.frames.join(', ')+')')
      if(v.echoes?.length)info.push('repeated '+v.echoes.join(', '))
      if(v.gained)info.push(v.gained+' controls entered view ('+v.entered.join(', ')+')')
      if(v.moved)info.push(v.moved.at+' top '+v.moved.from+'→'+v.moved.to+'px')
      if(v.heightChange)info.push('page '+(v.heightChange>0?'+':'')+v.heightChange+'px')
      if(row.kind==='draft')for(const d of v.destinations.slice(0,2))info.push(d.count+' links to the same destination ('+d.at.join(', ')+')')
      if(info.length||v.warnings.length)lines.push('  '+[size(v),...info].join(' · '),...v.warnings.map(s=>'  ! '+s))
    }
  }
  if(r.shifts)lines.push('Contrast on an 8×8 grid. Check subject and reading order by eye.',...r.shifts.map(describeShift))
  return [...lines,r.limit,r.path].join('\n')
}
