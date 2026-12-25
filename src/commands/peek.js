import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { sleep, steady, UserError, expandPort } from '../core/util.js'

export default {
  name: 'peek', group: 'explore', summary: 'Preview one viewport and identify elements at screen coordinates.',
  usage: `magpie peek <url> [--width 1440] [--height 900] [--wait 0] [--at 320,140] [--no-shot]
magpie peek [--session name] [--at 320,140] [--at 560,410] [--no-shot]

A URL opens in a temporary, isolated tab until DOMContentLoaded. --wait adds 0–10000 ms.
Without a URL, read an open session where it stands. No scrolling, settling or overlay removal.
Repeat --at for pointer hits in viewport CSS pixels, measured from the top left. Otherwise see
a sample of headings, controls and media. --no-shot skips the PNG. Styles are computed CSS.
Late content may be missing. Use magpie open <url> for sections and a full study.`,
  flags: { bool: ['shot'], multi: ['at'] },
  async run(ctx) {
    const { args, flags, store } = ctx
    if (args.length > 1 || args[0] === '') throw new UserError('Pass one URL or omit it to inspect the current session.')
    const url = args.length ? address(args[0]) : null
    if (url && flags.session !== undefined) throw new UserError('Choose either a URL or --session.')
    if (!url && ['width', 'height', 'wait'].some(k => flags[k] !== undefined))
      throw new UserError('Only a new URL takes --width, --height or --wait. An open session stays as it is.')
    const width = number(flags, 'width', 1440, 240, 3000), height = number(flags, 'height', 900, 300, 3000)
    const wait = number(flags, 'wait', 0, 0, 10000)
    const points = (flags.at || []).map(s => {
      if (!/^\d+,\d+$/.test(s)) throw new UserError('Use --at x,y with whole CSS pixels, for example --at 320,140.')
      return s.split(',').map(Number)
    })
    const session = url ? null : store.session(flags.session)
    if (url) checkBounds(points, { width, height })

    const browser = await ctx.browser()
    // Closing the whole temporary context also discards any popups and cookies.
    const temp = url && await browser.context.browser().newContext({ viewport: { width, height } })
    try {
      const page = temp ? await temp.newPage() : await browser.page(session)
      let status = null
      if (temp) {
        // Chromium can reject goto for an empty 403 after reporting its status.
        const onResponse = r => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) status = r.status() }
        page.on('response', onResponse)
        let error
        try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }) }
        catch (e) { error = e }
        finally { page.off('response', onResponse) }
        if (status === 403 || status === 429) throw new UserError(`The site refuses automated visits (HTTP ${status}). Pick another reference.`)
        if (error) throw new UserError(`Could not preview the page. ${error.message.split('\n')[0]}`)
        if (wait) await sleep(wait)
      }
      const data = await page.evaluate(sample, { points, live: !!session })
      if (data.wall) throw new UserError('The site shows a verification page. Pick another reference.')
      checkBounds(points, data.viewport)
      let file = null
      if (flags.shot !== false) {
        const png = await capture(page)
        store.init()
        file = store.file('sessions', '.peek', randomUUID() + '.png')
        await writeFile(file, png)
      }
      const lines = [`${data.title || 'untitled'}  ${data.url}  ${data.viewport.width}x${data.viewport.height}${status ? '  HTTP ' + status : ''}`,
        'Viewport preview. Content may still change. Colours are computed CSS.',
        ...data.hits.map(h => `${h.x},${h.y}  ${h.tag ? `${h.handle || h.selector || h.tag}  ${h.box.w}x${h.box.h}  ${h.style.fontSize}  ${h.style.color}  ${h.text}` : 'no pointer target'}`),
        ...(file ? [`image  ${file}`] : [])]
      ctx.print(lines.join('\n'), { preview: true, session: session?.name ?? null, status, ...data, file })
    } finally { if (temp) await temp.close().catch(() => {}) }
  },
}

function checkBounds(points, { width, height }) {
  for (const [x, y] of points) if (x >= width || y >= height)
    throw new UserError(`Point ${x},${y} lies outside the ${width}x${height} viewport.`)
}

function address(input) {
  input = expandPort(input)
  const prefix = /^(localhost|127\.[\d.]+|\[::1\])(:|\/|$)/i.test(input) ? 'http://' : 'https://'
  let url
  try { url = new URL(/^[\w+.-]+:\/\//.test(input) ? input : prefix + input) } catch {}
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || /^[./\\]/.test(input))
    throw new UserError('Use an HTTP or HTTPS address without credentials.')
  return url.href
}

function number(flags, key, fallback, min, max) {
  const raw = flags[key] ?? fallback
  if (!/^\d+$/.test(raw) || +raw < min || +raw > max) throw new UserError(`--${key} takes a whole number from ${min} to ${max}.`)
  return +raw
}

// Playwright's screenshot waits for document.fonts.ready, even on a preview.
async function capture(page) {
  const c = await page.context().newCDPSession(page)
  try {
    const { data } = await steady(() => c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false, optimizeForSpeed: true }))
    return Buffer.from(data, 'base64')
  } finally { await c.detach().catch(() => {}) }
}

// One read of the live DOM. Selectors describe this frame only. Never assign
// handles or rely on the page keeping the same layout until the PNG arrives.
function sample({ points, live }) {
  const width = innerWidth, height = innerHeight
  const short = s => (s || '').replace(/\s+/g, ' ').trim().slice(0, 90)
  const title = short(document.title), body = document.body?.innerText || ''
  if (body.length < 1500 && /just a moment|attention required|access denied|verify you are human|are you a robot|unusual traffic|enable javascript and cookies/i.test(title + ' ' + body.slice(0, 600)))
    return { wall: true }

  function selector(e) {
    const tag = CSS.escape(e.localName)
    const unique = css => { const matches = document.querySelectorAll(css); return matches.length === 1 && matches[0] === e }
    const candidates = [e.id && '#' + CSS.escape(e.id), tag, ...Array.from(e.classList).slice(0, 2).map(c => '.' + CSS.escape(c))]
    for (const css of candidates) if (css && css.length <= 100 && unique(css)) return css
    let path = ''
    for (let node = e; node && path.length < 350; node = node.parentElement) {
      const index = node.parentElement ? Array.prototype.indexOf.call(node.parentElement.children, node) + 1 : 1
      path = CSS.escape(node.localName) + ':nth-child(' + index + ')' + (path ? ' > ' + path : '')
      if (unique(path)) return path
    }
    return null
  }
  function hit(e, x, y) {
    if (!e) return { x, y, tag: null, selector: null }
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    const box = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }
    const style = { fontSize: s.fontSize, fontFamily: short(s.fontFamily), fontWeight: s.fontWeight, lineHeight: s.lineHeight,
      color: s.color, backgroundColor: s.backgroundColor, padding: s.padding, borderRadius: s.borderRadius, display: s.display }
    const handle = live && e.getAttribute('data-mp')
    return { x, y, tag: e.localName, handle: /^[se]\d+$/.test(handle) ? handle : null, selector: selector(e), box, style,
      text: short(e.getAttribute('aria-label') || e.getAttribute('alt') || e.innerText) }
  }
  const hits = points.map(([x, y]) => hit(document.elementFromPoint(x, y), x, y))
  if (!points.length) {
    // Long navigation menus should still leave room for the headline.
    const candidates = new Set()
    for (const group of ['h1,h2,h3,[role=heading]', 'button,[role=button],img,video,canvas', 'a[href]']) {
      const list = document.querySelectorAll(group)
      for (let i = 0; i < Math.min(80, list.length); i++) candidates.add(list[i])
    }
    for (const e of candidates) {
      if (hits.length >= 12) break
      const r = e.getBoundingClientRect()
      const left = Math.max(0, r.left), top = Math.max(0, r.top), right = Math.min(width, r.right), bottom = Math.min(height, r.bottom)
      if (right - left < 2 || bottom - top < 2 || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      const x = Math.floor((left + right) / 2), y = Math.floor((top + bottom) / 2)
      if (e.contains(document.elementFromPoint(x, y))) hits.push(hit(e, x, y))
    }
    if (!hits.length) {
      const x = Math.floor(width / 2), y = Math.floor(height / 2)
      hits.push(hit(document.elementFromPoint(x, y), x, y))
    }
  }
  return { url: location.href, title, viewport: { width, height }, scroll: { x: scrollX, y: scrollY },
    readyState: document.readyState, fonts: document.fonts.status, hits }
}
