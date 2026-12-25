import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {privateBrowser} from '../src/core/browser.js'
import {track,describeTracks} from '../src/design/track.js'

let browser
before(async()=>{browser=await privateBrowser()})
after(()=>browser.close())
async function fixture(t,html,mobile=false){
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:mobile,hasTouch:mobile})
  t.after(()=>page.close())
  await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>body{margin:0}article,button{display:block;width:100%;height:100px}</style>`+html)
  return page
}

test('tour tracks the current phone window, including partial and covered rows under a pinned bar',async t=>{
  const page=await fixture(t,`
    <footer style="position:fixed;bottom:0;width:100%;height:86px;background:gold;z-index:1"></footer>
    ${'<article><button><span>Private price</span></button></article>'.repeat(10)}
    <article hidden style="display:none"></article>`,true)
  const result=await track(page,{rows:'article',orders:'button',prices:'span',saved:'.saved'})
  const {rows,orders,prices,saved}=result
  assert.deepEqual([rows.total,rows.visible,rows.full,rows.partial,rows.hidden,rows.outside],[11,10,7,1,1,1])
  assert.deepEqual([rows.occluded,rows.covered,rows.nextPx,rows.nextEdge],[2,1,42,'bar'])
  assert.deepEqual(rows.firstFull,[0,0,390,100])
  assert.deepEqual([orders.controls,orders.reachable,prices.full,saved.total],[9,8,8,0])
  assert.doesNotMatch(JSON.stringify(result),/Private price/)
  assert.match(describeTracks(result)[0],/7\/10 full.*42px/)
  assert.match(describeTracks(result)[3],/no matches/)
})

test('window and nested scroller gaps stay distinct after an action has scrolled the document',async t=>{
  const page=await fixture(t,`
    <header style="position:sticky;top:0;height:40px;background:gold;z-index:1"></header>
    ${'<article></article>'.repeat(12)}
    <section style="position:fixed;top:50px;height:275px;width:150px;overflow:auto">
      ${'<button></button>'.repeat(4)}
    </section>`)
  await page.evaluate(()=>scrollTo(0,120))
  const {rows,options}=await track(page,{rows:'article',options:'button'})
  assert.deepEqual([rows.nextPx,rows.nextEdge],[76,'window'])
  assert.ok(rows.occluded>=1)
  assert.deepEqual([options.full,options.partial,options.hidden,options.nextPx,options.nextEdge],[2,1,1,25,'clip'])
  assert.deepEqual(await page.evaluate(()=>[scrollY,document.querySelector('section').scrollTop]),[120,0])
})

test('disabled, inert and pointer-disabled controls can still fit, unboxed items stay unknown',async t=>{
  const page=await fixture(t,`
    <button disabled></button><button inert></button><button style="pointer-events:none"></button>
    <button aria-disabled="true"></button><button id="private-target" value="secret"><span>Order</span></button>
    <article style="display:contents">Unboxed</article><article style="opacity:0"></article>
    <script>document.addEventListener('click',()=>document.body.remove())</script>`)
  const result=await track(page,{buy:'button',rows:'article',choice:'#private-target'})
  assert.deepEqual([result.buy.full,result.buy.reachable],[5,1])
  assert.deepEqual(result.buy.firstActionable,[0,400,390,100])
  assert.deepEqual([result.rows.unknown,result.rows.hidden,result.rows.full],[1,1,0])
  assert.doesNotMatch(JSON.stringify(result),/secret|private-target|Order/)
  assert.equal(await page.evaluate(()=>document.activeElement===document.body&&!!document.body),true)
})

test('a pass-through texture preserves box fit with a paint caveat',async t=>{
  const page=await fixture(t,`
    <style>body::after{content:"";position:fixed;inset:0;background:black;opacity:.08;pointer-events:none}</style>
    <main tabindex="-1"><article><button>Choose</button></article></main>`)
  const result=await track(page,{rows:'article',actions:'button'})
  for(const t of Object.values(result))assert.deepEqual([t.full,t.paintUncertain,t.unknown],[1,1,0])
  assert.equal(result.actions.reachable,1)
  assert.equal(result.rows.controls,undefined)
  assert.match(describeTracks(result)[0],/check paint/)
})

test('large groups report omitted matches and invalid selectors identify the track',async t=>{
  const page=await fixture(t,'<article></article>'.repeat(405))
  const {rows}=await track(page,{rows:'article'})
  assert.deepEqual([rows.total,rows.full,rows.partial,rows.omitted],[405,8,1,5])
  await assert.rejects(track(page,{choices:'['}),/Invalid CSS selector for --track choices/)
  assert.deepEqual(await track(page,{}),{})
})
