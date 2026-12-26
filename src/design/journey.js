import {join} from 'node:path'
import {existsSync} from 'node:fs'
import {link,mkdtemp,rm,stat} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {parseWidths} from './library.js'
import {readRecord,newRun,persist,save,board,across,targets,folder} from './frames.js'
import {commonWidths} from './common-widths.js'
import {localURL} from './prove.js'
import {fixtureOrigin,openFile} from './local-file.js'
import {pageReady,prepareViewport} from './capture.js'
import {camera} from './viewport.js'
import {extract} from './model/extract.js'
import {joins} from './model/joins.js'
import {localEdges} from './model/edges.js'
import {structure} from './model/structure.js'
import {inspect} from './fastshot.js'
import {labels,omissions,unnamedLinks} from './content.js'

function plan(url,steps) {
  if(!Array.isArray(steps)||!steps.length||steps.length>24)throw Error('Choose 1–24 steps.')
  const names=['route','click','hover','fill','select','scroll','download']
  const prepared=steps.map((s,i)=>{
    const keys=names.filter(k=>typeof s?.[k]==='string' && s[k].trim())
    if(s?.reload===true)keys.push('reload')
    if(keys.length!==1 || Object.keys(s).some(k=>![...keys,'label','value','capture','expect'].includes(k)) ||
       (s.capture!==undefined&&typeof s.capture!=='boolean'))throw Error('Use one action per step, with optional label and capture.')
    const [action]=keys, arg=s[action]
    if(action==='download'&&s.capture===false)throw Error('Capture the download step to inspect the export.')
    if(['fill','select'].includes(action)&&typeof s.value!=='string') throw Error('Give '+action+' a string value.')
    if(action==='route') {
      const dest=new URL(arg,url)
      if(dest.origin!==url.origin||dest.username||dest.password)throw Error('Keep each route on the local origin.')
    }
    if(s.expect!==undefined&&(typeof s.expect!=='string'||!s.expect.startsWith('/')||new URL(s.expect,url).origin!==url.origin))
      throw Error('Use a local path such as /receipt for expect.')
    return {action,arg,value:s.value,expect:s.expect,label:String(s.label||((i+1)+' · '+(action==='route'?arg:action))).slice(0,90),show:s.capture!==false}
  })
  const n=prepared.filter(s=>s.show).length
  if(!n||n>8)throw Error('Record one to eight stops. Use "capture":false to skip intermediate steps.')
  return prepared
}

// A rotating mark can push the document wider for only a few frames. Inspect
// the actual scroll extent, including overflow caused by pseudo-elements.
async function observeMotion(ms) {
  const start=performance.now(),root=document.documentElement
  const result={frames:0,overflowFrames:0,peak:0,at:0}
  do {
    const beyond=root.scrollWidth-root.clientWidth
    result.frames++
    if(beyond>0)result.overflowFrames++
    if(beyond>result.peak){
      result.peak=beyond
      result.at=Math.round(performance.now()-start)
    }
    await new Promise(requestAnimationFrame)
  } while (performance.now()-start<ms)
  return result
}

// Actions can replace the document even after Playwright reports success.
// Only repeat read-only observations. A second click could place a second
// order. Never write an image until the observation stays on one document.
async function observeStep(page,read) {
  let version=0
  const commit=frame=>{if(frame===page.mainFrame())version++}
  page.on('framenavigated',commit)
  try {
    for(let n=0;n<3;n++) {
      const current=version
      let doc
      try {
        doc=await page.evaluateHandle(()=>document)
        const result=await read()
        // A history or hash update can change the URL without replacing the page.
        if(current===version||await doc.evaluate(d=>d===document).catch(()=>false))return result
      } catch(e) {
        if(page.isClosed()||!(/Execution context was destroyed|Cannot find context with specified id/i.test(e.message)))throw e
        // A destroyed world may precede the commit event. Waiting for the
        // old document's load state would immediately burn all retries.
        if(current===version)await page.waitForEvent('framenavigated',{
          predicate:frame=>frame===page.mainFrame(),timeout:5000
        })
      } finally {await doc?.dispose().catch(()=>{})}
    }
    throw Error('The page kept navigating. Allow the next route to finish with --wait.')
  } finally {page.off('framenavigated',commit)}
}

// Collect layout, labels and document details in one turn. A running page
// can change between browser calls. Keep unused diagnostics in the page.
function readFrame(extract,inspect,labels,joins,edges) {
  const y=scrollY
  const {width,pageHeight,boxes,warnings,spacing}=joins(onBox=>extract({minY:y,maxHeight:y+innerHeight,onBox}),edges)
  for(const box of boxes)box.y-=y
  const sample={width,height:innerHeight,pageHeight,boxes,warnings,offset:y}
  const findings=inspect().findings.slice(0,10).map(({kind,el,at,ratio})=>({kind,el,at,ratio}))
  const copy=labels?labels():null
  const extra={
    spacing,
    overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
    broken:[...document.images].filter(im=>im.complete&&!im.naturalWidth&&im.getBoundingClientRect().width>1).length,
    title:document.title,
    route:location.pathname
  }
  return {sample,findings,copy,extra}
}

async function run(browser,url,steps,width,{theme='light',waitMs,live,mobile,css,bindings,checkLabels,crops,trace,full,editPlan,panel,quick},dir) {
  const height=width<=500?844:900
  const limit=Math.min(12000,Math.floor(12000000/width))
  const phone=!!mobile&&width<768
  const handoff=steps.some(s=>s.action==='download')?await import('./handoff.js'):null
  const localFile=url.protocol==='file:',origin=localFile?fixtureOrigin:url.origin
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,colorScheme:theme,
    isMobile:phone,hasTouch:phone,serviceWorkers:'block',acceptDownloads:!!handoff,reducedMotion:live?'no-preference':'reduce'})
  try {
    await prepareViewport(page)
    page.setDefaultTimeout(7000)
    if(editPlan)await page.clock.install()
    if(css)await page.addInitScript(({origin,css})=>{
      if(window!==top||location.origin!==origin)return
      const sheet=new CSSStyleSheet()
      sheet.replaceSync(css)
      if(!sheet.cssRules.length)throw Error('No valid rules in the trial CSS.')
      document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet]
    },{origin:url.origin,css})
    const problems=new Set()
    page.on('pageerror',()=>problems.add('The page raised a script error.'))
    let failure
    page.on('response',r=>{
      if(r.request().isNavigationRequest() && r.frame()===page.mainFrame() && r.status()>=400)failure=r.status()
    })
    await page.context().route('**/*',route=>{
      const req=route.request()
      if(req.isNavigationRequest() && new URL(req.url()).origin!==origin)return route.abort()
      return route.continue()
    })
    page.context().on('page',tab=>{if(tab!==page)tab.close().catch(()=>{})})
    const load=async address=>{
      const nav={waitUntil:'domcontentloaded',timeout:15000}
      const res=localFile?await openFile(page,url.href,nav):await page.goto(address,nav)
      if(res&&!res.ok())throw Error('Local route returned HTTP '+res.status()+'.')
    }
    if(steps[0].action!=='route')await load(url.href)
    const frames=[]
    const viewport=camera(page)
    let frozen,tapUntil=0
    const read=panel||quick?null:`(${readFrame})(${extract},${inspect},${checkLabels?labels:null},${joins},${localEdges})`
    for(const [i,{action,arg,show,value,expect,label}] of steps.entries()) {
      let stop
      try {
        if(live&&show&&['click','hover','select'].includes(action)){
          // A skipped route can still be a blank canvas or fallback type.
          if(!steps[i-1]?.show)await observeStep(page,()=>page.evaluate(`(${pageReady})(innerHeight,true)`))
          stop=await (await import('./gesture.js')).watch(page,Number(live)).catch(()=>{})
        }
        let delivery
        if(action==='route')await load(new URL(arg,url).href)
        else if(action==='reload')await page.reload({waitUntil:'domcontentloaded',timeout:15000})
        else {
          const item=page.locator(arg)
          if(action==='click'||action==='download'){
            const click=()=>phone?item.tap():item.click()
            if(action==='download')delivery=await handoff.receive(page,click,origin)
            else await click()
            if(phone&&!live)tapUntil=performance.now()+210
          }
          if(action==='scroll')await item.scrollIntoViewIfNeeded()
          if(action==='hover')await item.hover()
          if(action==='fill')await item.fill(value)
          if(action==='select')await item.selectOption(value)
        }
        if(expect){
          const dest=new URL(expect,url)
          await page.waitForURL(u=>u.origin===dest.origin&&u.pathname===dest.pathname&&
            (!dest.search||u.search===dest.search)&&(!dest.hash||u.hash===dest.hash),
            {waitUntil:'domcontentloaded',timeout:7000})
        }
        const captured=await observeStep(page,async()=>{
          await page.waitForLoadState('domcontentloaded')
          if(waitMs)await page.waitForTimeout(waitMs)
          if(failure)throw Error('Navigation returned HTTP '+failure+'.')
          if(new URL(page.url()).origin!==origin)throw Error('Page left the local app.')
          // Chromium can deliver a tap before its default navigation has
          // committed. A skipped stop still has to let the handler run.
          if(!show) {
            if(action==='click'&&!expect&&!waitMs)await page.evaluate(()=>new Promise(done=>setTimeout(done,135)))
            return
          }
          const [ready,motion]=await Promise.all([page.evaluate(`(${pageReady})(${full?limit:'innerHeight'},true)`),
            live?page.evaluate(observeMotion,Number(live)):undefined])
          // The compositor can tint the tapped control well after the DOM
          // settles. Count the navigation and media wait toward that window.
          const tint=tapUntil-performance.now()
          if(tint>0)await page.waitForTimeout(tint)
          if(quick)return {image:await viewport(null,true)}
          // Blind packets only need the requested pixels. Keep the same
          // navigation checks and readiness, but skip unused measurements,
          // duplicate screenshots, per-site reports and contact sheets.
          if(panel){
            if(delivery)return {image:await handoff.fit(delivery.png,width,height),issues:[],ready}
            if(editPlan){
              const {startProof}=await import('./proof.js')
              frozen={probe:await startProof(page,editPlan,true)}
            }
            const shot=await panelImage(page,viewport,{full,phone,width,height})
            return {...shot,ready}
          }
          // Freeze before the final capture. A timed confirmation can expire
          // while computing paint or saving a full-page image.
          if(editPlan&&i===steps.length-1){
            const {startProof}=await import('./proof.js')
            frozen={probe:await startProof(page,editPlan,true)}
          }
          // Hover and click may have scrolled. Keep the interaction intact.
          const {sample,findings,copy,extra}=await page.evaluate(read)
          let tracks,coverage
          if(bindings) {
            const {track,describeTracks}=await import('./track.js')
            tracks=await track(page,bindings)
            coverage=describeTracks(tracks)
          }
          let scan
          if(crops){
            const {cropScript}=await import('./crops.js')
            const {subjects}=await import('./art.js')
            scan=(draw=false)=>`(async()=>{const result=${cropScript(draw)}
              result.art=await (${subjects})(${draw},result.crops,${full?Math.min(limit,sample.pageHeight):0})
              return result})()`
          }
          const before=scan?await page.evaluate(scan()):null
          const image=await viewport(!live&&action==='route'?sample:null)
          // Full-page screenshots can briefly resize Chromium's compositor.
          const shots=await stop?.()
          stop=undefined
          // Do not rewind, navigate or repeat any input to see below the fold.
          // Keep the true viewport even when sticky elements move in a full shot.
          let documentImage
          if(full){
            const h=Math.min(limit,sample.pageHeight)
            documentImage=h<=height&&!sample.offset?image:await page.screenshot({type:'png',
              fullPage:true,clip:{x:0,y:0,width,height:h},timeout:10000})
          }
          const framing=scan?await page.evaluate(scan(true)):null
          if(framing)framing.changed=JSON.stringify(before.crops)!==
            JSON.stringify(framing.crops.map(({preview,...geometry})=>geometry))||
            JSON.stringify(before.art)!==JSON.stringify(framing.art.map(({preview,...geometry})=>geometry))
          return {ready,motion,sample,findings,tracks,coverage,extra,image,copy,framing,documentImage,shots}
        })
        if(!show)continue
        const {ready,motion,sample,findings,tracks,coverage,extra,image,copy,shots}=captured
        const tile={width,height,image,label:(i+1)+' / '+width}
        if(quick){frames.push({tile});continue}
        const file=join(dir,width+'-'+(i+1)+'.png')
        if(panel&&editPlan)frozen.image=image
        else await save(file,image)
        if(panel){
          for(const issue of captured.issues)problems.add(issue)
          if(!ready)problems.add('Page or media still changing.')
          for(const issue of problems)frames.push(width+'px, step '+(i+1)+' · '+issue)
          problems.clear()
          continue
        }
        if(delivery){
          const {png,...info}=delivery
          const image=join(dir,width+'-'+(i+1)+'-export.png')
          await save(image,png)
          extra.download={...info,image,step:i+1}
        }
        if(frozen)Object.assign(frozen,{image,path:file})
        if(captured.framing) {
          const {crops,diagram,changed}=captured.framing
          extra.crops=crops
          if(changed)problems.add('Image framing changed during capture. Crops may differ from the screenshot.')
          if(diagram) {
            extra.cropSheet=join(dir,width+'-'+(i+1)+'-crops.webp')
            await save(extra.cropSheet,Buffer.from(diagram,'base64'))
          }else if(crops.length)problems.add('Could not draw the crop sheet. See the image measurements instead.')
        }
        const warnings=[...problems,...sample.warnings.filter(s=>!s.startsWith('Background images, gradients'))]
        if(full){
          const png=captured.documentImage
          extra.full=join(dir,'full',width+'-'+(i+1)+'.png')
          extra.fullHeight=png.readUInt32BE(20)
          if(png.readUInt32BE(16)!==width)throw Error('Unexpected full page width. Check the viewport meta tag.')
          if(extra.fullHeight<sample.pageHeight)
            warnings.push('Full-page capture stopped at '+extra.fullHeight+'px of '+sample.pageHeight+'px.')
          // One immutable capture, indexed both by tour and by full page.
          // Never link a reviewed input or share files between reviewers.
          if(png===image) {
            try {await link(file,extra.full)}
            catch(e) {
              if(!['EPERM','EXDEV','EMLINK','ENOTSUP','EOPNOTSUPP','ENOSYS','EINVAL','EACCES'].includes(e.code))throw e
              await save(extra.full,png)
            }
          } else await save(extra.full,png)
        }
        problems.clear()
        if(!ready)warnings.push('Page or media still changing. Check this frame.')
        if(motion?.peak)warnings.push(motion.peak+'px peak overflow at '+motion.at+'ms ('+motion.overflowFrames+'/'+motion.frames+' samples).')
        if(extra.overflow>0)warnings.push(extra.overflow+'px of horizontal document overflow.')
        if(sample.width!==width||sample.height!==height){
          warnings.push('Layout viewport '+sample.width+'×'+sample.height+' differs from device. Check the viewport meta tag. Element attribution skipped.')
          if(bindings)extra.mismatched=true
          Object.assign(sample,{width,height,boxes:[]})
        }
        if(extra.broken)warnings.push(extra.broken+' image(s) failed to load.')
        const view={...await structure(sample,image),...extra,phone,motion,tracks,coverage,pageHeight:sample.pageHeight,offset:sample.offset,image:file,warnings,findings}
        const art=captured.framing&&!captured.framing.changed&&sample.boxes.length?captured.framing.art:undefined
        const gesture=shots&&await (await import('./gesture.js')).choose(shots,image)
        frames.push({view,label,copy,art,gesture,tile:trace?{...tile,boxes:sample.boxes}:tile})
      } catch(e) {throw Error(width+'px, step '+(i+1)+' ('+action+') · '+e.message.split('\n')[0])}
      finally{await stop?.()}
    }
    // Only change the page after its final action and all baseline images.
    // A cut never changes which element a later step would click.
    let alternatives
    if(panel&&editPlan){
      // Only this moment is under review. Start each treatment from
      // the same original DOM and camera position. No new actions.
      const {waitForProof}=await import('./proof.js')
      alternatives=[frozen.image]
      for(const variant of editPlan.variants){
        await frozen.probe.evaluate((p,v)=>p.prepare(v),variant)
        if(!await waitForProof(page))problems.add('Media or fonts still loading.')
        if(new URL(page.url()).origin!==origin)throw Error('Page left the local app.')
        const shot=await panelImage(page,viewport,{full,phone,width,height})
        for(const issue of [...shot.issues,...problems])frames.push(width+'px · '+variant.label+' · '+issue)
        alternatives.push(shot.image)
        problems.clear()
      }
    }else if(editPlan){
      const {captureProof}=await import('./proof.js')
      alternatives=await captureProof(page,width,editPlan,{},editPlan.drafts[0],problems,frozen)
    }
    return {frames,alternatives}
  }finally{await page.close().catch(()=>{})}
}

// Chromium can shrink a wide phone layout to fit the device. Its ordinary
// screenshot uses device pixels, while fullPage clips use CSS pixels.
async function panelImage(page,viewport,{full,phone,width,height}){
  const {w,h,windowHeight,scrolled,overflow}=await page.evaluate(phone=>({
    w:phone?Math.round(visualViewport.width):innerWidth,
    windowHeight:phone?Math.ceil(visualViewport.height):innerHeight,
    h:document.scrollingElement.scrollHeight,scrolled:scrollY!==0,
    overflow:document.scrollingElement.scrollWidth-document.documentElement.clientWidth
  }),phone)
  const issues=[]
  if(overflow>0)issues.push(overflow+'px of horizontal document overflow.')
  const whole=full&&(h>windowHeight||scrolled)
  if(w!==width)issues.push(w+'px visible on a '+width+'px device. Check scaling and viewport metadata.'+
    (whole?' Full page resampled to device width.':''))
  if(!whole)return {image:await viewport(null,true),issues}
  if(w<1||h>12000||h*w>12000000||Math.ceil(h*width/w)>Math.min(12000,Math.floor(12000000/width)))
    throw Error('Full page exceeds the capture limit. Use viewport panels or shorten this state.')
  let image=await page.screenshot({type:'png',fullPage:true,clip:{x:0,y:0,width:w,height:h},timeout:10000})
  if(image.readUInt32BE(16)!==w||image.readUInt32BE(20)!==h)
    throw Error('Unexpected image dimensions. Check the viewport and page height.')
  if(w!==width){
    const {default:sharp}=await import('sharp')
    image=await sharp(image).resize({width}).png({compressionLevel:1}).toBuffer()
  }
  return {image,issues}
}

async function itinerary({route,flow}) {
  if(route&&flow!==undefined)throw Error('Choose either --route or --flow.')
  if(typeof flow==='string'&&flow.trimStart().startsWith('[')&&!existsSync(flow)){
    if(Buffer.byteLength(flow)>100000)throw Error('Use a flow of at most 100000 bytes.')
    try{return JSON.parse(flow)}catch{throw Error('Malformed --flow array. Use JSON or provide a local file.')}
  }
  return flow!==undefined?readRecord(flow,100000):route?.map(route=>({route}))
}

// Prepare all builds from one read of the steps before the first action.
// Staging images are private, short lived and never part of the reveal.
export async function reviewPanel(inputs,options,connect,assemble,before) {
  const {wait='0',theme='light',mobile,full}=options
  if(!/^\d{1,5}$/.test(wait)||Number(wait)>10000)throw Error('Use --wait with 0–10000 milliseconds.')
  if(!['light','dark'].includes(theme))throw Error('Use a light or dark theme.')
  const widths=parseWidths(options.widths)
  const actions=await itinerary(options)
  const plans=inputs.map(input=>{
    const url=localURL(input)
    if(url.protocol==='file:'&&(actions!==undefined||!/\.html?$/i.test(url.pathname)))
      throw Error('Use running local builds for steps, or HTML files without --flow or --route.')
    const steps=plan(url,actions===undefined?[{route:url.href}]:actions)
    if(widths.length*steps.filter(s=>s.show).length>24)throw Error('Use at most 24 frames per build.')
    return {url,steps}
  })
  for(const {url} of plans)if(url.protocol==='file:'&&!(await stat(url)).isFile())
    throw Error('Choose a local HTML file.')
  if(before)before(plans[0].steps)
  if(options.cut?.length||options.styles?.length){
    const {planProof}=await import('./proof.js')
    const editPlan=planProof(inputs,{...options,ref:[],waitMs:Number(wait)},widths)
    if(inputs.length!==1||editPlan.variants.length>2)throw Error('Use one local build and up to two edits with --panel.')
    const [{url,steps}]=plans
    if(!steps.at(-1).show||steps.some(s=>s.action==='download'))
      throw Error('Capture the final step and leave downloads out of a panel of edits.')
    const last=steps.map((s,i)=>({...s,show:i===steps.length-1}))
    const {browser}=await connect()
    const opts={panel:true,theme,waitMs:Number(wait),mobile,full,editPlan}
    const runs=await across(widths,w=>run(browser,url,last,w,opts,''),2)
    const names=['original',...editPlan.variants.map(v=>v.label)]
    const dirs=names.map((_,i)=>new Map(runs.map((run,j)=>[widths[j]+'-1.png',run.alternatives[i]])))
    const result=await assemble(dirs,names)
    const warnings=[...new Set(runs.flatMap(r=>r.frames))]
    return {...result,visits:widths.length,...(warnings.length&&{warnings})}
  }
  const {browser}=await connect()
  const dir=await mkdtemp(join(tmpdir(),'magpie-panel-'))
  const opts={panel:true,theme,waitMs:Number(wait),mobile,full}
  try {
    const dirs=[],warnings=new Set()
    for(const [i,{url,steps}] of plans.entries()){
      const dest=await folder(dir,String(i))
      dirs.push(dest)
      const runs=await across(widths,w=>run(browser,url,steps,w,opts,dest),2)
      for(const r of runs)for(const issue of r.frames)warnings.add(issue)
    }
    const result=await assemble(dirs)
    if(warnings.size)result.warnings=[...warnings]
    return result
  } finally {await rm(dir,{recursive:true,force:true})}
}

export async function journey(lib,options,{browser}) {
  const {goal}=options
  const url=localURL(options.url)
  if(url.protocol==='file:')throw Error('Use a running local app for a tour.')
  if(options.css!==undefined&&(!options.css.trim()||options.css.length>100000||/@import\b/i.test(options.css)))
    throw Error('Choose self-contained CSS up to 100000 characters without @import.')
  if(options.live!==undefined&&(!/^\d+$/.test(options.live)||+options.live<100||+options.live>5000))
    throw Error('Use --live with 100–5000 milliseconds.')
  const actions=await itinerary(options)
  const steps=plan(url,actions===undefined?[{route:url.href}]:actions)
  const widths=await commonWidths(lib,options,{preferDefaults:true})
  if(options.edit||options.cut||options.styles){
    if(!steps.at(-1).show)throw Error('Capture the last step to test edits on its result.')
    const {planProof}=await import('./proof.js')
    options.editPlan=planProof([url.href],{...options,ref:[]},widths)
  }
  options.checkLabels=widths.length>1||steps.filter(s=>s.show).length>1
  if(options.track)options.bindings=targets(options.track)
  const refs=options.ref||[], count=widths.length*(steps.filter(s=>s.show).length+refs.length)
  if(count>24)throw Error('Use at most 24 frames per tour.')
  if(options.trace&&count>16)throw Error('Use at most 16 frames with --trace.')
  const studies=[]
  if(refs.length){
    const {reference}=await import('./proof.js')
    for(const id of refs)studies.push(await across(widths,w=>reference(lib,id,w)))
  }
  // A board-only pass is for looking, before deciding what to inspect.
  // Keep all the usual actions, waits, width isolation and validation.
  const quick=options.fields==='board'&&!options.editPlan&&!options.live&&!options.trace&&!options.crops&&
    !options.full&&!options.track&&!steps.some(s=>s.action==='download')
  const {dir,id}=await newRun(lib,quick?'b':'t')
  const fullDir=options.full?await folder(dir,'full'):undefined
  const runs=await across(widths,w=>run(browser,url,steps,w,{...options,quick},dir),2)
  const rows=runs.map(r=>r.frames)
  const tiles=[...studies,...rows[0].map((_,i)=>rows.map(row=>row[i].tile))]
  const pictures=await board(browser,tiles,dir,quick)
  if(quick)return pictures
  const sources=rows[0].map(({label},i)=>({id:label,views:rows.map(row=>row[i].view)}))
  if(steps.some(s=>s.action==='download'))
    Object.assign(pictures,await (await import('./handoff.js')).outputs(rows,dir))
  if(options.live)pictures.film=await (await import('./gesture.js')).film(rows,dir)
  if(options.editPlan){
    const {finishProof}=await import('./proof.js')
    const edits=runs[0].alternatives.map((_,i)=>runs.map(r=>r.alternatives[i]))
    pictures.edits=await finishProof(lib,edits,options,0)
  }
  if(fullDir){
    pictures.fullDir=fullDir
    if(!refs.length&&sources.every(s=>s.views.every(v=>v.fullHeight===v.height&&!v.offset)))pictures.pages=pictures.board
    else {
      const {contact}=await import('./board.js')
      const pages=sources.map(({id,views})=>({id,take:[],
        views:views.map(v=>({image:v.full,width:v.width,height:v.fullHeight}))}))
      await save(pictures.pages=join(dir,'pages.png'),await contact(pages,false,true))
    }
  }
  const observations=[]
  if(options.bindings){
    const {details}=await import('./details.js')
    const {file,skipped}=await details(rows,dir)
    if(file)pictures.details=file
    if(skipped)observations.push('Tracked detail sheet skipped '+skipped+' scaled, mismatched or extra examples.')
  }
  if(options.crops) {
    const {artwork}=await import('./art.js')
    const {file,skipped}=await artwork(rows,dir)
    if(file)pictures.art=file
    if(skipped)observations.push('Artwork sheet skipped '+skipped+' previews that were unavailable or over the limit.')
  }
  if(refs.length){
    pictures.references=refs
    for(const row of studies)for(const v of row)for(const s of v.warnings)
      observations.push(v.label+' '+v.width+'px · '+s)
  }
  if(options.trace){
    const {traceSheet}=await import('./proof.js')
    Object.assign(pictures,await traceSheet(tiles,dir))
  }
  const widest=rows[widths.indexOf(Math.max(...widths))]
  for(const row of rows) for(const [i,entry] of row.entries()){
    const base=widest[i],v=entry.view
    if(entry===base||v.route!==base.view.route)continue
    if(entry.copy.incomplete||base.copy.incomplete){
      v.warnings.push('Label comparison skipped. A document exceeded the text node limit.')
      continue
    }
    v.omissions=omissions(base.copy,entry.copy).map(o=>({...o,fromWidth:base.view.width}))
    for(const o of v.omissions.slice(0,5))
      observations.push(v.width+'px · '+v.route+' · '+o.count+'/'+o.total+' labels at '+o.selector+' visible at '+o.fromWidth+'px are missing here. Check what visitors need to decide.')
  }
  for(const row of rows) {
    if(row.length<2)continue
    const links=unnamedLinks(row)
    for(const [i,{view}] of row.entries()){
      view.unnamedLinks=links[i]
      for(const {selector,sourceStep} of links[i].slice(0,3))
        observations.push(view.width+'px · '+view.route+' · '+selector+' goes to an item named by a heading at stop '+sourceStep+'. Its title is absent here. Can visitors tell which item they will open?')
    }
    const views=row.map(s=>s.view), w=views[0].width
    const sizes=views.map(v=>v.type?.px??'–')
    const air=views.map(v=>v.layout.quiet)
    observations.push(w+'px · largest measured DOM text (px) '+sizes.join(' → ')+' · low-detail area (%) '+air.join(' → '))
    if(new Set(views.map(v=>v.route)).size>1 && new Set(views.map(v=>v.title)).size===1)
      observations.push(w+'px · different routes share one document title. Check how a visitor tells them apart.')
  }
  if(sources.some(s=>s.views.some(v=>v.spacing)))
    pictures.spacing=await (await import('./spacing.js')).proofSpacing(sources,dir)
  const result={format:'magpie/tour@1',id,goal,sources,observations,...pictures,path:join(dir,'tour.json'),
    limit:'One fresh tab per width with '+(options.live?'live':'reduced')+' motion. Each frame keeps the scroll position after its action.'}
  await persist(result.path,result)
  return result
}
