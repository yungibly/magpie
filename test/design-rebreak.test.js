import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {privateBrowser} from '../src/core/browser.js'
import {readRhythm,analyseRhythm} from '../src/design/rhythm.js'
import {rebreak} from '../src/design/rebreak.js'

let browser,page
before(async()=>{
  browser=await privateBrowser()
  page=await browser.newPage()
})
after(async()=>browser?.close())

const copy='Walk west from that sign past four tall oaks then turn left into Elm.'
const options={scope:'main',viewport:true}
const fixture=html=>page.setContent(`<!doctype html><style>
  p{margin:0;font:16px/1.4 monospace;width:60ch}
  @media(max-width:500px){p{width:30ch}}
</style><main>${html}</main>`)
const read=()=>page.evaluate(readRhythm,options)

test('review proves a more even break at each width, then restores the original lines',async()=>{
  await fixture('<p>'+copy+'</p>')
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:844})
    const before=await read(),report=analyseRhythm(before)
    const [s]=report.signals
    assert.deepEqual(s.words,width===1440?[12,2]:[6,6,2])
    assert.deepEqual(report.findings,[])
    await rebreak(page,options,report,before.peers)
    assert.deepEqual(await read(),before)
    assert.equal(await page.evaluate(()=>document.adoptedStyleSheets.length),0)
    const [f]=report.findings
    assert.equal(f.kind,'copy-tail')
    assert.equal(f.evidence.trial.value,'text-wrap: balance')
    assert.match(f.reason,/2 words/)
    assert.doesNotMatch(JSON.stringify(report),/Walk|Elm/)
    const style=await page.addStyleTag({content:'p{'+f.evidence.trial.value+'}'})
    const [changed]=(await read()).signals
    assert.deepEqual(changed.rect,s.rect)
    assert.deepEqual(changed.shape,f.evidence.trial.shape)
    assert.ok(changed.words.at(-1)>2)
    await style.evaluate(el=>el.remove())
  }
})

test('even, locked, forced, clipped and footer text need no browser trial',async()=>{
  await page.setViewportSize({width:1440,height:900})
  await fixture(`<p style="text-wrap:balance">${copy}</p>
    <p>${copy.replace('into Elm','into&nbsp;Elm')}</p>
    <p>${copy.replace('into','<br>into')}</p>
    <p style="height:24px;overflow:hidden">${copy}</p>
    <footer><p>${copy}</p></footer>`)
  const before=await read(),report=analyseRhythm(before)
  assert.equal(report.signals.length,5)
  await rebreak(null,options,report,before.peers)
  assert.deepEqual(report.findings,[])
})

test('an ineffective rule cannot produce a tested suggestion',async()=>{
  await fixture('<p style="text-wrap:wrap!important">'+copy+'</p>')
  const before=await read(),report=analyseRhythm(before)
  assert.equal(report.signals[0].words.at(-1),2)
  await rebreak(page,options,report,before.peers)
  assert.deepEqual(report.findings,[])
  assert.deepEqual(await read(),before)
})

test('remeasures just the bound paragraph and replaces a predicted break with one observed result',async()=>{
  await page.setViewportSize({width:390,height:844})
  await fixture('<h1>Market</h1><section><p>'+copy.slice(0,-5)+'</p></section>')
  const layout={...options,bindings:{title:'h1',body:'p'}}
  const before=await page.evaluate(readRhythm,layout),report=analyseRhythm(before)
  assert.deepEqual(report.findings.map(f=>f.kind),['copy-tail'])
  const body=report.signals.find(s=>s.binding==='body')
  const partial=await page.evaluate(readRhythm,{...layout,only:body.selector})
  assert.deepEqual(partial.signals,[body])
  assert.deepEqual(partial.warnings,[])
  await rebreak(page,layout,report,before.peers)
  assert.deepEqual(report.findings.map(f=>f.kind),['isolated-ending'])
  assert.equal(report.findings[0].evidence.trial.value,'text-wrap: balance')
})
