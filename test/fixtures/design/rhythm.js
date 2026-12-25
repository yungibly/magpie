import {describe} from 'node:test'
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { privateBrowser as launchBrowser } from '../../../src/core/browser.js'
import { analyseRhythm, readRhythm, rhythm, rhythmChanges } from '../../../src/design/rhythm.js'

describe('rhythm',()=>{
  let browser, page
  before(async () => {
    browser = await launchBrowser()
    page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  })
  after(async () => browser?.close())
  const fixture = (html, css = '') => page.setContent(`<!doctype html><meta charset="utf-8"><style>
    body { margin:0; font:16px/1.5 monospace }
    h1,h2,p { margin:0 }
    h1 { width:17ch; font:40px/1 monospace }
    ${css}
  </style><main>${html}</main>`)
  const read = (options = {}) => rhythm(page, { scope: 'main', ...options })
  const kinds = r => r.findings.map(f => f.kind)

  test('actual fragments coalesce through inline markup, stay private and predict a feasible split', async () => {
    await fixture('<h1 id="private" class="classified"><span>Fi</span><i>ne</i> li<strong>ttle</strong> work now</h1>')
    const html = await page.content()
    const raw = await page.evaluate(readRhythm, { scope: 'main', bindings: { headline: '#private' } })
    assert.doesNotMatch(JSON.stringify(raw), /private|classified|little|work|now/)
    const original = analyseRhythm(raw), s = original.signals[0], f = original.findings[0]
    assert.equal(await page.content(), html)
    assert.equal(s.binding, 'headline')
    assert.equal(s.role, 'title')
    assert.deepEqual(s.words, [3, 1])
    assert.deepEqual(s.chars, [16, 3])
    assert.equal(f.kind, 'title-tail')
    assert.deepEqual(f.evidence.alternative.words, [2, 2])
    assert.equal(await page.evaluate(selector => document.querySelector('main').querySelector(selector).localName, f.selector), 'h1')
    await page.addStyleTag({ content: 'h1{text-wrap:balance}' })
    const balanced = await read()
    assert.deepEqual(kinds(balanced), [])
    assert.deepEqual(balanced.signals[0].words, [2, 2])
    balanced.signals[0].shape.forEach((w, i) => assert.ok(Math.abs(w - f.evidence.alternative.shape[i]) < 1))
    assert.deepEqual(rhythmChanges(original, balanced), [])
    const [change] = rhythmChanges(balanced, original)
    assert.equal(change.kind, 'reflow-tail')
    assert.equal(change.evidence.after.tailPercent, 19)
  })

  test('responsive changes flag a weak ending even at the same line count', async () => {
    await fixture('<h1>Fine little work now</h1>', 'h1{width: min(17ch,100%)}')
    await page.setViewportSize({ width: 330, height: 800 })
    const narrow = await read()
    await page.setViewportSize({ width: 1200, height: 800 })
    const wide = await read()
    assert.deepEqual(narrow.signals[0].words, [2, 2])
    assert.deepEqual(wide.signals[0].words, [3, 1])
    assert.deepEqual(rhythmChanges(narrow, wide).map(f => f.kind), ['reflow-tail'])
    await fixture('<h1>A different headline today</h1>')
    assert.deepEqual(rhythmChanges(narrow, await read()), [])
  })

  test('reads split words and tests the projected button width in Chromium', async () => {
    await fixture('<h1>Antidisestablishmentarianism</h1><button>Save <em>changes</em> now</button>',
      'h1{width:9ch;overflow-wrap:anywhere}button{width:14ch;padding:0;font:18px/1 monospace}')
    const original = await read()
    assert.deepEqual(kinds(original), ['split-word', 'action-wrap'])
    assert.equal(original.signals[0].chars.reduce((a, b) => a + b), 28)
    const { extra, tryWidth } = original.findings[1].evidence
    assert.ok(extra > 0 && extra < 40)
    await page.addStyleTag({ content: 'button{width:' + tryWidth + 'px}' })
    assert.deepEqual(kinds(await read()), ['split-word'])
  })

  test('ink estimate distinguishes actual collisions from overlapping font boxes', async () => {
    await fixture('<h1>ggggggggg hhhhhhhhh</h1><h1>ooooooooo eeeeeeeee</h1>',
      'h1{width:9.2ch;line-height:.66}')
    const report = await read()
    assert.equal(report.signals.length, 2)
    assert.deepEqual(kinds(report), ['line-collision'])
    assert.equal(report.findings[0].id, report.signals[0].id)
    assert.ok(report.findings[0].evidence.pixels > 10)
    await page.addStyleTag({ content: 'h1{line-height:' + report.findings[0].evidence.tryPitch + 'px}' })
    assert.deepEqual(kinds(await read()), [])
  })

  test('skips forced, clipped, transformed, hidden and non-space-delimited copy', async () => {
    await fixture(`
      <h1>Fine little work<br> now</h1>
      <h1>Fine little work <span style="display:block">now</span></h1>
      <h1 style="max-height:40px;overflow:hidden">Fine little work now</h1>
      <h1 style="transform:rotate(2deg)">Fine little work now</h1>
      <h1 lang="ja">こんにちは日本語ひらがなのタイトルいいね</h1>
      <h1 hidden>Fine little work now</h1>
      <section style="height:0;overflow:hidden"><p>The other text</p></section>
      <input value="secret"><textarea>secret</textarea><pre>secret</pre>`)
    const r = await read()
    assert.deepEqual(kinds(r), [])
    assert.equal(r.signals.length, 5)
    assert.ok(r.signals[0].forced && r.signals[1].forced)
    assert.ok(r.signals[2].partial && r.signals[3].complex && r.signals[4].script)
  })

  test('compares text space in like panels and respects deliberately different panels', async () => {
    const panels = '<section>' + '<article><h2>Same title</h2><p>Label below</p></article>'.repeat(3) + '</section>'
    await fixture(panels, 'section{display:grid;grid-template-columns:repeat(3,1fr)} article:nth-child(2) p{margin:12px 0 0 5px}')
    const r = await read()
    assert.deepEqual(kinds(r), ['peer-edge', 'peer-gap'])
    assert.deepEqual(r.findings.map(f => f.evidence.delta), [5, 12])
    assert.ok(r.findings.every(f => f.related.length >= 2))
    await page.addStyleTag({ content: 'article:nth-child(2) { background: gold }' })
    assert.deepEqual(kinds(await read()), [])
    await fixture(panels, 'article:nth-child(3) h2{font-size:25px}')
    assert.deepEqual(kinds(await read()), ['peer-type'])
  })

  test('distinguishes a lone edge miss, a staircase, grouping, and gaps in a list', async () => {
    await fixture('<h2>Heading</h2><p style="margin-left:5px">Second row</p><p>Third row</p>')
    assert.deepEqual(kinds(await read()), ['stack-edge'])
    await page.addStyleTag({ content: 'p:last-child{margin-left:10px}' })
    assert.deepEqual(kinds(await read()), [])
    await fixture('<p>A paragraph about one idea and how it came to be written down.</p><h2>Next</h2><p>A second topic that opens a fresh train of thought.</p>',
      'p{width:34ch} h2{margin:6px 0 28px}')
    const group = (await read()).findings.find(f => f.kind === 'grouping-inversion')
    assert.deepEqual(group.evidence, { above: 6, below: 28 })
    await fixture('<p>Short kicker</p><h2>Next</h2><p>A second topic that opens a fresh train of thought.</p>',
      'h2{margin:6px 0 28px}')
    assert.deepEqual(kinds(await read()), [])
    await fixture('<ul>' + '<li>Entry</li>'.repeat(4) + '</ul>', 'li:nth-child(3){margin-top:12px}')
    assert.deepEqual(kinds(await read()), ['row-gap'])
  })

  test('uses sustained full-line measures and avoids treating every short line as a problem', async () => {
    const sentence = 'The camera sees the room at the end of the hall. '
    await fixture('<p>' + sentence.repeat(9) + '</p><p>' + sentence.repeat(4) + '</p><p>One label.</p>',
      'p{width:18ch}p:first-child{width:108ch}')
    const r = await read()
    assert.deepEqual(kinds(r), ['long-measure', 'short-measure'])
    assert.ok(r.findings[0].evidence.charsPerFullLine >= 105)
    assert.ok(r.findings[1].evidence.charsPerFullLine < 20)
  })

  test('viewport locations follow scroll and isolated measurements ignore page-side overrides', async () => {
    await fixture('<p>Earlier</p><h1>Fine little work now</h1>', 'h1{margin-top:1000px}main{padding-bottom:1000px}')
    await page.evaluate(() => scrollTo(0, 1000))
    const visible = await read({ viewport: true })
    assert.equal(visible.signals.length, 1)
    assert.equal(visible.signals[0].rect[1], 24)
    assert.equal((await read()).signals[1].rect[1], 1024)
    const cdp = await page.context().newCDPSession(page)
    try {
      await page.evaluate(() => { Range.prototype.getClientRects = () => [] })
      const protectedRead = await read({ cdp, viewport: true })
      assert.deepEqual(protectedRead, visible)
    } finally { await cdp.detach() }
  })
})
