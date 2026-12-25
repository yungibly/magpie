import {describe} from 'node:test'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {peel} from '../../../src/design/peel.js'
import {privateBrowser as launchBrowser} from '../../../src/core/browser.js'

describe('peel',()=>{
  async function suite(t,html){
    const root=await mkdtemp(join(tmpdir(),'peel-'))
    const url=join(root,'sample.html')
    await writeFile(url,'<!doctype html><meta charset=utf-8><style>body{margin:0}</style>'+html)
    const browser=await launchBrowser()
    t.after(async()=>{await browser.close();await rm(root,{force:true,recursive:true})})
    return options=>peel({root},{url,width:580,...options},{browser})
  }
  test('painting underneath a transparent covering link is measurable independently of the hit target', {timeout:45000},async t=>{
    const run=await suite(t,'<style>canvas{pointer-events:none}a{position:absolute;inset:0}</style><canvas width="223" height="134"></canvas><a href="https://example.org/private"></a><script>const c=document.querySelector("canvas").getContext("2d");c.fillRect(0,0,100,80)</script>')
    const r=await run({at:'45,51'})
    assert.equal(r.stack[0].hit,true)
    assert.equal(r.stack[r.depth].role,'canvas')
    const layer=r.tests[0]
    assert.equal(layer.state,'observed')
    assert.equal(layer.changed,8000)
    const fp=layer.footprint
    assert.equal(fp.strength,Math.round(8000/223/134*1e6)/1e6)
    assert.deepEqual(fp.center,[.2242,.2985])
    assert.equal(fp.lighter,0)
    assert.ok(fp.grid.every((n,i)=>[0,1,4,5].includes(i)?n>0:n===0))
    assert.deepEqual(layer.deltaOK,{median:1,p90:1,atLeast002:8000})
    assert.doesNotMatch(await readFile(r.path,'utf8'),/example\.org|href|fillRect/)
    const control=await run({at:'45,51',depth:0})
    assert.equal(control.tests[0].state,'no-visible-effect')
    await assert.rejects(run({at:'45,51',depth:23}),/No visible layer/)
  })
  test('blend and pseudo-element changes can be isolated on a selected layer without leaking the CSS source',{timeout:45000},async t=>{
    const run=await suite(t,'<style>main{background:#f0c0ff;padding:40px}h1{margin:0;mix-blend-mode:multiply;color:#0080ff}h1::before{content:"";display:block;width:32px;height:24px;background:#000}p{height:1000px}</style><main><h1>Text not in reports</h1></main><p></p><aside style="height:100px;background:red"></aside>')
    const r=await run({selector:'h1'})
    assert.ok(r.tests.some(t=>t.effect==='blend'&&t.state==='observed'))
    assert.equal(r.tests.find(t=>t.effect==='before').changed,32*24)
    assert.doesNotMatch(JSON.stringify(r),/Text not in reports|margin:0/)
    const hidden=await run({selector:'aside',effects:'layer'})
    assert.ok(hidden.offset>0)
    assert.equal(hidden.tests[0].inside,58000)
    await assert.rejects(run({selector:'aside',effects:'layer,layer'}),/different effects/)
    await assert.rejects(run({at:'-1,4',effects:'layer'}),/viewport/)
    await assert.rejects(run({url:'https://example.org/',selector:'body',css:'h1{color:red}'}),/local HTML/)
  })

  test('distance is measured on independent paint, including transparent space inside boxes',{timeout:60000},async t=>{
    const run=await suite(t,'<style>div{position:absolute;top:20px;width:140px;height:40px}#a{left:0;background:linear-gradient(to right,black 100px,transparent 100px)}#b{left:120px;background:black}#b span{display:block;width:10px;height:10px}</style><div id=a></div><div id=b><span></span></div>')
    const pair=await run({selector:'#a',near:'#b'})
    assert.equal(pair.clearance.boxGap,0)
    assert.deepEqual(pair.clearance.samples.map(s=>s.gap),[20,20])
    assert.notEqual(pair.tests[0].muted,pair.tests[1].muted)
    assert.equal(pair.tests[1].neighbor,true)
    await assert.rejects(run({selector:'#b',near:'span'}),/independent/)
    await assert.rejects(run({selector:'#a',near:'div'}),/neighboring/)
    await assert.rejects(run({selector:'#a',near:'#b',effects:'blend'}),/Omit/)
  })
  test('an outside-only shadow uses a bounded expanded sample',{timeout:45000},async t=>{
    const run=await suite(t,'<style>main{width:220px;height:130px;margin:60px auto;background:#eef;box-shadow:0 3px 10px #0003}</style><main></main>')
    const {tests:[shadow]}=await run({selector:'main',effects:'shadow'})
    assert.equal(shadow.state,'observed')
    assert.ok(shadow.footprint.strength>0)
    assert.ok(shadow.sampleRect[2]>shadow.rect[2])
  })
})
