import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import os from 'node:os'
import path from 'node:path'
import { Store } from '../src/core/store.js'
import { connect, privateBrowser } from '../src/core/browser.js'
import { fold, parseSheets, specificity } from '../src/core/distil-css.js'
import { simplifyCalc, plain } from '../src/core/distil-emit.js'
import { parseClass } from '../src/core/distil-names.js'
import { channels, explain, gather } from '../src/core/distil-facts.js'
import { codeSize } from '../src/core/distil-check.js'
import { unmatte } from '../src/core/distil-capture.js'
import sharp from 'sharp'

const here = p => fileURLToPath(new URL(p, import.meta.url)), home = mkdtempSync(path.join(os.tmpdir(), 'magpie-distil-')), store = new Store(home)
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml' }
const server = createServer((q, r) => { const f = here('./fixtures/distil/' + path.basename(q.url)); if (!existsSync(f)) { r.writeHead(404); return r.end() } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] }); r.end(readFileSync(f)) })
const fairHome = path.join(home, 'fair'), pileHome = path.join(home, 'pile'), run = (...args) => runIn(home, ...args), runIn = (at, ...args) => new Promise((ok, no) => {
  const p = spawn(process.execPath, [here('../bin/magpie.js'), ...args], { env: { ...process.env, MAGPIE_HOME: at } }); let out = '', err = ''
  p.stdout.on('data', d => { out += d }); p.stderr.on('data', d => { err += d }); p.on('close', code => code ? no(new Error(`magpie ${args[0]} failed: ${err || out}`)) : ok(out))
})
const ref = 'tide', file = f => path.join(home, 'refs', ref, f)
let took, draft, fair, teas, second

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  // Mostly waiting, so the other pages are taken alongside, each in a browser of its own.
  fair = runIn(fairHome, 'take', `http://127.0.0.1:${server.address().port}/fair.html`, '--select', '#fair', '--as', 'fair', '--widths', '1200,600', '--note', 'the lamps', '--json'); fair.catch(() => {})
  teas = runIn(pileHome, 'take', `http://127.0.0.1:${server.address().port}/pile.html`, '--select', '#teas', '--as', 'teas', '--widths', '1200', '--json'); teas.catch(() => {})
  second = teas.then(() => runIn(pileHome, 'take', '#second', '--as', 'second', '--widths', '1200', '--json')); second.catch(() => {}) // the page is still open, and scrolled
  took = JSON.parse(await run('take', `http://127.0.0.1:${server.address().port}/tide.html`, '--select', '#almanac', '--as', ref, '--widths', '1200,600', '--json')); draft = readFileSync(file('draft.html'), 'utf8')
})
after(async () => { await Promise.all([home, fairHome, pileHome].map(h => runIn(h, 'close').catch(() => {}))); server.close(); rmSync(home, { recursive: true, force: true }) })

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

test('one card of a row keeps its width without its neighbours, and its words stay on top of the drawing', async () => {
  const r = JSON.parse(await run('take', `http://127.0.0.1:${server.address().port}/row.html`, '--select', '#middle', '--as', 'lamp', '--widths', '1200', '--json')), dir = path.join(home, 'refs', 'lamp')
  for (const s of r.scores) assert.ok(s.structure > 0.99, `${s.width}: ${s.structure} ${s.words}`)
  // The same draft with the words under the drawing: check must not put that down to the canvas.
  const html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), under = html.replace('</style>', 'h3 { z-index: -1 !important }\n</style>'); writeFileSync(path.join(dir, 'under.html'), under)
  const c = JSON.parse(await run('check', 'lamp', '--file', path.join(dir, 'under.html'), '--json')); assert.ok(c.findings.length > 0 && c.findings.some(f => /Reading lamp/.test(f.element) && /cannot be read/.test(f.what)), JSON.stringify([c.findings, c.widths]))
})

test('sticky parts are photographed and written down where they are laid out, however far the page is scrolled', async () => {
  const dir = n => path.join(pileHome, 'refs', n), r = JSON.parse(await teas); assert.ok(r.scores[0].structure > 0.99, r.scores[0].words)
  const dot = async (f, x, y) => [...await sharp(f).extract({ left: x, top: y, width: 1, height: 1 }).removeAlpha().raw().toBuffer()], shot = path.join(dir('teas'), 'shots', '1200.png')
  for (const [y, c] of [[440, [122, 158, 126]], [890, [201, 166, 107]], [1340, [140, 94, 88]]]) assert.deepEqual(await dot(shot, 700, y), c, `the sheet at ${y}`)
  const code = readFileSync(path.join(dir('teas'), 'draft.html'), 'utf8'); assert.equal((code.match(/position: sticky/g) || []).length, 2, 'what only shows on scrolling is kept'); for (const s of ['top: 90px', 'top: 120px', 'align-self: start']) assert.ok(code.includes(s), s)
  assert.ok(r.omitted.some(o => /4 sticky parts/.test(o.what)), JSON.stringify(r.omitted))
  // One of the pile on its own: itself, not the sheet that covers it further down.
  const one = JSON.parse(await second); assert.ok(one.scores[0].structure > 0.99, one.scores[0].words)
  assert.deepEqual(await dot(path.join(dir('second'), 'shots', '1200.png'), 400, 400), [201, 166, 107])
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

test('check leaves the moving parts out, finds what shows, and forgives what only is built otherwise', async () => {
  const dir = path.join(fairHome, 'refs', 'fair'), html = readFileSync(path.join(dir, 'draft.html'), 'utf8'), look = async css => { writeFileSync(path.join(dir, 'other.html'), html.replace('</style>', css + '\n</style>')); return JSON.parse(await runIn(fairHome, 'check', 'fair', '--file', path.join(dir, 'other.html'), '--width', '1200', '--json')) }
  const calm = await look('[style*="scale"], .lamp, [class^="lamp-"], [class*=" lamp-"] { transform: scale(0.6) !important; opacity: 0.9 !important }'); assert.ok(calm.widths[0].score > 0.99 && calm.widths[0].apart < 0.99, JSON.stringify(calm.widths)); assert.deepEqual(calm.findings, [])
  const off = (await look('a { text-decoration: underline !important } a svg, a img { filter: brightness(0) } img[alt="First prize"] { display: none }')).findings.map(f => `${f.element}: ${f.what}`)
  assert.ok(off.some(s => /text-decoration underline, should be none/.test(s)), off.join('\n')); assert.ok(off.some(s => /this drawing is #0\w+, should be #f/.test(s)), off.join('\n')); assert.ok(off.some(s => /First prize \(140x90 at \d+,\d+/.test(s)), off.join('\n'))
  // The space around the picture moves from the box to the picture itself: nothing to see, nothing to say.
  const same = await look(':has(> img[alt="First prize"]) { padding: 0 !important } img[alt="First prize"] { box-sizing: content-box; padding: 20px; max-width: none }'); assert.deepEqual(same.findings, [])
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
  for (const t of ['css-1q2w3e', 'md:flex', 'px-4', 'sc-bdVaJa', 'text-sm']) assert.equal(name(t), undefined, t)
})
