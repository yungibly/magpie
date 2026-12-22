import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
})
