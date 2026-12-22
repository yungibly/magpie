// Clears what stands in front of the page: consent banners, sign-up pop-ups, loading screens.
// Always the least committal way out: reject, then close, then hide. Never accepts, never types anything.
import { sleep } from './util.js'

function sweepOverlays({ whole }) {
  const REJECT = /\b(reject|decline|deny|refuse|disagree|opt[- ]?out)\b|\b(only|just|strictly)\s+(necessary|essential|required)|\b(necessary|essential|required)(\s+cookies)?\s+only|continue without|without accepting|no,? thanks|not now|maybe later|ablehnen|nur (notwendige|erforderliche|essenzielle)|refuser|continuer sans|rechazar|solo (las )?necesarias|rifiuta|weiger|alleen noodzakelijke|avvisa|neka|odrzuć|recusar|rejeitar|拒否|拒绝|거부/i
  const CLOSE = /^(close|dismiss|hide|got it, close|[×✕✖xX]|schlie(ß|ss)en|fermer|cerrar|chiudi|sluiten|stäng|fechar|閉じる|关闭)(\b|$)/i
  const CONSENT = /cookie|consent|gdpr|ccpa|tracking technolog|privacy (choices|preferences|settings)|datenschutz|données personnelles/i
  const PROMO = /subscribe|newsletter|sign up|join (our|the)|% off|discount|your (region|country|location)|choose (a|your) (language|country|region)/i
  const vw = innerWidth, vh = innerHeight
  const all = []; const dig = r => { for (const e of r.querySelectorAll('*')) { all.push(e); if (e.shadowRoot) dig(e.shadowRoot) } }; dig(document)
  const shown = e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 8 && r.height > 8 && r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw && c.visibility === 'visible' && +c.opacity > 0.05 && c.display !== 'none' }
  const words = e => (e.innerText || e.shadowRoot?.textContent || e.textContent || '').replace(/\s+/g, ' ').trim()
  const name = e => [words(e), e.getAttribute('aria-label'), e.title, e.value].filter(Boolean).map(s => s.trim())
  const inTree = (a, b) => { for (let n = b; n; n = n.parentNode || n.host) if (n === a) return true; return false }
  const said = words(document.body).length
  // A closed dialog often keeps its full-size wrapper and only shrinks, clips or fades what is in it, so boxes say nothing: ask the
  // browser whether any of its words can be pointed at on the screen, with nothing solid in front.
  const fade = e => { let o = 1; for (let n = e; n; n = n.parentElement || n.getRootNode().host) o *= +getComputedStyle(n).opacity; return o }
  const solid = e => { const c = getComputedStyle(e).backgroundColor, a = /^(rgba|.*\/)/.test(c) ? parseFloat(c.match(/([\d.]+)%?\)$/)?.[1]) / (c.endsWith('%)') ? 100 : 1) : 1; return (/^(IMG|VIDEO|CANVAS)$/.test(e.tagName) || a > 0.5) && fade(e) > 0.5 }
  const onScreen = e => {
    const range = document.createRange(), texts = [], go = n => { for (const k of (n.shadowRoot || n).childNodes) { if (texts.length > 80) return; if (k.nodeType === 3 && k.data.trim()) texts.push(k); else if (k.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(k.tagName)) go(k) } }; go(e)
    return texts.some(t => {
      const by = t.parentElement || t.parentNode.host; if (!shown(by) || fade(by) < 0.05) return false; range.selectNodeContents(t)
      let at = by; while (at !== e && at.parentElement && getComputedStyle(at).pointerEvents === 'none') at = at.parentElement
      return [...range.getClientRects()].slice(0, 8).some(r => { if (r.width < 3 || r.height < 5) return false; const hits = at.getRootNode().elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2), me = hits.findIndex(h => at.contains(h)); return me >= 0 && !hits.slice(0, me).some(solid) })
    })
  }
  let layers = whole ? [document.body] : all.filter(e => {
    if (/^(HTML|BODY|HEADER|NAV|MAIN|IFRAME)$/.test(e.tagName)) return false
    const c = getComputedStyle(e), floats = /fixed|sticky/.test(c.position) || (c.position === 'absolute' && +c.zIndex >= 100), dialog = e.matches('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]')
    if (!(floats || dialog) || !shown(e) || e.querySelector('nav,main,header,footer') || e.closest('nav,header')) return false
    const t = words(e); if (!t || t.length > 3500 || (!dialog && t.length > said * 0.4 && !CONSENT.test(t))) return false // some sites keep the whole page in one fixed layer
    const r = e.getBoundingClientRect(), consent = CONSENT.test(t) || CONSENT.test(e.id + ' ' + e.className)
    const promo = (dialog || floats) && r.width * r.height > vw * vh * 0.05 && (e.querySelector('input[type=email]') || (dialog && (PROMO.test(t) || e.getAttribute('aria-modal') === 'true')))
    e.__mpWhat = consent ? 'cookie banner' : 'pop-up'
    return (consent || promo) && onScreen(e)
  })
  layers = layers.filter(e => !layers.some(o => o !== e && inTree(o, e)))
  const done = []
  for (const e of layers) {
    const btns = all.filter(b => b.matches('button,a,[role=button],input[type=button],input[type=submit]') && inTree(e, b) && shown(b) && !(b.tagName === 'A' && /^https?:/.test(b.getAttribute('href') || '')))
    const pick = btns.find(b => name(b).some(n => n.length < 60 && REJECT.test(n))) || btns.find(b => name(b).some(n => CLOSE.test(n)))
    const what = e.__mpWhat || 'cookie banner'
    if (pick) { const n = name(pick)[0] || 'close'; pick.click(); done.push({ what, said: words(e).slice(0, 40), how: `pressed "${n.slice(0, 30)}"` }) }
    if (!whole) { e.setAttribute('data-mp-overlay', what); if (!pick) done.push({ what, said: words(e).slice(0, 40), how: 'hidden, because it offered no way to refuse' }) }
  }
  return done
}
/** Anything still showing after its button was pressed is hidden, and scroll locks are lifted. */
function hideLeft() {
  let n = 0
  const dig = r => { for (const e of r.querySelectorAll('*')) { if (e.hasAttribute('data-mp-overlay') && e.getClientRects().length) { e.style.setProperty('display', 'none', 'important'); n++; e.removeAttribute('data-mp-overlay') } if (e.shadowRoot) dig(e.shadowRoot) } }; dig(document)
  if (n) for (const e of [document.documentElement, document.body]) if (/hidden|clip/.test(getComputedStyle(e).overflowY) && e.scrollHeight > innerHeight * 1.2) e.style.setProperty('overflow-y', 'auto', 'important')
  return n
}

/** Returns what was cleared: [{what, said, how}]. */
export async function clearOverlays(page) {
  const done = await page.evaluate(sweepOverlays, { whole: false }).catch(() => [])
  // Some consent tools live in their own iframe.
  for (const f of page.frames()) {
    if (f === page.mainFrame() || !/consent|cookie|privacy|sp_message|cmp|onetrust|trustarc|didomi/i.test(f.url())) continue
    const el = await f.frameElement().catch(() => null); if (!el || !(await el.isVisible().catch(() => false))) continue
    const r = await f.evaluate(sweepOverlays, { whole: true }).catch(() => [])
    done.push(...(r.length ? r : [{ what: 'cookie banner', how: 'hidden (in an iframe)' }]))
    await sleep(500); await el.evaluate(e => { if (e.isConnected) e.setAttribute('data-mp-overlay', 'cookie banner') }).catch(() => {})
  }
  if (done.length) { await sleep(700); await page.evaluate(hideLeft).catch(() => 0) }
  return done
}

/** Waits for a loading screen that covers the page. Returns 'none' | 'gone' | 'stuck'. */
export async function waitForLoader(page, { limit = 40000 } = {}) {
  const there = () => page.evaluate(() => [...document.querySelectorAll('[id],[class]')].some(e => {
    if (!/(^|[\s_-])(pre-?)?load(er|ing)([\s_-]|$)|preload(er)?|splash|loading-?screen/i.test(e.id + ' ' + (e.className?.baseVal ?? e.className))) return false
    const c = getComputedStyle(e), r = e.getBoundingClientRect()
    return /fixed|absolute/.test(c.position) && c.display !== 'none' && c.visibility === 'visible' && +c.opacity > 0.05 && r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9 && r.top < innerHeight * 0.5 && r.bottom > innerHeight * 0.5
  })).catch(() => false)
  if (!(await there())) return 'none'
  for (const t0 = Date.now(); Date.now() - t0 < limit;) { await sleep(300); if (!(await there())) { await sleep(900); return 'gone' } }
  return 'stuck'
}
