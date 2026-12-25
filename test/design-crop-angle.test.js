import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {privateBrowser} from '../src/core/browser.js'
import {cropScript} from '../src/design/crops.js'

test('crop sheet distinguishes unused box space from discarded source pixels on mobile',async t=>{
  const browser=await privateBrowser()
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width:900,height:844}})
  const src='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300">
    <rect width="600" height="300" fill="red"/></svg>`)
  await page.setContent(`<!doctype html><style>
    img{display:block;width:420px;height:220px;box-sizing:border-box;padding:8px;border:2px solid}
    .tile{object-fit:contain;object-position:right 0px bottom 8px}
    .hero{object-fit:cover;object-position:75% 50%}
    .turn{width:220px;height:120px;transform:rotate(20deg)}
    @media(max-width:500px){img{width:220px}}
  </style><img class="tile" src="${src}"><img class="hero" src="${src}"><img class="turn" src="${src}">`)
  const wide=await page.evaluate(cropScript())
  assert.deepEqual(wide.crops[1].objectRect,[0,0,400,200])
  await page.setViewportSize({width:390,height:844})
  const {crops,diagram}=await page.evaluate(cropScript(true))
  const [tile,hero,turn]=crops
  assert.deepEqual(tile.visible,[0,0,100,100])
  assert.deepEqual(tile.objectRect,[0,92,200,100])
  assert.deepEqual(hero.visible,[37.5,0,50,100])
  assert.deepEqual(hero.objectRect,[-150,0,400,200])
  assert.notDeepEqual(turn.rect.slice(2),turn.box)
  assert.deepEqual(turn.objectRect,[0,0,200,100])
  const {data,info}=await sharp(Buffer.from(diagram,'base64')).removeAlpha().raw().toBuffer({resolveWithObject:true})
  // The upper part of the tile should show a gutter. The hero fills its box.
  const red=y=>data[(Math.floor(y*info.height/3)*info.width+Math.floor(.75*info.width))*info.channels]
  assert.ok(red(.3)<150)
  assert.ok(red(.7)>220)
  assert.ok(red(1.3)>220)
})
