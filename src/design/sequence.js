// One signed-out visit. DOM observations use an isolated world and a stable
// node reference. The compositor sees only generated labels and raster frames.
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {launchBrowser,observePage} from './capture.js'
import {newRun,persist,save} from './frames.js'
import {film,measureMotion,describe} from './model/sequence.js'

function install({mode,at,selector,scroll,forceWheel}) {
  const clock=()=>performance.timeOrigin+performance.now()
  const round=n=>Math.round(n*10)/10
  function rect(node) {
    const {x,y,width,height}=node.getBoundingClientRect()
    return {x:round(x),y:round(y),w:round(width),h:round(height)}
  }
  const area=({x,y,w,h})=>Math.max(0,Math.min(x+w,innerWidth)-Math.max(x,0))*
    Math.max(0,Math.min(y+h,innerHeight)-Math.max(y,0))
  const visible=n=>n.checkVisibility({opacityProperty:true,visibilityProperty:true})
  const largest=nodes=>Array.from(nodes,n=>({n,area:area(rect(n))})).filter(t=>t.area&&visible(t.n))
    .sort((a,b)=>b.area-a.area)[0]?.n
  const canvas=()=>largest(document.querySelectorAll('canvas'))
  const kind=n=>/^h[1-6]$/.test(n.localName)?'heading':
    ['a','button','canvas','video','img','svg','nav','header','iframe'].includes(n.localName)?n.localName:'box'
  let target,matches
  if(selector) {
    let nodes
    try {nodes=document.querySelectorAll(selector)} catch {return {error:'Invalid CSS selector.'}}
    matches=nodes.length
    if(!matches) return {error:'No element matches that selector.'}
    target=nodes[0]
  } else if(at) {
    target=document.elementFromPoint(...at)
    if(!target) return {error:'No element at that point.'}
  } else {
    target=canvas()||largest(document.querySelectorAll('h1,video,h2'))||
      document.elementFromPoint(innerWidth/2,innerHeight/2)||document.documentElement
  }
  const anchor={source:at?'point':selector?'selector':'auto',kind:kind(target),position:getComputedStyle(target).position}
  if(at) anchor.at=at
  if(matches>1) anchor.matches=matches
  for(let n=target;n;n=n.parentElement) {
    const position=getComputedStyle(n).position
    if(['fixed','sticky'].includes(position)) {anchor.pin=position; break}
  }
  function targetPoint() {
    // A long section can fill the screen while its centre lies thousands
    // of pixels below it. Keep the full box for tracking, clip only the hit test.
    const r=target.getBoundingClientRect()
    const x=Math.max(0,r.left),y=Math.max(0,r.top)
    const w=Math.min(innerWidth,r.right)-x,h=Math.min(innerHeight,r.bottom)-y
    if(w<=0||h<=0) return
    for(const [u,v] of [[.5,.5],[.2,.5],[.8,.5],[.5,.2],[.5,.8]]) {
      const p=[x+w*u,y+h*v]
      if(target.contains(document.elementFromPoint(...p))) return p
    }
  }
  // A docs site may give its middle column the entire scroll range. Track
  // the native wheel recipient separately from a script-driven virtual scene.
  const extent=(document.scrollingElement?.scrollHeight||innerHeight)-innerHeight
  // Inline canvases can create a few pixels of baseline overflow. A tiny
  // native range should not consume a long gesture meant for the scene.
  const remaining=extent-scrollY
  const wheel=mode==='scroll'&&(forceWheel||remaining<=0||(remaining<=8&&scroll>remaining+8))
  let point=at,entered=null,panel
  if(mode==='hover'||(wheel&&selector)) {
    point??=targetPoint()
    if(!point||!visible(target)) return {error:'Choose an uncovered '+(wheel?'wheel':'hover')+' target in the first viewport.'}
  }
  if(mode==='hover') {
    target.addEventListener('pointerenter',e=>{entered=performance.timeOrigin+e.timeStamp},{once:true})
  }
  if(wheel) {
    point??=[innerWidth/2,innerHeight/2]
    for(let n=document.elementFromPoint(...point);n&&n!==document.scrollingElement;n=n.parentElement) {
      if(n.scrollHeight>n.clientHeight&&['auto','scroll'].includes(getComputedStyle(n).overflowY)) {panel=n; break}
    }
  }
  const samples=[]
  function sample() {
    let box=null
    if(target.isConnected) {
      box=rect(target)
      box.visible=!!area(box)&&visible(target)
      box.opacity=Number(getComputedStyle(target).opacity)
      if(mode==='hover') box.hover=target.matches(':hover')
    }
    samples.push({stamp:clock(),x:scrollX,y:scrollY,box})
  }
  let raf
  function tick() {
    sample()
    if(samples.length<2400) raf=requestAnimationFrame(tick)
  }
  tick()
  globalThis.probe={
    stamp:clock,
    move(y) {
      const time=clock()
      scrollTo({left:scrollX,top:y,behavior:'instant'})
      return time
    },
    read() {
      const masks=Array.from(document.querySelectorAll('input,textarea,select,[contenteditable],iframe'),rect).filter(area)
      const surface=canvas()
      sample()
      const inset=panel?.isConnected?{...rect(panel),scrollY:panel.scrollTop}:null
      return {masks,canvas:surface?rect(surface):null,stamp:clock(),scrollY,panel:inset}
    },
    end() { cancelAnimationFrame(raf); sample(); return {samples,entered} }
  }
  return {anchor,point,initialY:scrollY,wheel}
}

// A one-frame screencast reads the last composited image without forcing an
// expensive extra WebGL redraw. Its metadata includes the compositor's actual
// wall-clock time and scroll position. Static pages also emit an initial frame.
async function still(cdp,before,previous) {
  let receive,timer,latest
  const next=new Promise(resolve=>{receive=resolve})
  function frame(shot) {
    cdp.send('Page.screencastFrameAck',{sessionId:shot.sessionId}).catch(()=>{})
    const m=shot.metadata
    if(shot.sessionId===previous||m.timestamp*1000<before.stamp-2) return
    // Compositing can trail the document scroll by a frame or more.
    latest=shot
    if(Math.abs(m.scrollOffsetY-before.scrollY)<1) receive(shot)
  }
  cdp.on('Page.screencastFrame',frame)
  try {
    await cdp.send('Page.startScreencast',{format:'png'})
    const shot=await Promise.race([next,new Promise(resolve=>{timer=setTimeout(()=>resolve(latest),1200)})])
    if(shot) return shot
  } finally {
    clearTimeout(timer)
    cdp.off('Page.screencastFrame',frame)
    await cdp.send('Page.stopScreencast')
  }
  return cdp.send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true})
}

async function record({page,cdp,viewport,sample},options,deadline) {
  const {steps,interval,mode,scroll}=options
  const {frameTree}=await cdp.send('Page.getFrameTree')
  const {executionContextId:contextId}=await cdp.send('Page.createIsolatedWorld',{frameId:frameTree.frame.id})
  async function evaluate(expression) {
    const {result,exceptionDetails}=await cdp.send('Runtime.evaluate',{contextId,expression,returnByValue:true})
    if(exceptionDetails) throw Error('The page changed while recording the sequence.')
    return result.value
  }
  const {anchor,point,initialY,wheel,error}=await evaluate('('+install+')('+JSON.stringify(options)+')')
  if(error) throw Error(error)
  const warnings=sample.warnings.filter(w=>/loading|blank/i.test(w))
  if(anchor.matches) warnings.push('Tracking the first of '+anchor.matches+' matching elements.')
  const shots=[]
  let last=0,input,priorSession
  async function take(phase,extra={},firstHover=false) {
    const wait=!shots.length?0:firstHover?32:Math.max(phase==='scroll'?34:0,last+interval-performance.now())
    if(wait>0) await sleep(wait)
    const before=await evaluate('probe.read()')
    last=performance.now()
    const {data,metadata,sessionId}=await still(cdp,before,priorSession)
    const stamp=metadata?.timestamp*1000||before.stamp
    priorSession=sessionId
    shots.push({...before,...extra,data,stamp,phase,metadata})
  }
  if(mode!=='idle') {
    await take('rest')
    await take('rest')
    if(mode==='hover') {
      input=await evaluate('probe.stamp()')
      await page.mouse.move(...point)
    }
  }
  let sent=0
  for(let i=1;i<=steps;i++) {
    if(shots.length>=2&&performance.now()+interval>deadline) break
    if(mode==='scroll') {
      const distance=Math.round(scroll*i/steps),requestedY=(shots[1].panel?.scrollY??initialY)+distance
      let event
      if(wheel) {
        event=await evaluate('probe.stamp()')
        await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:point[0],y:point[1],deltaX:0,deltaY:distance-sent})
      } else event=await evaluate('probe.move('+requestedY+')')
      sent=distance
      input??=event
      await take(mode,{requestedY,event})
    } else await take(mode,{},i===1&&mode==='hover')
  }
  if(mode==='scroll'&&performance.now()+interval<=deadline) await take('hold')
  if(shots.filter(s=>s.phase===mode).length<steps||mode==='scroll'&&shots.at(-1).phase!=='hold')
    warnings.push('Time budget reached. Only a partial sequence was captured.')
  const {samples,entered}=await evaluate('probe.end()')
  const origin=shots[0].stamp
  const ms=t=>Math.round((t-origin)*10)/10
  const frames=shots.map(({stamp,phase,metadata,canvas,panel,event,requestedY},i)=>{
    const aligned=metadata?samples.filter(s=>Math.abs(s.y-metadata.scrollOffsetY)<1):[]
    const s=(aligned.length?aligned:samples).reduce((best,r)=>Math.abs(r.stamp-stamp)<Math.abs(best.stamp-stamp)?r:best)
    return {n:i+1,phase,ms:ms(stamp),anchor:s.box,anchorMs:ms(s.stamp),
      scrollY:metadata?.scrollOffsetY??s.y,scrollX:metadata?.scrollOffsetX??s.x,
      ...(canvas&&{canvas}),...(panel&&{panel}),...(event&&{requestedY,eventMs:ms(event)})}
  })
  if(shots.some(s=>!s.metadata)) warnings.push('A fallback screenshot uses its request time and document offsets.')
  if(shots.some(s=>s.metadata&&Math.abs(s.metadata.scrollOffsetY-s.scrollY)>=1)) warnings.push('The rendered scroll position differed from the document when sampled. Check the strip for lag.')
  if(shots.some(s=>s.masks.length)) warnings.push('Visible form controls and embedded frames were masked.')
  if(frames.some(f=>Math.abs(f.ms-f.anchorMs)>40)) warnings.push('Geometry and composited pixels were sampled more than 40 ms apart.')
  if(frames.some((f,i)=>i&&f.ms-frames[i-1].ms>interval*1.5)) warnings.push('Some frame intervals ran long. Use actual timestamps.')
  if(samples.some(s=>!s.box)) warnings.push('The anchor detached. No replacement was tracked.')
  else if(!frames.some(f=>f.anchor?.visible)) warnings.push('The anchor had no visible box in the sampled viewports.')
  if(mode==='hover'&&!entered) warnings.push('No pointer entry was observed on the anchor.')
  const nested=frames.every(f=>f.panel)
  if(wheel) warnings.push(nested?'Sent wheel deltas over a nested scroller.':
    'Sent wheel deltas. A virtual scroller may move without changing scrollY.')
  const travel=nested?frames.at(-1).panel.scrollY-frames[0].panel.scrollY:frames.at(-1).scrollY-initialY
  if(mode==='scroll'&&Math.abs(travel-scroll)>1) warnings.push('Measured travel differs from the requested scroll distance.')
  const action=mode==='idle'?null:mode==='hover'?{kind:'hover',point,received:!!entered,ms:ms(entered??input)}:
    {kind:wheel?'wheel':'scroll',...(wheel&&{point}),distance:scroll,ms:input?ms(input):null}
  // Keep the sample before each change as well as the first changed sample.
  // Otherwise a long stationary span would look like a slow interpolation.
  const track=samples.map(({stamp,x,y,box:b})=>[ms(stamp),x,y,...(b?[b.x,b.y,b.w,b.h,b.opacity,+b.visible]:[])])
  const trackColumns=['ms','scrollX','scrollY','x','y','w','h','opacity','visible']
  const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>i===0||v===b[i])
  const sparse=track.filter((r,i)=>!i||i===track.length-1||!equal(r,track[i-1])||!equal(r,track[i+1]))
  return {shots,report:{viewport,mode,steps,interval,action,anchor,frames,trackColumns,track:sparse,warnings}}
}

export async function sequence(lib,{url,width=1440,theme='light',waitMs=0,steps=6,interval=200,scroll,at,selector,wheel}={},{browser:shared}={}) {
  const start=performance.now(),height=width<=500?844:900
  if(!Number.isInteger(steps)||steps<3||steps>12) throw Error('Choose 3–12 steps.')
  if(!Number.isInteger(interval)||interval<50||interval>1000) throw Error('Choose a 50–1000 ms interval.')
  if(scroll!=null&&(!Number.isInteger(scroll)||scroll<1||scroll>50000)) throw Error('Use a scroll distance of 1–50000 px.')
  if(selector!=null&&(at!=null||typeof selector!=='string'||!selector.trim()||selector.length>512))
    throw Error('Use either --at X,Y or one CSS selector up to 512 characters.')
  if(typeof at==='string') at=at.split(',').map(v=>v.trim()?Number(v):NaN)
  if(at!=null&&(!Array.isArray(at)||at.length!==2||at.some(n=>!Number.isFinite(n)||n<0)||at[0]>=width||at[1]>=height))
    throw Error('Choose a point X,Y in the first viewport.')
  const mode=scroll!=null?'scroll':at||selector?'hover':'idle'
  if(wheel&&mode!=='scroll')throw Error('Use --wheel with --scroll PIXELS.')
  const browser=shared||await launchBrowser()
  try {
    const deadline=performance.now()+waitMs+33000
    const {report,shots}=await observePage({url,width,height,theme,waitMs},
      page=>record(page,{mode,steps,interval,at,selector,scroll,forceWheel:wheel},deadline),{browser,focused:true})
    const page=await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
    let bytes
    try {
      await page.evaluate(film,{...report.viewport,mode,frames:report.frames})
      for(const [i,{masks,data}] of shots.entries()) {
        report.frames[i].pixels=await page.evaluate(args=>globalThis.draw(args),{masks,data,i})
      }
      bytes=Buffer.from(await page.evaluate(()=>globalThis.encode()),'base64')
      if(bytes.toString('ascii',8,12)!=='WEBP') throw Error('Could not encode the filmstrip.')
    } finally {await page.close()}
    const {dir}=await newRun(lib,'sequence')
    const path=join(dir,'report.json'),board=join(dir,'board.webp')
    await save(board,bytes)
    const motion=measureMotion(report)
    const result={format:'magpie/sequence@1',path,board,visits:1,theme,waitMs,...report,motion,elapsedMs:Math.round(performance.now()-start)}
    result.summary=describe(result)
    await persist(path,result)
    return result
  } catch(error) {
    if(/Inspected target navigated|Cannot find context|Execution context was destroyed/.test(error.message))
      throw Error('The page navigated during measurement. Try a stable destination.')
    throw error
  } finally {if(!shared) await browser.close()}
}
