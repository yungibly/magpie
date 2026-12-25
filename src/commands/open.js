import { inkText } from '../core/seen.js'
import { writeFileSync, rmSync, existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { settle, freeze, resize, shootElement } from '../core/page.js'
import { targetId } from '../core/browser.js'
import { clearOverlays, waitForLoader } from '../core/overlays.js'
import { findScroller, holdAt, markHeld, warmThrough } from '../core/scroll.js'
import { findSections } from '../core/sections.js'
import { servedFile } from '../core/selector.js'
import { arrive, canvases, unfinished } from '../core/arrive.js'
import { overview } from '../core/overview.js'
import { size } from '../core/image.js'
import { UserError, clip, slug, table, expandPort } from '../core/util.js'

export default {
  name: 'open', group: 'explore', summary: 'Open a page, find its sections, and photograph the whole of it on one sheet',
  usage: `magpie open <url> [--as name] [--width 1440] [--height 900]
magpie open                 list open sessions
magpie open <name>          make that session the current one

Sections get handles s1..sn that every other command accepts. The page stays open between commands.
Opening the same address or name again reloads it in place.`,
  flags: {},
  async run(ctx) {
    const [target] = ctx.args, { store } = ctx
    if (!target) return list(ctx)
    const known = store.list('sessions')
    if (known.includes(target) && !ctx.flags.width && !ctx.flags.as) {
      const s = store.session(target); const page = await (await ctx.browser()).page(s).catch(() => null)
      if (page) { store.saveSession(s); return report(ctx, s, `now current: ${s.name}`) }
      return visitUrl(ctx, s.url, s.name, s.viewport)
    }
    return visitUrl(ctx, address(target), ctx.flags.as && slug(ctx.flags.as))
  },
}

function address(t) {
  t = expandPort(t)
  const u = /^(https?|file|data|about):/i.test(t) ? t : /^(localhost|127\.|\[::1\])/.test(t) ? 'http://' + t : existsSync(t) && statSync(t).isFile() ? 'file://' + path.resolve(t) : 'https://' + t
  try { return new URL(u).href } catch { throw new UserError(`"${t}" is not an address I can open. Try: magpie open https://example.com`) }
}
const nameFor = url => { const u = new URL(url); return u.protocol === 'file:' ? slug(path.basename(u.pathname).replace(/\.\w+$/, '')) : slug(u.hostname.replace(/^www\./, '').replace(/\.(com|org|net|co|io|app|dev|studio|me|inc)$/, '') + (u.pathname.length > 1 ? '-' + u.pathname : '')) || 'page' }

async function list(ctx) {
  const { store } = ctx, names = store.list('sessions').filter(n => store.read('sessions', n, 'session.json'))
  if (!names.length) return ctx.print('Nothing is open. Start with: magpie open <url>', { sessions: [] })
  const current = store.read('current.json')?.session, up = store.read('browser.json')
  let ids = new Set(); if (up) { const b = await ctx.browser(); for (const p of b.context.pages()) ids.add(await targetId(p).catch(() => null)) }
  const rows = names.map(n => { const s = store.read('sessions', n, 'session.json'); return { name: n, url: s.url, title: s.title, width: s.viewport.width, sections: s.sections.length, live: ids.has(s.targetId), current: n === current } })
  ctx.print(table([['', 'session', 'width', 'sections', 'address'], ...rows.map(r => [r.current ? '*' : '', r.name, r.width, r.sections, r.url + (r.live ? '' : '  (page closed; open it again to reload)')])], ' ') + '\n* current. Switch with: magpie open <session>', { sessions: rows })
}

async function visitUrl(ctx, url, name, view = {}) {
  const { store, flags } = ctx, width = +(flags.width || view.width || 1440), height = +(flags.height || view.height || 900)
  if (!(width >= 240 && width <= 3000) || !(height >= 300 && height <= 3000)) throw new UserError('--width takes 240 to 3000, --height 300 to 3000.')
  name ||= nameFor(url)
  const t0 = Date.now(), tick = what => process.env.MAGPIE_TIME && ctx.note(`${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`)
  const browser = await ctx.browser(); await browser.hold(name); const old = store.read('sessions', name, 'session.json')
  const reused = old && await browser.page(old).catch(() => null), page = reused || await browser.newPage()
  const fail = async msg => { if (!reused) await page.close().catch(() => {}); throw new UserError(msg) }
  page.on('dialog', d => d.dismiss().catch(() => {}))
  await resize(page, { width, height })
  let res
  try { res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }) } catch (e) {
    const m = e.message, host = new URL(url).hostname
    await fail(/ERR_NAME_NOT_RESOLVED/.test(m) ? `No site answers at ${host}. Check the address.` : /Timeout/.test(m) ? `${host} did not answer within 30 seconds.` : /ERR_ABORTED/.test(m) ? `${url} is a download, not a page.` : `${host} could not be opened: ${m.split('\n')[0].replace(/^page\.goto: /, '')}`)
  }
  // A timed Refresh can replace the document in the middle of measuring
  // its scrollports. Wait for the browser's own short redirect. Never fetch
  // the header's target separately. Save the HTML of the page we measured.
  const refresh = res?.headers().refresh
  const seconds = refresh && Number(/^\s*(\d+(?:\.\d+)?)/.exec(refresh)?.[1])
  if (refresh && seconds <= 5 && page.url().split('#')[0] === res.url().split('#')[0]) {
    const redirected = await page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: seconds*1000+3000 })
      .catch(e => { if (e.name !== 'TimeoutError') throw e })
    if (redirected) res = redirected
  }
  const stale = refresh && page.url().split('#')[0] !== res.url().split('#')[0]
  const html = stale ? null : await res?.text().catch(() => null)
  const staticPage = !refresh && !res?.headers().refresh && await passive(page, html)
  if (!staticPage) await settle(page, { quiet: 500, limit: 7000 })
  tick('settled')
  const status = res?.status() || 200, title = clip(await page.title(), 90)
  const wall = await page.evaluate(() => /just a moment|attention required|access denied|verify you are human|are you a robot|unusual traffic|enable javascript and cookies/i.test(document.title + ' ' + document.body.innerText.slice(0, 600)) && document.body.innerText.length < 1500)
  if (wall || status === 403 || status === 429) await fail(`${new URL(url).hostname} refuses automated visits (${wall ? 'it shows a verification page' : 'HTTP ' + status}). magpie does not work around that; pick another reference.`)

  const loader = await waitForLoader(page), cleared = await clearOverlays(page)
  tick('overlays'); const scroll = await findScroller(page, { passive: staticPage }); tick('scroller')
  const still = staticPage && !cleared.length && loader === 'none' &&
    (scroll.kind === 'document' || scroll.kind === 'none' && scroll.height <= height)
  const fixed = still && scroll.kind === 'none'
  // The overview still visits every viewport. A scriptless document with
  // no resources to load has no reason for a separate warm-up traversal.
  if (!still) {
    await warmThrough(page, scroll); cleared.push(...await clearOverlays(page))
    await settle(page, { quiet: 300, limit: 2500 })
  }
  if (scroll.kind === 'document') scroll.height = await page.evaluate(() => document.documentElement.scrollHeight)
  await freeze(page); tick('warm')
  let found = await findSections(page); tick('sections')
  if (still) await page.evaluate(rememberStatic)
  const wait = await waitFor(page, scroll, found, height); found = wait.found; tick('arrived')
  if (await page.evaluate(NO_WEBGL)) wait.notes.push('This browser cannot draw WebGL at the moment, so 3D artwork on this page may be blank. If its graphics process crashed, this helps: magpie close, then open the page again.')
  rmSync(store.dir('sessions', name, 'shots'), { recursive: true, force: true }); rmSync(servedFile(store, name), { force: true }); if (html) writeFileSync(servedFile(store, name), `<!-- ${res.url().split('#')[0]} -->\n${html}`)
  const file = path.join(store.dir('sessions', name, 'shots'), 'overview.png')
  const sheet = await overview(page, { scroll, sections: found.sections, axis: found.axis, canvas: found.canvas, width, height: scroll.height, vh: height, given: wait.given, canvases: still ? {} : await canvases(page, found.sections), again: wait.again, fixed })
  tick('photographed')
  if (fixed) await markHeld(page, 0)
  else await holdAt(page, scroll, 0)
  writeFileSync(file, sheet.buf)
  for (const h of sheet.faded) wait.notes.push(`${h}: its heading cannot be seen in the overview, because it has opacity 0 wherever it came into view. "magpie look ${h}" says whether it can be shown.`)
  const s = store.saveSession({ name, url: page.url(), title, targetId: await targetId(page), viewport: { width, height }, openedAt: new Date().toISOString(),
    height: scroll.height, scroll, axis: found.axis, base: found.base, canvas: found.canvas, sections: found.sections, overview: { file, ...(await size(sheet.buf)), scale: sheet.scale, moments: sheet.moments, unseen: sheet.unseen }, arrivals: wait.arrivals,
    notes: [status >= 400 && `The server answered ${status}.`, loader === 'stuck' && 'A loading screen was still showing after 40 seconds, so what you see may be incomplete.', ...wait.notes, ...cleared.map(c => `Cleared a ${c.what}${c.said ? ` ("${c.said}…")` : ''}: ${c.how}.`)].filter(Boolean) })
  return report(ctx, s, reused ? 'reloaded' : '')
}

// Check the received document as well as the DOM. A self-removing script
// can schedule an update and leave the DOM looking entirely static.
export async function passive(page, html) {
  if (!html || html.length > 262144 || /[\\\0]|<\s*(?:script|link|svg|iframe|img|audio|video|object|embed|canvas|picture|noscript)\b|\bon[a-z]+\s*=|http-equiv|@import|@font-face|animation|transition|@starting-style|content-visibility|(?:url|src|image(?:-set)?|paint)\s*\(/i.test(html)) return false
  return page.evaluate(() => document.readyState === 'complete' && document.characterSet === 'UTF-8' &&
    !document.scripts.length && !document.images.length && !document.fonts.size && document.fonts.status === 'loaded' &&
    !document.getAnimations().length && !scrollX && !scrollY &&
    !document.querySelector('marquee') && getComputedStyle(document.documentElement).scrollSnapType === 'none' &&
    !performance.getEntriesByType('resource').some(r => r.initiatorType !== 'other'))
}

// A later look may omit the motion watch only on this same unchanged
// document. Navigation drops the flag, and DOM edits invalidate it.
function rememberStatic() {
  if (!window.__mp) return
  const observer = new MutationObserver(records => {
    if (records.every(r => r.type === 'attributes' && r.attributeName.startsWith('data-mp'))) return
    observer.disconnect()
    window.__mp.staticPage = false
  })
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
  window.__mp.staticPage = true
}

/** In the page: is there a canvas of some size, and no WebGL to draw it with? Chromium withholds it after a few crashes and says nothing. */
const NO_WEBGL = () => {
  if (![...document.querySelectorAll('canvas')].some(c => { const r = c.getBoundingClientRect(); return r.width * r.height > 40000 })) return false
  try { const gl = new OffscreenCanvas(1, 1).getContext('webgl'); gl?.getExtension('WEBGL_lose_context')?.loseContext(); return !gl } catch { return false }
}

/** Waits where a section holds a place open for something that has not come yet, and says which are still without it. */
async function waitFor(page, scroll, found, vh, { budget = 12000 } = {}) {
  const t0 = Date.now(), session = { sections: found.sections }, given = {}, notes = [], arrivals = {}, list = found.axis === 'x' ? [] : await unfinished(page, found.sections)
  // For a canvas that turns out blank in the photograph: wait for it, and photograph the section again.
  let since = 0
  const again = async handle => {
    since ||= Date.now(); if (Date.now() - since > budget) { notes.push(`${handle}: its canvas shows next to nothing. "magpie look ${handle}" waits for it.`); return null }
    const r = await arrive(page, handle, { session: { sections: session.sections, arrivals } }); notes.push(...(r?.text || []).filter(t => /arrived|missing|loading|canvas.*next to nothing/.test(t)).map(t => `${handle}: ${t}.`))
    return r && !r.faint.length ? shootElement(page, `[data-mp="${handle}"]`) : null
  }
  for (const u of list) {
    const over = Date.now() - t0 > budget, r = over ? null : await arrive(page, u.handle, { session }), sec = found.sections.find(s => s.handle === u.handle)
    if (r?.late.length && sec.height <= vh * 2) given[u.handle] = await shootElement(page, `[data-mp="${u.handle}"]`)
    const text = r?.text.filter(t => /arrived|missing|loading/.test(t)) || []
    notes.push(...(r ? text.map(t => `${u.handle}: ${t}.`) : [`${u.handle} looks unfinished: ${u.w}x${u.h} with nothing in it, ${u.why}. "magpie look ${u.handle}" waits for it.`]))
  }
  if (!list.length) return { found, given, notes, arrivals, again }
  await holdAt(page, scroll, 0)
  // What came may have moved the rest, or changed what a section is. Handles are only given anew when the bands differ.
  const now = await findSections(page), same = now.sections.length === found.sections.length && now.sections.every((s, i) => Math.abs(s.y - found.sections[i].y) < 4 && Math.abs(s.height - found.sections[i].height) < 4)
  // A picture that stays is photographed with the page; one that leaves with its section was photographed when it was there.
  const gone = same ? new Set((await unfinished(page, now.sections.filter(s => given[s.handle]))).map(u => u.handle)) : new Set()
  if (same) Object.assign(arrivals, session.arrivals); else notes.splice(0, 99, ...notes.map(n => n.replace(/^s\d+: /, '')))
  session.sections = now.sections
  return { found: now, notes, arrivals, again, given: Object.fromEntries(Object.entries(given).filter(([h]) => gone.has(h))) }
}

export function report(ctx, s, lead) {
  const x = s.axis === 'x', b = s.base || {}
  const out = [`${s.name}: ${s.title || 'untitled'}  ${s.url}${lead ? `  (${lead})` : ''}`, `${s.viewport.width} wide, ${s.height} tall. Body text ${b.body}px ${b.face} in ${inkText(b.ink, b.inkAs)} on ${b.bg}.`]
  const c = s.canvas
  if (c?.share > 0.6 && c.chars < 200) out.push(`This page is almost entirely drawn on a canvas (${Math.round(c.share * 100)}% of the first screen, ${c.chars} characters of real text). CSS will not explain it; use the pictures.`)
  else if (c?.share > 0.6) out.push(`A${c.fixed ? ' fixed' : ''} canvas fills ${Math.round(c.share * 100)}% of the first screen. What it draws has no CSS behind it.`)
  if (s.scroll.kind === 'virtual') out.push('Scrolling is scripted (the wheel moves content by transform), so page y is a position in that content, not window scroll.')
  if (s.scroll.kind === 'element') out.push('An inner container scrolls, not the document. Page y counts from its top.')
  if (x) out.push('The page travels sideways: vertical scroll moves panels horizontally.')
  out.push('', table([['', x ? 'x' : 'y', x ? 'width' : 'height', 'section', ''], ...s.sections.map(q => [q.handle, x ? q.x : q.y, x ? q.width : q.height, q.label, q.note])]))
  const o = s.overview; out.push('', `overview  ${o.file}  (${o.width}x${o.height}, at ${o.scale} scale${o.moments ? '; grey 1/4 tags are moments of a scroll-driven section' : ''})`)
  if (o.unseen?.length) out.push(`Not photographed, too slow to scroll to: ${o.unseen.join(' ')}. Use "magpie look <handle>".`)
  out.push(...(s.notes || []), 'next: magpie look <handle>   |   magpie look <handle> --facts   |   magpie why <handle>')
  ctx.print(out.join('\n'), s)
}
