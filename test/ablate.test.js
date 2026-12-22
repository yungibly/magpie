import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { ablate, diff } from '../src/core/ablate.js'
import { RULES } from '../src/core/bland.js'
import { privateBrowser } from '../src/core/browser.js'
import { decide, read, survey } from '../src/core/decisions.js'
import { resolve, tagAll, sel } from '../src/core/handles.js'
import { freeze } from '../src/core/page.js'
import { PAGE_RUNTIME } from '../src/core/runtime.js'
import { Store } from '../src/core/store.js'
import ablateCommand from '../src/commands/ablate.js'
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
  const { page, handle } = await open('hero'), look = () => page.evaluate(() => [innerWidth, innerHeight, scrollY, document.adoptedStyleSheets.length, document.querySelectorAll('[data-mp-away]').length, document.documentElement.outerHTML].join()), was = await look(), shot = await page.screenshot()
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
  assert.equal(await look(), was); assert.ok((await page.screenshot()).equals(shot)); await page.close()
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
  assert.match(text, /reach is how much changes/); assert.match(text, /Neither says the original is better/); assert.doesNotMatch(text, /WARNING/); assert.ok(text.split('\n').length < 60)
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

test('answers can be written by hand or as JSON', () => {
  const plain = parseAnswers('q1=A:2:calm; airy, open; q2=same; 3=b : loud'), json = parseAnswers('{"q1":{"pick":"A","strength":2,"why":"calm; airy, open"},"q2":"same","q3":"B:1:loud"}')
  assert.deepEqual([...plain.answers], [...json.answers]); assert.deepEqual(plain.answers.get('q3'), { pick: 'B', strength: 1, why: 'loud' }); assert.deepEqual(plain.bad, [])
  assert.equal(parseAnswers('q1=C').bad.length, 1); assert.throws(() => parseAnswers('{"q1":'), /not valid JSON/)
})

test('judging is blind until every pair is answered, then says which side won', async () => {
  // Needs only stored pairs, so it does not depend on what ablation finds.
  const dir = store.dir('refs', 'trial', 'ablate'), pic = (r, g, b) => sharp({ create: { width: 360, height: 120, channels: 3, background: { r, g, b } } }).png().toBuffer(), decisions = []
  for (let i = 1; i <= 6; i++) { writeFileSync(path.join(dir, `d${i}-with.png`), await pic(20 * i, 40, 90)); writeFileSync(path.join(dir, `d${i}-without.png`), await pic(20 * i, 160, 90)); decisions.push({ id: `d${i}`, key: `k${i}`, facet: 'type', title: `Secret title ${i}`, props: [], reach: { score: 0.1 / i }, verdict: null, pair: { with: `ablate/d${i}-with.png`, without: `ablate/d${i}-without.png` } }) }
  store.saveRef({ name: 'trial', decisions, palette: ['#000'] })
  const asked = await command(judgeCommand, ['trial']); assert.doesNotMatch(asked.text + JSON.stringify(asked.data), /Secret|d\d-with|round\.json|control/); assert.equal(asked.data.questions.length, 8); assert.ok(asked.data.sheets.length <= 2)
  const { items } = store.read('refs', 'trial', 'judge', 'round.json'), say = (i, want) => (i.control ? 'same' : (want === 'with') === (i.a === 'with') ? 'A' : 'B'), want = i => (i.decision === 'd2' ? 'without' : 'with')
  assert.equal(items.filter(i => i.control).length, 2)
  const early = await command(judgeCommand, ['trial'], { answers: `${items[0].q}=${say(items[0], want(items[0]))}:3:first` }); assert.match(early.text, /Nothing is revealed/); assert.doesNotMatch(early.text, /Secret/)
  await assert.rejects(command(judgeCommand, ['trial'], { answers: 'q99=A' }), /Nothing was recorded/)
  const done = await command(judgeCommand, ['trial'], { answers: JSON.stringify(Object.fromEntries(items.slice(1).map(i => [i.q, i.decision === 'd3' ? 'same' : { pick: say(i, want(i)), strength: 2, why: 'clear' }]))) })
  assert.match(done.text, /all 2 identical pairs were called the same/); assert.deepEqual(done.data.generic.map(d => d.id), ['d2']); assert.match(done.text, /generic version was better \(1\)\. Do not copy/)
  const ref = store.ref('trial'); assert.equal(ref.decisions[1].verdict.pick, 'without'); assert.equal(ref.decisions[3].verdict.pick, 'with'); assert.deepEqual(ref.palette, ['#000'])
  await assert.rejects(command(judgeCommand, ['trial'], { answers: 'q1=A' }), /would not be blind/)
  await command(judgeCommand, ['trial']); const again = store.read('refs', 'trial', 'judge', 'round.json').items, fooled = await command(judgeCommand, ['trial'], { answers: again.map(i => `${i.q}=A:1`).join('; ') })
  assert.match(fooled.text, /picked on 2 of 2 identical pairs.*guessing/)
})
