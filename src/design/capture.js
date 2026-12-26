import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { extract } from './model/extract.js'
import { inspect } from './fastshot.js'
import { guardedContext, publicWeb, webHost } from './public-web.js'
import { openFile, fixtureOrigin } from './local-file.js'
import { privateBrowser as launch } from '../core/browser.js'
import { expandPort } from '../core/util.js'

function normalize({ url, width = 1440, height = 900, theme = 'light', css, waitMs = 0, stops = [], early = false, crops, wheel }) {
  if (typeof url !== 'string' || !url.trim() || url.length > 2048) throw Error('Enter a web address.')
  if (!Number.isInteger(width) || width < 320 || width > 2560 ||
      !Number.isInteger(height) || height < 300 || height > 1800) throw Error('Use a viewport 320–2560 px wide and 300–1800 px high.')
  if (!['light', 'dark'].includes(theme)) throw Error('Invalid theme.')
  if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 10000) throw Error('Wait must be an integer from 0 to 10000 ms.')
  if (css != null && (typeof css !== 'string' || css.length > 100000)) throw Error('Custom CSS requires trusted local mode.')
  let raw = url.trim()
  if (existsSync(raw)) raw = pathToFileURL(raw).href
  raw = expandPort(raw)
  if (/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])([:/]|$)/i.test(raw)) raw = 'http://' + raw
  if (!/^[a-z][a-z\d+.-]*:/i.test(raw)) raw = 'https://' + raw
  let target
  try { target = new URL(raw) } catch { throw Error('Enter a valid web address.') }
  if (target.username || target.password) throw Error('Remove credentials from the address.')
  if (!['https:', 'http:', 'file:'].includes(target.protocol)) throw Error('Use an HTTP, HTTPS or file address.')
  const guarded = target.protocol !== 'file:' && !/^(?:localhost|127(?:\.\d+){3}|\[::1\])$/i.test(target.hostname)
  if (guarded) webHost(target)
  if (guarded && css) throw Error('Custom CSS requires a local page.')
  if(wheel!==undefined && (!Number.isInteger(wheel)||wheel<100||wheel>16000||!stops.length||early))
    throw Error('Choose 100–16000 CSS px of wheel input with --stops.')
  return { url: target.href, guarded, width, height, theme, waitMs, stops, css, early, crops, wheel }
}

// Run in the page. Give short transitions a chance to finish. A live ticker
// or an endlessly animated canvas must never monopolize a capture slot.
async function ready(maxHeight,keepPosition=false) {
  if (!keepPosition) scrollTo({ top: 0, left: 0, behavior: 'instant' })
  const inView = img => {
    const r = img.getBoundingClientRect()
    const visible = r.bottom > 0 && r.top < maxHeight && r.right > 0 && r.left < innerWidth
    if (visible && maxHeight > innerHeight && img.loading === 'lazy') img.loading = 'eager'
    return visible
  }
  let images = [], seen = -1
  const start = performance.now()
  let since = start
  const observer = new MutationObserver(() => { since = performance.now() })
  observer.observe(document, { childList: true, subtree: true, characterData: true })
  try {
    for (;;) {
      const now = performance.now()
      if (document.images.length !== seen) {
        seen = document.images.length
        images = [...document.images].filter(inView)
      }
      let pending = document.fonts.status === 'loading' || images.some(i => !i.complete)
      pending ||= document.getAnimations().some(a =>
        a.playState === 'running' && a.effect?.getComputedTiming().endTime < 1400)
      if (!pending && now - since > 90) break
      if (now - start > 1600) return false
      await new Promise(requestAnimationFrame)
    }
    return true
  } finally { observer.disconnect() }
}

// A full-screen loader often covers an already measured page. Sparse shells
// can paint navigation well before a gallery hydrates in the middle.
function screenState(sample) {
  const w = innerWidth, h = innerHeight
  const busy = '[role="progressbar"],[aria-busy="true"],[id*="load" i],[class*="loader" i],[class*="loading" i]'
  // Some sites slide an opaque hero over their preloader and keep both
  // layers in the document. Only dismiss a class-name hint if the same
  // opaque sibling covers the center and all four corners of the loader.
  function covered(node, rect) {
    const l = Math.max(0, rect.left), r = Math.min(w, rect.right)
    const t = Math.max(0, rect.top), b = Math.min(h, rect.bottom)
    const above = (x, y) => {
      const layers = document.elementsFromPoint(x, y)
      const index = layers.indexOf(node)
      return index > 0 ? layers.slice(0, index) : []
    }
    return above((l+r)/2, (t+b)/2).some(el => {
      if (el.parentElement !== node.parentElement) return false
      const s = getComputedStyle(el)
      if (s.opacity !== '1' || !s.backgroundColor.startsWith('rgb(') ||
          s.backgroundClip !== 'border-box' || s.filter !== 'none' || s.mixBlendMode !== 'normal' ||
          s.clipPath !== 'none' || s.maskImage !== 'none') return false
      return [l+1, r-1].every(x => [t+1, b-1].every(y => above(x, y).includes(el)))
    })
  }
  for (const node of document.querySelectorAll(busy)) {
    const r = node.getBoundingClientRect()
    if (r.width < w * .65 || r.height < h * .55 || r.top > h * .35 || r.bottom < h * .65) continue
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    if (node.matches('[role="progressbar"],[aria-busy="true"]')) return 'loader'
    if (/(?:^|[\W_])(?:pre-?)?load(?:er|ing)(?:$|[\W_])/i.test(node.id + ' ' + node.className) &&
        !covered(node, r)) return 'loader'
  }
  if (!sample) return
  // A centered SVG intro may have no progress label or loader class. Don't
  // mistake its bounds for a finished image on a much longer text page.
  // A fixed page wrapper can also collapse the body until its heading
  // animates in. The document has no scroll range at that point.
  const fixedIntro = sample.pageHeight <= h + 1 && document.body?.getBoundingClientRect().height < h * .5 &&
    sample.boxes.some(b => b.role === 'heading')
  // A full-viewport scene can paint the animated background several seconds
  // before revealing its text. A non-uniform screenshot alone isn't enough.
  const scene = sample.pageHeight <= h + 1 &&
    sample.boxes.some(b => b.role === 'canvas' && b.w >= w * .9 && b.h >= h * .9)
  if ((sample.pageHeight > h * 2 || fixedIntro || scene) && !sample.boxes.some(b => b.style.chars) &&
      document.body?.innerText?.trim().length > 80) return scene ? 'scene' : 'intro'
  let any = false
  for (const b of sample.boxes) {
    if (b.y >= h) continue
    if (b.style.chars < 2 && !(['image', 'canvas', 'frame', 'video'].includes(b.role) && b.w * b.h > 1600)) continue
    any = true
    if (b.y < h * .88 && b.y + b.h > h * .12) return
  }
  return any ? 'edges' : 'empty'
}

// Invoke the measurements in an isolated world. Page scripts cannot replace
// the DOM APIs that produce design data or inject values into the report.
async function measure(cdp, options, focused = false) {
  const framing=options.crops?'sample.crops=('+ (await import('./crops.js')).cropScript() +').crops':''
  const { frameTree } = await cdp.send('Page.getFrameTree')
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id })
  const expression = `(async () => {
    const options = ${JSON.stringify(options)}
    const settle = () => (${ready})(options.maxHeight,!!options.stop)
    const elements = options.saveFrame ? new Map() : null
    if (elements) options.onBox = (node, id) => elements.set(id, node)
    const take = () => (${extract})(options)
    const state = ${screenState}
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
    if(options.stop){
      const range=options.resume?.range??(document.scrollingElement.scrollHeight-innerHeight)
      if(options.standby&&range<=8)return {range}
      // Follow a central reading pane only on pages without a meaningful
      // root range. A tiny code sample or sidebar must not redirect a study.
      let panel
      if(range<=8&&!options.early&&!options.wheel){
        for(let el=document.elementFromPoint(innerWidth/2,innerHeight/2);el&&el!==document.scrollingElement;el=el.parentElement){
          if(el.clientWidth<innerWidth*.48||el.clientHeight<innerHeight*.55||el.scrollHeight-el.clientHeight<24)continue
          if(['auto','scroll'].includes(getComputedStyle(el).overflowY)){panel=el;break}
        }
      }
      let y = Math.round((panel?panel.scrollHeight-panel.clientHeight:range)*options.stop/100)
      if(!options.wheel&&!options.resume)(panel||window).scrollTo({top:y,behavior:'instant'})
      if(options.early)await new Promise(requestAnimationFrame)
      else await sleep(options.wheel?700:options.resume?.wait??350)
      let settled=options.early||await settle()
      // A lazy block above us may push the document and its scroll anchor
      // together. Retarget once, without chasing an infinite feed.
      let retarget
      if(!panel&&!options.early&&!options.wheel&&y>=4&&Math.abs(scrollY-y)>24){
        const grown=document.scrollingElement.scrollHeight-innerHeight
        if(grown>range+24){
          retarget={requested:y,actual:scrollY}
          y=Math.round(grown*options.stop/100)
          scrollTo({top:y,behavior:'instant'})
          await new Promise(requestAnimationFrame)
          settled=await settle()
        }
      }
      const offset=scrollY
      options.minY=offset
      options.maxHeight=innerHeight+offset
      const sample=take()
      if(retarget)sample.retarget=retarget
      ${framing}
      for(const b of sample.boxes){
        b.y-=offset
        const r=elements.get(b.id).getBoundingClientRect()
        b.frameRect=[r.x,r.y,r.width,r.height]
      }
      if(!settled)sample.warnings.push('The page was still changing at this stop.')
      const position=panel?panel.scrollTop:offset
      if(options.wheel)sample.travel={kind:'wheel',sent:options.wheel}
      else {
        if(panel)sample.travel={kind:'panel',requested:y,actual:position,connected:panel.isConnected}
        if(y<4)sample.warnings.push('No meaningful document scroll range. Try --wheel 3200 with --stops on a virtual scene.')
        else if(Math.abs(position-y)>24)sample.warnings.push('The page settled away from the requested position.')
      }
      return {...sample,height:innerHeight,offset,...(options.standby&&{range}),...(!panel&&!options.wheel&&{requestedY:y}),stop:options.stop}
    }
    let settled = await settle()
    if (${focused} && !document.scripts.length) {
      if (options.waitMs) await sleep(options.waitMs)
      return {boxes: [], warnings: settled ? [] : ['Some content was still loading or moving.']}
    }
    let sample = take()
    let why = state(sample)
    const retry = why && document.scripts.length > 0
    if (retry) {
      const scene = why === 'scene'
      const end = performance.now() + (scene ? 18000 : why === 'loader' || why === 'intro' ? 5800 : 3500)
      while (why && performance.now() < end) {
        await sleep(scene ? 500 : 180)
        if (why === 'loader' && state(null)) continue
        sample = take()
        why = state(sample)
      }
      // Intro transitions and the first batch of gallery images may follow.
      if (!why && !scene) await sleep(500)
      if (scene && !why) {
        // Let staged labels arrive. Ignore movement of the artwork itself.
        const shown = s => s.boxes.reduce((n,b) => n + (b.style.chars || 0), 0)
        const deadline = performance.now() + 3000
        let same = 0
        while (same < 2 && performance.now() < deadline) {
          const chars = shown(sample)
          await sleep(500)
          sample = take()
          same = chars && shown(sample) === chars ? same+1 : 0
        }
      }
    }
    if (options.waitMs) await sleep(options.waitMs)
    if (retry || options.waitMs) {
      settled = await settle()
      sample = null
    }
    sample ||= take()
    // A transform reveal can move glyphs inside a clipped parent without a
    // single mutation. Sample large clipped text until its bounds settle.
    if (options.saveFrame && document.scripts.length) {
      const revealing = s => s.boxes.some(b=>b.style.chars>=3 && b.style.size>=30 &&
        b.h < .7*b.style.size && b.y+b.h<options.maxHeight-1)
      const end = performance.now()+1700
      let moved=false
      while(revealing(sample) && performance.now()<end) {
        const before = sample
        await sleep(140)
        sample = take()
        if (sample.boxes.length===before.boxes.length && sample.boxes.every((b,i)=>
          Math.abs(b.h-before.boxes[i].h)<.5 && Math.abs(b.y-before.boxes[i].y)<.5)) break
        moved=true
      }
      if(moved){await sleep(380);sample=take()}
    }
    why = state(sample)
    if (why === 'loader') sample.warnings.push('A loading screen was active during measurement. Check the screenshot for unfinished content.')
    if (why === 'intro' || why === 'scene') sample.warnings.push('No visible text yet. Check for an intro or retry with --wait.')
    if (why === 'scene' && retry) sample.sceneTimeout = true
    if (why === 'empty') sample.warnings.push('Very little content was visible. This capture may be blank.')
    if (why === 'edges' && retry) sample.warnings.push('Only the edges of the page showed content. The center may still be loading.')
    if (!settled) sample.warnings.push('Some content was still loading or moving.')
    if (${focused}) return sample
    ${framing}
    // Keep visible boxes for pixel attribution. At the image edges, also
    // save the original bounds so a later review can distinguish a crop.
    if (elements) for (const b of sample.boxes) {
      if (b.role === 'page' || (b.x > 0 && b.y > 0 && b.x + b.w < sample.width - .01 && b.y + b.h < sample.height - .01)) continue
      const r = elements.get(b.id).getBoundingClientRect()
      b.frameRect = [r.x + scrollX, r.y + scrollY, r.width, r.height].map(n => Math.round(n * 100) / 100)
    }
    try {
      if (document.getElementsByTagName('*').length > 6000) throw Error()
      const { findings } = (${focused ? 'null' : inspect})()
      sample.findings = findings.slice(0, 50).map(({kind, at, el, ratio, px, lost, of}) =>
        ({kind, at, el: el.slice(0, 100), ratio, px, lost, of}))
    } catch {
      sample.findings = []
      sample.warnings.push('Layout checks were unavailable for this document.')
    }
    return sample
  })()`
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    contextId: executionContextId, expression, awaitPromise: true, returnByValue: true,
  })
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description?.split('\n')[0].replace(/^Error: /, '') || 'Cannot measure this page.')
  return result.value
}

// Initialize layout on about:blank before navigating. Chromium headless shell
// 153 can otherwise send a pointer move at (0,0) to the first real document.
// A hover handler may replace its own target before we can record it.
export async function prepareViewport(page) {
  await page.evaluate(() => document.documentElement.clientWidth)
}

async function visit(browser, req, observe, focused) {
  const { url, width, height, theme, css, waitMs, guarded, stops } = req
  const target = new URL(url), viewport = { width, height }
  const context = await browser.newContext({
    viewport, colorScheme: theme, deviceScaleFactor: 1, acceptDownloads: false,
    ...(guarded ? guardedContext : {}),
  })
  const stop = new AbortController()
  const timeout = setTimeout(() => { stop.abort(); context.close().catch(() => {}) }, 33000 + 2500 * stops.length + waitMs + (observe ? 10000 : 0) + (req.wheel ? 15000 : 0))
  let page, status = 0, destination = ''
  try {
    page = await context.newPage()
    await prepareViewport(page)
    let scriptErrors = 0
    if(stops.length) page.on('pageerror',()=>scriptErrors++)
    // Chromium can reject goto() on a response with an empty error body.
    page.on('response', response => {
      if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) {
        status = response.status()
        // The response can arrive before the new frame commits. page.url()
        // may still be the previous address when Chromium drops the world.
        destination = new URL(response.url()).pathname
      }
    })
    context.on('page', tab => { if (tab !== page) tab.close().catch(() => {}) })
    const cdp = await context.newCDPSession(page)
    if (guarded) await publicWeb(cdp, target, stop.signal)
    const local = target.protocol === 'file:'
    const options = { waitUntil: 'domcontentloaded', timeout: 15000 }
    const response = local ? await openFile(page, url, options) : await page.goto(url, options)
    if (response && response.status() >= 400) throw Error('The site returned HTTP ' + response.status() + '.')
    if (guarded && /^(just a moment|attention required|access denied|verify you are human)/i.test(await page.title())) {
      throw Error('This site requires verification. Try another reference.')
    }
    if (css) await page.addStyleTag({ content: css })
    const opts = { maxHeight:height, maxWidth:width, waitMs, saveFrame:!observe,crops:req.crops }
    let sample = await measure(cdp, opts, focused)
    // An opaque compositor layer can cover a fully populated DOM. For
    // scripted reference studies only, check the actual rendered frame.
    const shoot = async () => Buffer.from((await cdp.send('Page.captureScreenshot',
      {format:'webp',quality:86,optimizeForSpeed:true})).data,'base64')
    let viewportImage
    const scripted=!observe&&await page.evaluate(()=>document.scripts.length>0)
    if (scripted) {
      viewportImage = await shoot()
      // A textless canvas may be a deliberate composition. Never stack the
      // uniform-frame retries on top of a full scene timeout.
      if (!sample.sceneTimeout && await nearlyFlat(viewportImage)) {
        // Sparse text on paper is legitimate. Give timed actions a chance
        // without imposing the full animation budget on a small local app.
        const sparse = sample.boxes.some(b=>b.style.chars>2) && !sample.boxes.some(b=>
          ['video','canvas','image'].includes(b.role) && b.w*b.h>width*height*.08)
        const end = performance.now()+(sparse?400:6000)
        do {
          await new Promise(done=>setTimeout(done,400))
          viewportImage = await shoot()
        } while (await nearlyFlat(viewportImage) && performance.now()<end)
        sample = await measure(cdp, {...opts,waitMs:sparse?300:900}, focused)
        viewportImage = await shoot()
        if(!sparse && await nearlyFlat(viewportImage))
          sample.warnings.push('Almost uniform image after waiting. Check for an intro, blank canvas or blocked media.')
      }
      // An intro can unlock the document between extraction and the first
      // compositor frame. Repeat the pair once, without replaying --wait
      // or navigating. Keep an unstable result out of direction comparisons.
      for (let attempt = 0; attempt < 2; attempt++) {
        const { cssLayoutViewport, cssContentSize } = await cdp.send('Page.getLayoutMetrics')
        const moved = Math.abs(cssLayoutViewport.pageY) > 24
        const reflow = Math.abs(cssContentSize.height - sample.pageHeight) > height
        if (!moved && !reflow) break
        if (attempt) {
          sample.capture = { measuredHeight:sample.pageHeight, afterHeight:cssContentSize.height, moved, reflow }
          sample.warnings.push('The page moved during capture. Element positions may disagree with the image.')
          break
        }
        sample = await measure(cdp, { ...opts, waitMs:0 }, focused)
        viewportImage = await shoot()
      }
    }
    delete sample.sceneTimeout
    if (observe) return await observe({ page, cdp, viewport, sample })
    function snapshot(frame,image) {
      if(local){
        frame.url=url
        for(const box of frame.boxes)if(box.href?.startsWith(fixtureOrigin+'/'))delete box.href
      }
      const id=createHash('sha256').update(JSON.stringify(req)).update(image).digest('hex').slice(0,20)
      return {...frame,id,viewport,theme,waitMs,image,mime:'image/webp'}
    }
    const top=snapshot(sample,viewportImage || await shoot())
    if(stops.length){
      top.sections=[]
      let sent=0,previous=top.image
      // One large jump on a long, scripted public document may remove
      // the very section being studied. Use the existing settling interval
      // for an early exposure, without a second scroll or waiting twice.
      const backup=scripted&&guarded&&!req.early&&!req.wheel?longJump(stops,top.pageHeight,height):null
      for(const stop of stops){
        if(req.wheel){
          const end=Math.round(stop*req.wheel/100)
          while(sent<end){
            const deltaY=Math.min(480,end-sent)
            await cdp.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:Math.floor(width/2),y:Math.floor(height/2),deltaX:0,deltaY})
            sent+=deltaY
            if(sent<end)await new Promise(done=>setTimeout(done,55))
          }
        }
        const options={...opts,stop,waitMs:0,early:req.early,wheel:sent}
        const {first,next}=await measureStop(cdp,options,{standby:stop===backup,shoot,snapshot,
          errors:()=>scriptErrors,height,initial:top.pageHeight})
        const shot=await shoot()
        // Compare with the opening height too. A failed component can leave
        // a short footer where even a later "successful" 85% lookup is wrong.
        const {cssContentSize,cssLayoutViewport}=await cdp.send('Page.getLayoutMetrics')
        const after=cssContentSize.height, initial=top.pageHeight
        const minimum=Math.min(next.pageHeight,after)
        const range=Math.max(0,initial-height)
        const travel=next.travel
        const missed=req.wheel?previous.equals(shot):travel?
          !travel.connected||Math.abs(travel.requested-travel.actual)>24:
          next.requestedY<4 || Math.abs(next.requestedY-next.offset)>24
        if(req.wheel&&missed)next.warnings.push('No pixel change since the previous wheel stop. Inspect the scene.')
        previous=shot
        const reflow=Math.abs(after-next.pageHeight)>height
        const moved=Math.abs(cssLayoutViewport.pageY-next.offset)>24
        const collapsed=range>24 && (minimum-height<range/2 || ((moved||scriptErrors>0) && next.pageHeight-after>height && after<initial) ||
          ((scriptErrors||missed||moved||reflow) && initial-minimum>height && minimum-height<range*.75))
        next.capture={early:req.early,initialHeight:initial,measuredHeight:next.pageHeight,
          afterHeight:after,scriptErrors,collapsed,moved,reflow,missed,...(travel&&{travel}),
          ...(next.retarget&&{retarget:next.retarget})}
        delete next.retarget
        delete next.travel
        if(req.early)next.warnings.push('Early frame after scrolling. Images, type and effects may still be loading.')
        if(collapsed)next.warnings.push('Document shrank from '+initial+'px to '+minimum+'px.'+
          (scriptErrors?' A page script failed.':'')+' The intended section may be gone.'+
          (req.early?'':' Retry with a new name and --stops '+stop+' --early.'))
        else if(scriptErrors)next.warnings.push('A page script failed. Check this section for missing content.')
        if(moved||reflow)next.warnings.push('The page moved during capture. Element positions may disagree with the image.')
        const section=snapshot(next,shot)
        const lost=collapsed&&(scriptErrors||missed||moved||reflow)
        // A stable scrollY can still land on a different section when
        // the percentage moves by more than a viewport during the wait.
        const shrank=(initial-minimum)*stop/100>height
        const recovered=first&&(lost||shrank)&&await replacement(top,section,first,true)
        top.sections.push(recovered||section)
      }
    }
    return top
  } catch (error) {
    if (status >= 400) throw Error('The site returned HTTP ' + status + '.')
    const changed = /Inspected target navigated|Cannot find context with specified id|Execution context was destroyed/.test(error.message)
    // Disposing the context during a cross-document commit can leave
    // Chromium waiting for a target that has already been replaced.
    if (changed && destination && destination !== target.pathname && page && !page.isClosed())
      await page.waitForURL(u=>u.pathname===destination,{waitUntil:'domcontentloaded',timeout:1500}).catch(()=>{})
    if ((changed || stop.signal.aborted) && destination !== target.pathname &&
        /\/(?:unsupported(?:-browser)?|browser-not-supported)(?:\.html?)?\/?$/i.test(destination))
      throw Error('The site redirected to an unsupported-browser page. Choose another reference.')
    if (stop.signal.aborted || error.name === 'TimeoutError') throw Error('The site took too long to respond.')
    if (changed) throw Error('The document changed during capture. Try the final destination directly.')
    if (/^page\.goto:|^getaddrinfo/.test(error.message)) throw Error('Could not load this site. Check the address or try another page.')
    throw error
  } finally {
    clearTimeout(timeout)
    stop.abort()
    await context.close().catch(() => {})
  }
}

// Trusted, local command entry point for observations on one settled page.
// Public URLs retain all of the capture relay's restrictions.
export async function observePage(input, observe, {browser: shared, focused = false} = {}) {
  const req = normalize(input)
  // Optional observers can share one process across independent fresh visits.
  // Every visit still creates and closes its own signed-out context.
  const browser = shared || await launch()
  try {
    const top=await visit(browser,req,observe,focused)
    if(req.guarded && !observe && req.stops.length && !req.early && !req.wheel)
      await recoverSection(top,stop=>visit(browser,{...req,stops:[stop],early:true}))
    return top
  } finally { if(!shared)await browser.close() }
}

// A script can remove half the page on scroll. Give one failed chapter
// per public viewport one fresh, guarded visit. Never replay local actions.
export async function recoverSection(top, retry) {
  const index=top.sections.findIndex(({capture:c})=>c.collapsed&&!c.travel&&(c.scriptErrors||c.missed||c.moved||c.reflow))
  if(index<0)return
  const lost=top.sections[index]
  const early=await retry(lost.stop).catch(()=>null)
  const frame=await replacement(top,lost,early?.sections?.[0],false)
  if(frame)top.sections[index]=frame
}

export async function measureStop(cdp,options,{standby,shoot,snapshot,errors,height,initial}){
  let first
  if(standby){
    const start=performance.now()
    const early=await measure(cdp,{...options,early:true,standby:true})
    if(early.range>8){
      const image=await shoot()
      const {cssContentSize,cssLayoutViewport}=await cdp.send('Page.getLayoutMetrics')
      const {range,...frame}=early
      const after=cssContentSize.height
      options={...options,resume:{range,wait:Math.max(0,350-(performance.now()-start))}}
      if(Math.abs(early.offset-early.requestedY)<=24&&Math.abs(cssLayoutViewport.pageY-early.offset)<=24&&
         [range+height,early.pageHeight,after].every(h=>Math.abs(h-initial)<=24)){
        frame.capture={early:true,initialHeight:range+height,measuredHeight:early.pageHeight,
          afterHeight:after,scriptErrors:errors(),collapsed:false,missed:false,reflow:false,moved:false}
        frame.warnings.push('Early frame after scrolling. Images, type and effects may still be loading.')
        if(errors())frame.warnings.push('A page script failed. Check this section for missing content.')
        first=snapshot(frame,image)
      }
    }
  }
  return {first,next:await measure(cdp,options)}
}

export function longJump(stops,total,height){
  let previous=0,limit=height*3,chosen=null
  for(const stop of stops){
    const jump=(total-height)*(stop-previous)/100
    if(jump>limit){chosen=stop;limit=jump}
    previous=stop
  }
  return chosen
}

async function replacement(top,lost,frame,sameVisit){
  const c=frame?.capture
  if(!c || !c.early || c.collapsed || c.missed || c.moved || c.reflow || c.travel ||
    frame.stop!==lost.stop || frame.url!==lost.url || Math.abs(c.initialHeight-top.pageHeight)>top.height)return
  // A script error can be unrelated to the requested section. Only prefer
  // this risk over a known miss when the same scroll range and location
  // agree before, during and immediately after capture.
  if(c.scriptErrors||sameVisit){
    const near=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=24
    if((!lost.capture.missed&&!sameVisit)||!near(frame.requestedY,lost.requestedY)||!near(frame.offset,lost.requestedY)||
      ![c.initialHeight,c.measuredHeight,c.afterHeight].every(h=>near(h,top.pageHeight)))return
  }
  if(await nearlyFlat(frame.image))return
  c.recovery={requested:lost.requestedY,actual:lost.offset,afterHeight:lost.capture.afterHeight,
    ...(lost.capture.moved&&{moved:true}),...(lost.capture.reflow&&{reflow:true}),
    scriptErrors:lost.capture.scriptErrors}
  // Preserve the other pixels without mixing measurements from two visits.
  if(lost.image)frame.settledImage=lost.image
  if(sameVisit)c.recovery.sameVisit=true
  frame.warnings.unshift('The page shrank during capture. Replaced this stop with a provisional frame from '+
    (sameVisit?'the same visit.':'a fresh visit.'))
  return frame
}

export { launch as launchBrowser, ready as pageReady }

export async function nearlyFlat(image) {
  const {default:sharp} = await import('sharp')
  const pixels = await sharp(image).resize(80,60,{fit:'fill',kernel:'nearest'}).flatten({background:'#fff'}).toColourspace('srgb').raw().toBuffer()
  const counts = new Uint16Array(4096)
  for(let p=0;p<pixels.length;p+=3) {
    const k = (pixels[p]>>4)*256 + (pixels[p+1]>>4)*16 + (pixels[p+2]>>4)
    if(++counts[k] > 80*60*.965) return true
  }
  return false
}
