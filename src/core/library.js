// Moves on disk, text search over them, and what counts as "taken from the source".
import { existsSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import * as csstree from 'css-tree'
import { UserError, slug } from './util.js'
import { sameShape, shapesIn } from './drawing.js'

export const FACETS = ['type', 'colour', 'space', 'composition', 'surface', 'motion', 'detail']
const FACET_ALIAS = { typography: 'type', font: 'type', color: 'colour', palette: 'colour', spacing: 'space', layout: 'composition', shadow: 'surface', depth: 'surface', animation: 'motion', details: 'detail' }
export function facetName(s) {
  const f = String(s || '').toLowerCase().trim(), r = FACET_ALIAS[f] || f
  if (!FACETS.includes(r)) throw new UserError(`"${s}" is not a facet. Use one of: ${FACETS.join(', ')}.`)
  return r
}

// ---------- storage: moves/<id>.json with demo.html and images beside it in moves/<id>/

const hash = s => createHash('sha1').update(s).digest('hex').slice(0, 16)
// Preserve existing IDs. Names written entirely in other scripts can have an empty ASCII slug.
export const moveId = name => slug(name) || `move-${hash(String(name).trim().normalize('NFC'))}`
function moveDir(store, id) {
  // Saving and removing both replace a directory tree. Require a single named child.
  if (typeof id !== 'string' || !/^\w[\w-]*$/.test(id)) throw new UserError('Invalid move ID. Choose an ID from magpie move list.')
  return path.join(store.home, 'moves', id)
}

export const listMoves = store => store.list('moves').filter(f => f.endsWith('.json')).map(f => store.read('moves', f)).sort((a, b) => FACETS.indexOf(a.facet) - FACETS.indexOf(b.facet) || a.id.localeCompare(b.id))
export function getMove(store, id) {
  const m = id && store.read('moves', `${id}.json`)
  if (m) return m
  const known = listMoves(store).map(x => x.id)
  throw new UserError(known.length ? `No move "${id ?? ''}". Known: ${known.join(', ')}` : `No moves yet. ${STARTER_HINT}`)
}
export const moveFile = (store, id, f) => path.join(moveDir(store, id), f)
export function saveMove(store, move, files) {
  const dir = moveDir(store, move.id)
  store.init(); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
  for (const [name, data] of Object.entries(files)) writeFileSync(path.join(dir, name), data)
  store.write(move, 'moves', `${move.id}.json`)
  return move
}
export function removeMove(store, id) {
  const dir = moveDir(store, id)
  getMove(store, id)
  rmSync(path.join(store.home, 'moves', `${id}.json`)); rmSync(dir, { recursive: true, force: true })
}
export const EXAMPLES = fileURLToPath(new URL('../../examples/moves', import.meta.url))
export const STARTER_HINT = `Starter moves ship with magpie: magpie move add ${EXAMPLES}/*.json`
/** Where a move came from, for counting how much one source supplies. Null for general knowledge. */
export const sourceOf = m => { try { return m.source?.url ? new URL(m.source.url).hostname.replace(/^www\./, '') || m.source.ref || m.source.url : m.source?.ref || null } catch { return m.source.url } }

/** Shortens text to whole sentences. If even the first is too long it drops the reason ("…, because") or stays as it is; it never cuts mid-thought. */
export function whole(s, n) {
  const all = String(s || '').trim().split(/(?<=[.!?])\s+(?=["“'A-Z])/); let out = all[0]
  for (const x of all.slice(1)) { if (out.length + x.length + 1 > n) break; out += ' ' + x }
  if (out.length <= n) return out
  const why = out.search(/[,;:]? because\b/); return why > 30 ? out.slice(0, why) + '.' : out
}

// ---------- css helpers

const parse = css => csstree.parse(css, { parseCustomProperty: false, onParseError() {} })
export const normValue = v => String(v).trim().toLowerCase().replace(/\s+/g, ' ').replace(/\s*([,()/])\s*/g, '$1').replace(/(^|[^\d.])0\.(\d)/g, '$1.$2').replace(/['"]/g, '')
/** Flat list of rules: {selector, at:[…], decls:[{prop, value, important}]}. Keyframe steps are listed with at:['@keyframes x']. */
export function rules(css) {
  const out = [], walk = (list, at, parent) => {
    list.forEach(n => {
      if (n.type === 'Atrule') {
        const name = `@${n.name}${n.prelude ? ' ' + csstree.generate(n.prelude) : ''}`
        if (!n.block) return
        if (n.block.children.some(c => c.type === 'Declaration')) out.push(rule(parent && n.name !== 'font-face' ? parent : name, at.concat(parent ? [name] : []), n.block))
        walk(n.block.children, [...at, name], parent)
      } else if (n.type === 'Rule') {
        let s = csstree.generate(n.prelude)
        if (parent) s = s.includes('&') ? s.replaceAll('&', parent) : `${parent} ${s}`
        out.push(rule(s, at, n.block)); walk(n.block.children, at, s)
      }
    })
  }
  const rule = (selector, at, block) => ({ selector, at, decls: block.children.toArray().filter(d => d.type === 'Declaration').map(d => ({ prop: d.property.startsWith('--') ? d.property : d.property.toLowerCase(), value: csstree.generate(d.value).trim(), important: !!d.important })) })
  walk(parse(css).children, [], null)
  return out.filter(r => r.decls.length)
}

// ---------- names: is a class or variable name anyone would pick, or this site's own?

const PLAIN = new Set(('a about accent action actions active aside author back background badge band bar base bg big block blog body bold border bottom box brand btn button caption card cards cell center centre circle clearfix close col cols color colour column columns container content copy core cta current customer customers dark data date day default desc description details dialog display divider done dot down drop dropdown ease effect empty end even eyebrow fade feature featured features field first fixed flex font foot footer form frame front full gap global grid group half head header heading height hero hidden home hover icon icons image images img in info ink inline inner input intro is item items js kicker label large last layout lead left light line link links list lite lg logo logos main mark mask max md media menu meta min mobile modal motion move muted name nav navbar navigation next no none note number odd on open out outer overlay padding page panel paragraph parent picture plan plans pop post prev price pricing primary product products quote radius ratio read ref right root round row rows rule scroll search secondary section selected shadow shape show side sidebar simple size slide slider slot sm small soft space spacer split square stack star start stat stats status step sticky strong style sub subtitle surface svg tab table tabs tag team testimonial text theme time title toggle tone tool top track tracking type ui up url value video view visible visual wide width with wrap wrapper x xl xs y z can scroll scrolling canvas graph marquee stage tile tiles medium thin black white grey gray red green blue orange yellow purple pink hide showing skip visually only trigger glow offset delay duration speed count total index start stop middle alt default reverse vertical horizontal page single double wrapping holder region area zone cover photo avatar person name member story stories news event events article articles post posts social share download store app apps web site email phone address map location partner partners client clients company press career careers job jobs service services solution solutions case study studies demo free trial faq question answer accordion carousel gallery grid modal popup tooltip toast alert message chat form submit send input select option check checkbox radio switch').split(' '))
const UTILITY = /[:[\]!/%@.]|^-?(m|p)[trblxyse]?-|^(w|h|min|max|gap|size|top|left|right|bottom|inset|z|order|col|row|grid|flex|text|font|leading|tracking|bg|border|rounded|shadow|opacity|ring|fill|stroke|overflow|object|items|justify|content|self|place|space|divide|transition|duration|ease|delay|animate|scale|rotate|translate|origin|cursor|select|pointer|aspect|line|sr|not|list|table|underline|uppercase|align|whitespace|break|from|to|via|backdrop|blur|decoration|outline|no|shrink|grow|touch|tabular|visually|basis|start|end|columns|float|clear|resize|snap|scroll|will|antialiased|subpixel|truncate|line-clamp|hyphens|caret|accent|appearance|isolate|static|fixed|absolute|relative|sticky|hidden|block|contents|normal|italic|filter|invert|saturate|contrast|brightness|grayscale|sepia|mix|perspective|starting|motion|group|peer|dark|light|max|min|size|field|wrap|mask|inline|table|first|last|odd|even)(-|$)/
/** Variables that ship with frameworks and libraries. */
const SHIPPED = /^--(tw|bs|radix|swiper|wp|framer|mantine|chakra|mui|lightningcss|default|animate|ease|color-(gray|slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)|container|text|font|leading|tracking|radius|blur|breakpoint|aspect|perspective|shadow|inset-shadow|drop-shadow|spacing|fa|plyr|splide|leaflet|tweet|shiki|docsearch|vh|vw|rs|sb|geist)(-|$)/
export function distinctiveName(name) {
  if (SHIPPED.test(name)) return false
  const n = name.replace(/^-+/, '')
  if (n.length < 4 || (!name.startsWith('--') && UTILITY.test(n))) return false
  const parts = n.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (parts.length === 1) return /\d/.test(n) && /[a-z]/i.test(n) && n.length >= 6
  return !parts.every(p => PLAIN.has(p) || /^\d+$/.test(p) || p.length === 1)
}

// ---------- what a document literally contains

export const words = s => String(s).toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu) || []
const decode = s => s.replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&(quot|#34);/g, '"').replace(/&(apos|#39|rsquo);/g, "'")
/** Static facts, read from HTML text without a browser. */
export function facts(html) {
  const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n')
  const comments = [...html.matchAll(/<!--([\s\S]*?)-->/g)].map(m => m[1]), noCss = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
  const attr = (n, src = noCss) => [...src.matchAll(new RegExp(`[\\s"']${n}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'gi'))].map(m => decode(m[2] ?? m[3]))
  const inline = attr('style').join(';'), allCss = css + ';' + inline
  const urls = [...allCss.matchAll(/url\(\s*(["']?)([\s\S]*?)\1\s*\)/gi)].map(m => m[2]).concat(attr('src'), attr('srcset').flatMap(s => s.startsWith('data:') ? [s] : s.split(',').map(x => x.trim().split(/\s+/)[0])), attr('poster'), [...noCss.matchAll(/<(?:link|image|use)\b[^>]*?\bhref\s*=\s*["']([^"']+)/gi)].map(m => m[1])).filter(Boolean)
  const blocks = decode(noCss.replace(/<\/?(?:a|b|i|em|strong|span|small|sup|sub|code|mark|time|br|wbr)\b[^>]*>/gi, m => /^<br/i.test(m) ? ' ' : '').replace(/<[^>]+>/g, '\n')).split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
  return {
    css, blocks, comments,
    classes: new Set(attr('class').flatMap(c => c.split(/\s+/)).concat(attr('id')).filter(Boolean)),
    vars: new Set(allCss.match(/--[a-zA-Z][\w-]*/g) || []),
    fonts: new Set([...css.matchAll(/@font-face\s*\{([^}]*)\}/gi)].map(m => /font-family\s*:\s*["']?([^;"']+)/i.exec(m[1])?.[1].trim().toLowerCase()).filter(Boolean)),
    families: new Set([...allCss.matchAll(/font(?:-family)?\s*:\s*([^;}]+)/gi)].flatMap(m => m[1].split(',')).map(f => f.replace(/^.*?\d\S*\s+/, '').replace(/["'!]|important/g, '').trim().toLowerCase()).filter(f => f && !/[()\d/]/.test(f))),
    data: new Set(urls.filter(u => u.startsWith('data:')).map(hash)), urls: urls.filter(u => !u.startsWith('data:') && !u.startsWith('#')),
    embedded: urls.filter(u => /^data:(font|application\/(x-)?font|image\/(?!svg))/i.test(u)).map(u => u.slice(5, u.indexOf(';'))),
  }
}
export const shingles = (ws, k) => { const s = new Map(); for (let i = 0; i + k <= ws.length; i++) s.set(ws.slice(i, i + k).join(' '), i); return s }

/** Anything in a demo that came literally from the source. files: its SVG files, as text. Returns plain sentences; empty means clean. */
export function leaks(demoHtml, sourceHtmls, { url, files = [] } = {}) {
  const d = facts(demoHtml), sources = sourceHtmls.map(facts), out = [], q = a => a.slice(0, 5).map(x => `"${x}"`).join(', ') + (a.length > 5 ? ` and ${a.length - 5} more` : '')
  const drawn = shapesIn(demoHtml).filter(s => s.weight), theirs = drawn.length ? [...sourceHtmls, ...files].flatMap(shapesIn).filter(s => s.weight) : []
  const traced = drawn.filter(s => theirs.some(t => sameShape(s, t))).length, pics = traced || [...d.data].filter(h => sources.some(s => s.data.has(h))).length
  if (pics) out.push(`${pics} drawing${pics > 1 ? 's' : ''} or image${pics > 1 ? 's' : ''} from the source${traced ? ' (known by outline, whatever the size or colour)' : ''}`)
  for (const s of sources) {
    const grams = new Set(s.blocks.flatMap(b => [...shingles(words(b), 5).keys()])), whole = new Set(s.blocks.map(b => words(b).join(' ')).filter(b => b.split(' ').length >= 3))
    const copy = d.blocks.filter(b => whole.has(words(b).join(' ')) || [...shingles(words(b), 5).keys()].some(g => grams.has(g)))
    if (copy.length) out.push(`copy from the source: ${q(copy)}`)
    const cls = [...d.classes].filter(c => s.classes.has(c) && distinctiveName(c)); if (cls.length) out.push(`class names from the source: ${q(cls)}`)
    const vars = [...d.vars].filter(v => s.vars.has(v) && distinctiveName(v)); if (vars.length) out.push(`variable names from the source: ${q(vars)}`)
    const fam = [...d.families].filter(f => s.fonts.has(f) && !COMMON_FONTS.has(f)); if (fam.length) out.push(`the source's font: ${q(fam)}`)
  }
  const brand = url && brandOf(url)
  if (brand && brand.length > 2) { const hay = [...d.blocks, ...d.comments, ...d.classes, ...d.vars].filter(t => new RegExp(`(^|[^a-z])${brand}([^a-z]|$)`, 'i').test(t)); if (hay.length) out.push(`the source's name: ${q(hay)}`) }
  return [...new Set(out)]
}
export const brandOf = url => { try { const p = new URL(url).hostname.split('.'); return p.length < 2 ? null : p.at(-2).length <= 3 && p.length > 2 && p.at(-1).length === 2 ? p.at(-3) : p.at(-2) } catch { return null } }
export const COMMON_FONTS = new Set('inter,inter variable,inter display,intervariable,system-ui,-apple-system,blinkmacsystemfont,ui-sans-serif,ui-serif,ui-monospace,ui-rounded,sans-serif,serif,monospace,cursive,segoe ui,helvetica,helvetica neue,arial,arial black,roboto,roboto mono,roboto flex,open sans,lato,montserrat,poppins,noto sans,noto serif,source sans pro,source sans 3,source serif pro,source code pro,work sans,dm sans,dm mono,dm serif display,ibm plex sans,ibm plex mono,ibm plex serif,plus jakarta sans,manrope,nunito,raleway,ubuntu,oxygen,cantarell,geist,geist sans,geist mono,geistsans,geistmono,sf pro,sf pro text,sf pro display,sf mono,sfmono-regular,menlo,monaco,consolas,courier,courier new,liberation sans,liberation mono,liberation serif,dejavu sans,times,times new roman,georgia,palatino,garamond,charter,cambria,playfair display,merriweather,lora,space grotesk,space mono,instrument serif,instrument sans,fraunces,jetbrains mono,fira code,fira sans,apple color emoji,segoe ui emoji,segoe ui symbol,noto color emoji,inherit,initial,verdana,tahoma,trebuchet ms'.split(','))

// ---------- search: BM25 over weighted fields, light stemming, a small design thesaurus. No embeddings.

const STOP = new Set(('a an the of for to and or in on with that this these those there here is are was were be been being am it its it\'s as at by from how i me my we us our you your he she his her him who whom whose what why where want wants need needs make makes making made more most less least so very not no nor when while which than then into onto out off up down one ones like get gets got getting feel feels look looks page pages site website web screen design ' +
  'nobody anybody somebody everybody something nothing anything everything good better best nice nicer too much many few people person them they their theirs have has had should could would can cannot will shall may might must does do did done doing just some any all both each every other another same such own only also even still already yet again ever never always often about across after before beyond during through without within against along because since until if else whether though although however really quite rather almost enough way ways thing things kind sort lot lots bit say says said tell tells give gives take takes put puts go goes going come comes keep keeps let lets seem seems try use uses using used help helps show shows new').split(' '))
/** Worth searching for, but no reason for a warning on their own. */
const WEAK = new Set('over under behind between around small big large long short full first last whole content edge side line top bottom'.split(' '))
export function stem(w) {
  w = w.replace(/['’]s$/, '').replace(/colour/, 'color').replace(/centre/, 'center').replace(/^gr[ea]ys?$/, 'grey')
  if (w.length > 4) w = w.replace(/ies$/, 'y').replace(/(us|ss|sh|ch|x)es$/, '$1').replace(/([^su])s$/, '$1'); else w = w.replace(/([^su])s$/, '$1')
  if (w.length > 5) w = w.replace(/(?:ation|ing|ed|ly|ment|ness)$/, '').replace(/([bdgmnprt])\1$/, '$1')
  return w.length > 3 ? w.replace(/e$/, '') : w
}
const terms = s => words(String(s || '').replace(/[-_/]/g, ' ')).filter(w => !STOP.has(w)).map(stem).filter(w => !STOP.has(w))
const THESAURUS = ['type typography font lettering heading headline title text wordmark', 'subtitle subheading explanation description lead paragraph sentence', 'color palette hue accent tint tone', 'space spacing whitespace padding margin gap rhythm density breathing airy', 'motion animation transition entrance reveal easing stagger movement load fade appear', 'shadow elevation depth height layer float raise lift', 'composition layout grid alignment align column structure arrangement', 'hierarchy emphasis priority important focus attention prominent obvious main primary pointer first eye next', 'card box panel tile container border', 'button cta action click', 'table row list schedule agenda programme dates scan', 'calm quiet restrained minimal subtle understated', 'crowded busy cluttered noisy messy cramped', 'generic bland boring plain template', 'group grouping proximity cluster section', 'hero landing intro opening', 'premium refined polished crafted expensive', 'dropdown menu popover modal toast tooltip overlay'].map(l => l.split(' ').map(stem))
const WEIGHTS = { note: 4, name: 3, claim: 2.5, facet: 2, effect: 2, knobs: 1, source: 0.7, fails: 0.3 }
const fieldsOf = m => ({ note: m.note, name: `${m.name} ${m.id}`, claim: m.claim, facet: m.facet, effect: m.effect, knobs: (m.knobs || []).map(k => `${k.name} ${k.note || ''}`).join(' '), source: sourceOf(m), fails: m.fails })

/** Ranked moves: [{move, score, matched:[words], caution}]. caution: the need touches the move's own failure condition. */
export function search(moves, need, { facet, n = 5 } = {}) {
  const docs = moves.filter(m => !facet || m.facet === facet).map(m => { const f = Object.fromEntries(Object.entries(fieldsOf(m)).map(([k, v]) => [k, terms(v)])); return { m, f } })
  if (!docs.length) return []
  const avg = Object.fromEntries(Object.keys(WEIGHTS).map(k => [k, docs.reduce((s, d) => s + d.f[k].length, 0) / docs.length || 1]))
  const raw = [...new Set(words(need).filter(w => !STOP.has(w)))], ask = raw.map(w => ({ w, t: stem(w) })).filter(a => !STOP.has(a.t))
  const q = new Map(ask.map(({ t }) => [t, 1]))
  for (const { t } of ask) for (const g of THESAURUS) if (g.includes(t)) for (const s of g) if (!q.has(s)) q.set(s, 0.3)
  const df = t => docs.filter(d => Object.entries(d.f).some(([k, ts]) => k !== 'fails' && ts.includes(t))).length
  return docs.map(({ m, f }) => {
    let score = 0; const hit = new Set()
    for (const [t, w] of q) {
      let tf = 0
      for (const [k, weight] of Object.entries(WEIGHTS)) { const c = f[k].filter(x => x === t).length; if (c) tf += weight * c / (0.4 + 0.6 * f[k].length / avg[k]) }
      if (!tf) continue
      if (w === 1) hit.add(t)
      const k = df(t); score += w * Math.log(1 + (docs.length - k + 0.5) / (k + 0.5)) * tf * 2.2 / (tf + 1.2)
    }
    const coverage = ask.length ? hit.size / ask.length : 0
    // Someone said in their own words why this mattered: that outranks a text match of similar strength.
    score *= (0.5 + 0.5 * coverage) * (m.note ? 1.25 : 1)
    // Words of the need that appear only where the move says it fails.
    const caution = ask.filter(a => !WEAK.has(a.w) && f.fails.includes(a.t) && !['note', 'name', 'claim', 'effect', 'facet'].some(k => f[k].includes(a.t))).map(a => a.w)
    return { move: m, score, matched: ask.filter(a => hit.has(a.t)).map(a => a.w), caution: caution.length ? caution : null }
  }).filter(r => r.score > 0.05).sort((a, b) => b.score - a.score || (b.move.note ? 1 : 0) - (a.move.note ? 1 : 0)).slice(0, n)
}
