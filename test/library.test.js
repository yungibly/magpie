import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { Store } from '../src/core/store.js'
import { privateBrowser } from '../src/core/browser.js'
import { distinctiveName, leaks, rules, search, stem, whole } from '../src/core/library.js'
import { proveDemo, splitDemo } from '../src/core/demo.js'
import { sameShape, shape } from '../src/core/drawing.js'
import { SCAFFOLDS, scaffold } from '../src/core/scaffolds.js'
import { tryTogether } from '../src/core/trial.js'
import { conflicts, intents, mergeCss, overdrawn, spacingClash, stacking } from '../src/commands/mix.js'
import { likeness, open, print, verdict } from '../src/core/similarity.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url)), FIX = path.join(ROOT, 'test/fixtures/library'), EX = path.join(ROOT, 'examples/moves')
const home = mkdtempSync(path.join(tmpdir(), 'magpie-lib-')), work = path.join(home, 'work'), store = new Store(home)
const run = (...args) => new Promise(done => execFile(process.execPath, [path.join(ROOT, 'bin/magpie.js'), ...args], { env: { ...process.env, MAGPIE_HOME: home }, timeout: 120000 }, (e, out, err) => done({ code: e?.code || 0, out, err })))
const SLOW = +process.env.MAGPIE_SLOW || 1 // MAGPIE_SLOW=4 holds the CPU back throughout, as on a busy build machine
const held = b => { const open = b.newContext.bind(b); b.newContext = async o => { const c = await open(o), page = c.newPage.bind(c); c.newPage = async () => { const p = await page(); await (await c.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: SLOW }); return p }; return c } }
let browser
before(async () => { mkdirSync(work, { recursive: true }); cpSync(path.join(FIX, 'refs'), path.join(home, 'refs'), { recursive: true }); browser = await privateBrowser(); if (SLOW > 1) held(browser) })
after(async () => { await browser?.close(); rmSync(home, { recursive: true, force: true }) })
const pool = async (list, n, f) => { const queue = [...list.entries()], out = []; await Promise.all(Array.from({ length: n }, async () => { for (let q; (q = queue.shift());) out[q[0]] = await f(q[1]) })); return out }

// A drawing nobody else has made: closed, uneven outlines from a fixed seed.
const blob = (seed, n, cx, cy, r) => { const q = () => (seed = seed * 16807 % 2147483647) / 2147483647, at = i => { const a = 2 * Math.PI * i / n, d = r * (0.45 + 0.55 * q()); return `${(cx + Math.cos(a) * d).toFixed(1)} ${(cy + Math.sin(a) * d).toFixed(1)}` }, s = at(0); return `M${s}${Array.from({ length: n }, (_, i) => `Q${at(i + 0.5)} ${i === n - 1 ? s : at(i + 1)}`).join('')}Z` }
const HUES = ['#e4572e', '#2e86ab', '#f3a712', '#6a4c93'], SHAPES = [[11, 90, 150, 80], [23, 250, 120, 70], [37, 420, 180, 95], [59, 540, 80, 50]].map(([s, x, y, r]) => blob(s, 12, x, y, r))
const scene = (hues = HUES, k = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${600 * k} ${300 * k}" width="800" height="400">${SHAPES.map((d, i) => `<path fill="${hues[i]}" d="${d.replace(/[\d.]+/g, n => (n * k).toFixed(1))}"/>`).join('')}</svg>`
const icon = (d, box = '0 0 19 21', attrs = 'fill="currentColor"') => `<svg width="22" height="22" viewBox="${box}" ${attrs}><path d="${d}"/></svg>`
const site = (heading, line, body) => `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0} body{font:17px/1.5 sans-serif;color:#222;background:#fff} main{padding:40px} h1{font-size:44px} svg,img{display:block;max-width:100%}</style><main><h1>${heading}</h1><p>${line}</p>${body}</main>`
const pageOf = async (name, body, source = false) => { const f = path.join(work, `${name}.html`); writeFileSync(f, source ? site('Lanterns for the river walk', 'Bring a coat, the paper is on us.', body) : site('Boats leave at nine', 'Tickets are sold on the quay.', body)); return print(browser, pathToFileURL(f).href, { offline: true }) }

const demo = ({ move = ':root { --lead: 1.02; --tight: -0.04em } h1 { line-height: var(--lead); letter-spacing: var(--tight); font-weight: 500 }', base = '', body = '<h1>A plain heading that is long enough to wrap on to a second line here</h1><p>Some ordinary explanation about nothing much at all.</p>', head = '' } = {}) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Demo</title>${head}<style>*{box-sizing:border-box;margin:0} body{font:17px/1.5 Inter,Arial,sans-serif;color:#222;background:#fff} main{max-width:900px;padding:40px 20px} h1{font-size:44px;line-height:1.4} ${base}</style><style data-move>${move}</style><body><main>${body}</main></body></html>`
const good = { facet: 'type', claim: 'Tight leading makes a long heading read as one shape because the lines sit closer than the words.', effect: 'The two lines hold together.', fails: 'The heading is set below about 28px.', basis: 'test' }
const put = (name, html, extra = {}) => { writeFileSync(path.join(work, `${name}.html`), html); const f = path.join(work, `${name}.json`); writeFileSync(f, JSON.stringify({ name, ...good, ...extra, demo: `${name}.html` })); return f }

test('names, stems and nested css', () => {
  for (const n of ['deck-button--ghost', 'HarbourStage__title', '--harbour-glow', 'css-1x9kq2']) assert.ok(distinctiveName(n), n)
  for (const n of ['btn', 'card-title', 'mt-4', 'md:flex', '--tw-shadow', '--ease-out', '--color-gray-200', 'nav', 'bg-gray-100', 'visually-hidden']) assert.ok(!distinctiveName(n), n)
  assert.equal(stem('spacing'), stem('spaces')); assert.equal(stem('colours'), stem('color')); assert.equal(stem('statuses'), stem('status')); assert.equal(stem('grouped'), stem('groups'))
  assert.deepEqual(rules('@media (width>3px){.a{color:red;&:hover{top:1px}}}').map(r => r.selector), ['.a', '.a:hover'])
  assert.throws(() => splitDemo('<style>a{}</style>'), /exactly one/); assert.throws(() => splitDemo('<style data-move></style><style data-move></style>'), /has 2/)
})

test('copied material is recognised, ordinary markup is not', () => {
  const ref = readFileSync(path.join(FIX, 'refs/tidewater/draft.html'), 'utf8'), url = 'https://www.tidewater.example/', found = (body, move) => leaks(demo({ body, move }), [ref], { url }).join(' | ')
  assert.equal(found(), '')
  assert.match(found('<h1>Every berth accounted for before the tide turns</h1>'), /copy from the source/)
  assert.match(found('<p>We made sure to have one list they can trust at dawn, always.</p>'), /copy from the source/)
  assert.match(found('<p class="ledger-panel">Hello there</p>'), /class names.*ledger-panel/)
  assert.match(found('<p>Hello</p>', ':root{--harbour-glow:red} p{color:var(--harbour-glow)}'), /variable names.*harbour-glow/)
  assert.match(found('<p>Hello</p>', 'p{font-family:"Halden Grotesk"}'), /source's font/)
  assert.match(found('<svg><path d="M2 30c8-14 18-22 30-22 14 0 17 12 30 12 11 0 18-7 30-16v26c-9 7-18 9-28 9-14 0-18-9-31-9-11 0-19 3-31 9zM12 12a5 5 0 1 0 .1 0z"/></svg>'), /drawing/)
  assert.match(found('<p>As seen on Tidewater</p>'), /source's name/)
  // The same check, when the source keeps its drawing in a file, and the thief recoloured and scaled it.
  const files = [scene()], taken = scene(['#111', '#444', '#777', '#aaa'], 2.4)
  assert.match(leaks(demo({ body: taken }), [ref], { files }).join(), /4 drawings/); assert.match(leaks(demo({ base: `main{background:url("data:image/svg+xml,${encodeURIComponent(taken)}")}` }), [ref], { files }).join(), /4 drawings/)
  assert.deepEqual(leaks(demo({ body: `<svg><path d="${blob(99, 12, 90, 90, 80)}"/><path d="M4 12h16m-6-6 6 6-6 6"/></svg>` }), [ref], { files }), [])
})

test('outlines are compared by form; shapes everyone draws prove nothing', () => {
  const s = shape(SHAPES[0]), moved = shape(SHAPES[0].replace(/[\d.]+/g, n => (n * 3.7 + 12).toFixed(2)))
  assert.ok(s.weight >= 1 && sameShape(s, moved)); assert.ok(!sameShape(s, shape(SHAPES[1])))
  for (const [name, d] of Object.entries({ disc: 'M20 10a10 10 0 1 1-20 0 10 10 0 0 1 20 0z', compact: 'M8 0a8 8 0 018 8 8 8 0 01-16 0 8 8 0 018-8z', card: 'M4 0H28C30 0 32 2 32 4V16C32 18 30 20 28 20H4C2 20 0 18 0 16V4C0 2 2 0 4 0Z', chevron: 'm9 18 6-6-6-6', star: 'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z', tile: 'M0 10 40 0 50 20 10 30Z' })) assert.equal(shape(d)?.weight, 0, name)
})

test('search ranks by need, lets a human note win, and flags failure conditions', () => {
  const m = (id, o) => ({ id, name: id, facet: 'type', claim: '', effect: '', fails: '', knobs: [], ...o })
  const lib = [m('a', { claim: 'Shadows give menus height over a panel', facet: 'surface', fails: 'dark grounds' }), m('b', { claim: 'Tight tracking holds a headline together' }), m('c', { claim: 'Tight tracking holds a headline together', note: 'the headline feels like a stamp' }), m('d', { claim: 'Wide margins slow the reader', facet: 'space' })]
  assert.equal(search(lib, 'the menu gets lost on its panel')[0].move.id, 'a')
  assert.equal(search(lib, 'headline tracking')[0].move.id, 'c')
  assert.deepEqual(search(lib, 'height for a menu on a dark theme')[0].caution, ['dark'])
  const there = [m('e', { claim: 'A shadow lifts a menu', fails: 'the ground is there already, behind the menu' })]; assert.equal(search(there, 'the menu, there behind it')[0].caution, null)
  assert.deepEqual(search(lib, 'tight headline', { facet: 'space' }), []); assert.deepEqual(search(lib, 'zebra crossing'), [])
  assert.equal(whole('One reason. Another one, longer than the first.', 20), 'One reason.'); assert.equal(whole('A tight line reads as one shape, because the rows sit closer than the words do.', 40), 'A tight line reads as one shape.')
  assert.equal(whole('A sentence with no place to stop that is simply longer than allowed.', 20), 'A sentence with no place to stop that is simply longer than allowed.')
})

test('mix merges knobs, names conflicts and counts sources', () => {
  const k = (...n) => n.map(name => ({ name, default: '', note: '' }))
  const a = { id: 'aa', facet: 'type', knobs: k('gap', 'size'), source: { url: 'https://one.example/1' }, spacing: [8, 16, 24], sets: { heading: { 'font-size': '50px', 'margin-bottom': '8px' } } }
  const b = { id: 'bb', facet: 'space', knobs: k('gap'), source: { url: 'https://one.example/2' }, spacing: [10, 20, 50], sets: { heading: { 'margin-bottom': '40px', 'font-size': '50px' } } }
  const c = { id: 'cc', facet: 'colour', knobs: [], source: { url: 'https://www.one.example' }, sets: {} }
  const r = mergeCss([{ move: a, css: ':root { --gap: 8px; --size: 50px }\nh1 { margin: var(--gap); font-size: var(--size) }' }, { move: b, css: ':root { --gap: 40px }\n@media (max-width: 640px) { :root { --gap: 20px } }\n.x { gap: var(--gap) }' }])
  assert.deepEqual(r.knobs.map(x => `${x.name}=${x.value}`), ['--gap-type=8px', '--size=50px', '--gap-space=40px'])
  assert.match(r.parts[0].body, /margin: var\(--gap-type\)/); assert.match(r.parts[1].body, /:root \{ --gap-space: 20px \}/); assert.doesNotMatch(r.parts[1].body, /: 40px/)
  const cs = conflicts([a, b]); assert.equal(cs.length, 1); assert.equal(cs[0].prop, 'margin'); assert.equal(cs[0].keep, 'bb')
  assert.match(spacingClash([a, b])[0], /8s.*10s/)
  assert.deepEqual(overdrawn([a, b, c]), [['one.example', ['type', 'space', 'colour'], ['aa', 'bb', 'cc']]]); assert.deepEqual(overdrawn([a, b]), [])
  const local = ['x', 'y', 'z'].map(id => ({ ...c, id, source: { url: 'file:///pages/kites.html', ref: 'kites' } })); assert.deepEqual(overdrawn(local)[0], ['kites', ['colour'], ['x', 'y', 'z']])
  const same = ['x', 'y', 'z'].map(id => ({ ...c, id, facet: 'composition' })); assert.deepEqual(overdrawn(same), [['one.example', ['composition'], ['x', 'y', 'z']]])
})

test('mix sees moves that fight without sharing a property', () => {
  const m = (id, claim, o) => ({ id, name: id, facet: 'composition', claim, effect: '', fails: '', sets: {}, ...o }), said = (l, t) => intents(l, t).map(c => c.text).join(' | ')
  const accent = m('accent', 'One element in the accent colour works as a pointer, because the eye goes to the only strong patch first.'), loud = m('loud', 'A scene fills the page with life.'), calm = { share: 0.01, hues: 1 }, bright = { share: 0.3, hues: 4 }
  assert.match(said([accent, loud], [calm, bright]), /aims: accent works because one thing on the page has colour; loud covers 30%.*4 hues/); assert.equal(said([accent, loud], [calm, calm]), '')
  assert.match(said([m('mid', 'Centred text holds the axis.'), m('off-centre-line', 'Rows start a third in.', { name: 'One off-centre line' })]), /one axis per page/i)
  assert.match(said([accent, m('tall', 'The dark tile gives the set a beginning.')]), /accent and tall each want to be what the eye goes to first/)
  const under = m('under', '', { sets: { heading: { 'z-index': 'auto' }, 'heading::after': { 'z-index': '2', position: 'absolute' } } }), art = m('art', '', { sets: { media: { position: 'absolute' } } })
  assert.match(stacking([under, art])[0].text, /stacking: under sets z-index 2 on heading::after.*art sets position absolute on media/); assert.deepEqual(stacking([art, accent]), [])
  assert.match(stacking([m('p', '', { sets: { heading: { color: '#111111' } } }), m('q', '', { sets: { heading: { 'background-image': 'linear-gradient(red, blue)' } } })])[0].text, /both colour the heading/)
})

test('moves are tried on one page, and a picture that ends up over the words is named', async () => {
  const words = 'Paper boats for sale on the long pier this Sunday', base = '.stage{position:relative;height:420px;overflow:hidden} .words{position:relative} h1{font-size:64px;line-height:1.1;font-weight:600} .art svg{display:block;width:100%;height:100%}'
  const art = '<svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><rect width="10" height="10" fill="#f3c98b"/></svg>', body = `<div class="stage"><div class="words"><h1 data-text="${words}">${words}</h1></div><div class="art">${art}</div></div>`
  const enters = '.art{position:absolute;inset:0} .words{z-index:1}', twice = 'h1{color:#0a5} .art{z-index:1} h1::after{content:attr(data-text);position:absolute;inset:0;z-index:2;color:#205}'
  const part = (id, facet, css, extra = '') => ({ move: { id, facet }, css, html: demo({ base: base + extra, body, move: css }) })
  const r = await tryTogether(browser, [part('enters', 'composition', enters), part('twice', 'colour', twice, 'h1{position:relative} .art{position:absolute;inset:0}')], ':root{--x:1}')
  assert.equal(r.host, 'enters'); assert.deepEqual(r.landed, ['twice']); assert.match(r.problems[0].text, /^the picture covers text: "Paper boats/); assert.deepEqual(r.problems[0].widths, [1440, 390]); assert.equal(r.problems[0].cause, 'twice')
  const fine = await tryTogether(browser, [part('enters', 'composition', enters), part('bold', 'type', 'h1{font-weight:800}')], ':root{--x:1}'); assert.deepEqual(fine.problems, [])
})

test('the example moves are accepted and render a pair', async () => {
  const files = readdirSync(EX).filter(f => f.endsWith('.json')).map(f => path.join(EX, f)); assert.ok(files.length >= 6)
  const r = await run('move', 'add', ...files, '--json'); assert.equal(r.code, 0, r.err)
  const { moves } = JSON.parse(r.out); assert.ok(new Set(moves.map(m => m.facet)).size >= 6)
  for (const m of moves) { for (const f of ['demo.html', 'with.png', 'without.png', 'pair.png']) assert.ok(existsSync(path.join(home, 'moves', m.id, f)), `${m.id}/${f}`); assert.ok(m.reach[1440].changed > 0.02, m.id); assert.ok(m.knobs.length) }
  const show = await run('move', 'show', 'group-by-gap-ratio'); assert.match(show.out, /--ratio {2,}10/); assert.match(show.out, /pair\.png/)
  const find = await run('find', 'make the main action obvious', '--sheet'); assert.match(find.out, /^1\. spend-the-accent-once/); assert.match(find.out, /find\.png/)
  // Both phones in the pair at one scale: two cells of equal width on one row, although one page is much longer.
  const { data, info } = await sharp(path.join(home, 'moves/group-by-gap-ratio/pair.png')).extract({ left: 804, top: 44, width: 796, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true }), runs = [0]
  for (let x = 0; x < info.width; x++) if (data[x * 3] === 0xd4 && data[x * 3 + 2] === 0xd8) { if (runs.at(-1)) runs.push(0) } else runs[runs.length - 1]++
  const phones = runs.filter(n => n > 100); assert.equal(phones.length, 2); assert.equal(phones[0], phones[1])
  // A small library is shown whole; nothing is chosen for you, and no mix replaces another.
  const none = await run('find', 'zebra crossing'); assert.match(none.out, /No move shares a word/); assert.match(none.out, /one-off-centre-line/); assert.match(find.out, /Also here:/); assert.doesNotMatch(find.out, /…/)
  const menu = await run('mix', 'a booking page for a small workshop'); assert.match(menu.out, /Nothing chosen yet/); for (const m of moves) assert.match(menu.out, new RegExp(m.id)); assert.ok(!existsSync(path.join(home, 'mixes')))
  const [one, two] = [JSON.parse((await run('mix', '--composition', 'one-off-centre-line', '--type', 'one-size-two-tones', 'evening classes', '--json')).out), JSON.parse((await run('mix', '--space', 'group-by-gap-ratio', 'evening classes', '--json')).out)]
  assert.match(two.brief, /evening-classes-2/); assert.ok(existsSync(one.brief) && existsSync(one.trial.image)); assert.deepEqual(one.trial.problems, [])
  const text = readFileSync(one.brief, 'utf8'); assert.match(text, /Wrong when:/); assert.match(text, /:root \{/); assert.match(text, /## Tried together[\s\S]*together\.png/)
})

test('unfair, empty or copied demos are refused, each with its reason and whether --force helps', async () => {
  const picture = '<div class="art"><svg viewBox="0 0 10 10" preserveAspectRatio="none"><rect width="10" height="10" fill="#c9d8c5"/></svg></div>', files = [
    put('two-blocks', demo({ head: '<style data-move>a{}</style>' })), put('network', demo({ body: '<h1>A heading that wraps over two whole lines at this size</h1><img src="https://cdn.example.com/a.png" alt="">' })),
    put('no-change', demo({ move: ':root{--x:1} .nowhere{opacity:var(--x)}' })), put('rigged', demo({ base: 'h1{width:1700px;white-space:nowrap}', move: ':root{--w:auto} h1{width:var(--w)!important;white-space:normal!important}' })),
    put('no-knobs', demo({ move: 'h1{line-height:1}' })), put('careless', demo(), { knobs: [{ name: 'lead', default: '1.5' }], fails: 'none', basis: '' }),
    put('copied', demo({ body: '<h1>Every berth accounted for before the tide turns</h1>' }), { from: 'tidewater:d1', basis: undefined }),
    put('spills', demo({ base: '.sheet{width:260px;padding:12px;background:#e8ecef} .sheet b{white-space:nowrap}', body: '<h1>Hours</h1><p class="sheet"><b>Open from nine until the last boat is back in</b></p>', move: ':root{--room:480px} @media (min-width:641px){.sheet{width:var(--room)}} @media (max-width:640px){.sheet b{white-space:normal}}' })),
    put('covered', demo({ base: 'main{position:relative} .art{height:200px} .art svg{width:100%;height:100%}', body: `<h1>A heading that is wide enough to reach the picture beside it</h1>${picture}`, move: ':root{--in:50%} .art{position:absolute;top:0;bottom:0;right:0;width:var(--in);height:auto}' })),
    put('dim', demo({ base: 'main{background:linear-gradient(90deg,#fff 40%,#b9c4cc)} p{color:#666}', move: ':root{--lead:1.05} h1{line-height:var(--lead)}', body: '<h1>A plain heading that is long enough to wrap on to a second line here</h1><p>Some ordinary explanation about nothing much at all, running on until it has crossed most of the page.</p>' })),
    put('quiet', demo({ base: ':root{--panel:#f3f4f6} .p{height:300px;margin-top:20px;background:var(--panel)}', body: '<h1>Honey from this summer</h1><div class="p"></div>', move: ':root{--lean:86;--panel:oklch(.967 .011 var(--lean))}' }))]
  const r = await run('move', 'add', ...files), part = n => r.err.split('\n\n').find(p => p.includes(`"${n}"`)) || r.err.split('\n\n').find(p => p.includes(n)) || ''
  assert.equal(r.code, 1); assert.match(r.err, /exactly one <style data-move> block; this one has 2[^\n]*\n  --force does not cover this/)
  assert.match(part('network'), /asks the network for https:\/\/cdn\.example\.com[\s\S]*--force does not cover it/); assert.match(part('no-change'), /look the same[\s\S]*keep it with --force "why"/); assert.match(part('rigged'), /"without" at 1440[ and 390]*: the page scrolls sideways/)
  assert.match(part('no-knobs'), /no knobs/); assert.match(part('careless'), /says 1\.5 but the demo sets 1\.02/); assert.match(part('careless'), /real situation/); assert.match(part('copied'), /copy from the source[\s\S]*--force does not cover/); assert.match(part('careless'), /where this comes from/)
  assert.match(part('spills'), /"without" at 1440 and 390: text runs out of its box: "Open from nine/); assert.match(part('covered'), /"with" at 1440[ and 390]*: the picture covers text/); assert.doesNotMatch(part('covered'), /"without"/)
  for (const m of r.err.split('\n\n')) assert.match(m, /--force/)
  assert.match(r.out, /^Added dim[^]*^Added quiet/m); assert.match(r.out, /"Some ordinary explanation[^\n]*contrast of 3[.\d]*:1 at its worst spot[^\n]*needs 4\.5:1/); assert.match(r.out, /slight shift in tone/)
  assert.equal(readdirSync(path.join(home, 'moves')).filter(f => /network|rigged|copied|spills/.test(f)).length, 0)
  const kept = await run('move', 'add', files[2], '--force', 'the change is heard, not seen')
  assert.equal(kept.code, 0, kept.err); assert.match(kept.out, /kept despite: with and without look the same/); assert.match(store.read('moves', 'no-change.json').forced.why, /heard/)
})

const plot = (say, css = '') => ({ base: `body{padding:0} main{padding:0 24px 24px} h1{height:78px;overflow:hidden;padding:20px 0;background:#fff;font-size:26px;white-space:nowrap} .plot{display:grid;grid-template-columns:1fr 1fr;gap:20px;height:300px;padding:16px 0;background:#fff;border-top:1px solid #999} .plot>i{background:#c9d7a8} .plot ul{list-style:none;padding:0;margin-top:12px} ${css}`, body: `<h1>In the beds</h1>${['Broad beans', 'Winter squash', 'Garden leeks', 'Red clover'].map((n, i) => `<section class="plot" style="--n:${i}"><i></i><div class="say"><div><h2>${n}</h2><p>${say}</p></div><ul><li>Bed number ${i + 1}</li></ul></div></section>`).join('')}` })
const PILE = ':root{--title:78px;--lip:5px} h1{position:sticky;top:0;z-index:1} .plot{position:sticky;top:calc(var(--title) + var(--lip) * var(--n))}', sown = 'Sown under fleece and picked in May.'

test('a move that shows only while scrolling is a motion move, photographed on the way down', async () => {
  const r = await run('move', 'add', put('pile-up', demo({ ...plot(sown), move: PILE }), { facet: 'motion' }), put('stiff', demo(), { facet: 'motion' }), put('shy', demo({ ...plot(sown), move: PILE }), { facet: 'composition' })), part = n => r.err.split('\n\n').find(p => p.includes(`"${n}"`)) || ''
  assert.match(r.out, /Added pile-up \(motion\)/); assert.doesNotMatch(r.err, /"pile-up"/); assert.ok(store.read('moves', 'pile-up.json').reach[1440].changed > 0.01)
  assert.match(part('stiff'), /nothing moves with the block present, neither by itself nor while scrolling/); assert.match(part('shy'), /look the same until the page is scrolled[^\n]*set "facet" to "motion"/); await run('move', 'rm', 'pile-up')
})

test('moves that get in each other\'s way only while scrolling are caught, or it says that nobody looked', async () => {
  const pile = { move: { id: 'pile', facet: 'motion' }, css: PILE.replace(/:root\{.*?\} /, ''), html: demo({ ...plot(sown), move: PILE }) }, foot = '.say{display:flex;flex-direction:column;justify-content:space-between}', root = ':root{--title:78px;--lip:5px}'
  const caption = { move: { id: 'foot', facet: 'composition' }, css: foot, html: demo({ ...plot(sown, '.plot{background:#eef}'), move: foot }).replaceAll(/ style="--n:\d"/g, '') }
  const r = await tryTogether(browser, [caption, pile], root); assert.equal(r.host, 'foot'); assert.deepEqual(r.acts, ['pile']); assert.deepEqual(r.unscrolled, [])
  const early = r.problems.find(p => /words at its foot go first/.test(p.text)); assert.ok(early, JSON.stringify(r.problems)); assert.match(early.text, /"Bed number \d"/); assert.equal(early.cause, 'pile'); assert.equal(new Set(early.widths).size, early.widths.length)
  // A heading that needs more room than the pile leaves for it is another fault, with another name.
  const tall = await tryTogether(browser, [caption, pile], root.replace('78px', '20px')), under = tall.problems.find(p => /held partly under/.test(p.text)); assert.ok(under, JSON.stringify(tall.problems)); assert.match(under.text, /Hold it lower/)
  // Without the facts at the foot the same pile is fine, and a hold that finds nothing to hold is owned up to.
  const calm = { ...caption, move: { id: 'calm', facet: 'type' }, css: 'h2{font-weight:500}', html: caption.html.replace(foot, 'h2{font-weight:500}') }; assert.deepEqual((await tryTogether(browser, [calm, pile], root)).problems, [])
  const holds = { move: { id: 'holds', facet: 'motion' }, css: '.frame{position:sticky;top:0} h1{font-weight:500}', html: demo({ body: '<div class="frame"><h1>A quiet heading for the page</h1><p>And a line below it.</p></div>', move: '.frame{position:sticky;top:0} h1{font-weight:500}' }) }
  assert.deepEqual((await tryTogether(browser, [{ ...calm, move: { id: 'calm', facet: 'composition' } }, holds], root)).unscrolled, ['holds'])
})

test('every scaffold is a fair pair before anything is filled in', async () => {
  const made = await pool(SCAFFOLDS, 3, async k => { const s = k === 'artwork' ? scaffold('composition', 'Artwork runs behind the text') : scaffold(k === 'scroll' ? 'motion' : k, '', { scrolls: k === 'scroll' }), r = await proveDemo(browser, s.html, { motion: /^(motion|scroll)$/.test(k), only: [] }); return { k, s, r } })
  for (const { k, s, r } of made) { assert.equal(s.kind, k); assert.deepEqual([...r.problems, ...r.unfair, ...r.warnings, ...r.requests], [], k); assert.ok(s.knobs.every(n => r.knobs.some(q => q.name === n.name)), k) }
})

test('a knob that acts on a phone only is a knob', async () => {
  const move = ':root { --lead: 1.02; --inset: 48px; --nothing: 3px } h1 { line-height: var(--lead) } @media (max-width: 640px) { h1 { padding-left: var(--inset) } }', r = await proveDemo(browser, demo({ move }))
  assert.deepEqual(r.warnings.filter(w => /turning/.test(w)).map(w => /--(\w+) changes nothing visible at 1440 or 390/.exec(w)?.[1]), ['nothing'])
})

test('a move can start from a decision at one of several widths', async () => {
  const ref = store.read('refs', 'tidewater', 'ref.json'), d = ref.decisions.find(d => d.id === 'd1'), small = { ...d, id: 'd1@390', width: 390, props: [{ prop: 'font-size', from: '31px', to: '28px' }], verdict: { pick: 'without', strength: 2, why: 'calmer', at: '2026-12-03T09:00:00.000Z' } }
  store.write({ ...ref, decisions: [...ref.decisions, small], ablations: { 390: { at: '2026-12-02T09:00:00.000Z', width: 390 } } }, 'refs', 'tidewater', 'ref.json')
  try {
    const phone = await run('move', 'new', path.join(work, 'phone'), '--from', 'tidewater:d1@390'), wide = await run('move', 'new', path.join(work, 'wide'), '--from', 'tidewater:d1')
    assert.match(phone.out, /The decision, at 390 wide:/); assert.match(phone.out, /font-size: 31px/); assert.match(wide.out, /The decision, at 1440 wide:/); assert.match(wide.out, /letter-spacing: -0\.043em/)
    const both = await run('move', 'add', put('phone-one', demo(), { from: 'tidewater:d1@390' }), put('wide-one', demo(), { from: 'tidewater:d1' })); assert.equal(both.code, 0, both.err); assert.match(both.out, /d1@390 is the decision as it is at 390 wide, and so is its verdict/); assert.match(both.out, /d1@390 did not win/); assert.doesNotMatch(both.out, /d1 did not win/)
    assert.equal(store.read('moves', 'phone-one.json').source.decision, 'd1@390')
  } finally { store.write(ref, 'refs', 'tidewater', 'ref.json'); await run('move', 'rm', 'phone-one', 'wide-one') }
})

test('a decision that shows only while scrolling starts as a motion move, and says what its verdict rests on', async () => {
  const ref = store.read('refs', 'tidewater', 'ref.json'), held = (id, more) => ({ id, key: id, origin: 'agent', facet: 'composition', title: `Nothing stays ${id}`, props: [{ prop: 'position', from: 'sticky', to: 'static' }], reach: { score: 0, changed: 0 }, verdict: null, ...more }), verdict = { pick: 'with', strength: 3, why: 'the name stays', at: '2026-12-03T09:00:00.000Z' }
  store.write({ ...ref, decisions: [...ref.decisions, held('d41', { moment: { at: 640, reach: { score: 0.09 } } }), held('d42', { moment: { at: 640, reach: { score: 0.09 } }, verdict }), held('d43', { moment: { at: -120, reach: { score: 0.09 } }, reach: { score: 0.02, changed: 0.1 }, verdict: { ...verdict, pick: 'without' } })] }, 'refs', 'tidewater', 'ref.json')
  try {
    const made = await run('move', 'new', path.join(work, 'staying'), '--from', 'tidewater:d42'), file = path.join(work, 'staying.json'), j = JSON.parse(readFileSync(file, 'utf8'))
    assert.match(made.out, /started for something that shows only while scrolling/); assert.match(made.out, /It shows only while scrolling\. Its verdict rests on one pair of pictures, taken 640px into the section/); assert.match(made.out, /against your own version "Nothing stays d42"/); assert.equal(j.facet, 'motion')
    // The file it wrote is accepted as it stands, once the claim is filled in. Reach 0 at rest is no mark against it.
    const { name, ...rest } = good; writeFileSync(file, JSON.stringify({ ...j, ...rest, facet: j.facet, name: 'name-stays' })); writeFileSync(path.join(work, 'staying-2.json'), JSON.stringify({ ...j, ...rest, facet: j.facet, name: 'name-stays-2', from: 'tidewater:d41' }))
    const ok = await run('move', 'add', file, path.join(work, 'staying-2.json')); assert.equal(ok.code, 0, ok.err); assert.match(ok.out, /proof +d42 shows only while scrolling\. Its verdict rests on one pair/); assert.match(ok.out, /proof +d41 shows only while scrolling\. It has not been judged yet \(magpie judge tidewater --only d41\)/); assert.doesNotMatch(ok.out, /weak/); assert.match(ok.out, /of the picture changes where it differs most while scrolling/)
    // One that shows at rest too keeps its facet, and a lost verdict is still a lost verdict.
    const both = await run('move', 'new', path.join(work, 'both'), '--from', 'tidewater:d43'); assert.match(both.out, /started for a composition decision/); assert.match(both.out, /shows most while scrolling\.[^\n]*taken 120px before the section reaches the top/)
    const lost = await run('move', 'add', put('lost-one', demo(), { from: 'tidewater:d43' })); assert.match(lost.out, /weak +d43 did not win/); assert.match(lost.out, /proof +d43 shows most while scrolling/)
  } finally { store.write(ref, 'refs', 'tidewater', 'ref.json'); await run('move', 'rm', 'name-stays', 'name-stays-2', 'lost-one') }
})

test('a move from a reference keeps its source, and new writes a template that has to be filled in', async () => {
  const kept = store.read('refs', 'tidewater', 'ref.json'), idea = kept.decisions.find(d => d.id === 'd4')
  idea.verdict = { pick: 'without', strength: 2, why: 'more air', at: '2026-12-01T09:10:00.000Z' }; kept.ablation = { at: '2026-12-02T09:00:00.000Z' }; store.write(kept, 'refs', 'tidewater', 'ref.json')
  const ok = await run('move', 'add', put('airy', demo(), { from: 'tidewater:d4' }), put('held-together', demo(), { from: 'tidewater:d2', note: 'it looks stamped' }), put('sandy', demo(), { from: 'tidewater:d3' })); assert.equal(ok.code, 0, ok.err)
  assert.match(ok.out, /d4 did not win when it was judged: your own version, "Close rows", was better than the original \(more air\)[^\n]*But that was 2026-12-01 09:10, and tidewater has been ablated again since, so it may be outdated\. Ask again: magpie judge tidewater --only d4/); await run('move', 'rm', 'airy')
  assert.match(ok.out, /d2 did not win when it was judged: nobody saw a difference/); assert.match(ok.out, /d3 did not win[^\n]*another good choice was better, "a warm sand ground" \(sand is kinder\)\. Claim what the two have in common/)
  assert.deepEqual(store.read('moves', 'held-together.json').source, { url: 'https://www.tidewater.example/', ref: 'tidewater', decision: 'd2' })
  const made = await run('move', 'new', path.join(work, 'fresh'), '--from', 'tidewater:d1'); assert.match(made.out, /letter-spacing: -0\.043em, where a generic page has normal/); assert.match(made.out, /started for a type decision/)
  const mine = await run('move', 'new', path.join(work, 'mine'), '--from', 'tidewater:d4'); assert.match(mine.out, /padding: 9px, where your version without it had 40px/); assert.match(mine.out, /started for a space decision/)
  const add = await run('move', 'add', path.join(work, 'fresh.json')); assert.equal(add.code, 1); assert.match(add.err, /claim, effect, fails are missing/)
  assert.match((await run('move', 'rm', 'held-together')).out, /Removed/); assert.equal(store.read('moves', 'held-together.json'), null); await run('move', 'rm', 'sandy')
})

test('originality: a repaint is too close, two facets lean, common practice passes', async () => {
  const check = async (f, ...rest) => JSON.parse((await run('similar', path.join(FIX, f), ...rest, '--json')).out)
  const itself = await check('refs/tidewater/draft.html') // first, so that the reference's fingerprint is stored once
  const [clone, rounded, leaning, generic, twins] = await Promise.all([check('designs/clone.html'), check('designs/rounded-clone.html'), check('designs/leaning.html'), check('designs/generic.html'), check('designs/generic.html', '--ref', path.join(FIX, 'designs/generic-2.html'))])
  assert.equal(itself.verdict, 'too close'); for (const [k, f] of Object.entries(itself.refs[0].facets)) assert.ok(f.score === 1 || f.score === null, `${k} ${f.score}`)
  assert.equal(clone.verdict, 'too close'); assert.match(clone.reason, /palette, type, layout and spacing/); assert.equal(clone.refs[0].facets.copy.level, 'far')
  assert.equal(rounded.verdict, 'too close', JSON.stringify(rounded.refs[0].facets)); assert.equal(rounded.refs[0].facets.layout.level, 'close') // rounder numbers, a stock typeface, one more line in the heading
  assert.equal(leaning.verdict, 'leaning'); assert.deepEqual(Object.entries(leaning.refs[0].facets).filter(([, f]) => f.level === 'close' || f.level === 'near').map(([k]) => k), ['palette', 'type'])
  assert.equal(generic.verdict, 'inspired'); assert.equal(twins.verdict, 'inspired', JSON.stringify(twins.refs[0].facets))
  assert.ok(existsSync(path.join(home, 'refs/tidewater/print.json')))
})

test('a drawing, picture or icon set from a source is too close on its own, however it was changed', async () => {
  const icons = [3, 5, 7, 8, 9].map(s => blob(s, 8, 9, 10, 9)).map(d => icon(d)).join(''), plain = ['M4 6h16M4 12h16M4 18h16', 'm9 18 6-6-6-6', 'M18 6 6 18M6 6l12 12', 'M5 12h14m-7-7 7 7-7 7', 'M12 5v14M5 12h14'].map(d => icon(d, '0 0 24 24', 'fill="none" stroke="currentColor" stroke-width="2"')).join('')
  writeFileSync(path.join(work, 'scene.svg'), scene()); writeFileSync(path.join(work, 'export.jpg'), await sharp(Buffer.from(scene())).flatten({ background: '#fff' }).modulate({ hue: 150 }).resize({ width: 500 }).jpeg({ quality: 70 }).toBuffer())
  const other = scene(['#0b6e4f', '#d1495b', '#00798c', '#edae49']).replace(/ d="[^"]*"/g, (_, i) => ` d="${blob(i + 1, 12, 300, 150, 140)}"`), swatches = HUES.map(h => `<div style="height:90px;background:${h}"></div>`).join('')
  const [file, sprite, five] = [await pageOf('src-file', '<img src="scene.svg">', true), await pageOf('src-sprite', `<svg style="display:none"><symbol id="s" viewBox="0 0 600 300">${scene().replace(/<\/?svg[^>]*>/g, '')}</symbol></svg><svg width="800" height="400"><use href="#s"/></svg>`, true), await pageOf('src-icons', icons + plain, true)]
  const theft = await pool([['as-file', '<img src="scene.svg" width="500">'], ['inline', scene(['#111', '#456', '#89a', '#ccd'], 2.4)], ['raster', '<img src="export.jpg">'], ['ground', '<div style="height:300px;background:url(export.jpg) center/contain no-repeat"></div>'], ['in-css', `<style>.g{height:300px;background:url('data:image/svg+xml,${scene(['#111', '#456', '#89a', '#ccd']).replace(/#/g, '%23')}') center/contain no-repeat}</style><div class="g"></div>`], ['one-shape', `<svg width="300" height="300" viewBox="0 0 200 260"><path fill="#a33" d="${SHAPES[0]}"/></svg>`]], 3, ([n, b]) => pageOf(n, b))
  for (const source of [file, sprite]) for (const [i, p] of theft.entries()) { const r = likeness(p, source); assert.equal(r.verdict, 'too close', `${i}: ${JSON.stringify(r.facets.assets)}`); assert.match(r.reason, /pictures/); assert.equal(r.facets.copy.level, 'far') }
  assert.equal(likeness(theft[0], file).facets.palette.level, 'close') // this page has no colour outside its picture
  const [set, usual, own, painted] = await pool([['set', icons], ['usual', plain + icon(blob(3, 8, 9, 10, 9))], ['own', other], ['painted', swatches]], 3, ([n, b]) => pageOf(n, b))
  assert.equal(likeness(set, five).verdict, 'too close'); assert.equal(likeness(usual, five).verdict, 'inspired', JSON.stringify(likeness(usual, five).facets.assets)); assert.equal(likeness(own, file).verdict, 'inspired', JSON.stringify(likeness(own, file).facets.assets))
  assert.equal(likeness(painted, file).facets.assets.score, 0); assert.notEqual(likeness(painted, file).facets.palette.level, 'far') // the colours were only ever in the drawing
})

/** A list of works as rows that pile up: a picture, a few words with facts at their foot, a name at the right. */
const works = ({ names = ['Low barge', 'Reed punt', 'Tar boat', 'Tall sloop'], text = 'Built on the slip behind the shed over one long winter, then tarred twice and left out in the rain to settle.', ink = '#d8c9a4', ground = '#1b120c', columns = 'span 7,span 3,span 2', pic = i => scene([...HUES.slice(i), ...HUES.slice(0, i)]), css = '' }) => { const [a, b, c] = columns.split(','); return `<!doctype html><meta charset="utf-8"><title>Works</title><style>*{box-sizing:border-box;margin:0;padding:0} body{background:${ground};color:${ink};font:600 19px/1.05 sans-serif;letter-spacing:-.022em} section{padding:0 18px} h2{padding:52px 0 26px;font-size:79px;line-height:.9;letter-spacing:-.043em} .row{position:sticky;top:120px;display:grid;grid-template-columns:repeat(12,1fr);gap:14px;padding:14px 0;border-top:1px solid;background:${ground}} .pic{grid-column:${a};aspect-ratio:16/9;overflow:hidden} .pic>*{display:block;width:100%;height:100%} .say{grid-column:${b};display:flex;flex-direction:column;justify-content:space-between} h3{grid-column:${c};justify-self:end;font-size:37px;line-height:.92;letter-spacing:-.041em;white-space:nowrap} ${css}</style><section><h2>From the slip</h2>${names.map((n, i) => `<article class="row"><div class="pic">${pic(i)}</div><div class="say"><p>${text}</p><b>Larch, ${i + 4} metres</b></div><h3>${n}</h3></article>`).join('')}</section>` }
const flat = () => '<div style="background:#4a7f9c"></div>', worksPage = async (name, o) => { const f = path.join(work, `${name}.html`); writeFileSync(f, works(o)); return print(browser, pathToFileURL(f).href, { offline: true }) }

test('a rebuilt layout is recognised, and what cannot be measured is never called zero', async () => {
  const other = { text: 'Glazed in the wood kiln at the end of the garden, which is lit four times a year whatever the weather does.', ink: '#c3d2ee', ground: '#0f1830', pic: flat }, pots = ['Wide bowl', 'Salt jar', 'Tea cup', 'Oil jug', 'Egg dish']
  const [source, clone, three, five, honest, bare] = await pool([['w-source', {}], ['w-clone', { ...other, names: pots.slice(0, 4) }], ['w-three', { ...other, names: pots.slice(0, 3) }], ['w-five', { ...other, names: pots }],
    ['w-honest', { ...other, names: pots.slice(0, 4), columns: 'span 5,span 4,span 3', css: 'body{font:400 17px/1.5 sans-serif;letter-spacing:0} h2{font-size:40px;line-height:1.2;letter-spacing:0} .pic{order:3} .say{order:2} h3{order:1;justify-self:start;font-size:24px;line-height:1.3;letter-spacing:0}' }]], 3, ([n, o]) => worksPage(n, o)).then(async l => [...l, await pageOf('w-bare', '')])
  // A page equals itself on every facet, or the facet says that it cannot tell.
  for (const [n, p] of Object.entries({ source, clone, three, honest, bare })) for (const [k, f] of Object.entries(likeness(p, p).facets)) assert.ok(f.score === 1 ? f.level === 'close' : f.score === null && f.level === 'unmeasured' && f.why, `${n} ${k}: ${f.score}`)
  assert.equal(likeness(source, source).facets.layout.score, 1); assert.equal(likeness(bare, bare).facets.layout.score, null); assert.match(likeness(bare, source).facets.layout.why, /too few parts.*your page/)
  for (const [n, p] of Object.entries({ clone, five })) { const r = likeness(p, source); assert.equal(r.facets.layout.level, 'close', `${n}: ${r.facets.layout.score} ${r.facets.layout.why}`); assert.equal(r.verdict, 'leaning', n); assert.match(r.reason, /type and layout/) }
  // Three small rows prove nothing about the layout, and with the type this close that leaves the question open.
  const few = likeness(three, source); assert.equal(few.facets.layout.level, 'unmeasured'); assert.equal(few.verdict, 'inspired'); assert.ok(open(few.facets))
  const fair = likeness(honest, source); assert.ok(!open(fair.facets)); assert.equal(fair.verdict, 'inspired'); assert.equal(fair.facets.type.score, 0); // plain type took nothing, and boxes that stand elsewhere are another layout, however few
  assert.equal(fair.facets.layout.level, 'far', fair.facets.layout.why)
  // The verdict names the references it could not compare with, and the table never shows an unmeasured facet as 0.00.
  store.write({ name: 'glimpse', url: 'https://glimpse.example/', handle: 's2', decisions: [] }, 'refs', 'glimpse', 'ref.json')
  const said = await run('similar', path.join(work, 'w-bare.html')); rmSync(path.join(home, 'refs/glimpse'), { recursive: true })
  assert.match(said.out, /^Verdict: INSPIRED AS FAR AS IT GOES\.[^\n]*Compared with 1 of 2 references, not with glimpse; judged on \d of 7 facets\./); assert.match(said.out, /layout +not measured/); assert.match(said.out, /Not measured: [^\n]*layout, too few parts/); assert.match(said.out, /glimpse has no saved code yet \(magpie take s2 --as glimpse\)/)
})

test('two sites with the same customers share their logos, not a design', async () => {
  const word = seeds => `<svg width="140" height="24" viewBox="0 0 141 25">${seeds.map((s, i) => `<path d="${blob(s, 8, 14 + i * 28, 12, 11)}"/>`).join('')}</svg>`
  const [a, b] = [await pageOf('logos-a', word([71, 73, 79, 83, 89]), true), await pageOf('logos-b', word([71, 73, 79, 97, 101]))], r = likeness(b, a)
  assert.equal(r.verdict, 'inspired', JSON.stringify(r.facets.assets))
})

test('a picture that did not load is reported, and one behind a redirect is still compared', async () => {
  const source = await pageOf('src-seen', scene(), true), gone = await pageOf('gone', '<img src="not-here.svg" width="500" height="250" alt=""><img src="nor-here.png" alt=""><div style="height:200px;background:url(lost.jpg)"></div>')
  assert.deepEqual(gone.unread.map(u => u.split('/').pop()).sort(), ['lost.jpg', 'nor-here.png', 'not-here.svg']); assert.deepEqual(source.unread, [])
  const said = await run('similar', path.join(work, 'gone.html'), '--ref', path.join(work, 'src-seen.html')); assert.match(said.out, /^Verdict: INSPIRED AS FAR AS IT GOES/); assert.match(said.out, /NOT CHECKED: 3 pictures on your page did not load[^\n]*not-here\.svg/)
  const server = createServer((q, r) => { if (q.url === '/old.svg') return r.writeHead(302, { location: '/new.svg' }).end(); if (q.url === '/new.svg') return r.writeHead(200, { 'content-type': 'image/svg+xml' }).end(scene(['#111', '#456', '#89a', '#ccd'])); r.writeHead(q.url === '/' ? 200 : 404, { 'content-type': 'text/html' }).end(q.url === '/' ? site('Boats leave at nine', 'Tickets are sold on the quay.', '<img src="/old.svg" width="500" alt="">') : '') })
  await new Promise(ok => server.listen(0, '127.0.0.1', ok))
  try { const p = await print(browser, `http://127.0.0.1:${server.address().port}/`); assert.deepEqual(p.unread, []); assert.equal(likeness(p, source).verdict, 'too close') } finally { server.closeAllConnections(); server.close() }
})

test('verdict rules', () => {
  const f = o => Object.fromEntries(['palette', 'type', 'layout', 'spacing', 'copy', 'assets', 'code'].map(k => [k, { level: o[k] || 'far' }]))
  assert.equal(verdict(f({})).verdict, 'inspired'); assert.equal(verdict(f({ type: 'close' })).verdict, 'inspired'); assert.equal(verdict(f({ type: 'close', palette: 'close' })).verdict, 'leaning')
  assert.equal(verdict(f({ type: 'close', palette: 'close', layout: 'near' })).verdict, 'too close'); assert.equal(verdict(f({ copy: 'close' })).verdict, 'too close'); assert.equal(verdict(f({ assets: 'near' })).verdict, 'leaning')
  assert.equal(typeof likeness, 'function')
})

test('the skill and the README only mention commands and flags that exist', async () => {
  const { loadCommands } = await import('../src/cli.js'), cmds = await loadCommands()
  for (const doc of ['skill/SKILL.md', 'skill/inspect.md', 'skill/design.md', 'README.md']) {
    const text = readFileSync(path.join(ROOT, doc), 'utf8')
    for (const [, name, rest] of text.matchAll(/(?:^|`)magpie ([a-z]+)([^`\n]*)/gm)) {
      if (name === 'help') {
        const topic = rest.trim()
        assert.ok(topic === 'all' || Object.hasOwn(cmds, topic), `${doc} mentions unknown help topic "${topic}"`)
        continue
      }
      assert.ok(cmds[name], `${doc} mentions "magpie ${name}", which does not exist`)
      const known = `${cmds[name].usage} --json --help --home --session ${name === 'batch' ? '' : '--fields'}`
      for (const [flag] of rest.split('#')[0].matchAll(/--[a-z][\w-]*/g)) assert.match(known, new RegExp(`${flag}\\b`), `${doc}: magpie ${name} ${flag}`)
    }
  }
})
