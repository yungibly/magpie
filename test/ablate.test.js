import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { ablate, compose, diff } from '../src/core/ablate.js'
import { RULES } from '../src/core/bland.js'
import { privateBrowser } from '../src/core/browser.js'
import { decide, lab, read, survey, unlab } from '../src/core/decisions.js'
import { resolve, tagAll, sel } from '../src/core/handles.js'
import { freeze } from '../src/core/page.js'
import { PAGE_RUNTIME } from '../src/core/runtime.js'
import { frame } from '../src/core/pairs.js'
import { Store } from '../src/core/store.js'
import ablateCommand from '../src/commands/ablate.js'
import { compile, parseTries } from '../src/core/tries.js'
import { steady } from '../src/core/util.js'
import judgeCommand, { parseAnswers } from '../src/commands/judge.js'

const FIX = fileURLToPath(new URL('./fixtures/ablate/', import.meta.url)), home = mkdtempSync(path.join(tmpdir(), 'magpie-ablate-')), store = new Store(home)
let browser
before(async () => { browser = await privateBrowser() })
after(async () => { await browser?.close(); rmSync(home, { recursive: true, force: true }) })

const SLOW = +process.env.MAGPIE_SLOW || 1 // MAGPIE_SLOW=4 npm test holds the CPU back throughout, as on a busy build machine
/** `held` freezes the page the way an open session is. */
async function open(name, { held = true, slow = SLOW } = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); if (held) await page.addInitScript(PAGE_RUNTIME)
  await page.goto('file://' + path.join(FIX, name + '.html')); await page.evaluate(() => document.fonts.ready)
  if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  if (held) await freeze(page)
  const handle = await resolve(page, '[data-ref-root]'); await tagAll(page, sel(handle)); return { page, handle }
}
async function command(cmd, args, flags = {}) { let text, data; await cmd.run({ args, flags, store, print: (t, d) => { text = t; data = d }, note() {} }); return { text, data } }
const ids = list => list.map(d => d.key.replace(/:.*/, ''))

test('finds the decisions in a designed section and none in a generic one', async () => {
  const look = async name => { const { page, handle } = await open(name), d = decide(read(await survey(page, handle)), RULES); await page.close(); return d }
  const { decisions, failed } = await look('hero'); assert.deepEqual(failed, [])
  for (const k of ['weight', 'tracking', 'leading', 'size', 'two-tone', 'caps', 'ground', 'section', 'run-in', 'align', 'columns', 'rules', 'radius', 'button', 'shadow']) assert.ok(ids(decisions).includes(k), `finds ${k} among ${ids(decisions)}`)
  const list = decisions.find(d => d.key.startsWith('rules')); assert.equal(list.count, 4, 'one decision covers all four rows')
  assert.match(decisions.find(d => d.key === 'weight:headline').title, /300, not 700/)
  assert.equal(new Set(decisions.map(d => d.key)).size, decisions.length, 'keys are unique')
  assert.deepEqual((await look('generic')).decisions.map(d => d.title), [])
})

test('reads roles from what surrounds a thing, and undoes compositions as one', async () => {
  const see = async name => { const { page, handle } = await open(name), r = await ablate(page, handle, { rules: RULES, top: 14 }); await page.close(); return r }, titles = r => r.kept.map(d => d.title).join('\n')
  const tiles = await see('tiles'), t = titles(tiles); assert.deepEqual(tiles.failed, [])
  assert.match(t, /Headline at 72px/); assert.match(t, /Small titles at 17px/) // tile titles are h2, the panel sits in one tile, and a tall tile stands beside two short ones
  assert.doesNotMatch(t, /Headline at 17px|-\d+px apart|32px corners/); assert.match(t, /Grid of 5 in mixed sizes, one of them tall/); assert.match(t, /Picture runs out of its card/)
  const heights = tiles.kept.find(d => d.key.startsWith('varied')).shot.height; assert.ok(heights < tiles.base.height + 60, 'the even grid has no hole or stretched card in it')
  const layers = await see('layers'), key = k => layers.kept.find(d => d.key.split(':')[0] === k), l = titles(layers)
  assert.match(l, /Text split into a layer under the artwork and one over it/); assert.match(key('artwork').title, /not in a box/); assert.ok(key('artwork').against, 'has another good choice to compare with')
  const lit = key('spotlight'), at = frame(layers.base, lit.shot, lit.m, { targets: lit.targets.map(t => layers.index.get(t.h)), about: lit.about.map(h => layers.index.get(h)) }).a
  for (const h of lit.about) { const [x, , w] = layers.base.rects.slice(layers.index.get(h) * 4); assert.ok(x >= at.x && x < at.x + at.w && w, `the pair shows ${h}, lit or not`) }
  for (const d of layers.kept) assert.ok(!d.shares, `${d.key} fights over a property with ${d.shares}`)
})

test('when two decisions want one property, the one about a relation wins and a compensation yields', () => {
  const set = (key, h, css, more = {}) => ({ key, ...more, targets: [{ h, css, ...more.t }] }), css = l => compose(l).targets.find(t => t.h === 'e2').css
  const lit = set('spotlight', 'e2', { color: '#111' }, { strong: true, t: { like: 'e1' } }), ink = { key: 'ink', targets: [{ h: 'e1', css: { color: '#222' } }, { h: 'e2', css: { color: '#999' } }] }
  for (const order of [[lit, ink], [ink, lit]]) { assert.equal(css(order).color, '#222', 'copies what the lit one has become'); assert.equal(compose(order).shares.size, 0) }
  const size = set('size', 'e2', { 'line-height': '1.1' }, { t: { soft: true } }), lead = set('leading', 'e2', { 'line-height': '1.4' }); assert.equal(css([lead, size])['line-height'], '1.4')
  assert.deepEqual([...compose([lead, set('other', 'e2', { 'line-height': '2' })]).shares.keys()].length, 2, 'a real collision is reported')
})

/** A 320x320 picture: a heading box, and a box under it. */
const picture = (head, box) => { const px = Buffer.alloc(320 * 320 * 3, 255), rects = [0, 0, 320, 320, ...head.r, ...box.r]
  for (const { r: [x, y, w, h], c } of [head, box]) for (let v = y; v < y + h; v++) for (let u = x; u < x + w; u++) px.fill(c, (v * 320 + u) * 3, (v * 320 + u) * 3 + 3)
  return { px, width: 320, height: 320, rects } }

test('only the target counts: what it pushes along does not, and moving counts only when moving is the point', () => {
  const under = y => ({ r: [20, y, 200, 60], c: 40 }), was = picture({ r: [20, 20, 200, 40], c: 160 }, under(100)), o = { parents: [-1, 0, 0], scope: new Set([1]) }
  const darker = diff(was, picture({ r: [20, 20, 200, 40], c: 60 }, under(100)), o), pushed = diff(was, picture({ r: [20, 20, 200, 40], c: 60 }, under(180)), o)
  assert.ok(darker.score > 0.02); assert.ok(Math.abs(pushed.score - darker.score) < darker.score * 0.1, `${pushed.score} is about ${darker.score}`); assert.equal(pushed.pushed, 80)
  const moved = picture({ r: [100, 20, 200, 40], c: 160 }, under(100))
  const [self, parent] = ['self', 'parent'].map(hold => diff(was, moved, { ...o, hold }).score); assert.ok(self < parent * 0.4, `${self} is far under ${parent}`)
  assert.equal(diff(was, was).score, 0)
})

test('ranks decisions, drops what does nothing or breaks the layout, and leaves the page as it was', async () => {
  const { page, handle } = await open('hero'), look = () => page.evaluate(() => [innerWidth, innerHeight, scrollY, document.adoptedStyleSheets.length, document.querySelectorAll('[data-mp-away]').length, document.documentElement.outerHTML].join()), was = await look(), shot = await steady(() => page.screenshot())
  const extra = [
    { id: 'breaks', facet: 'type', why: 'test', find: F => ({ title: 'Heading far too tall for its box', of: [F.top], props: [], targets: [{ el: F.text('headline')[0].el, css: { height: '10px' } }] }) },
    { id: 'idle', facet: 'type', why: 'test', find: F => ({ title: 'Nothing changes', of: [F.top], props: [], targets: [{ el: F.top, css: { 'text-indent': '0px' } }] }) },
  ]
  const r = await ablate(page, handle, { rules: [...RULES, ...extra], top: 5 })
  assert.deepEqual(r.broken.map(b => [b.key, b.fault]), [['breaks', 'overlaps']]); assert.ok(r.idle.some(d => d.key === 'idle'))
  assert.equal(r.floor.changed, 0); assert.equal(r.floor.score, 0)
  const score = k => r.kept.find(d => d.key.startsWith(k))?.m.score || 0
  assert.ok(score('weight:headline') > score('caps') && score('columns') > score('radius'), r.kept.map(d => `${d.key} ${d.m.score}`).join(', '))
  assert.ok(r.kept[0].lift.score > 0); assert.ok(r.bland.closed.share > 0.2 && r.bland.closed.share <= 1)
  assert.equal(await look(), was); assert.ok((await steady(() => page.screenshot())).equals(shot)); await page.close()
})

test('the noise floor is zero on a held page and shows when a page will not stand still, on a slow machine too', async () => {
  const run = async held => { const { page, handle } = await open('restless', { slow: 4, held }), r = await ablate(page, handle, { rules: RULES, facets: ['type'], top: 1 }); await page.close(); return r.floor }
  const held = await run(true), loose = await run(false)
  assert.equal(held.changed, 0); assert.ok(loose.changed > 0.001 && loose.score > 0.0008, `${loose.changed} ${loose.score}`)
})

const seed = (name, html, more = {}) => { const dir = path.join(home, 'refs', name); mkdirSync(dir, { recursive: true }); cpSync(path.join(FIX, html), path.join(dir, 'clean.html')); store.saveRef({ name, url: 'http://bakery.example/', handle: 's1', clean: 'clean.html', draft: null, decisions: [], ...more }); return dir }

test('on a reference: points at the line, keeps other fields, ids and verdicts, and warns when the page moves', async () => {
  const dir = seed('bakery', 'hero.html', { palette: ['#8a2b12'], behaviour: { hover: 1 } }), lines = readFileSync(path.join(FIX, 'hero.html'), 'utf8').split('\n')
  const { text, data } = await command(ablateCommand, ['bakery'], { max: '6', facet: 'type,composition,space' })
  assert.match(text, /reach: how much changes at a glance/); assert.match(text, /Neither says the original is better/); assert.doesNotMatch(text, /WARNING/); assert.ok(text.split('\n').length < 60)
  for (const [key, want] of [['weight:headline', 'font-weight: 300'], ['tracking:headline', 'letter-spacing: -0.03em'], ['columns', 'grid-template-columns: 2fr 1fr'], ['section', 'padding-block: 150px 40px']]) { const d = data.decisions.find(d => d.key.startsWith(key)); assert.equal(d.code.file, 'clean.html'); assert.ok(lines[d.code.line - 1].includes(want), `${key} is line ${d.code.line}: ${lines[d.code.line - 1]}`) }
  const ref = store.ref('bakery'); assert.deepEqual(ref.palette, ['#8a2b12']); assert.deepEqual(ref.behaviour, { hover: 1 })
  for (const d of ref.decisions.filter(d => d.pair)) for (const k of ['with', 'without']) assert.ok(existsSync(path.join(dir, d.pair[k])))
  assert.equal((await sharp(data.sheets[0]).metadata()).width, 1600)

  ref.decisions.reverse()[0].verdict = { pick: 'with', strength: 2, why: 'kept', at: 'then' }; store.saveRef(ref)
  await command(ablateCommand, ['bakery'], { facet: 'type', max: '3' }); const now = store.ref('bakery')
  assert.deepEqual(Object.fromEntries(now.decisions.map(d => [d.key, d.id])), Object.fromEntries(ref.decisions.map(d => [d.key, d.id]))); assert.equal(now.decisions.find(d => d.id === ref.decisions[0].id).verdict.why, 'kept')
  const third = now.decisions.filter(d => d.facet === 'type' && d.pair)[2]; third.verdict = { pick: 'with', strength: 2, why: 'seen', at: 'then', against: ['without'] }; store.saveRef(now); const pics = ['with', 'without'].map(k => readFileSync(path.join(dir, third.pair[k])))
  const fewer = await command(ablateCommand, ['bakery'], { max: '1' }), same = store.ref('bakery').decisions.find(d => d.id === third.id); assert.equal(same.verdict?.why, 'seen', 'too weak to be photographed this time, so it keeps the pictures it was judged by'); assert.deepEqual(['with', 'without'].map(k => readFileSync(path.join(dir, same.pair[k]))), pics); assert.doesNotMatch(fewer.text, new RegExp(`earlier: .*${third.id}`))

  seed('restless', 'restless.html'); assert.match((await command(ablateCommand, ['restless'], { facet: 'type', max: '1' })).text, /WARNING: the untouched section changed by itself/)
  await assert.rejects(command(ablateCommand, ['bakery'], { facet: 'motion' }), /says nothing about motion/); await assert.rejects(command(ablateCommand, ['bakery'], { facet: 'colours' }), /--facet takes any of/)
})

test('an idea of your own is measured beside the rest, and what cannot be tried is said', async () => {
  const [a, b] = parseTries('/* two */ calm list: .row, e3 > b { border-color: transparent; background: url("a;b") } .note { hide }\ndull: h1 { recolor: #b08a55 > #888 }')
  assert.deepEqual([a.name, a.rules.length, a.rules[0].css.length, a.rules[1].helpers[0][0], b.rules[0].helpers[0]], ['calm list', 2, 2, 'hide', ['recolour', '#b08a55 > #888']]); assert.equal(parseTries(a.source)[0].source, a.source)
  for (const bad of ['', '.a { }', 'x: .b { nonsense }', '@media print { .a { color: red } }', 'just words']) assert.throws(() => parseTries(bad), /Write it as: --try/)

  seed('garden', 'tiles.html'); const go = (...ideas) => command(ablateCommand, ['garden'], { try: ideas, max: '4' })
  const first = await command(ablateCommand, ['garden'], { try: ['no panel: .panel { hide }'], max: '2', facet: 'type' }), own = first.data.decisions.find(d => d.origin === 'agent'); assert.match(first.text, /No panel \(yours\)/); assert.ok(own.reach.score > 0.01 && own.lift.score > 0); assert.ok(first.data.decisions.length > 3); assert.match(first.text, /Test your own idea: magpie ablate garden --try/)
  const next = await go('stripes whole: .run .art div { fit }', 'blue stripes: .run { recolour: #d8462b > #2b6cd8 }', 'even: .grid { even }', 'ghost: .nope { color: red }', 'same: h2 { font-weight: 600 }', 'typo: .tile { colr: red }', 'none: h1 { recolour: #00ff00 > #fff }')
  assert.deepEqual(next.data.decisions.map(d => d.title).sort(), ['Blue stripes', 'Even', 'Stripes whole'], 'only the ideas are measured this time')
  assert.match(next.text, /"ghost": "\.nope" matches nothing in this section.* Classes here: .*\.tile/); assert.match(next.text, /"Same": matches 5, but nothing you could see changes, because font-weight already has that value/); assert.match(next.text, /judge garden --only d\d/)
  const whole = await sharp(path.join(home, 'refs', 'garden', 'ablate', `${next.data.decisions.find(d => d.title === 'Blue stripes').id}-without.png`)).stats(); assert.ok(whole.channels[2].mean > whole.channels[0].mean - 40, 'blue has come in')
  assert.match(next.text, /"colr: red" is not valid CSS/); assert.match(next.text, /nothing in "h1" has a colour near #00ff00/); await assert.rejects(go('ghost: .nope { color: red }'), /matches nothing/)
  const kept = store.ref('garden').decisions; assert.equal(kept.filter(d => d.origin === 'agent').length, 4)
  const again = await command(ablateCommand, ['garden'], { max: '3' }); assert.equal(again.data.decisions.filter(d => d.origin === 'agent').length, 4, 'a full run keeps the ideas'); assert.match(again.text, /Changed nothing: .*corners/); assert.equal(again.data.decisions.find(d => d.title === 'No panel').id, own.id)
})

const KILN = [[46, 111, 149], [214, 178, 63], [147, 64, 90], [77, 140, 92]] // the four pictures in pile.html
/** How many pixels of a picture have this colour. */
const count = ({ data, info }, c) => { let n = 0; for (let i = 0; i < data.length; i += info.channels) if (Math.abs(data[i] - c[0]) + Math.abs(data[i + 1] - c[1]) + Math.abs(data[i + 2] - c[2]) < 6) n++; return n }

test('sticky parts are photographed where they are laid out, in a section that scrolls or is pinned itself', async () => {
  for (const pinned of [false, true]) {
    const { page, handle } = await open('pile'); if (pinned) await page.addStyleTag({ content: '.shelf { position: sticky; top: 0 }' })
    const r = await ablate(page, handle, { rules: [], tries: pinned ? undefined : compile(page, sel(handle), parseTries('no pile: .pin { position: static } sticky words: .words p { position: sticky; top: 300px }'), { lab, unlab }) })
    const { base } = r, shot = { data: base.px, info: { channels: 3 } }, drawn = await page.evaluate(() => document.querySelector('.pic').clientWidth * 420)
    for (const c of KILN) assert.equal(count(shot, c), drawn, 'every picture is there once, and whole')
    for (const d of r.kept) assert.ok(d.m.score < 1e-6, `"${d.title}" changes nothing at rest, but was given ${d.m.score}`)
    assert.equal(r.floor.score, 0); assert.equal(r.floor.changed, 0)
    if (!pinned) { const p = r.kept.find(d => d.title === 'No pile').passing; assert.ok(p?.m.score > 0.02 && p.at > 0, 'differs while scrolling')
      assert.equal(count({ data: p.a.px, info: { channels: 3 } }, KILN[0]) > 0 || count({ data: p.a.px, info: { channels: 3 } }, KILN[1]) > 0, true); assert.notDeepEqual(p.a.px, p.b.px) }
    assert.equal(await page.evaluate(() => document.querySelectorAll('[data-mp-still],[data-mp-away]').length + [...document.querySelectorAll('.pin')].filter(e => getComputedStyle(e).position !== 'sticky').length), 0, 'left as it was')
    await page.close()
  }
})

test('rows cut alike are one decision, whatever their texts measure', async () => {
  const { page, handle } = await open('pile'), { decisions, failed } = decide(read(await survey(page, handle)), RULES), list = decisions.filter(d => d.key.startsWith('columns'))
  await page.addStyleTag({ content: '.pic, .words, .name { grid-column: span 4 } .words { width: 200px }' }); const even = decide(read(await survey(page, handle)), RULES).decisions.filter(d => d.key.startsWith('columns')); await page.close()
  assert.deepEqual(even.map(d => d.title), [], 'columns are even though the texts in them are not')
  assert.deepEqual(failed, []); assert.deepEqual(list.map(d => d.count), [4]); assert.match(list[0].title, /58 \/ 24 \/ 16/); assert.equal(list[0].targets.filter(t => t.css.display === 'grid').length, 4, 'and undoing it undoes all four')
})

test('what shows only while scrolling is said and can be judged, and a pair shows what things line up with', async () => {
  const dir = path.join(home, 'refs', 'pile'), draw = async f => { const { data, info } = await sharp(path.join(dir, f)).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, info } }
  mkdirSync(dir, { recursive: true }); writeFileSync(path.join(dir, 'clean.html'), readFileSync(path.join(FIX, 'pile.html'), 'utf8').replace(/<footer>.*<\/footer>/, '')); writeFileSync(path.join(dir, 'ref.json'), JSON.stringify({ name: 'pile', clean: 'clean.html', decisions: [] }))
  const tries = ['no pile: .pin { position: static }', 'nothing: .row { opacity: 1 }', 'tags follow: .words { justify-content: flex-start; gap: 16px }', 'names in the middle: h3 { align-self: center }']
  const { text, data } = await command(ablateCommand, ['pile'], { facet: 'composition', try: tries }), get = t => data.decisions.find(d => d.title === t)
  assert.doesNotMatch(text, /WARNING/, 'nothing in it moves by itself'); assert.match(text, /stayed identical/)
  const pile = get('No pile'); assert.equal(pile.reach.score, 0); assert.ok(pile.moment.at > 0 && pile.moment.reach.score > 0.02); assert.equal(pile.props[0].from, 'sticky')
  assert.match(text, new RegExp(`${pile.id}: at rest nothing changes; this shows only while scrolling`)); assert.match(text, /"Nothing": matches 4, but nothing you could see changes, at rest or at the \d+ places looked at while scrolling past/)
  const [a, b] = [await draw(pile.pair.with), await draw(pile.pair.without)]; assert.equal(a.info.height, 900); assert.notDeepEqual(a.data, b.data)
  for (const t of ['Tags follow', 'Names in the middle', 'Heading starts at the left edge, not centred']) { const p = await draw(get(t).pair.with), w = p.info.width; assert.ok(count(p, KILN[0]) > 420 * 700, `"${t}" shows the picture (${w} wide)`) }
  const round = (await command(judgeCommand, ['pile'], { only: pile.id })).data.questions.map(q => q.q), key = store.read('refs', 'pile', 'judge', 'round.json').items, mine = key.find(i => !i.control)
  const said = await command(judgeCommand, ['pile'], { answers: round.map(q => (q === mine.q ? `${q}=${'AB'[mine.order.indexOf('with')]}:3:the pile` : `${q}=same`)).join('; ') }); assert.match(said.text, /original beat your version/)
  assert.equal(store.ref('pile').decisions.find(d => d.id === pile.id).verdict.pick, 'with')
})

test('answers can be written by hand or as JSON', () => {
  const plain = parseAnswers('q1=A:2:calm; airy, open; q2=same; 3=b : loud'), json = parseAnswers('{"q1":{"pick":"A","strength":2,"why":"calm; airy, open"},"q2":"same","q3":"B:1:loud"}')
  assert.deepEqual([...plain.answers], [...json.answers]); assert.deepEqual(plain.answers.get('q3'), { pick: 'B', strength: 1, why: 'loud' }); assert.deepEqual(plain.bad, [])
  assert.equal(parseAnswers('q1=D').bad.length, 1); assert.throws(() => parseAnswers('{"q1":'), /not valid JSON/)
})

const files = dir => Object.fromEntries(readdirSync(dir, { withFileTypes: true }).filter(f => f.isFile()).map(f => [f.name, readFileSync(path.join(dir, f.name)).toString('base64')]))
const facts = async html => { const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); await page.setContent(`<style>*{box-sizing:border-box;margin:0;padding:0} body{font:20px/1.4 sans-serif;color:#223;background:#fff} section{position:relative;padding:60px;height:700px}</style><section data-ref-root>${html}</section>`); const h = await resolve(page, '[data-ref-root]'); await tagAll(page, sel(h)); const d = decide(read(await survey(page, h)), RULES).decisions; await page.close(); return d }
const reds = async file => { const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true }); let n = 0; for (let i = 0; i < data.length; i += info.channels) if (data[i] > 150 && data[i + 1] < 90 && data[i + 2] > 50 && data[i + 2] < 140) n++; return n }

test('each width has pictures, ids, verdicts and questions of its own', async () => {
  const dir = seed('ferry', 'disc.html'), run = async (width, more) => command(ablateCommand, ['ferry'], { width: String(width), facet: 'type,composition', ...more }), pics = () => files(path.join(dir, 'ablate')), of = (ref, w) => ref.decisions.filter(d => d.width === w)
  await run(1440); const first = store.ref('ferry'); assert.ok(first.decisions.length >= 4); for (const [i, d] of first.decisions.entries()) d.verdict = { pick: 'with', strength: 2, why: `reason ${i}`, at: '2026-12-01T09:00:00.000Z', against: ['without'] }; store.saveRef(first)
  const before = pics(), known = JSON.stringify(first.decisions), phone = await run(390)
  assert.deepEqual(pics(), before, 'no picture of the first width was touched'); assert.match(phone.text, /390 wide/); assert.match(phone.text, /Kept apart from the results at 1440/)
  const both = store.ref('ferry'), small = of(both, 390); assert.equal(JSON.stringify(of(both, 1440)), known); assert.equal(both.ablation.width, 1440); assert.equal(both.ablations[390].width, 390); assert.ok(small.length >= 3)
  for (const d of small) { assert.match(d.id, /^d\d+@390$/); assert.equal(d.verdict, null); assert.match(d.pair.with, /^ablate\/390\//); assert.ok(existsSync(path.join(dir, d.pair.with))); const twin = first.decisions.find(q => q.id === d.id.split('@')[0]); if (twin) assert.equal(twin.key.split(':')[0], d.key.split(':')[0]) }
  assert.ok(small.some(d => first.decisions.some(q => q.key === d.key && `${q.id}@390` === d.id)), 'one decision has one number at both')

  // Questions can be open at both. Answers go to the width they were asked about, and to no other.
  const judge = flags => command(judgeCommand, ['ferry'], flags), round = (...at) => store.read('refs', 'ferry', 'judge', ...at, 'round.json').items, all = (items, pick) => items.map(i => `${i.q}=${i.control ? 'same' : `${'ABC'[i.order.indexOf(pick)]}:2:seen`}`).join('; ')
  const wide = await judge(); assert.match(wide.text, /from ferry, 1440 wide/); assert.match(wide.text, /--width 390/); const laid = round(), narrow = await judge({ width: '390', max: '4' }); assert.match(narrow.text, /390 wide/); assert.match(narrow.text, /magpie judge ferry --width 390 --answers/); assert.deepEqual(round(), laid)
  await assert.rejects(judge({ answers: 'q1=A' }), /Questions are open at 1440 and 390.*--width 1440 or --width 390/); await assert.rejects(judge({ width: '800' }), /no results at 800 wide.*1440, 390/); await assert.rejects(judge({ only: `d1,${small[0].id}` }), /different widths/)
  await judge({ width: '390', answers: all(round('390'), 'without') }); const judged = store.ref('ferry'); assert.equal(JSON.stringify(of(judged, 1440)), known); assert.ok(of(judged, 390).some(d => d.verdict?.pick === 'without'))

  // Back at the first width everything is as it was.
  const back = await run(1440), now = store.ref('ferry'); assert.deepEqual(of(now, 1440).map(d => [d.id, d.key, d.verdict]), first.decisions.map(d => [d.id, d.key, d.verdict])); assert.equal(JSON.stringify(of(now, 390)), JSON.stringify(of(judged, 390))); assert.equal(back.data.width, 1440)
  for (const d of now.decisions) for (const k of ['with', 'without']) assert.ok(existsSync(path.join(dir, d.pair[k])), d.id)
})

test('a verdict belongs to the pictures it was given for, and an id to one decision for good', async () => {
  const dir = seed('ostrel', 'disc.html'), page = path.join(dir, 'clean.html'), html = readFileSync(page, 'utf8'), run = () => command(ablateCommand, ['ostrel'], { facet: 'type,composition' }), judge = flags => command(judgeCommand, ['ostrel'], flags), by = (ref, k) => ref.decisions.find(d => d.key.startsWith(k))
  await run(); const ref = store.ref('ostrel'); for (const d of ref.decisions) d.verdict = { pick: 'with', strength: 2, why: 'good', at: '2026-12-01T09:00:00.000Z', against: ['without'] }; store.saveRef(ref); await judge(); const items = store.read('refs', 'ostrel', 'judge', 'round.json').items
  // The lines no longer step in, and the letters are green: other pictures, one decision less.
  writeFileSync(page, html.replace('margin-left: 5%', 'margin-left: 0').replace('color: #10312b', 'color: #1d8a5b')); const changed = await run(), now = store.ref('ostrel'), step = by(ref, 'steps')
  assert.match(changed.text, /verdicts? (was|were) given for pictures that look different now or are gone.*Ask again: magpie judge ostrel --only d/); assert.equal(by(now, 'weight').verdict, null); assert.equal(by(now, 'weight').earlier[0].why, 'good'); assert.ok(changed.data.setAside.includes(by(now, 'weight').id))
  assert.equal(by(now, 'steps'), undefined); assert.match(changed.text, new RegExp(`Not found this time: .*${step.id}`)); assert.ok(!now.decisions.some(d => d.id === step.id)); assert.ok(now.dropped.some(d => d.id === step.id))
  await assert.rejects(judge({ answers: items.map(i => `${i.q}=${i.control ? 'same' : 'A:2:x'}`).join('; ') }), /its pictures have changed, so the answers no longer fit/)
  writeFileSync(page, html); await run(); assert.equal(by(store.ref('ostrel'), 'steps').id, step.id, 'it comes back under its own number')
})

test('a shape under the words and lines that step in are proposed; what only looks like them is not', async () => {
  const { page, handle } = await open('disc'), r = await ablate(page, handle, { rules: RULES, facets: ['composition'], top: 6 }); await page.close(); const shape = r.kept.find(d => d.key.startsWith('shape')), step = r.kept.find(d => d.key.startsWith('steps'))
  assert.match(shape.title, /Disc in #f2784b, as tall as the section, under the ends of the lines/); assert.ok(shape.against); assert.ok(r.kept.indexOf(shape) < 2, 'it leads the list'); assert.match(step.title, /Every second line steps in by 5\dpx/); assert.ok(step.against); assert.equal(step.targets.length, 2)
  const rows = await facts('<ul style="list-style:none;display:flex;gap:40px"><li style="width:200px;height:200px;background:#cde">one</li><li style="width:200px;height:200px;background:#cde;margin-top:48px">two</li><li style="width:200px;height:200px;background:#cde">three</li><li style="width:200px;height:200px;background:#cde;margin-top:48px">four</li></ul>'); assert.ok(ids(rows).includes('steps'), ids(rows).join())
  for (const [what, html] of Object.entries({
    'centred lines': '<h1 style="text-align:center;font-size:60px">A line that is long enough<br>and a short one<br>then a long one once again<br>and short</h1><p style="text-align:center"><span style="display:block">Rather a long line of words here</span><span style="display:block">a short one</span><span style="display:block">Rather a long line of words here</span></p>',
    'lines set to the right': '<p style="text-align:right"><span style="display:block">Rather a long line of words here</span><span style="display:block">a short one</span><span style="display:block">Rather a long line of words here</span></p>',
    'a lit tab and a badge': '<nav style="display:flex;gap:8px"><a style="padding:8px 20px;border-radius:99px;background:#dde">Boats</a><a style="padding:8px 20px">Tides</a><a style="padding:8px 20px">Ropes</a></nav><span style="display:inline-block;padding:4px 12px;border-radius:99px;background:#ffd60a">new</span>',
    'cards and a band': '<div style="background:#eef;position:absolute;inset:0"></div><div style="position:relative;display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px"><div style="background:#fff;border-radius:16px;padding:24px">One card with words</div><div style="background:#fff;border-radius:16px;padding:24px">Another card with words</div><div style="background:#fff;border-radius:16px;padding:24px">The third card with words</div></div>',
    'boxes of several kinds': '<div><div style="height:90px;font-size:40px">A title for what follows</div><div style="height:90px;margin-left:40px">Some smaller text below it, set further in</div><div style="height:90px;font-size:28px">And a closing line</div></div>',
    'a disc nobody reads over': '<p>Words up here on the left.</p><i style="position:absolute;right:40px;bottom:40px;width:260px;height:260px;border-radius:50%;background:#fc0"></i>',
  })) { const found = ids(await facts(html)); assert.ok(!found.some(k => /^(shape|steps)$/.test(k)), `${what}: ${found}`) }
})

test('points at the rule of the drawn part, and shows the same lines in both halves', async () => {
  const dir = seed('sun', 'disc.html'), page = path.join(dir, 'clean.html'); writeFileSync(page, readFileSync(page, 'utf8').replace('</style>', '  .line:first-child { color: #c2185b }\n</style>')); const lines = readFileSync(page, 'utf8').split('\n')
  const { data } = await command(ablateCommand, ['sun'], { max: '1', facet: 'type', try: ['white sun: .panel::before { background: white }', 'rest small: .line:nth-child(n+2) { font-size: 28px }'] }), own = k => data.decisions.find(d => d.title === k)
  assert.match(lines[own('White sun').code.line - 1], /background: #f2784b/)
  const [a, b] = await Promise.all(['with', 'without'].map(k => reds(path.join(dir, own('Rest small').pair[k])))); assert.ok(a > 3000 && b > 3000 && Math.abs(a - b) < a * 0.1, `the first line is whole in both: ${a} and ${b} points of it`)
})

test('a version is not blamed for what was unreadable before, nor for a face the page does not have', async () => {
  seed('nets', 'window.html'); const { text, data } = await command(ablateCommand, ['nets'], { max: '3' }); assert.match(text, /Could not be shown[^\n]*Italic for contrast \(Leaning is there in italic only\)/); assert.doesNotMatch(text, /Changed nothing:[^\n]*Italic/); assert.match(text, /1 cannot be shown here/)
  const own = await command(ablateCommand, ['nets'], { try: ['no copy: .copy { display: none }', 'no words: .stack p { display: none }', 'reading size: .screen { --zoom: 1 }', 'cut note: .note { height: 12px }', 'upright: h1 { font-style: normal }'] }), fault = k => new RegExp(`${own.data.decisions.find(d => d.title === k).id}: your version breaks something \\((.*?)\\)`).exec(own.text)?.[1]
  assert.deepEqual(['No copy', 'No words', 'Reading size', 'Cut note'].map(fault), [undefined, 'text gone', undefined, 'text clipped']); assert.match(own.text, /"Upright": matches 1, but nothing you could see changes\. Leaning is there in italic only/); assert.ok(data.decisions.length)
})

test('judging is blind until every question is answered, then gives verdicts by their strength', async () => {
  // Needs only stored pictures, so it does not depend on what ablation finds.
  const dir = store.dir('refs', 'trial', 'ablate'), pic = (r, g, b) => sharp({ create: { width: 360, height: 120, channels: 3, background: { r, g, b } } }).png().toBuffer(), decisions = []
  for (let i = 1; i <= 7; i++) { for (const [k, g] of [['with', 40], ['without', 160], ['rival', 220]]) writeFileSync(path.join(dir, `d${i}-${k}.png`), await pic(20 * i, g, 90)); decisions.push({ id: `d${i}`, key: `k${i}`, facet: 'type', title: `Secret title ${i}`, props: [], reach: { score: 0.1 / i }, verdict: null, pair: { with: `ablate/d${i}-with.png`, without: `ablate/d${i}-without.png` }, ...(i < 4 && { rival: { title: `Rival ${i}`, picture: `ablate/d${i}-rival.png` } }) }) }
  store.saveRef({ name: 'trial', decisions, palette: ['#000'] }); const round = () => store.read('refs', 'trial', 'judge', 'round.json').items, judge = flags => command(judgeCommand, ['trial'], flags)
  const asked = await judge(); assert.doesNotMatch(asked.text + JSON.stringify(asked.data), /Secret|Rival|d\d-with|round\.json|control/); assert.equal(asked.data.questions.length, 9); assert.ok(asked.data.sheets.length <= 2)
  const items = round(), want = { d1: 'with', d2: 'rival', d3: 'without', d4: 'with', d5: 'same', d6: 'without', d7: 'with' }, say = i => (i.control || want[i.decision] === 'same' ? 'same' : 'ABC'[i.order.indexOf(want[i.decision])]), power = i => (i.decision === 'd6' ? 1 : 2)
  assert.equal(items.filter(i => i.control).length, 2); assert.deepEqual(asked.data.questions.map(q => q.versions.length), items.map(i => i.order.length)); assert.deepEqual(items.map(i => i.q), items.map((_, n) => `q${n + 1}`))
  // Numbered as one reads: the picture at the top left of the sheet is q1.
  const top = await sharp(asked.data.sheets[0].file).extract({ left: 40, top: 80, width: 4, height: 4 }).raw().toBuffer(), q1 = items[0]; assert.deepEqual([top[0], top[1]], [20 * +q1.decision.slice(1), { with: 40, without: 160, rival: 220 }[q1.order[0]]])
  const early = await judge({ answers: `q1=${say(q1)}:${power(q1)}:first` }); assert.match(early.text, /Nothing is revealed/); assert.doesNotMatch(early.text, /Secret/)
  await assert.rejects(judge({ answers: 'q99=A' }), /Nothing was recorded/); await assert.rejects(judge({ answers: `${items.find(i => i.order.length === 2).q}=C` }), /Nothing was recorded/)
  const done = await judge({ answers: JSON.stringify(Object.fromEntries(items.slice(1).map(i => [i.q, say(i) === 'same' ? 'same' : { pick: say(i), strength: power(i), why: 'clear' }]))) }), part = head => done.text.split('\n\n').find(p => p.includes(head)) || ''
  assert.match(done.text, /all 2 sets of identical pictures were called the same/); assert.match(part('beat both the generic version and another good choice'), /d1 .*over: Rival 1/); assert.match(part('Another good choice won'), /d2 .*won: Rival 2/); assert.match(part('The generic version won'), /d3 /)
  assert.match(part('Only a slight preference'), /do not act on it alone[^]*d6 /); assert.doesNotMatch(done.text, /Do not copy/); assert.match(done.text, /--only d3,d6|--only d6,d3/)
  const ref = store.ref('trial'), verdict = id => store.ref('trial').decisions.find(d => d.id === id).verdict; assert.deepEqual(['d1', 'd2', 'd3', 'd5'].map(id => verdict(id).pick), ['with', 'rival', 'without', 'same']); assert.deepEqual(ref.palette, ['#000'])
  await assert.rejects(judge({ answers: 'q1=A' }), /would not be blind/)

  // One question again: the new verdict counts, the old one stays on record, and the others are left alone.
  assert.equal((await judge({ only: 'd6' })).data.questions.length, 2); const redo = await judge({ answers: round().map(i => (i.control ? `${i.q}=same` : `${i.q}=${'AB'[i.order.indexOf('with')]}:3:clearer now`)).join('; ') })
  assert.match(redo.text, /d6 .*earlier: generic \+/); assert.equal(verdict('d6').pick, 'with'); assert.equal(verdict('d6').earlier.length, 1); assert.equal(verdict('d3').pick, 'without'); await assert.rejects(judge({ only: 'd44' }), /d44 has no pictures/)
  await judge(); const fooled = await judge({ answers: round().map(i => `${i.q}=A:1`).join('; ') }); assert.match(fooled.text, /picked on 2 of 2 sets of identical pictures.*guessing, so nothing was recorded/); assert.equal(verdict('d6').strength, 3)

  // Whoever wrote the versions knows them, so that is not blind, and it says who should look instead.
  const mine = store.ref('trial'); assert.doesNotMatch(asked.text, /fresh agent/); assert.match(done.text, /judged blind/); for (const d of mine.decisions.slice(0, 5)) d.origin = 'agent'; store.saveRef(mine); const known = await judge()
  assert.match(known.text, /5 of the 7 decisions here are tested with a version written for --try\. Whoever wrote it knows which one it is, so that is not blind: let a fresh agent look/); assert.match(known.text, /run by the fresh agent: magpie judge trial --answers/)
  const seen = await judge({ answers: round().map(i => `${i.q}=${i.control ? 'same' : 'A:2:x'}`).join('; ') }); assert.doesNotMatch(seen.text, /judged blind/); assert.match(seen.text, /this was not blind, and a fresh agent should be asked the same/)
})
