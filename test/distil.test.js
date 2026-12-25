import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import os from 'node:os'
import path from 'node:path'
import { Store } from '../src/core/store.js'
import { connect, privateBrowser } from '../src/core/browser.js'
import { fold, parseSheets, specificity } from '../src/core/distil-css.js'
import { simplifyCalc, plain } from '../src/core/distil-emit.js'
import { parseClass } from '../src/core/distil-names.js'
import { channels, explain, gather, rolling } from '../src/core/distil-facts.js'
import { codeSize, fontNames, withFonts } from '../src/core/distil-check.js'
import { beside, capture, unmatte } from '../src/core/distil-capture.js'
import { KEEP_SOURCE, regain } from '../src/core/distil-keep.js'
import { PHASE_SOURCE } from '../src/core/distil-phase.js'
import { fetcher } from '../src/core/distil-assets.js'
import { condText, tidyMedia } from '../src/core/distil-build.js'
import { kinship, sizeOf } from '../src/core/distil-pictures.js'
import { lost, sayLost } from '../src/core/distil-lost.js'
import { compare } from '../src/core/image.js'
import { LIB_SOURCE } from '../src/core/distil-page.js'
import { changedCells, better, asGood } from '../src/core/distil-lab.js'
import { UserError, steady } from '../src/core/util.js'
import { settle } from '../src/core/page.js'
import { openAt } from '../src/core/render.js'
import { follow } from '../src/core/distil-turn.js'
import { tidyValue } from '../src/core/distil-build.js'
import { refused } from './fixtures/distil/accepts.mjs'
import sharp from 'sharp'

const here = p => fileURLToPath(new URL(p, import.meta.url)), home = mkdtempSync(path.join(os.tmpdir(), 'magpie-distil-')), store = new Store(home)
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }
const drawn = (body, w = 1600, h = 900) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1600 900">${body}</svg>`)).flatten({ background: '#fff' }), still = async s => sharp(await s.png({ compressionLevel: 1 }).toBuffer())
const boats = await still(drawn(`<linearGradient id="a" x2="0" y2="1"><stop stop-color="#f3c78a"/><stop offset="1" stop-color="#3f6f8f"/></linearGradient><path fill="url(#a)" d="M0 0h1600v900H0z"/>${[0, 1, 2, 3, 4].map(i => `<path fill="${['#7a2e2a', '#214b5e', '#e9e2d0', '#30402c', '#b8562f'][i]}" d="M${120 + i * 290} ${520 + (i * 67) % 160}h210l-40 70h-130z"/><path stroke="#1c1c1c" stroke-width="5" d="M${220 + i * 290} ${520 + (i * 67) % 160}v-${180 + i * 30}"/>`).join('')}`))
const tower = await still(drawn('<path fill="#1d2430" d="M0 0h1600v900H0z"/><path fill="#d9d4c5" d="M980 120h180l60 780H920z"/><circle cx="1070" cy="90" r="60" fill="#f2d14b"/>'))
const made = { large: () => boats.clone().jpeg({ quality: 92 }), small: () => boats.clone().resize(320, 180).jpeg({ quality: 80 }), part: () => boats.clone().extract({ left: 240, top: 270, width: 960, height: 540 }).resize(800, 450).jpeg({ quality: 88 }), tower: () => tower.clone().resize(1200, 675).jpeg({ quality: 88 }) }
const server = createServer(async (q, r) => { const pic = made[/made\/(\w+)\.jpg/.exec(q.url)?.[1]]; if (pic) { const b = await pic().toBuffer(); r.writeHead(200, { 'content-type': 'image/jpeg' }); return r.end(b) }
  const f = here('./fixtures/distil/' + path.basename(q.url)); if (!existsSync(f)) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] }); r.end(readFileSync(f)) })
const slow = +process.env.MAGPIE_SLOW > 1 ? { NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import=${new URL('./fixtures/distil/slow.mjs', import.meta.url).href}` } : {} // MAGPIE_SLOW=6 holds the CPU back throughout
const fairHome = path.join(home, 'fair'), pileHome = path.join(home, 'pile'), printsHome = path.join(home, 'prints'), freshHome = path.join(home, 'fresh'), slideHome = path.join(home, 'slide'), faresHome = path.join(home, 'fares'), brokenHome = path.join(home, 'broken'), lampHome = path.join(home, 'lamp'), run = (...args) => runIn(home, ...args), runIn = (at, ...args) => new Promise((ok, no) => {
  const p = spawn(process.execPath, [here('../bin/magpie.js'), ...args], { env: { ...process.env, ...slow, MAGPIE_HOME: at } }); let out = '', err = ''
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d }); p.on('close', code => code ? no(new Error(`magpie ${args[0]} failed: ${err || out}`)) : ok(out))
})
const ref = 'tide', file = f => path.join(home, 'refs', ref, f)
const HOMES = [fairHome, pileHome, printsHome, freshHome, slideHome, faresHome, brokenHome, lampHome]
let took, draft, fair, teas, second, menu, prints, piers, again, fares, slide, note, broken, swapped, lamp

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  // Mostly waiting, so the other pages are taken alongside, each in a browser of its own.
  fair = runIn(fairHome, 'take', `http://127.0.0.1:${server.address().port}/fair.html`, '--select', '#fair', '--as', 'fair', '--widths', '1200,600', '--note', 'the lamps', '--json'); fair.catch(() => {})
  teas = runIn(pileHome, 'take', `http://127.0.0.1:${server.address().port}/pile.html`, '--select', '#teas', '--as', 'teas', '--widths', '1200', '--json'); teas.catch(() => {})
  second = teas.then(() => runIn(pileHome, 'take', '#second', '--as', 'second', '--widths', '1200', '--json')); second.catch(() => {}) // the page is still open, and scrolled
  menu = second.then(() => runIn(pileHome, 'take', '#menu', '--as', 'menu', '--widths', '1200,600', '--json')); menu.catch(() => {})
  prints = teas.then(() => runIn(printsHome, 'take', `http://127.0.0.1:${server.address().port}/gallery.html`, '--select', '#prints', '--as', 'prints', '--widths', '1200,900,600', '--json')); prints.catch(() => {})
  piers = runIn(freshHome, 'take', `http://127.0.0.1:${server.address().port}/fresh.html`, '--select', '#piers', '--as', 'piers', '--widths', '1200,600', '--json'); piers.catch(() => {})
  again = piers.then(r => runIn(freshHome, 'take', JSON.parse(r).handle, '--as', 'again', '--widths', '600', '--json')); again.catch(() => {})
  swapped = again.then(readTwice); swapped.catch(() => {})
  slide = runIn(slideHome, 'take', `http://127.0.0.1:${server.address().port}/slide.html`, '--select', '#slide', '--as', 'slide', '--widths', '1200,768,390', '--json'); slide.catch(() => {})
  note = slide.then(() => runIn(slideHome, 'take', '#note', '--as', 'note', '--widths', '1200,390', '--json')); note.catch(() => {})
  fares = runIn(faresHome, 'take', `http://127.0.0.1:${server.address().port}/fresh.html`, '--select', '#fares', '--as', 'fares', '--widths', '1200,600').then(() => 'taken', e => e.message)
  broken = fares.then(() => runIn(brokenHome, 'take', `http://127.0.0.1:${server.address().port}/fresh.html#broken`, '--select', '#piers', '--as', 'broken', '--widths', '600')).then(() => 'taken', e => e.message)
  took = JSON.parse(await run('take', `http://127.0.0.1:${server.address().port}/tide.html`, '--select', '#almanac', '--as', ref, '--widths', '1200,600', '--json')); draft = readFileSync(file('draft.html'), 'utf8')
  lamp = runIn(lampHome, 'take', `http://127.0.0.1:${server.address().port}/row.html`, '--select', '#middle', '--as', 'lamp', '--widths', '1200', '--json'); lamp.catch(() => {})
})
after(async () => { await Promise.all([home, ...HOMES].map(h => runIn(h, 'close').catch(() => {}))); server.close(); rmSync(home, { recursive: true, force: true }) })

test('a draft looks like the section at every width, and the reference keeps to its contract', () => {
  for (const s of took.scores) assert.ok(s.structure > 0.99, `${s.width}: ${s.structure}`)
  const r = store.ref(ref)
  assert.deepEqual(r.widths, [1200, 600]); assert.deepEqual(Object.keys(r.shots).sort(), ['1200', '600']); for (const f of Object.values(r.shots)) assert.ok(existsSync(file(f)))
  assert.equal(r.draft, 'draft.html'); assert.equal(r.clean, null); assert.deepEqual(r.decisions, [])
  assert.ok(r.omitted.some(o => /canvas/.test(o.what)), 'says that the canvas is a still')
  for (const s of took.scores) assert.equal(s.still ?? null, null, `the canvas keeps its transparency at ${s.width}`)
  assert.equal((draft.match(/data-ref-root/g) || []).length, 1)
})

test('a draft keeps what the author wrote rather than what the browser computed', () => {
  for (const s of ['clamp(30px, 5vw, 56px)', 'repeat(3, minmax(0, 1fr))', 'text-wrap: balance', '@container deck (max-width: 620px)', 'var(--gutter)', 'max-width: 46ch', 'Harbour&nbsp;notes', 'line-height: 1.4']) assert.ok(draft.includes(s), `missing: ${s}`)
  assert.match(draft, /:root \{[^}]*--gutter: 20px;[\s\S]*?@media \(min-width: 900px\) \{\s*--gutter: 48px;/)
  assert.ok(draft.includes('#b9cbd0') && !/color: red/.test(draft), 'layers win in the order the page declares them')
  assert.match(draft, /body \{[^}]*background: (var\(--ink\)|#0c1a24)/, 'the colour behind the section comes along')
  assert.match(draft, /<b[^>]*>low<\/b>\n<span/, 'line breaks in preformatted text survive')
})

test('a draft leaves out what nobody sees', () => {
  for (const s of ['<script', 'data-track', 'data-mp', 'Only shown on request', 'Nobody can see', '--unused', ':hover', 'http://', 'almanac__spacer', '--leading', '<div>\n']) assert.ok(!draft.includes(s), `should not contain: ${s}`)
  for (const s of ['float', 'position: static', 'transform: none', 'min-height', 'order: 0', '#345', '40px;\n  font-weight', 'line-height: 1.2']) assert.ok(!draft.includes(s), `does nothing here: ${s}`)
  const size = codeSize(draft); assert.ok(size.declarations < took.code.source.declarations * 0.9, `${size.declarations} against ${took.code.source.declarations}`)
  assert.ok(readdirSync(file('assets')).some(f => /^canvas/.test(f)) && readdirSync(file('assets')).some(f => /\.svg$/.test(f)))
})

test('the live page is given back at its own size, held still and unmarked', async () => {
  const s = store.session(), b = await connect(store)
  try {
    const p = await b.page(s), now = await p.evaluate(() => ({ width: innerWidth, height: innerHeight, marks: document.querySelectorAll('[data-mp-off],#mp-off,#mp-only').length }))
    assert.deepEqual(now, { ...s.viewport, marks: 0 })
  } finally { await b.disconnect() }
})

test('a section the site draws anew at another width stays one section, part by part, and keeps its handle', async () => {
  const took = JSON.parse(await piers), html = readFileSync(path.join(freshHome, 'refs', 'piers', 'draft.html'), 'utf8')
  for (const s of took.scores) assert.ok(s.structure > 0.99, `${s.width}: ${s.structure}`)
  for (const t of ['The long pier', 'The short pier', 'The floating pier', 'Tap a pier']) assert.equal(html.split(t).length - 1, 1, t)
  assert.equal(html.split('display: none').length - 1, 1, 'only the line that is there at one width comes and goes')
  const twice = JSON.parse(await again); assert.equal(twice.handle, took.handle); assert.equal(twice.title, took.title)
})

test('a section that says something else at another width is not taken for the same one', async () => {
  assert.match(await fares, /The section disappeared at 600px: the site renders different markup there\. Try fewer widths, e\.g\. --widths 1200, or take its parent\./)
  const s = new Store(faresHome), b = await connect(s); try { const p = await b.page(s.session()); assert.match(await p.evaluate(() => document.getElementById('fares').getAttribute('data-mp') || ''), /^[se]\d+$/, 'back at its own width it has its handle again') } finally { await b.disconnect() }
})

test('a page that breaks on the way is not taken for another layout', async () => {
  const said = await broken; assert.match(said, /The section disappeared at 600px, and it did not come back at \d+px: the page itself has changed\. It now begins with "Something went wrong The ferryman has been told\."\. Open it again and take the section once more: magpie open 'http/); assert.doesNotMatch(said, /renders different markup/)
})

/** The section is replaced in the middle of a width: once, and then each time. */
async function readTwice() {
  const s = new Store(freshHome), session = s.session(), b = await connect(s)
  try {
    const p = await b.page(session), shot = p.screenshot.bind(p), h = await p.evaluate(() => { const e = document.getElementById('crossing'); if (!e.dataset.mp) e.dataset.mp = 's77'; return e.dataset.mp }); let n = 0, swap = k => k === 1
    p.screenshot = async (...a) => { if (swap(++n)) await p.evaluate(() => draw('crossing')); return shot(...a) }
    const m = await capture(p, h, { widths: [1200, 600], session, store: s }), ids = m.snaps.map(s => s.nodes.map(n => n.id).join()); assert.ok(n > 2, 'the first width was photographed twice'); assert.equal(ids[0], ids[1]); assert.equal(m.snaps.length, 2)
    // Where it never ends, that is said.
    await p.setViewportSize(session.viewport); await settle(p); assert.ok(await regain(p, h)); swap = () => true
    await assert.rejects(capture(p, h, { widths: [600], session, store: s }), e => e instanceof UserError && /^The site puts a new copy of the section in its place again and again at 600px/.test(e.message))
  } finally { await b.disconnect() }
}
test('a section that is replaced between measuring and photographing is read again', () => swapped)

test('the parts of a copy are recognised by what they say, then by their kind', async () => {
  const b = await privateBrowser(), card = (name, text, more = '') => `<li class="card${more}"><b>${name}</b><i>${text}</i></li>`, list = (...l) => `<ul class="rack">${l.join('')}</ul>`, rack = list(card('Oars', '12 left'), card('Ropes', '3 left'), card('Lamps', 'none left'))
  try {
    const p = await b.newPage(), swap = async (from, to, how = '') => { await p.setContent(`<main><nav class="rack"><b>Oars</b></nav>${from}</main>`); await p.evaluate(`window.__mpLib = ${LIB_SOURCE}; window.__mpPhase = ${PHASE_SOURCE}; window.__mpKeep = ${KEEP_SOURCE}`)
      return p.evaluate(([to, how]) => { const old = document.querySelector('main').lastElementChild, L = window.__mpLib, K = window.__mpKeep, s = '[data-mp="s4"]', d = document.createElement('div'); old.dataset.mp = 's4'; old.querySelectorAll('b').forEach((e, i) => { e.dataset.mp = `e${i}` }); L.snap(old); K.note(s)
        d.innerHTML = to; const e = how === 'clone' ? old.cloneNode(true) : d.firstElementChild; old.replaceWith(e); const was = K.here(s), ok = K.back(s); if (ok) K.ready(s)
        return ok && !was && K.here(s) && [...e.querySelectorAll('b')].map(x => `${x.textContent} ${L.idOf(x)} ${x.dataset.mp || '-'}`).join(', ') }, [to, how]) }
    const same = 'Oars 2 e0, Ropes 5 e1, Lamps 8 e2'; assert.equal(await swap(rack, rack), same); assert.equal(await swap(rack, rack, 'clone'), same)
    assert.equal(await swap(rack, list(card('Lamps', 'none left'), card('Oars', '12 left'), card('Ropes', '3 left'))), 'Lamps 8 e2, Oars 2 e0, Ropes 5 e1')
    assert.equal(await swap(rack, list(card('Oars', '11 left'), card('Ropes', '2 left', ' is-active'), card('Lamps', 'none left'))), same)
    assert.match(await swap(rack, list(card('Bells', 'two left'), card('Oars', '12 left'), card('Ropes', '3 left'), card('Lamps', 'none left'))), /^Bells \d\d -, Oars 2 e0, Ropes 5 e1, Lamps 8 e2$/)
    assert.equal(await swap(rack, list(card('Harbour', 'opens at six'), card('Market', 'on the quay'), card('Church', 'up the hill'))), false)
    assert.equal(await swap('<ul class="rack"><li><canvas></canvas></li></ul>', '<ul class="rack"><li><canvas></canvas></li></ul>'), '')
  } finally { await b.close() }
})

test('a section that something around it draws smaller has that size in the draft too, also between the widths taken', async () => {
  const took = JSON.parse(await slide), file = path.join(slideHome, 'refs', 'slide', 'draft.html'); await note
  assert.deepEqual(took.scores.map(s => s.structure > 0.99), [true, true, true], JSON.stringify(took.scores)); assert.equal(took.type[0].size, 72, 'type is told as it is painted')
  const b = await privateBrowser(); try {
    for (const w of [1200, 900, 768, 520, 390]) { const { page } = await openAt(b, file, w), r = await page.evaluate(() => { const r = document.querySelector('[data-ref-root]').getBoundingClientRect(); return [r.left, r.width, r.height] }), k = Math.min(w / 1100, 0.9); await page.close()
      for (const [i, v] of [0, 1000 * k, 600 * k].entries()) assert.ok(Math.abs(r[i] - v) < 0.3, `${w}: ${r}`) }
  } finally { await b.close() }
  assert.match(readFileSync(path.join(slideHome, 'refs', 'note', 'draft.html'), 'utf8'), /transform: scale\(0\.75\);[\s\S]*min-width: 701px[\s\S]*transform: scale\(0\.5\);/)
})

test('a rewrite is held against painted sizes, and a ::before counts as the shape it draws', async () => {
  await note; const dir = path.join(slideHome, 'refs', 'slide'), file = path.join(dir, 'mine.html'), size = (px = 80) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Mine</title><style>
    *{box-sizing:border-box;margin:0}body{font:20px/1.4 sans-serif;color:#20242c}.wrap{container-type:inline-size;width:min(90.909vw,900px)}.wrap *{--u:.1cqi}
    .slide{position:relative;display:flex;flex-direction:column;justify-content:center;gap:calc(24*var(--u));height:calc(600*var(--u));padding:calc(60*var(--u));background:#fff;border:calc(4*var(--u)) solid rgb(0 0 0/.8);border-radius:calc(24*var(--u))}
    .slide::before{content:"";position:absolute;inset:0 0 0 auto;aspect-ratio:1;border-radius:50%;background:#ffd23f}h2,p{position:relative}h2{font-weight:400;font-size:calc(${px}*var(--u));line-height:1.1}h2 b{display:block;font-weight:400;margin-left:calc(60*var(--u))}p{max-width:calc(420*var(--u));font-size:calc(20*var(--u));letter-spacing:calc(.5*var(--u))}
    </style><div class="wrap"><section class="slide" data-ref-root><h2><span>The kettle sings</span> <b>before the kitchen wakes</b></h2><p>Six cups stand on the shelf, and only four of them have ever been used.</p></section></div></html>`
  const check = async html => { writeFileSync(file, html); return JSON.parse(await runIn(slideHome, 'check', 'slide', '--file', file, '--json')) }
  const [good] = [await check(size())], said = [...good.findings, ...good.built].map(f => f.what).join('; '); assert.ok(good.widths.every(w => w.score > 0.9), JSON.stringify(good.widths.map(w => w.score))); assert.doesNotMatch(said, /font-size|line-height|letter-spacing|not in your version|border-radius/)
  // The shape is the ::before, so its size is held against that of the element it stands for, to the pixel its border takes.
  assert.match([...good.findings, ...good.built].map(f => `${f.element}: ${f.what}`).join('; '), /::before: 534px wide, should be 532\.8px/)
  assert.match(good.widths[0].words, /^(the same to within a pixel|the same to the eye|very close)/, 'letters a fraction of a pixel aside cost points, but nobody sees them')
  const small = await check(size(70)); assert.match(small.findings.map(f => f.what).join('; '), /font-size 63px, should be 72px/)
  // Pushed out of the window, there is nothing to photograph. That is said, and does not end the check.
  const away = await check(size().replace('.wrap{', '.wrap{margin-left:800px;')); assert.deepEqual(away.widths.map(w => [w.width, w.score > 0]), [[1200, true], [768, false], [390, false]])
  const out = away.findings.filter(f => /outside the window/.test(f.what)); assert.deepEqual(out.map(f => [f.what.replace(/\d+/, 'n'), f.widths]), [['npx of it lies outside the window on the right', [1200, 768, 390]]].slice(0, out.length))
})

test('a line is the same line however it is drawn, and what a panel was scrolled to is said to be left out', async () => {
  const r = JSON.parse(await note), dir = path.join(slideHome, 'refs', 'note'), html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), file = path.join(dir, 'other.html')
  const check = async css => { writeFileSync(file, html.replace('</style>', `${css}\n</style>`)); return JSON.parse(await runIn(slideHome, 'check', 'note', '--file', file, '--width', '1200', '--json')).findings.map(f => f.what).filter(s => /this box is not/.test(s)) }
  const without = '[data-ref-root] > :first-child { display: none !important }', drawn = '[data-ref-root] { background-image: linear-gradient(90deg, #ffd23f 4px, transparent 4px) !important }'
  assert.deepEqual(await check(without + drawn), []); const [one, ...more] = await check(without); assert.match(one, /this box is not in your version \(2x\d+ at 0,0; #ffd23f\)/); assert.deepEqual(more, [])
  assert.ok(r.omitted.some(o => /^the scroll position of a panel \(log\)/.test(o.what) && /it stood \d+px down/.test(o.why)), JSON.stringify(r.omitted)); assert.match(html, /First the kettle[\s\S]*At last there was tea/)
  assert.match(html, /padding: 12px 24px;/, 'the words in a field keep their distance from its edge'); assert.match(html, /resize: none/)
  assert.match(html, /url\("?assets\/shore[^)]*\)/, 'a picture named in a style attribute comes along'); assert.match(html, /<!-- Made from <div id="note" class="note"> on 127\.0\.0\.1:\d+\/slide\.html\. The class names below are the draft's own\. -->/)
})

test('a page is checked as it is written, with or without head and body, whatever its fonts are called', async () => {
  const dir = mkdtempSync(path.join(home, 'fonts-')), draft = path.join(dir, 'draft.html'), mine = path.join(dir, 'mine.html'), face = (name, file) => `@font-face { font-family: "${name}"; src: url("${file}") }`, b = await privateBrowser()
  writeFileSync(path.join(dir, 'a.woff2'), 'wOF2 one'); writeFileSync(path.join(dir, 'b.woff2'), 'wOF2 one'); writeFileSync(path.join(dir, 'c.woff2'), 'wOF2 two'); writeFileSync(draft, `<!doctype html><style data-ref-fonts>${face('Quay', 'a.woff2')}</style>`)
  try { const p = await b.newPage()
    for (const [open, close] of [['<html><head><meta charset="utf-8">', '<body><p>Tea</p></body></html>'], ['<html lang="en"><meta charset="utf-8">', '<p>Tea</p></html>'], ['', '<p>Tea</p>'], ['<!-- a page --><title>Tea</title>', '<p>Tea</p>'], ['', '<header><p>Tea</p></header>']]) {
      writeFileSync(mine, `<!doctype html>\n${open}<style>p { font-family: Quay }</style>${close}`); await p.setContent(withFonts(mine, draft)); assert.deepEqual(await p.evaluate(() => [document.compatMode, [...document.styleSheets].some(s => [...s.cssRules].some(r => r.type === 5)), document.body.textContent.trim()]), ['CSS1Compat', true, 'Tea'], open) }
  } finally { await b.close() }
  const calls = fontNames(`<style>${face('My sans', 'b.woff2')}${face('Another', 'c.woff2')}</style>`, dir, draft); assert.deepEqual(['My sans', 'Quay', 'Another'].map(calls), ['quay', 'quay', 'another'])
  // In a counter one digit happens to stand still while the others turn. It is as little a part of the section as they are; the words beside it are.
  const line = ['1', '2', '9', 'boats in the harbour'].map((t, i) => ({ k: 'text', t, r: [i * 14, 0, i < 3 ? 12 : 200, 24], ...(i !== 1 && i < 3 && { moving: true }) })); rolling(line); assert.deepEqual(line.map(i => !!i.moving), [true, true, true, false])
})

test('the scale of a section is tied to the window only where that explains every width', () => {
  const W = [1440, 1024, 768, 390], six = v => +v.toPrecision(6), H = W.map(() => 900), rule = f => follow(W.map(w => six(f(w))), W, H)?.text ?? null, wide = n => `tan(atan2(100vw, ${n}px))`
  assert.equal(rule(w => w / 1440), wide(1440)); assert.equal(rule(w => Math.min(1, w / 1300)), `min(${wide(1300)}, 1)`); assert.equal(rule(w => Math.max(0.5, w / 1300)), `max(${wide(1300)}, 0.5)`)
  assert.equal(rule(w => Math.min(w / 1300, 900 / 1020)), `min(${wide(1300)}, tan(atan2(100vh, 1020px)))`); assert.equal(rule(w => Math.min(w / 1300, 0.8823)), `min(${wide(1300)}, 0.8823)`)
  assert.equal(rule(w => w > 800 ? 0.8 : 0.5), null); assert.equal(rule(w => w / 1440.5 + 0.01), null); assert.equal(rule(() => 0.75), null)
})

test('every value a draft states is one the browser accepts', async () => {
  assert.equal(tidyValue('color-mix(in oklab,rgb(0,0,0)15%,transparent)'), 'color-mix(in oklab, #000 15%, transparent)'); assert.equal(tidyValue('url("data:image/svg+xml,rgb(0,0,0)1")10px'), 'url("data:image/svg+xml,rgb(0,0,0)1")10px')
  await Promise.all([slide, note, again, fair, menu, prints, fares]); const b = await privateBrowser(), files = [home, ...HOMES].filter(h => existsSync(path.join(h, 'refs'))).flatMap(h => readdirSync(path.join(h, 'refs')).map(n => path.join(h, 'refs', n, 'draft.html'))).filter(existsSync); assert.ok(files.length > 9)
  try { const p = await b.newPage(); for (const f of files) { const r = await refused(p, f); assert.ok(r.said > 5, f); assert.deepEqual(r.refused, [], path.relative(home, f)) } } finally { await b.close() }
  assert.match(readFileSync(path.join(slideHome, 'refs', 'note', 'draft.html'), 'utf8'), /color-mix\(in oklab, #fff 25%, transparent\)/)
})

test('one card of a row keeps its width without its neighbours, and its words stay on top of the drawing', async () => {
  const r = JSON.parse(await lamp), dir = path.join(lampHome, 'refs', 'lamp')
  for (const s of r.scores) assert.ok(s.structure > 0.99, `${s.width}: ${s.structure} ${s.words}`)
  // The same draft with the words under the drawing: check must not put that down to the canvas.
  const html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), under = html.replace('</style>', 'h3 { z-index: -1 !important }\n</style>'); writeFileSync(path.join(dir, 'under.html'), under)
  const c = JSON.parse(await runIn(lampHome, 'check', 'lamp', '--file', path.join(dir, 'under.html'), '--json')); assert.ok(c.findings.length > 0 && c.findings.some(f => /Reading lamp/.test(f.element) && /cannot be read/.test(f.what)), JSON.stringify([c.findings, c.widths]))
})

test('the body itself can be the section, with its background and a single reference marker', async () => {
  await lamp
  const r = JSON.parse(await runIn(lampHome, 'take', 'body', '--as', 'lamps', '--widths', '1200', '--json'))
  const html = readFileSync(path.join(lampHome, 'refs', 'lamps', 'draft.html'), 'utf8')
  assert.match(html, /<body data-ref-root>/)
  assert.equal(html.match(/data-ref-root/g).length, 1)
  assert.match(html, /body \{[^}]*background(?:-color)?: #f3f1ea/)
  assert.ok(r.scores[0].score > 0.99, r.scores[0].words)
})

test('sticky parts are photographed and written down where they are laid out, however far the page is scrolled', async () => {
  const dir = n => path.join(pileHome, 'refs', n), r = JSON.parse(await teas); assert.ok(r.scores[0].structure > 0.99, r.scores[0].words)
  const dot = async (f, x, y) => [...await sharp(f).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], shot = path.join(dir('teas'), 'shots', '1200.png')
  for (const [y, c] of [[440, [122, 158, 126]], [890, [201, 166, 107]], [1340, [140, 94, 88]]]) assert.deepEqual(await dot(shot, 700, y), c, `the sheet at ${y}`)
  const code = readFileSync(path.join(dir('teas'), 'draft.html'), 'utf8'); assert.equal((code.match(/position: sticky/g) || []).length, 2, 'what only shows on scrolling is kept'); for (const s of ['top: 90px', 'top: 120px', 'align-self: start']) assert.ok(code.includes(s), s)
  assert.ok(r.omitted.some(o => /4 sticky parts/.test(o.what)), JSON.stringify(r.omitted))
  // A rewrite whose parts stick too, and earlier than the page's, is photographed the same way: at rest. It has the room for that.
  writeFileSync(path.join(dir('teas'), 'clean.html'), code.replace(/top: (90|120)px/g, 'top: 300px').replace(/margin-top: 60px/, 'margin-top: 240px')); const c = JSON.parse(await runIn(pileHome, 'check', 'teas', '--json'))
  assert.equal(path.basename(c.file), 'clean.html'); assert.deepEqual(c.findings, []); for (const w of c.widths) assert.ok(w.score > 0.995, `${w.width}: ${w.score} ${w.words}`)
  // One of the pile on its own: itself, not the sheet that covers it further down.
  const one = JSON.parse(await second); assert.ok(one.scores[0].structure > 0.99, one.scores[0].words)
  assert.deepEqual(await dot(path.join(dir('second'), 'shots', '1200.png'), 400, 400), [201, 166, 107])
})

test('a draft opened at the top looks like its shot, and its sticky parts still stick', async () => {
  const at = n => path.join(pileHome, 'refs', n), code = n => readFileSync(path.join(at(n), 'draft.html'), 'utf8'), browser = await privateBrowser(), taken = JSON.parse(await menu); await teas
  // Nothing but a browser: no part of magpie touches the page.
  const open = async (n, w) => { const page = await browser.newPage({ viewport: { width: w, height: 900 } }); await page.goto(pathToFileURL(path.join(at(n), 'draft.html')).href); await page.evaluate(() => document.fonts.ready); return page }
  const tops = (page, s) => page.evaluate(s => { const y = e => e.getBoundingClientRect().top, l = [...document.querySelectorAll('*')].filter(e => getComputedStyle(e).position === 'sticky' && getComputedStyle(e).top !== 'auto'); scrollTo(0, s); return { root: y(document.querySelector('[data-ref-root]')), parts: l.map(e => { const now = y(e); e.style.position = 'relative'; e.style.inset = 'auto'; const laid = y(e); e.style.position = e.style.inset = ''; return { now, laid, top: parseFloat(getComputedStyle(e).top) } }) } }, s)
  try {
    // Right below the bar, and far down the page: as much room as the parts need, not as much as there is.
    for (const [n, w, room, first] of [['menu', 1200, 84, 0], ['menu', 600, 56, 0], ['teas', 1200, 60, 60]]) {
      const page = await open(n, w), still = await tops(page, 0), shot = sharp(await steady(() => page.screenshot())), m = await sharp(path.join(at(n), 'shots', `${w}.png`)).metadata(), box = { left: 0, width: Math.min(w, m.width), height: 500 }
      assert.equal(still.root, room, `${n} at ${w}`); assert.ok(still.parts.length); for (const p of still.parts) assert.ok(Math.abs(p.now - p.laid) < 1, `${n} at ${w}: ${JSON.stringify(p)}`)
      const [a, b] = await Promise.all([shot.extract({ ...box, top: room }), sharp(path.join(at(n), 'shots', `${w}.png`)).extract({ ...box, top: 0 })].map(s => s.removeAlpha().raw().toBuffer())); let off = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 40) off++
      assert.ok(off < a.length * 0.002, `${n} at ${w}: ${off} of ${a.length} values differ from the shot`)
      const down = await tops(page, room + first + 100); assert.ok(down.parts.some(p => p.now > p.laid + 50 && Math.abs(p.now - p.top) < 1), `${n} at ${w} sticks: ${JSON.stringify(down)}`); await page.close() }
  } finally { await browser.close() }
  assert.match(code('menu'), /\/\* Room above, not part of the section[^*]*84px down[^*]*\*\/\nbody \{ margin-top: var\(--bar-height\); \}/); assert.match(code('menu'), /top: var\(--bar-height\)/)
  assert.match(code('teas'), /\nbody \{ margin-top: 60px; \}/) // where a number is all there is, the number
  // What no room can help is said, not counted: the page itself holds this bar to the bottom of the window.
  for (const s of taken.scores) { assert.ok(s.score > 0.995, `${s.width}: ${s.score}`); assert.match(s.words, /1 sticky part sticks as soon as the page is opened/) }
})

test('a draft keeps the frame a page is shown in, an edge drawn with a mask, and a glow that brings its own variable', async () => {
  await menu; const code = readFileSync(path.join(pileHome, 'refs', 'menu', 'draft.html'), 'utf8'), rule = p => [...code.matchAll(new RegExp(`\\n\\.[\\w-]+${p} \\{([^}]*)\\}`, 'g'))].map(m => m[1]).join('\n')
  assert.match(code, /\.menu \{[^}]*background: #e4ecdf;[^}]*clip-path: inset\(0 12px\)/); assert.doesNotMatch(code.match(/\nbody \{[^}]*\}/)[0], /e4ecdf/)
  assert.match(rule('::before'), /padding: 2px/); assert.match(rule('::before'), /mask: [^;]*content-box/); assert.match(rule('::after'), /width: 160px/); assert.match(rule('::after'), /circle 160px at 0 0/)
})

test('check looks at a page as it is opened, too, and names the sticky parts that have no room to rest', async () => {
  await menu; const dir = path.join(pileHome, 'refs', 'menu'), code = readFileSync(path.join(dir, 'draft.html'), 'utf8')
  writeFileSync(path.join(dir, 'clean.html'), code.replace(/body \{ margin-top[^}]*\}/, '')); const c = JSON.parse(await runIn(pileHome, 'check', 'menu', '--json'))
  for (const [i, px] of [[0, 84], [1, 56]]) { const w = c.widths[i]; assert.ok(w.score < 0.99, `${w.width}: ${w.score}`); assert.doesNotMatch(w.words, /the same|matches/); assert.match(w.words, new RegExp(`a sticky part sits up to ${px}px away as soon as the page is opened`))
    assert.ok(c.findings.some(f => /title/.test(f.element) && f.what.startsWith(`sits ${px}px too low`) && f.look.includes(`${px}px more margin-top on body`) && f.widths.includes(w.width)), JSON.stringify(c.findings)) }
  assert.ok(!c.findings.some(f => /order/.test(f.element)), JSON.stringify(c.findings))
})

test('pictures from other files are named and not counted, truly different ones are kept per width', async () => {
  const r = JSON.parse(await prints), dir = path.join(printsHome, 'refs', 'prints'), draft = readFileSync(path.join(dir, 'draft.html'), 'utf8'), known = JSON.parse(readFileSync(path.join(dir, 'facts.json'), 'utf8')).widths
  assert.deepEqual(known[600].items.filter(i => i.k === 'media').map(i => [i.file.px[0], i.file.as]), [[320, undefined], [800, 'crop'], [1200, 'other']]); assert.equal((draft.match(/<picture>/g) || []).length, 2, 'one for each that changes, none for the badge, which is hidden with a blank file')
  for (const s of r.scores) assert.ok(s.score > 0.995, `${s.width}: ${s.score} ${s.words}`); assert.match(r.scores[2].words, /1 picture from another file, not counted/)
  assert.ok(r.omitted.some(o => /smaller files of 1 picture/.test(o.what) && /320 to 1600px/.test(o.why)) && r.omitted.some(o => /^1 picture changes/.test(o.what) && /different picture at 600/.test(o.why)), JSON.stringify(r.omitted))
  for (const w of [1200, 900, 600]) assert.ok(known[w].items.some(i => i.t === 'Prints from the quay' && !i.opacity), `the title that fades out on scrolling is there at ${w}`)
  assert.ok(draft.includes('@media (max-width: 700.98px)') && !draft.includes('not all'), 'the condition written with "not" holds')
  // A label that a script hangs elsewhere on narrow screens is in both places, each at its widths.
  assert.equal((draft.match(/>New</g) || []).length, 2)
  // Alike but for one line at one width: what they share for wider windows still holds for both.
  assert.match(draft, /\.hint--\w+ \{/); assert.deepEqual([1200, 900, 600].map(w => known[w].items.filter(i => /Turn|Tap/.test(i.t)).length), [0, 2, 0]); assert.equal((draft.match(/\.hint--\w+ \{[\s\S]*?\n\}/)[0].match(/display: none/g) || []).length, 1)
  // The same page written with one file each.
  const plain = draft.replace(/<picture>\s*<source[^>]*srcset="([^"]+)">\s*(<img[^>]*) src="[^"]+">\s*<\/picture>/g, '$2 src="$1">'), look = async (html, ...o) => { writeFileSync(path.join(dir, 'clean.html'), html); return JSON.parse(await runIn(printsHome, 'check', 'prints', ...o, '--json')) }, one = await look(plain)
  assert.deepEqual(one.pictures.map(p => [p.width, p.kind]), [[600, 'size'], [600, 'crop']]); assert.ok(one.widths[0].score > 0.999); assert.ok(one.widths[1].score > 0.999 && one.widths[2].score < 0.97, 'the wrong picture counts')
  assert.deepEqual(one.findings.map(f => f.widths), [[600]], JSON.stringify(one.findings)); assert.match(one.findings[0].what, /to show a different picture at this width: assets\//)
  // Words that the page itself changes are not held against anyone, but a version with other words does not "match" either.
  const file = path.join(dir, 'facts.json'), facts = readFileSync(file, 'utf8'), told = JSON.parse(facts); Object.assign(told.widths[900].items.find(i => i.t === 'Boats'), { t: 'Ships', live: true }); assert.ok(![one, r].some(x => JSON.stringify(x).includes('reads otherwise')))
  writeFileSync(file, JSON.stringify(told)); const now = (await look(plain, '--width', '900')).widths[0]; writeFileSync(file, facts)
  assert.deepEqual(now.reworded, [{ page: 'Ships', mine: 'Boats' }]); assert.match(now.words, /^very close; 1 text reads otherwise than in the shot/); assert.ok(now.score > 0.999)
  // What lies over a picture still counts, and so do a file too small for its place and one that is not there.
  const src = /alt="Boats" src="([^"]+)"/.exec(plain)[1]; writeFileSync(path.join(dir, 'assets', 'tiny.jpg'), await boats.clone().resize(160).jpeg().toBuffer())
  const off = await look(draft.replace(/(alt="Boats again" src="assets\/)/, '$1no-').replace(/>Boats</, '>Goats<').replace(src, 'assets/tiny.jpg').replace('</style>', 'img { width: 100% }</style>'), '--width', '600'); assert.ok(off.findings.some(f => /this text is not in/.test(f.what) && f.widths.includes(600)), JSON.stringify(off.findings))
  assert.ok([off.findings[0]].some(f => /this picture cannot load: there is no assets\/no-[\w-]+\.jpg beside clean\.html/.test(f.what)) && !off.findings.some(f => /painted over/.test(f.look)), JSON.stringify(off.findings))
  assert.ok(off.findings.some(f => /coarser than on the page: your file is 160px wide, the page's 320px/.test(f.what)), JSON.stringify(off.findings))
})

test('check has nothing to say about the draft, and names the cause when a rewrite is off', async () => {
  const same = JSON.parse(await run('check', ref, '--json')); assert.deepEqual(same.findings, []); assert.equal(path.basename(same.file), 'draft.html')
  const wrong = draft.replace(/(\.name \{[^}]*?margin-top: )32px/, '$152px').replace('font-weight: 600', 'font-weight: 400').replace('Swell, last night', '')
  assert.notEqual(wrong, draft); writeFileSync(file('clean.html'), wrong)
  const r = JSON.parse(await run('check', ref, '--json')), said = r.findings.map(f => `${f.element}: ${f.what} [${f.look}] ${f.widths}`)
  assert.equal(path.basename(r.file), 'clean.html')
  assert.ok(said.some(s => /Swell, last night.*not in your version/.test(s)), said.join('\n'))
  assert.ok(said.some(s => /font-weight 400, should be 600/.test(s)), said.join('\n'))
  const gap = said.map(s => s.match(/Slack water.* ([\d.]+)px below .*should be ([\d.]+)px \[margin.*1200/)).find(Boolean); assert.ok(gap && Math.abs(gap[1] - gap[2] - 20) < 1.1, said.join('\n'))
  assert.ok(!said.some(s => /06:12/.test(s)), 'what merely moved down with it is not reported')
  assert.equal(store.ref(ref).clean, 'clean.html'); assert.ok(store.ref(ref).check.widths.length === 2 && existsSync(r.sheet))
})

test('what loops by itself is shown at one moment, and what the photo lacks is said', async () => {
  const r = JSON.parse(await fair), dir = path.join(fairHome, 'refs', 'fair'), html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), left = r.omitted.map(o => `${o.what}: ${o.why}`)
  for (const s of r.scores) { assert.ok(s.score > 0.99, `${s.width}: ${s.score} ${s.words}`); assert.match(s.words, /^matches what was photographed/) }
  assert.deepEqual([...html.matchAll(/@media[^{]*\{[^}]*\}/g)].map(m => m[0]).filter(m => /transform|opacity|scale/.test(m)), [], 'a moment is not a breakpoint')
  assert.equal([...html.matchAll(/scale\(1\.4\)/g)].length, 1, 'one lamp is lit, the same at both widths')
  assert.match(html, /<!-- \d+ more like these/); assert.ok(!/Rope/.test(html), 'stalls that never come into view are only counted')
  assert.ok(existsSync(path.join(dir, 'assets')) && readdirSync(path.join(dir, 'assets')).some(f => /^canvas/.test(f)), 'waited for the late canvas')
  assert.ok(left.some(l => /moving part/.test(l)), left.join('\n')); assert.ok(left.some(l => /2 hidden gradients \(low-sun, lanterns\)/.test(l)), left.join('\n')); assert.ok(left.some(l => /another design below 820px: .*dark/.test(l)), left.join('\n'))
  assert.equal(r.note, 'the lamps')
})

test('a thin line and a dot between two cards are in the draft, and check sees when they are gone', async () => {
  await fair; const dir = path.join(fairHome, 'refs', 'fair'), html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), browser = await privateBrowser()
  // Opened without magpie: the way has its size although the plan around it has lost its width, which nothing else needed, and the dot is whole although its svg is a single pixel.
  let at; try { const page = await browser.newPage({ viewport: { width: 1200, height: 1400 } }); await page.goto(pathToFileURL(path.join(dir, 'draft.html')).href)
    at = await page.evaluate(() => { const r = [...document.querySelectorAll('*')].find(e => e.offsetHeight === 170), b = r.getBoundingClientRect(), w = r.querySelector('img, svg').getBoundingClientRect(); return { box: { x: b.x, y: b.y, width: 360, height: 170 }, way: [w.width, w.height], rim: getComputedStyle(r.querySelector('svg:has(rect)')).position, root: document.querySelector('[data-ref-root]').getBoundingClientRect().y } })
    assert.deepEqual(at.way, [80, 90]); const shot = await steady(() => page.screenshot({ clip: at.box })), was = await sharp(path.join(dir, 'shots', '1200.png')).extract({ left: Math.round(at.box.x), top: Math.round(at.box.y - at.root), width: 360, height: 170 }).png().toBuffer(), c = await compare(was, shot); assert.ok(c.structure > 0.99, `${c.structure}`)
    const svg = (over, inset) => `<svg style="width: 140px; height: 42px; overflow: ${over}"><rect x="${inset}" y="${inset}" width="${140 - 2 * inset}" height="${42 - 2 * inset}" fill="none" stroke="#2f7d4f"/></svg>`
    await page.setContent(svg('visible', 0) + svg('hidden', 0) + svg('visible', 0.5)); at.half = await page.evaluate(`[...document.querySelectorAll('svg')].map(e => !!(${LIB_SOURCE}).drawn(e))`)
  } finally { await browser.close() }
  const look = async (name, text) => { writeFileSync(path.join(dir, name), text); return JSON.parse(await runIn(fairHome, 'check', 'fair', '--file', path.join(dir, name), '--width', '1200', '--json')) }
  const draft = JSON.parse(await runIn(fairHome, 'check', 'fair', '--width', '1200', '--json')); assert.deepEqual(draft.findings, [])
  // The plan lies in a fold of no height that hides its overflow, yet it is seen: it is placed by something further out.
  assert.ok(JSON.parse(readFileSync(path.join(dir, 'facts.json'), 'utf8')).widths[1200].items.some(i => i.t === 'Bandstand')); assert.match(html, />Bandstand</)
  // One card has a rim drawn along its edge, on top of a white sheet and a quarter of a pixel beyond it. That quarter may be cut off while the draft
  // is cleaned, but the small loss must not hide the great one, when the rim falls behind the sheet for want of its position.
  assert.equal(at.rim, 'absolute'); assert.deepEqual(at.half, [true, false, false])
  const flat = await look('flat.html', html.replace('</style>', '.rim { position: static }</style>')), rim = flat.findings.map(f => `${f.element}: ${f.what}`); assert.ok(rim.some(s => /^\.route__(paper|rim): a thin (line|drawing) (is gone|has lost its colour)/.test(s)), rim.join('\n')); assert.match(flat.widths[0].words, /^close, but something is missing/)
  const bare = html.replace(/<img class="way[^>]*>/, '').replace(/<svg class="here[\s\S]*?<\/svg>/, ''); assert.equal(html.split('\n').filter(l => /<img class="way|<svg class="here/.test(l)).length, 2); assert.ok(!/<img class="way|<svg class="here/.test(bare))
  const gone = await look('bare.html', bare), said = gone.findings.map(f => `${f.element}: ${f.what}`), w = gone.widths[0]
  assert.ok(said.some(s => /^\.route__way: a thin drawing is gone: #\w{6}, \d+x\d+ at \d+,\d+, by "[^"]+".*\(in a part that moves by itself\)/.test(s)), said.join('\n')); assert.match(w.words, /^close, but something is missing/); assert.ok(w.score > 0.99, `${w.score}`)
})

test('a line lost where the picture was already off by a hair is a loss all the same', () => {
  const W = 160, H = 32, shot = line => { const data = Buffer.alloc(W * H * 3, 250); for (let x = 0; x < W; x++) data.set(line, (8 * W + x) * 3); return [{ w: W, data }] }
  const was = shot([47, 125, 79]), pale = changedCells(was, shot([67, 135, 97])), gone = changedCells(was, shot([228, 228, 228])); assert.deepEqual([pale[0].length, gone[0].length], [10, 10])
  assert.ok(better(gone, pale)); assert.ok(!asGood(pale, gone)); assert.ok(!better(pale, pale)); assert.ok(asGood(pale, pale)); assert.ok(!asGood([[]], pale))
})

test('a small mark counts as gone only if nothing like it is there', () => {
  const W = 200, H = 120, draw = f => { const data = Buffer.alloc(W * H * 3); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f(x, y).forEach((v, c) => { data[(y * W + x) * 3 + c] = v }); return { data, W, H } }
  const page = ({ dx = 0, dy = 0, k = 1, line = true, dot = 150, ink = [47, 125, 79], ends = false }) => draw((x, y) => (ends && Math.min(Math.hypot(x - 30, y - 40), Math.hypot(x - 90, y - 40)) < 6 ? [47, 125, 79] : line && y - dy === 40 && x - dx >= 30 && x - dx < 90 ? ink : Math.hypot(x - dot, y - 80) < 4 ? [184, 86, 47] : [250, 248, 240]).map(v => v * k))
  const box = { k: 'box', tag: 'div', cls: 'plan', r: [20, 20, 90, 40] }, at = (o, more) => lost(page({}), page(o), { items: [box], pairs: [[box, { ...box, r: [20 + (o.dx || 0), 20 + (o.dy || 0), 90, 40] }]], ...more }), area = { areas: [[120, 60, 80, 40]] }
  for (const o of [{}, { k: 0.8 }, { dx: 2, dy: -1 }, { dx: 14, dy: 9 }]) assert.deepEqual(at(o).lost, [], JSON.stringify(o))
  const [m, ...none] = at({ line: false }).lost; assert.deepEqual([none.length, m.kind, m.colour, m.x, m.y, m.w, m.of], [0, 'thin line', '#2f7d4f', 30, 40, 60, box])
  // A grey line in place of a green one is still a line, but not that one.
  const [grey, ...rest] = at({ ink: [120, 120, 120] }).lost; assert.deepEqual([rest.length, grey.pale, grey.colour], [0, true, '#2f7d4f']); assert.equal(m.pale, false); assert.match(sayLost([grey], () => '')[0].what, /^a thin line has lost its colour: #2f7d4f/)
  // The dots at its ends are still there, and do not speak for it.
  assert.equal(lost(page({ ends: true }), page({ ends: true, ink: [120, 120, 120] }), { items: [box], pairs: [] }).lost.length, 1); assert.equal(lost(page({ ends: true }), page({ ends: true }), { items: [box], pairs: [] }).lost.length, 0)
  // A dot that goes round is somewhere else at another moment. In a draft, which was taken at the same one, it is not.
  assert.deepEqual(at({ dot: 180 }, area), { lost: [], apart: 1 }); assert.equal(at({ dot: 180 }, { ...area, same: true }).lost[0].moving, true); assert.equal(at({ dot: 900 }, { ...area, same: true }).lost[0].kind, 'small mark')
})

test('a panel beside the window is refused by name, not photographed as a strip', async () => {
  await slide.catch(() => {}); await note.catch(() => {}); const at = `http://127.0.0.1:${server.address().port}/side.html`
  await assert.rejects(runIn(slideHome, 'take', at, '--select', '#attic', '--as', 'attic', '--widths', '1200,600'), /lies beside the window at 1200px: it starts at x 900 and is 900px wide/)
  // A row wider than the window, a part cut off a little and one that is not wide at all are in it.
  for (const [x, w, off] of [[0, 1800, false], [-1200, 3000, false], [500, 900, false], [900, 900, true], [-800, 900, true], [1300, 200, true], [0, 0, false]]) assert.equal(beside({ x, w }, 1200), off, `${x}, ${w}`)
})

test('check leaves the moving parts out, finds what shows, and forgives what only is built otherwise', async () => {
  const dir = path.join(fairHome, 'refs', 'fair'), html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), look = async css => { writeFileSync(path.join(dir, 'other.html'), html.replace('</style>', css + '\n</style>')); return JSON.parse(await runIn(fairHome, 'check', 'fair', '--file', path.join(dir, 'other.html'), '--width', '1200', '--json')) }
  const calm = await look('[style*="scale"], .lamp, [class^="lamp-"], [class*=" lamp-"] { transform: scale(0.6) !important; opacity: 0.9 !important }'); assert.ok(calm.widths[0].score > 0.99 && calm.widths[0].apart < 0.99, JSON.stringify(calm.widths)); assert.deepEqual(calm.findings, [])
  const off = (await look('a { text-decoration: underline !important } a svg, a img { filter: brightness(0) } img[alt="First prize"] { display: none }')).findings.map(f => `${f.element}: ${f.what}`)
  assert.ok(off.some(s => /text-decoration underline, should be none/.test(s)), off.join('\n')); assert.ok(off.some(s => /this drawing is #0\w+, should be #f/.test(s)), off.join('\n')); assert.ok(off.some(s => /First prize \(140x90 at \d+,\d+/.test(s)), off.join('\n'))
  // The space around the picture moves from the box to the picture itself: nothing to see, nothing to say.
  const same = await look(':has(> img[alt="First prize"]) { padding: 0 !important } img[alt="First prize"] { box-sizing: content-box; padding: 20px; max-width: none }'); assert.deepEqual(same.findings, [])
})

test('the same picture in another file is recognised, whatever its size, and another picture is not', async () => {
  const [large, small, part, other] = await Promise.all(['large', 'small', 'part', 'tower'].map(k => made[k]().toBuffer())), grey = await sharp({ create: { width: 160, height: 90, channels: 3, background: '#c9b08a' } }).png().toBuffer()
  assert.deepEqual([await sizeOf(small), await sizeOf(part), await sizeOf(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')), await sizeOf(Buffer.from('no'))], [[320, 180], [800, 450], null, null])
  assert.deepEqual([await kinship(large, small), await kinship(large, part), await kinship(part, small), await kinship(large, other), await kinship(large, grey)], ['same', 'crop', 'crop', 'other', null], 'a plain area could be a part of anything')
  // Nothing in common to match, but the same colours: it could be a far-off cut, so no claim is made.
  assert.equal(await kinship(await boats.clone().extract({ left: 0, top: 480, width: 420, height: 300 }).png().toBuffer(), await boats.clone().extract({ left: 700, top: 480, width: 420, height: 300 }).png().toBuffer()), null)
  // Two cuts of which neither holds the other, and the same thing on its plain ground with more room around it.
  const cut = async (left, top, width, height) => boats.clone().extract({ left, top, width, height }).jpeg().toBuffer(), mug = (w, h, x, y) => drawn(`<g transform="translate(${x} ${y})"><path fill="#a8432f" d="M0 0h300v360H0z"/><circle cx="330" cy="150" r="80" fill="none" stroke="#6d2a1e" stroke-width="36"/><path fill="#f0d9b5" d="M40 60h90v120H40z"/></g>`).extract({ left: 0, top: 0, width: w, height: h }).png().toBuffer()
  assert.equal(await kinship(await cut(0, 260, 1100, 640), await cut(300, 0, 900, 860)), 'crop'); assert.equal(await kinship(await mug(1600, 800, 600, 300), await mug(800, 760, 200, 380)), 'crop')
  // Thin strokes, which fall between the points of a coarse comparison.
  const sign = drawn(`<path d="M0 0h1600v900H0z" fill="#20242e"/>${[...Array(23).keys()].map(i => `<path d="M${260 + i * 47} ${380 + i % 3 * 9}v${130 + i % 4 * 11}" stroke="#b4bcd8" stroke-width="7"/>`).join('')}`)
  assert.equal(await kinship(await sign.clone().jpeg().toBuffer(), await sign.clone().resize(660).jpeg({ quality: 80 }).toBuffer()), 'same')
  const mirrored = await boats.clone().flop().png().toBuffer(), pale = await boats.clone().linear(0.5, 120).png().toBuffer(); assert.ok(!['same', 'crop'].includes(await kinship(large, mirrored)), 'turned round'); assert.ok(!['same', 'crop'].includes(await kinship(large, pale)), 'other colours')
})

test('transparency is worked out from a shot on black and one on white', async () => {
  const px = (...l) => sharp(Buffer.from(l), { raw: { width: l.length / 3, height: 1, channels: 3 } }).png().toBuffer()
  const got = await sharp(await unmatte(await px(0, 0, 0, 200, 100, 50, 100, 50, 25), await px(255, 255, 255, 200, 100, 50, 227, 177, 152))).raw().toBuffer()
  assert.deepEqual([...got.subarray(0, 4)], [0, 0, 0, 0]); assert.deepEqual([...got.subarray(4, 8)], [200, 100, 50, 255])
  for (const [i, v] of [199, 100, 50, 128].entries()) assert.ok(Math.abs(got[8 + i] - v) <= 2, `half see-through: ${[...got.subarray(8)]}`)
})

test('colours are compared as colours, however they are written', () => {
  assert.deepEqual(channels('#ff8000 at 50%'), [255, 128, 0, 50]); assert.deepEqual(channels('color(srgb 1 0.5 0 / 0.5)'), [255, 128, 0, 50]); assert.deepEqual(channels('color(display-p3 1 1 1)'), [255, 255, 255, 100])
  const a = channels('color(display-p3 0.215686 0.517647 0.956863)'), b = channels('color(display-p3 0.2157 0.5176 0.9569)'); assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 1)); assert.equal(channels('a gradient'), null)
})

test('check explains one wrong margin once, however much moves with it', () => {
  const text = (t, y) => ({ k: 'text', t, r: [40, y, 200, 20], lines: 1, tag: 'p', cls: t, font: { family: 'a', size: 16, weight: '400', style: 'normal', leading: 20, tracking: 0, colour: '#111111', case: 'none' } })
  const page = d => ({ width: 800, size: [800, 400 + d], items: [text('one', 40), text('two', 80), text('three', 140 + d), text('four', 180 + d), text('five', 240 + d)] })
  const { findings } = explain(page(0), page(24)), list = gather([{ width: 800, findings }])
  assert.equal(list.length, 1); assert.equal(list[0].who[0].t, 'three'); assert.match(list[0].what, /^64px below "two", should be 40px/)
  // Repeated words, as in code or a table: still one cause, not a crowd of wrong matches.
  const code = d => ({ width: 800, size: [800, 400 + d], items: [text('intro', 40), ...Array.from({ length: 6 }, (_, i) => text(i % 2 ? '}' : '{', 100 + d + i * 24))] })
  const many = explain(code(0), code(30)).findings; assert.equal(many.length, 1, JSON.stringify(many.map(f => f.what))); assert.match(many[0].what, /^70px below "intro", should be 40px/)
  // The same margin inside a card that grows with it, in a row of cards that all stretch.
  const row = d => ({ width: 800, size: [800, 300 + d], items: [0, 1, 2].flatMap(i => [{ k: 'box', r: [i * 260, 40, 240, 200 + d], tag: 'li', cls: 'card', s: { background: '#eeeeee' } }, text(`head${i}`, 60), text(`body${i}`, 120 + (i ? 0 : d))].map((x, j) => j ? { ...x, r: [i * 260 + 20, x.r[1], 200, x.r[3]] } : x)) })
  const inCard = gather([{ width: 800, findings: explain(row(0), row(24)).findings }]); assert.equal(inCard.length, 1, JSON.stringify(inCard.map(f => f.what))); assert.match(inCard[0].what, /^64px below "head0", should be 40px/)
  // A box of the wrong height with something pinned to its bottom edge: the box is at fault, not what is pinned.
  const pinned = d => ({ width: 800, size: [800, 300 + d], items: [{ k: 'box', r: [40, 40, 400, 200 + d], tag: 'div', cls: 'chart', s: { background: '#eeeeee' } }, { ...text('caption', 210 + d), adrift: true }] })
  const box = explain(pinned(0), pinned(20)).findings; assert.equal(box.length, 1, JSON.stringify(box.map(f => f.what))); assert.match(box[0].what, /^220px tall, should be 200px/)
  assert.deepEqual(explain(page(0), page(0)).findings, [])
})

test('shorthands say the same as the longhands they replace, and never reset something another rule has set', async () => {
  const pool = { 'grid-column-start': ['1', '2'], 'grid-column-end': ['-1', 'span 2'], 'background-color': ['#111', '#eee'], 'background-image': ['none', 'linear-gradient(#000, #fff)'], 'background-size': ['cover'], 'background-repeat': ['no-repeat'], 'background-position-x': ['50%'], 'background-position-y': ['50%'],
    'text-decoration-line': ['underline', 'none'], 'text-decoration-color': ['#f00'], 'margin-top': ['1px', '2px'], 'margin-right': ['3px'], 'margin-bottom': ['1px'], 'margin-left': ['3px'], 'overflow-x': ['hidden'], 'overflow-y': ['auto'], 'border-top-width': ['1px'], 'border-top-style': ['solid'], 'border-top-color': ['#123'],
    'flex-grow': ['1'], 'flex-shrink': ['0'], 'flex-basis': ['0%', 'auto'], 'row-gap': ['4px'], 'column-gap': ['4px', '8px'], 'font-size': ['14px'], 'line-height': ['1.5'], 'font-weight': ['600'], 'font-family': ['serif'], top: ['1px'], left: ['2px'] }
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, some = () => new Map(Object.entries(pool).filter(() => rnd() < 0.45).map(([k, v]) => [k, v[Math.floor(rnd() * v.length)]]))
  const lines = l => [...l].map(([p, v]) => `${p}:${v}`).join(';'), cases = Array.from({ length: 300 }, () => { const base = some(), over = some(); return { base: lines(base), long: lines(over), short: lines(fold(new Map(over), new Set(base.keys()))) } })
  const browser = await privateBrowser()
  try {
    const page = await browser.newPage(), wrong = await page.evaluate(([cases, props]) => cases.map(c => { const e = document.body.appendChild(document.createElement('i')), read = css => { e.style.cssText = css; const s = getComputedStyle(e); return props.map(p => `${p}: ${s.getPropertyValue(p)}`) }, a = read(`${c.base};${c.long}`), b = read(`${c.base};${c.short}`); e.remove()
      return { ...c, off: b.filter((x, i) => x !== a[i]) } }).filter(c => c.off.length), [cases, Object.keys(pool)])
    assert.deepEqual(wrong.slice(0, 2), [])
  } finally { await browser.close() }
})

test('reads the cascade the way a browser does', () => {
  assert.deepEqual(specificity('#a .b:where(.c) > d::before'), [1, 1, 2]); assert.deepEqual(specificity(':is(.x, #y) a'), [1, 0, 1])
  const { rules, real } = parseSheets([{ text: '@layer low, high; @layer high { a { color: red } } @layer low { a { color: blue } } a { --gap-1\\.5: 6px; &:hover { color: green } }', base: 'http://x.test/' }])
  const by = v => rules.find(r => r.decls.some(d => d.value === v)); assert.ok(by('red').rank > by('blue').rank && by('green').rank > by('red').rank)
  assert.deepEqual(by('green').selectors, ['a:hover']); assert.equal(real.get(by('6px').decls[0].prop), '--gap-1.5')
})

test('a file the browser has let go of is asked for in the formats the browser takes', async () => {
  const asked = [], page = { url: () => 'http://a.test/', context: () => ({ request: { get: async (u, o) => { asked.push(o.headers.accept); return { ok: () => true, body: async () => Buffer.from('x') } } } }) }
  await (await fetcher(page, { send: async () => ({ frameTree: { resources: [], frame: { id: '1' } } }) }))('http://a.test/quay.jpg'); assert.match(asked[0], /image\/avif,image\/webp/)
})

test('conditions turned round with "not" become the plain bound they mean', () => {
  const as = { 'not all and (min-width: 62rem)': '(max-width: 991.98px)', 'not (max-width: 767.98px)': '(min-width: 768px)', 'not all and (width >= 48rem)': '(max-width: 767.98px)', 'not all and (min-width: 10rem) and (max-width: 40rem)': '(not ((min-width: 10rem) and (max-width: 40rem)))', 'not all and (hover)': '(not (hover))', 'screen and (max-width:600px)': '(max-width: 600px)' }
  for (const k in as) assert.equal(condText(tidyMedia(k)), as[k], k)
})

test('arithmetic on plain numbers is worked out, relationships are not', () => {
  assert.equal(simplifyCalc('calc(-1 * 24px)'), '-24px'); assert.equal(simplifyCalc('calc(100% - 24px)'), 'calc(100% - 24px)'); assert.equal(simplifyCalc('clamp(1rem, calc(1rem + 2vw), 3rem)'), 'clamp(1rem, 1rem + 2vw, 3rem)')
})

test('values are written the way a person would', () => {
  for (const [p, v, want] of [['margin', '0px auto', '0 auto'], ['border', 'medium none currentcolor', 'none'], ['left', 'calc(0px + 5%)', 'calc(0px + 5%)'], ['--lift', '0px', '0px'], ['color', 'color(display-p3 0.984313725490196 0.98 1)', 'color(display-p3 0.9843 0.98 1)']]) assert.equal(plain(p, v), want)
})

test('class names keep words and drop hashes and utilities', () => {
  const name = t => parseClass(t)?.name
  assert.equal(name('Card_title__x7Yk2'), 'title'); assert.equal(name('price-table__row--strong'), 'row'); assert.equal(parseClass('price-table__row--strong').mod, 'strong')
  assert.deepEqual('Prices__Row-sc-1x2y3z-0 llomtP'.split(' ').map(parseClass).map(t => t?.name), ['row', undefined])
  assert.deepEqual(['_1kQz_G_windowGrain', 'Rb12kq_frame', '3d-card'].map(name), ['window-grain', 'frame', 'card'], 'never a digit first, which would void the rule')
  for (const t of ['css-1q2w3e', 'md:flex', 'px-4', 'sc-bdVaJa', 'text-sm']) assert.equal(name(t), undefined, t)
})
