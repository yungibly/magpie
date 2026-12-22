import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { Store } from '../src/core/store.js'
import { FACETS, distinctiveName, leaks, rules, saveMove, search, stem } from '../src/core/library.js'
import { splitDemo } from '../src/core/demo.js'
import { conflicts, mergeCss, overdrawn, spacingClash } from '../src/commands/mix.js'
import { likeness, verdict } from '../src/core/similarity.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url)), FIX = path.join(ROOT, 'test/fixtures/library'), EX = path.join(ROOT, 'examples/moves')
const home = mkdtempSync(path.join(tmpdir(), 'magpie-lib-')), work = path.join(home, 'work'), store = new Store(home)
const run = (...args) => new Promise(done => execFile(process.execPath, [path.join(ROOT, 'bin/magpie.js'), ...args], { env: { ...process.env, MAGPIE_HOME: home }, timeout: 120000 }, (e, out, err) => done({ code: e?.code || 0, out, err })))
before(() => { mkdirSync(work, { recursive: true }); cpSync(path.join(FIX, 'refs'), path.join(home, 'refs'), { recursive: true }) })
after(() => rmSync(home, { recursive: true, force: true }))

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
})

test('search ranks by need, lets a human note win, and flags failure conditions', () => {
  const m = (id, o) => ({ id, name: id, facet: 'type', claim: '', effect: '', fails: '', knobs: [], ...o })
  const lib = [m('a', { claim: 'Shadows give menus height over a panel', facet: 'surface', fails: 'dark grounds' }), m('b', { claim: 'Tight tracking holds a headline together' }), m('c', { claim: 'Tight tracking holds a headline together', note: 'the headline feels like a stamp' }), m('d', { claim: 'Wide margins slow the reader', facet: 'space' })]
  assert.equal(search(lib, 'the menu gets lost on its panel')[0].move.id, 'a')
  assert.equal(search(lib, 'headline tracking')[0].move.id, 'c')
  assert.deepEqual(search(lib, 'height for a menu on a dark theme')[0].caution, ['dark'])
  assert.deepEqual(search(lib, 'tight headline', { facet: 'space' }), []); assert.deepEqual(search(lib, 'zebra crossing'), [])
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
  assert.deepEqual(overdrawn([a, b, c]), [['one.example', ['type', 'space', 'colour']]]); assert.deepEqual(overdrawn([a, b]), [])
})

test('the six example moves are accepted and render a pair', async () => {
  const files = readdirSync(EX).filter(f => f.endsWith('.json')).map(f => path.join(EX, f)); assert.equal(files.length, 6)
  const r = await run('move', 'add', ...files, '--json'); assert.equal(r.code, 0, r.err)
  const { moves } = JSON.parse(r.out); assert.equal(new Set(moves.map(m => m.facet)).size, 6)
  for (const m of moves) { for (const f of ['demo.html', 'with.png', 'without.png', 'pair.png']) assert.ok(existsSync(path.join(home, 'moves', m.id, f)), `${m.id}/${f}`); assert.ok(m.reach[1440].changed > 0.02, m.id); assert.ok(m.knobs.length) }
  const show = await run('move', 'show', 'group-by-gap-ratio'); assert.match(show.out, /--ratio {2,}10/); assert.match(show.out, /pair\.png/)
  const find = await run('find', 'make the main action obvious', '--sheet'); assert.match(find.out, /^1\. spend-the-accent-once/); assert.match(find.out, /find\.png/)
  const mix = JSON.parse((await run('mix', '--auto', 'a schedule list where the main action is obvious', '--json')).out)
  assert.ok(mix.moves.some(m => m.id === 'one-off-centre-line')); const text = readFileSync(mix.brief, 'utf8'); assert.match(text, /Wrong when:/); assert.match(text, /:root \{/)
})

test('unfair, empty or copied demos are refused, each with its reason', async () => {
  const files = [
    put('two-blocks', demo({ head: '<style data-move>a{}</style>' })), put('network', demo({ body: '<h1>A heading that wraps over two whole lines at this size</h1><img src="https://cdn.example.com/a.png" alt="">' })),
    put('no-change', demo({ move: ':root{--x:1} .nowhere{opacity:var(--x)}' })), put('rigged', demo({ base: 'h1{width:1700px;white-space:nowrap}', move: ':root{--w:auto} h1{width:var(--w)!important;white-space:normal!important}' })),
    put('no-knobs', demo({ move: 'h1{line-height:1}' })), put('careless', demo(), { knobs: [{ name: 'lead', default: '1.5' }], fails: 'none', basis: '' }),
    put('copied', demo({ body: '<h1>Every berth accounted for before the tide turns</h1>' }), { from: 'tidewater:d1', basis: undefined })]
  const r = await run('move', 'add', ...files), part = n => r.err.split('\n\n').find(p => p.includes(`"${n}"`)) || r.err.split('\n\n').find(p => p.includes(n)) || ''
  assert.equal(r.code, 1); assert.match(r.err, /exactly one <style data-move> block; this one has 2/)
  assert.match(part('network'), /asks the network for https:\/\/cdn\.example\.com/); assert.match(part('no-change'), /look the same/); assert.match(part('rigged'), /"without" at 1440: the page scrolls sideways/)
  assert.match(part('no-knobs'), /no knobs/); assert.match(part('careless'), /says 1\.5 but the demo sets 1\.02/); assert.match(part('careless'), /real situation/); assert.match(part('copied'), /copy from the source/); assert.match(part('careless'), /where this comes from/)
  assert.equal(readdirSync(path.join(home, 'moves')).filter(f => /network|rigged|copied/.test(f)).length, 0)
})

test('a move from a reference keeps its source, and new writes a template that has to be filled in', async () => {
  const ok = await run('move', 'add', put('held-together', demo(), { from: 'tidewater:d2', note: 'it looks stamped' })); assert.equal(ok.code, 0, ok.err); assert.match(ok.out, /judgement on d2 was "same"/)
  assert.deepEqual(store.read('moves', 'held-together.json').source, { url: 'https://www.tidewater.example/', ref: 'tidewater', decision: 'd2' })
  const made = await run('move', 'new', path.join(work, 'fresh'), '--from', 'tidewater:d1'); assert.match(made.out, /letter-spacing: -0\.043em, where a generic page has normal/)
  const add = await run('move', 'add', path.join(work, 'fresh.json')); assert.equal(add.code, 1); assert.match(add.err, /claim, effect, fails are missing/)
  assert.match((await run('move', 'rm', 'held-together')).out, /Removed/); assert.equal(store.read('moves', 'held-together.json'), null)
})

test('auto mix never takes more than two facets from one source', async () => {
  const s = new Store(path.join(home, 'auto')), png = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#fff' } }).png().toBuffer()
  for (const [i, facet] of ['type', 'colour', 'space', 'surface'].entries()) saveMove(s, { id: `m${i}`, name: `m${i}`, facet, claim: 'quiet pages stay quiet', effect: '', fails: '', knobs: [], source: { url: `https://${i < 3 ? 'one' : 'two'}.example` }, sets: {} }, { 'demo.html': demo(), 'with.png': png })
  const r = await new Promise(done => execFile(process.execPath, [path.join(ROOT, 'bin/magpie.js'), 'mix', '--auto', 'a quiet page', '--json'], { env: { ...process.env, MAGPIE_HOME: s.home } }, (e, out) => done(JSON.parse(out))))
  assert.equal(r.moves.filter(m => m.source === 'one.example').length, 2); assert.equal(r.moves.length, 3); assert.match(r.open.map(o => o.why).join(), /already supplies 2 facets/)
})

test('originality: a repaint is too close, two facets lean, common practice passes', async () => {
  const check = async (f, ...rest) => JSON.parse((await run('similar', path.join(FIX, f), ...rest, '--json')).out)
  const itself = await check('refs/tidewater/draft.html') // first, so that the reference's fingerprint is stored once
  const [clone, rounded, leaning, generic, twins] = await Promise.all([check('designs/clone.html'), check('designs/rounded-clone.html'), check('designs/leaning.html'), check('designs/generic.html'), check('designs/generic.html', '--ref', path.join(FIX, 'designs/generic-2.html'))])
  assert.equal(itself.verdict, 'too close'); assert.ok(Object.values(itself.refs[0].facets).every(f => f.level !== 'far'))
  assert.equal(clone.verdict, 'too close'); assert.match(clone.reason, /palette, type, layout and spacing/); assert.equal(clone.refs[0].facets.copy.level, 'far')
  assert.equal(rounded.verdict, 'too close', JSON.stringify(rounded.refs[0].facets)); assert.equal(rounded.refs[0].facets.layout.level, 'close') // rounder numbers, a stock typeface, one more line in the heading
  assert.equal(leaning.verdict, 'leaning'); assert.deepEqual(Object.entries(leaning.refs[0].facets).filter(([, f]) => f.level !== 'far').map(([k]) => k), ['palette', 'type'])
  assert.equal(generic.verdict, 'inspired'); assert.equal(twins.verdict, 'inspired', JSON.stringify(twins.refs[0].facets))
  assert.ok(existsSync(path.join(home, 'refs/tidewater/print.json')))
})

test('verdict rules', () => {
  const f = o => Object.fromEntries(['palette', 'type', 'layout', 'spacing', 'copy', 'assets', 'code'].map(k => [k, { level: o[k] || 'far' }]))
  assert.equal(verdict(f({})).verdict, 'inspired'); assert.equal(verdict(f({ type: 'close' })).verdict, 'inspired'); assert.equal(verdict(f({ type: 'close', palette: 'close' })).verdict, 'leaning')
  assert.equal(verdict(f({ type: 'close', palette: 'close', layout: 'near' })).verdict, 'too close'); assert.equal(verdict(f({ copy: 'close' })).verdict, 'too close'); assert.equal(verdict(f({ assets: 'near' })).verdict, 'leaning')
  assert.equal(typeof likeness, 'function')
})

test('the skill and the README only mention commands and flags that exist', async t => {
  const { loadCommands } = await import('../src/cli.js'), cmds = await loadCommands()
  for (const doc of ['skill/SKILL.md', 'README.md']) {
    const text = readFileSync(path.join(ROOT, doc), 'utf8')
    for (const [, name, rest] of text.matchAll(/(?:^|`)magpie ([a-z]+)([^`\n]*)/gm)) {
      // Built on other branches; once they are all merged this exception can go.
      if (!cmds[name] && ['open', 'look', 'why', 'act', 'sweep', 'motion', 'take', 'check', 'ablate', 'judge'].includes(name)) { t.diagnostic(`${doc}: "${name}" is not in this checkout yet`); continue }
      assert.ok(cmds[name], `${doc} mentions "magpie ${name}", which does not exist`)
      const known = `${cmds[name].usage} --json --help ${name === 'mix' ? FACETS.map(f => `--${f}`).join(' ') : ''}`
      for (const [flag] of rest.split('#')[0].matchAll(/--[a-z][\w-]*/g)) assert.match(known, new RegExp(`${flag}\\b`), `${doc}: magpie ${name} ${flag}`)
    }
  }
})
