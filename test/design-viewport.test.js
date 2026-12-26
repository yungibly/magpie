import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {privateBrowser} from '../src/core/browser.js'
import {camera} from '../src/design/viewport.js'

test('large media keep their exact pixels and text entry retains the caret-safe capture',async t=>{
  const browser=await privateBrowser()
  t.after(()=>browser.close())
  const width=620,height=450
  const page=await browser.newPage({viewport:{width,height}})
  await page.setContent(`<!doctype html>
    <style>body{margin:0}input{display:block}</style>
    <input aria-label="name"><canvas width="620" height="400"></canvas>
    <script>
      const c=document.querySelector('canvas').getContext('2d')
      const g=c.createLinearGradient(0,0,585,275)
      g.addColorStop(0,'#8a1349')
      g.addColorStop(1,'#2eebaf')
      c.fillStyle=g
      c.fillRect(0,0,620,400)
    </script>`)
  const sample={width,height,boxes:[{role:'canvas',w:width,h:400}]}
  const shoot=camera(page)
  const pw=page.screenshot.bind(page)
  const rgb=image=>sharp(image).removeAlpha().raw().toBuffer()
  let regular=0
  page.screenshot=opts=>{regular++;return pw(opts)}
  const baseline=await rgb(await pw())
  const output=await rgb(await shoot(sample))
  assert.equal(baseline.equals(output),true)
  assert.ok(baseline.equals(await rgb(await shoot(null,true))))
  assert.equal(regular,0)
  await shoot({...sample,boxes:[]})
  assert.equal(regular,1)
  await page.locator('input').fill('A')
  await shoot(sample)
  assert.equal(regular,2)
  await shoot(null,true)
  assert.equal(regular,3)
})

test('paint replay resolves near-noise per channel and keeps the true mask',async()=>{
  const {drift,paintDelta}=await import('../src/design/paint-delta.js')
  const frame=(rgb,width=2)=>sharp(Buffer.from(rgb),{raw:{width,height:2,channels:3}}).png().toBuffer()
  const before=await frame(Array(12).fill(0))
  const without=await frame([0,254,0, 30,0,0, 0,0,1, 0,0,0])
  const after=await frame([0,1,0, 0,0,0, 0,0,0, 0,0,0])
  const read=after=>paintDelta({before,without,after,rect:[0,0,2,2],mask:true})
  assert.deepEqual(await drift(before,before),{pixels:0,max:0})
  assert.deepEqual(await drift(before,after),{pixels:1,max:1})
  const result=await read(after)
  assert.equal(result.report.noise,1)
  assert.equal(result.report.faint,1)
  assert.deepEqual(result.mask,Buffer.from([253,30,0,0]))
  assert.equal((await sharp(result.map).metadata()).format,'webp')
  const bad=await read(without)
  assert.equal(bad.report.state,'unresolved')
  assert.equal(bad.mask,undefined)
  const small=await frame(Array(6).fill(0),1)
  await assert.rejects(read(small),/same dimensions/)
  await assert.rejects(drift(before,small),/same dimensions/)
  await assert.rejects(read(Buffer.from('invalid')),/lossless PNG/)
})
