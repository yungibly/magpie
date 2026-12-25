import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { extract } from './model/extract.js'
import { inspect } from './fastshot.js'
import { guardedContext, publicWeb, webHost } from './public-web.js'
import { openFile, fixtureOrigin } from './local-file.js'
import { privateBrowser as launch } from '../core/browser.js'

function normalize({ url, width = 1440, height = 900, full = false, theme = 'light', selector, css, waitMs = 0 }, trusted) {
  if (typeof url !== 'string' || !url.trim() || url.length > 2048) throw Error('Enter a web address.')
  if (!Number.isInteger(width) || width < 320 || width > 2560 ||
      !Number.isInteger(height) || height < 300 || height > 1800) throw Error('Use a viewport 320–2560 px wide and 300–1800 px high.')
  if (!['light', 'dark'].includes(theme) || typeof full !== 'boolean') throw Error('Invalid theme or full-page setting.')
  if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 10000) throw Error('Wait must be an integer from 0 to 10000 ms.')
  if (selector != null && (typeof selector !== 'string' || selector.length > 512)) throw Error('Use a CSS selector up to 512 characters.')
  if (css != null && (!trusted || typeof css !== 'string' || css.length > 100000)) throw Error('Custom CSS requires trusted local mode.')
  let raw = url.trim()
  if (trusted && existsSync(raw)) raw = pathToFileURL(raw).href
  if (trusted && /^:\d+/.test(raw)) raw = 'localhost' + raw
  if (trusted && /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])([:/]|$)/i.test(raw)) raw = 'http://' + raw
  if (!/^[a-z][a-z\d+.-]*:/i.test(raw)) raw = 'https://' + raw
  let target
  try { target = new URL(raw) } catch { throw Error('Enter a valid web address.') }
  if (target.username || target.password) throw Error('Remove credentials from the address.')
  if (!trusted) webHost(target)
  else if (!['https:', 'http:', 'file:'].includes(target.protocol)) throw Error('Use an HTTP, HTTPS or file address.')
  return { url: target.href, width, height, full, theme, waitMs, selector: selector?.trim() || undefined, css: css || undefined }
}

// Run in the page. Give short transitions a chance to finish. A live ticker
// or an endlessly animated canvas must never monopolize a capture slot.
async function ready(maxHeight) {
  scrollTo({ top: 0, left: 0, behavior: 'instant' })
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
  for (const node of document.querySelectorAll(busy)) {
    const r = node.getBoundingClientRect()
    if (r.width < w * .65 || r.height < h * .55 || r.top > h * .35 || r.bottom < h * .65) continue
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const explicit = node.matches('[role="progressbar"],[aria-busy="true"]')
    if (explicit || /(?:^|[\W_])(?:pre-?)?load(?:er|ing)(?:$|[\W_])/i.test(node.id + ' ' + node.className)) return 'loader'
  }
  if (!sample) return
  // A centered SVG intro may have no progress label or loader class. Don't
  // mistake its bounds for a finished image on a much longer text page.
  if (sample.pageHeight > h * 2 && !sample.boxes.some(b => b.style.chars) &&
      document.body?.innerText?.trim().length > 80) return 'intro'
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
  const { frameTree } = await cdp.send('Page.getFrameTree')
  const { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id })
  const expression = `(async () => {
    const options = ${JSON.stringify(options)}
    const settle = () => (${ready})(options.maxHeight)
    const elements = options.saveFrame ? new Map() : null
    if (elements) options.onBox = (node, id) => elements.set(id, node)
    const take = () => (${extract})(options)
    const state = ${screenState}
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
    let settled = await settle()
    if (${focused} && !document.scripts.length) {
      if (options.waitMs) await sleep(options.waitMs)
      return {boxes: [], warnings: settled ? [] : ['Some content was still loading or moving.']}
    }
    let sample = options.selector ? null : take()
    let why = state(sample)
    const retry = why && document.scripts.length > 0
    if (retry) {
      const end = performance.now() + (why === 'loader' || why === 'intro' ? 5800 : 3500)
      while (why && performance.now() < end) {
        await sleep(180)
        if (why === 'loader' && state(null)) continue
        sample = options.selector ? null : take()
        why = state(sample)
      }
      // Intro transitions and the first batch of gallery images may follow.
      if (!why) await sleep(500)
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
      while(revealing(sample) && performance.now()<end) {
        const before = sample
        await sleep(140)
        sample = take()
        if (sample.boxes.length===before.boxes.length && sample.boxes.every((b,i)=>
          Math.abs(b.h-before.boxes[i].h)<.5 && Math.abs(b.y-before.boxes[i].y)<.5)) break
      }
    }
    why = state(options.selector ? null : sample)
    if (why === 'loader') sample.warnings.push('A loading screen was active during measurement. Check the screenshot for unfinished content.')
    if (why === 'intro') sample.warnings.push('No visible text yet on a long page. Check for an intro or retry with --wait.')
    if (why === 'empty') sample.warnings.push('Very little content was visible. This capture may be blank.')
    if (why === 'edges' && retry) sample.warnings.push('Only the edges of the page showed content. The center may still be loading.')
    if (!settled) sample.warnings.push('Some content was still loading or moving.')
    if (${focused}) return sample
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

async function visit(browser, req, trusted, observe, focused) {
  const { url, width, height, full, theme, selector, css, waitMs } = req
  const target = new URL(url), viewport = { width, height }
  // Only an explicitly trusted local invocation can open private resources.
  // Public pages get identical relay and TLS behavior in both capture modes.
  let guarded = true
  if (trusted) {
    try { webHost(target) } catch { guarded = false }
  }
  const context = await browser.newContext({
    viewport, colorScheme: theme, deviceScaleFactor: 1, acceptDownloads: false,
    ...(guarded ? guardedContext : {}),
  })
  const stop = new AbortController()
  const timeout = setTimeout(() => { stop.abort(); context.close().catch(() => {}) }, 27000 + waitMs + (observe ? 10000 : 0))
  let status = 0
  try {
    const page = await context.newPage()
    // Chromium can reject goto() on a response with an empty error body.
    page.on('response', response => {
      if (response.request().isNavigationRequest() && response.frame() === page.mainFrame()) status = response.status()
    })
    context.on('page', tab => { if (tab !== page) tab.close().catch(() => {}) })
    const cdp = await context.newCDPSession(page)
    if (guarded) await publicWeb(cdp, target, stop.signal)
    const local = trusted && target.protocol === 'file:'
    const options = { waitUntil: 'domcontentloaded', timeout: 15000 }
    const response = local ? await openFile(page, url, options) : await page.goto(url, options)
    if (response && response.status() >= 400) throw Error('The site returned HTTP ' + response.status() + '.')
    if (guarded && /^(just a moment|attention required|access denied|verify you are human)/i.test(await page.title())) {
      throw Error('This site requires verification. Try another reference.')
    }
    if (css) await page.addStyleTag({ content: css })
    const maxHeight = full ? Math.min(12000, Math.floor(12_000_000 / width)) : height
    const opts = { maxHeight, maxWidth: width, selector, waitMs, saveFrame: !observe }
    let sample = await measure(cdp, opts, focused)
    // An opaque compositor layer can cover a fully populated DOM. For
    // scripted reference studies only, check the actual rendered frame.
    let viewportImage
    if (!observe && !full && await page.evaluate(()=>document.scripts.length>0)) {
      const shoot = async () => Buffer.from((await cdp.send('Page.captureScreenshot',
        {format:'webp',quality:86,optimizeForSpeed:true})).data,'base64')
      viewportImage = await shoot()
      if (await nearlyFlat(viewportImage)) {
        const end = performance.now()+6000
        do {
          await new Promise(done=>setTimeout(done,400))
          viewportImage = await shoot()
        } while (await nearlyFlat(viewportImage) && performance.now()<end)
        sample = await measure(cdp, {...opts,waitMs:650}, focused)
        viewportImage = await shoot()
        if(await nearlyFlat(viewportImage))
          sample.warnings.push('Almost uniform image after waiting. Check for an intro, blank canvas or blocked media.')
      }
    }
    if (local) {
      sample.url = url
      for (const box of sample.boxes) if (box.href?.startsWith(fixtureOrigin + '/')) delete box.href
    }
    if (full && sample.pageHeight > maxHeight) sample.warnings.push('Capture stopped at ' + maxHeight + ' px.')
    if (observe) return await observe({ page, cdp, viewport, sample })
    const { data } = viewportImage ? {} : await cdp.send('Page.captureScreenshot', {
      format: 'webp', quality: 86, optimizeForSpeed: true,
      ...(sample.height > height ? { captureBeyondViewport: true, clip: { x: 0, y: 0, width, height: sample.height, scale: 1 } } : {}),
    })
    const image = viewportImage || Buffer.from(data, 'base64')
    const id = createHash('sha256').update(JSON.stringify(req)).update(image).digest('hex').slice(0, 20)
    return { ...sample, id, viewport, theme, full, selector, waitMs, image, mime: 'image/webp' }
  } catch (error) {
    if (status >= 400) throw Error('The site returned HTTP ' + status + '.')
    if (stop.signal.aborted || error.name === 'TimeoutError') throw Error('The site took too long to respond.')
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
  const req = normalize(input, true)
  const target = new URL(req.url)
  if (target.protocol !== 'file:' && !/^(?:localhost|127(?:\.\d+){3}|\[::1\])$/i.test(target.hostname)) webHost(target)
  // Optional observers can share one process across independent fresh visits.
  // Every visit still creates and closes its own signed-out context.
  if (shared) return visit(shared, req, true, observe, focused)
  const browser = await launch()
  try { return await visit(browser, req, true, observe, focused) }
  finally { await browser.close() }
}

export { launch as launchBrowser, ready as pageReady }

export async function nearlyFlat(image) {
  const {default:sharp} = await import('sharp')
  const pixels = await sharp(image).resize(80,60,{fit:'fill',kernel:'nearest'}).removeAlpha().toColourspace('srgb').raw().toBuffer()
  const counts = new Uint16Array(4096)
  for(let p=0;p<pixels.length;p+=3) {
    const k = (pixels[p]>>4)*256 + (pixels[p+1]>>4)*16 + (pixels[p+2]>>4)
    if(++counts[k] > 80*60*.965) return true
  }
  return false
}
