import {describe} from 'node:test'
import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {privateBrowser as launchBrowser} from '../../../src/core/browser.js'
import {readPairs,validatePairs} from '../../../src/design/pairs.js'

describe('pairs',()=>{
  const bindings={cost:'#cost',action:'#action'}
  test('pair names refer to two bound roles and count each relationship once',async()=>{
    assert.deepEqual(validatePairs(),[])
    assert.deepEqual(await readPairs(null,null,null,[]),[])
    assert.deepEqual(validatePairs([' cost, action '],bindings),[['cost','action']])
    for(const bad of [['cost'],['action,cost,extra'],['cost,cost'],['cost,action','action,cost'],
      ['cost,#action'],['cost,missing'],['cost,constructor'],['action,__proto__'],[null],'cost,action'])
      assert.throws(()=>validatePairs(bad,bindings),/pair/)
    const roles=Object.fromEntries('abcdefgh'.split('').map(n=>[n,'.'+n]))
    const pairs='bcdefgh'.split('').map(n=>'a,'+n)
    assert.equal(validatePairs(pairs.slice(0,6),roles).length,6)
    assert.throws(()=>validatePairs(pairs,roles),/six/)
  })

  let browser,page
  before(async()=>{
    browser=await launchBrowser()
    page=await browser.newPage({viewport:{width:390,height:400}})
  })
  after(async()=>browser?.close())
  const fixture=async(css,content='<div id="cost"></div><div id="action"></div>')=>{
    await page.setViewportSize({width:390,height:400})
    await page.setContent(`<!doctype html><style>
      body{margin:0}
      #cost,#action{height:40px;width:100px}
      ${css}
    </style><main>${content}</main>`)
  }
  const read=async()=> (await readPairs(page,'main',bindings,[['cost','action']]))[0]
  const offset=()=>page.evaluate(()=>[scrollX,scrollY,document.querySelector('section')?.scrollTop])

  test('distinguishes a pair below the fold from a pair too tall to fit and restores scope offset',async()=>{
    await fixture('main{padding:900px 0}#action{margin-top:20px}html{scroll-behavior:smooth}')
    await page.evaluate(()=>scrollTo({top:100,behavior:'instant'}))
    const before=await offset(),row=await read()
    assert.deepEqual(row.initial.states,['below','below'])
    assert.equal(row.initial.y,100)
    assert.equal(row.first,false)
    assert.equal(row.together,true)
    assert.equal(row.after.y,600)
    assert.equal(row.after.gap,20)
    assert.deepEqual(row.after.states,['fits','fits'])
    assert.deepEqual(await offset(),before)
    await fixture('#action{margin-top:500px}')
    const split=await read()
    assert.equal(split.together,false)
    assert.equal(split.excess,180)
    assert.equal(split.initial.gap,500)
    assert.match(split.summary,/180px/)
  })

  test('hidden roles, clipped children and locked pages do not acquire a joint view by scrolling',async()=>{
    for(const css of ['display:none','opacity:0','visibility:hidden']){
      await fixture('#action{'+css+'}')
      const r=await read()
      assert.equal(r.first,false)
      assert.equal(r.together,null)
      assert.match(r.summary,/action hidden/)
      assert.ok(!r.initial)
    }
    await fixture('section{height:50px;overflow:hidden}','<section><div id="cost"></div><div id="action"></div></section>')
    const clipped=await read()
    assert.deepEqual(clipped.initial.states,['fits','clipped'])
    assert.equal(clipped.together,false)
    await fixture('body{overflow:hidden}main{padding-top:500px}')
    assert.equal((await read()).together,false)
    assert.equal((await offset())[1],0)
    await fixture('section{opacity:0}#cost{display:contents}',
      '<section><div id="cost">Invisible</div></section><div id="action"></div>')
    assert.match((await read()).summary,/cost hidden/)
  })

  test('sticky ancestors can bring a separated pair together and change a gap on scrolling',async()=>{
    await fixture('main{height:1400px}aside{position:sticky;top:10px}#action{margin-top:900px}',
      '<aside><div id="cost"></div></aside><div id="action"></div>')
    const later=await read()
    assert.deepEqual(later.moving,['cost'])
    assert.equal(later.first,false)
    assert.equal(later.together,true)
    assert.equal(later.after.y,580)
    assert.equal(later.after.gap,310)
    assert.equal(later.after.bounds[0][1],10)
    assert.equal((await offset())[1],0)
    await fixture('main{height:1000px}#cost{position:sticky;top:0}#action{margin-top:220px}')
    const now=await read()
    assert.equal(now.first,true)
    assert.equal(now.initial.gap,220)
    assert.ok(now.after.gap<220)
    assert.equal((await offset())[1],0)
  })

  test('checks a nested scrollport as well as the page, restoring both without touching controls',async()=>{
    await fixture('main{padding:650px 0}section{height:150px;overflow:auto;border:4px solid}#cost{margin-top:300px}#action{margin-bottom:300px}',
      '<section><div id="cost"></div><button id="action" onclick="this.remove()">Secret value</button></section>')
    await page.evaluate(()=>{scrollTo(0,420);document.querySelector('section').scrollTop=100})
    const before=await offset(),html=await page.content()
    const r=await read()
    assert.equal(r.first,false)
    assert.equal(r.nested,1)
    assert.equal(r.together,true)
    assert.deepEqual(r.after.inner,[230])
    assert.deepEqual(r.after.states,['fits','fits'])
    assert.deepEqual(await offset(),before)
    assert.equal(await page.content(),html)
    assert.doesNotMatch(JSON.stringify(r),/Secret value|#action|button|onclick/)
    await fixture('section{height:80px;overflow:auto}#cost{margin-bottom:280px}',
      '<section><div id="cost"></div><div id="action"></div></section>')
    const split=await read()
    assert.equal(split.first,false)
    assert.equal(split.together,null)
    assert.match(split.summary,/inner scrolling/)
    assert.equal((await offset())[2],0)
  })

  test('intersecting and nested roles describe geometry without a claim about occlusion',async()=>{
    await fixture('#action{position:fixed;top:10px}')
    const overlap=await read()
    assert.equal(overlap.initial.overlap,true)
    assert.match(overlap.summary,/bounds overlap/)
    await fixture('','<section id="cost"><button id="action">Next</button></section>')
    const wrapper=await read()
    assert.equal(wrapper.contains,'cost')
    assert.match(wrapper.summary,/cost contains action/)
  })

  test('boxless groups retain text fragments and avoid an empty stretched cell in the gap',async()=>{
    await fixture('main{display:grid;grid-template-columns:1fr 100px}#cost{display:contents}',
      '<section id="cost"><span>Short</span></section><button id="action">Next</button>')
    const row=await read()
    assert.equal(row.first,true)
    assert.ok(row.initial.dx>225)
    assert.equal(row.initial.dy,0)
    assert.ok(row.initial.widthPercent>70)
    assert.doesNotMatch(JSON.stringify(row),/Short|Next/)
  })
})
