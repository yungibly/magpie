import test from 'node:test'
import assert from 'node:assert/strict'
import {privateBrowser} from '../src/core/browser.js'
import {critique} from '../src/design/model/critique.js'
import {describe} from '../src/design/direction.js'
import {inspect} from '../src/design/fastshot.js'

test('image stretch follows the painted content axes through padding and rotation',async t=>{
  const browser=await privateBrowser()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="100"><rect width="600" height="100"/></svg>')
  await page.setContent(`<!doctype html><style>
    img{display:block;width:180px}
    #mast{transform:translateX(10px) rotate(-8deg) scale(1.2)}
    header{transform:translate(42px,5px) rotate(12deg)}
    #padded{padding:10px 5px;border:3px solid}
    #frame{box-sizing:border-box;width:200px;height:50px;border:2px solid;padding:8px}
    #wide{width:220px;height:30px}
    #tall,#cover{height:60px}
    #cover{object-fit:cover}
    #scaled{transform:rotate(2deg) scaleX(1.25)}
    aside{scale:2 1}
    #balanced{rotate:90deg;scale:1 .5}
    #inset{box-sizing:border-box;height:30px;padding:5px}
  </style>
  <img id="mast" src="${src}">
  <header><img src="${src}"><img id="wide" src="${src}"></header>
  <img id="padded" src="${src}"><img id="frame" src="${src}">
  <img id="tall" src="${src}"><img id="cover" src="${src}"><img id="scaled" src="${src}">
  <aside><img id="balanced" src="${src}"></aside><img id="inset" src="${src}">`)
  const {findings}=await page.evaluate(inspect)
  const stretched=findings.filter(f=>f.kind==='img-stretched')
  assert.deepEqual(stretched.map(f=>f.el),['img#wide','img#tall','img#scaled','img#inset'])
  assert.deepEqual(stretched[0].from,[600,100])
  const bounds=await page.locator('#wide').boundingBox()
  assert.deepEqual(stretched[0].at,[bounds.x,bounds.y,bounds.width,bounds.height].map(Math.round))
})

test('a change of image proportions calls for a visual check, even with a large box mismatch',async t=>{
  const browser=await privateBrowser()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><rect width="80" height="80"/></svg>'
  await page.setContent('<img width="160" height="80" src="data:image/svg+xml,'+encodeURIComponent(svg)+'">')
  const {findings}=await page.evaluate(inspect)
  const img=page.locator('img')
  const original=await img.screenshot()
  await img.evaluate(el=>el.style.objectFit='contain')
  assert.deepEqual(await img.screenshot(),original)
  const f=findings.find(f=>f.kind==='img-stretched')
  assert.ok(f)
  const view={width:1280,findings:[f],warnings:[],pins:{},paint:{findings:[]},
    checks:[{name:'original',findings:[f],regressions:[]}]}
  const [item]=critique([view])
  assert.match(item.probe,/SVG/)
  const text=describe({format:'magpie/tour@1',board:'board.webp',sources:[{id:'Home',views:[view]}]})
  assert.match(text,/image fit .*verify by eye/)
  assert.doesNotMatch(text,/img-stretched/)
})
