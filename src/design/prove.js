import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { pageReady, prepareViewport } from './capture.js'
import { inspect } from './fastshot.js'
import { fixtureOrigin, openFile } from './local-file.js'
import { expandPort } from '../core/util.js'

const loopback = u => ['http:', 'https:'].includes(u.protocol) &&
  (['localhost', '[::1]'].includes(u.hostname) || /^127\.\d+\.\d+\.\d+$/.test(u.hostname))

export function localURL(raw) {
  let input = String(raw || '').trim()
  if (existsSync(input)) return pathToFileURL(input)
  input = expandPort(input)
  if (/^(localhost|127\.[\d.]+|\[::1\])([:/]|$)/i.test(input)) input = 'http://' + input
  const error = Error('Use a local HTML file or a loopback address such as :5173 for proof.')
  let url
  try { url = new URL(input) } catch { throw error }
  if (url.username || url.password || !(url.protocol === 'file:' && !url.host || loopback(url))) throw error
  return url
}

// Runs once per page. A private stylesheet swaps the trial without changing
// any source file, removing page elements, or navigating between experiments.
function probe(inspect) {
  const motion = new CSSStyleSheet()
  motion.replaceSync('*,:before,:after{animation-play-state:paused!important;transition-property:none!important;caret-color:transparent!important}')
  const trial = new CSSStyleSheet()
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, trial, motion]
  for (const a of document.getAnimations()) try { a.pause() } catch {}
  for (const v of document.querySelectorAll('video')) v.pause()
  const ids = new Map()
  const targets = Array.from(document.querySelectorAll('h1,h2,h3,[role="heading"],p,button,li,label'))

  // Compare lines occupied by text, including inline spans with different sizes.
  // Keep only lengths and geometry, never text or form values.
  function reading() {
    const lines = []
    for (const [index, node] of targets.slice(0, 300).entries()) {
      if (!node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      const style = getComputedStyle(node), size = parseFloat(style.fontSize)
      if (!size) continue
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      const rows = []
      let chars = 0
      for (let n; (n = walker.nextNode());) {
        const length = n.data.trim().length
        if (!length) continue
        range.selectNodeContents(n)
        const rects = range.getClientRects()
        if (!rects.length) continue
        chars += length
        for (const r of rects) if (r.width > 1 && r.height > 1) rows.push(r.top + r.height / 2)
      }
      if (!rows.length) continue
      let count = 0, last = -Infinity
      for (const y of rows.sort((a, b) => a - b)) if (y - last >= size * .55) { count++; last = y }
      lines.push({ id: 't' + (index + 1), el: node.localName, size, count, chars })
    }
    const paragraphs = lines.filter(t => t.el === 'p' && t.chars >= 40)
    const mean = fn => paragraphs.length ? Math.round(paragraphs.reduce((n, t) => n + fn(t), 0) / paragraphs.length * 10) / 10 : null
    return { lines, reading: {
      paragraphs: paragraphs.length, meanSize: mean(t => t.size), meanCharsPerLine: mean(t => t.chars / t.count),
      omitted: Math.max(0, targets.length - 300)
    } }
  }
  let applied = ''
  return (css, measure) => {
    if (css !== applied) {
      trial.replaceSync(css)
      if (css.trim() && !trial.cssRules.length) throw Error('The trial had no valid CSS rules.')
      applied = css
    }
    // Preparation only starts asset loads. Inspect once the layout has settled.
    if (!measure) return
    const { findings, page, ellipsis } = inspect()
    const occurrences = new Map()
    const clean = findings.map(({ kind, el, text, at, px, left, lost, of, ratio, by, over, overText }) => {
      // A moved element remains the same finding. Count repeated, identical
      // cards separately. The matching key never leaves this browser context.
      const key = JSON.stringify([kind, el, text, over, overText])
      const n = occurrences.get(key) || 0
      occurrences.set(key, n + 1)
      const unique = key + n
      if (!ids.has(unique)) ids.set(unique, 'f' + (ids.size + 1))
      const item = { id: ids.get(unique), kind, el: el.slice(0, 100), at }
      for (const [k, v] of Object.entries({ px, left, lost, of, ratio, by, over }))
        if (v !== undefined) item[k] = typeof v === 'string' ? v.slice(0, 100) : v
      return item
    })
    return { findings: clean, page, ellipsis, ...reading() }
  }
}

// Playwright pauses at an absolute timestamp. On busy workers a round trip
// can consume the whole lead time. Read the browser time afresh in that case.
export async function pauseClock(page) {
  for(const lead of [100,400,1200]){
    const at=new Date(await page.evaluate(()=>Date.now()) + lead)
    try {return await page.clock.pauseAt(at)}
    catch(e) {
      if(lead===1200||!/Cannot fast-forward to the past/i.test(e.message))throw e
    }
  }
}

export async function setup(browser, url, width, scope, theme, waitMs = 0) {
  const height = width <= 500 ? 844 : 900
  const page = await browser.newPage({ viewport: { width, height }, acceptDownloads: false, deviceScaleFactor: 1, colorScheme: theme })
  try {
  await prepareViewport(page)
  await page.clock.install()
  const options = { waitUntil: 'domcontentloaded', timeout: 15000 }
  const response = url.protocol === 'file:' ? await openFile(page, url.href, options) : await page.goto(url.href, options)
  if (!response?.ok()) throw Error(`Cannot open target at ${width}px (HTTP ${response?.status() || 'unknown'}).`)
  const loaded = new URL(page.url())
  if (url.protocol === 'file:' ? loaded.origin !== fixtureOrigin : !loopback(loaded)) throw Error('The target navigated away from its local address.')
  // Only skip the quiet period for small, self-contained text layouts.
  // Check the actual response. Scripts can remove themselves from the DOM
  // while leaving timers behind. Keep the installed clock on both paths.
  async function staticFile() {
    if (url.protocol !== 'file:') return false
    const headers = response.headers()
    if (headers['content-type'] !== 'text/html' || !(Number(headers['content-length']) <= 65536)) return false
    const html = await response.text().catch(() => '')
    // Decline CSS escapes, external resources, deferred rendering, motion
    // and all at-rules except media queries. Unknown markup also waits.
    if (!html || /[\0\\]|@(?!media\b)|animation|transition|content-visibility|(?:url|src|image(?:-set)?|paint)\s*\(/i.test(html)) return false
    const tags = 'html|head|title|meta|style|body|header|main|nav|section|article|aside|footer|div|span|h[1-6]|p|br|em|strong|button|ul|ol|li'
    const attrs = 'charset|name|content|lang|dir|id|class|type|role'
    const value = String.raw`(?:"[^"<>]*"|'[^'<>]*'|[\w.-]+)`
    const plain = new RegExp(String.raw`<!doctype html>|<\/?(?:${tags})(?:\s+(?:${attrs})\s*=\s*${value})*\s*\/?>`, 'gi')
    if (/<[a-z!?/]/i.test(html.replace(plain, ''))) return false
    return page.evaluate(() => document.characterSet === 'UTF-8' && document.readyState === 'complete' &&
      !document.scripts.length && !document.images.length && !scrollX && !scrollY &&
      !document.fonts.size && document.fonts.status === 'loaded' &&
      !document.getAnimations().length && !performance.getEntriesByType('resource').length)
  }
  if (waitMs) await page.waitForTimeout(waitMs)
  const ready = await staticFile() || await page.evaluate(pageReady, height)
  await pauseClock(page)
  let matches
  if (scope) {
    matches = await page.evaluate(s => document.querySelectorAll(s).length, scope)
    if (!matches) throw Error(`Scope "${scope}" matched no elements at ${width}px.`)
  }
  const run = await page.evaluateHandle(`(${probe})(${inspect})`)
  return {page, width, height, ready, matches, run}
  } catch(error) {
    await page.close().catch(()=>{})
    throw error
  }
}

// A pre-existing issue counts as a regression only when it gets measurably
// worse. A coordinate change on its own need not mean a layout has broken.
function worse(old, now) {
  if (!old) return true
  if (now.kind === 'text-faint' || now.kind === 'focus-faint') return old.ratio > now.ratio + .03
  if (now.kind === 'text-overlap') return now.at[2] * now.at[3] > old.at[2] * old.at[3] * 1.15 + 12
  return (now.px || now.left || 0) > (old.px || old.left || 0) + 1 || (now.lost || 0) > (old.lost || 0)
}
export function added(before, after) {
  const previous = new Map(before.map(f => [f.id, f]))
  return after.filter(f => worse(previous.get(f.id), f))
}
export function wraps(before, after) {
  const was = new Map(before.map(t => [t.id, t.count]))
  return after.filter(t => was.has(t.id) && was.get(t.id) !== t.count)
    .map(t => ({ el: t.el, id: t.id, from: was.get(t.id), to: t.count }))
}
