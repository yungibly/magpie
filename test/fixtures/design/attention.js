import {describe} from 'node:test'
import test, {before,after} from 'node:test'
import assert from 'node:assert/strict'
import {privateBrowser as launchBrowser} from '../../../src/core/browser.js'
import {attention,attentionBatch} from '../../../src/design/attention.js'
import {extract} from '../../../src/design/model/extract.js'

describe('attention',()=>{
  let browser, batch, page
  before(async () => {
    browser = await launchBrowser()
    batch = await attentionBatch(browser)
    page = await browser.newPage({offline:true,viewport:{width:800,height:480}})
  })
  after(async () => { await batch?.close(); await browser?.close() })
  async function capture(targets = {}, map = false) {
    const sample = await page.evaluate(extract)
    const image = await page.screenshot()
    const input = {sample,image,targets,map}
    return {...await batch.attention(input),input}
  }
  const css = '<!doctype html><style>body{margin:0;color:#141414;font-family:Arial}h1{margin:0;position:absolute;top:180px;left:40px;font-size:48px}canvas{display:block;position:absolute;right:0}</style>'

  test('identical geometry and computed CSS can give opposite emphasis', async () => {
    await page.setContent(css+'<h1>Stay curious</h1><canvas width="400" height="480"></canvas>')
    const first = await capture({title:'e2',art:'e3'})
    assert.equal(first.report.leaders[0].id,'e2')
    assert.ok(first.report.composition.left>.98)
    assert.equal(first.report.targets.art.rank,null)
    const clear = first.report.composition.clear
    const paint = size => page.evaluate(size => {
      const c = document.querySelector('canvas').getContext('2d')
      for (let i=0;i<400;i+=80) for (let j=0;j<480;j+=80) {
        c.fillStyle = (i+j)%160 ? '#3116cf' : '#080808'
        c.fillRect(i+(80-size)/2,j+(80-size)/2,size,size)
      }
    },size)
    await paint(24)
    const other = await capture(first.input.targets,true)
    assert.deepEqual(first.input.sample,other.input.sample)
    assert.equal(other.report.leaders[0].id,'e3')
    assert.ok(other.report.composition.left<.25)
    const reduced = other.report.composition.clear
    assert.ok(reduced[2]*reduced[3] < clear[2]*clear[3])
    const issue = other.report.findings.find(f=>f.code==='competing-emphasis')
    assert.equal(issue?.competitor,'e3')
    assert.match(issue.try,/crop/)
    assert.equal(other.map.toString('latin1',8,12),'WEBP')
    const repeat = await attention({...other.input,browser,map:false})
    assert.deepEqual(repeat.report,other.report)
    assert.equal(repeat.map,undefined)
    assert.doesNotMatch(JSON.stringify(other.report),/Stay curious/)

    // Same size canvas, much busier surrounds. Total signal alone cannot
    // establish competition with an isolated high-contrast patch.
    await paint(60)
    const dense = await capture(first.input.targets)
    assert.equal(dense.report.leaders[0].id,'e3')
    assert.ok(dense.report.targets.art.peak < dense.report.targets.title.peak*.7)
    assert.ok(!dense.report.findings.some(f=>f.code==='competing-emphasis'))
  })

  test('same expected white ink in the image does not establish a visible heading', async () => {
    await page.setContent(css+'<body style="background:#151515;color:white"><h1>Poster type</h1><canvas width="800" height="480"></canvas>')
    const visible = await capture({title:'e2',poster:'e3'})
    assert.equal(visible.report.targets.title.rank,1)
    // An opaque screen print covers the type, with abundant white detail.
    await page.evaluate(() => {
      const c = document.querySelector('canvas').getContext('2d')
      c.fillStyle = '#161616'
      c.fillRect(0,0,800,480)
      c.fillStyle = '#fff'
      for (let x=0;x<800;x+=4) c.fillRect(x,0,2,480)
    })
    const hidden = await capture(visible.input.targets)
    assert.deepEqual(hidden.input.sample,visible.input.sample)
    assert.ok(hidden.report.composition.detail>.99)
    assert.equal(hidden.report.targets.poster.rank,1)
    assert.equal(hidden.report.targets.title.share,null)
    assert.equal(hidden.report.targets.title.uncertain,'ink')
    assert.ok(hidden.report.findings.some(f=>f.code==='shared-paint'))
  })

  test('coincident layers and inline children spend a single share', async () => {
    await page.setContent(css+'<h1><span>Layer</span></h1><h1>Layer</h1>')
    const {report} = await capture({title:'e2',child:'e3',duplicate:'e4',absent:'e9'})
    assert.equal(report.leaders.length,1)
    assert.equal(report.targets.title.uncertain,'stacked')
    assert.equal(report.targets.duplicate.rank,null)
    assert.equal(report.targets.child.share,null)
    assert.ok(report.leaders[0].share+report.composition.unassigned <= 1.001)
    assert.ok(report.findings.some(f=>f.code==='missing-target'))
    assert.ok(!report.findings.some(f=>f.code==='competing-emphasis'))
  })

  test('a blank frame abstains and equal-luma colour can produce a focal patch', async () => {
    await page.setContent(css+'<canvas width="800" height="480"></canvas>')
    await page.evaluate(() => {
      const c = document.querySelector('canvas').getContext('2d')
      c.fillStyle = '#004c00'
      c.fillRect(0,0,800,480)
    })
    const blank = await capture({art:'e2'})
    assert.equal(blank.report.composition.center,null)
    assert.equal(blank.report.composition.quiet,1)
    assert.equal(blank.report.leaders.length,0)
    assert.equal(blank.report.targets.art.share,null)
    await page.evaluate(() => {
      const c = document.querySelector('canvas').getContext('2d')
      c.fillStyle = '#ff0000'
      c.fillRect(560,240,120,120)
    })
    const result = await capture()
    const {left,center,hotspot} = result.report.composition
    assert.ok(left<.01 && Math.abs(center[0]-620)<3 && Math.abs(center[1]-300)<3)
    assert.ok(hotspot[0]>530)
    assert.equal(result.report.leaders[0].share,1)
    await assert.rejects(batch.attention({...result.input,image:Buffer.alloc(60)}),/screenshot/)
    await assert.rejects(batch.attention({...result.input,sample:{...result.input.sample,width:799}}),/dimensions/)
  })

  // Explicit opt-in. These private signed-out captures are absent from packages.
})
