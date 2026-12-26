import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('a lit surface preserves texture orientation and changes and falls back to flat art',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const dir=join(store.home,'drawing')
  const {surface}=await invoke(['direction','--live','--out',dir,'--fields','surface'],store)
  assert.equal(surface,join(dir,'surface.js'))
  await assert.rejects(access(join(dir,'ink.js')))
  const url='data:text/javascript;base64,'+(await readFile(surface)).toString('base64')
  const browser=await createRequire(import.meta.url)('playwright').chromium.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage()
  for(const fallback of [true,false]){
    const r=await page.evaluate(async({url,fallback})=>{
      const {surface}=await import(url)
      const make=()=>{
        const c=document.createElement('canvas')
        c.width=120;c.height=80
        return c
      }
      const source=make(),canvas=make(),ctx=source.getContext('2d')
      if(fallback)canvas.getContext=kind=>kind==='2d'?HTMLCanvasElement.prototype.getContext.call(canvas,kind):null
      const pixels=()=>{
        const view=make().getContext('2d')
        view.drawImage(canvas,0,0)
        return [10,70].map(y=>Array.from(view.getImageData(65,y,1,1).data))
      }
      ctx.fillStyle='#f00';ctx.fillRect(0,0,120,40)
      ctx.fillStyle='#00f';ctx.fillRect(0,40,120,40)
      const model=surface(canvas,source)
      const r={live:model.live}
      model.draw()
      r.first=pixels()
      ctx.clearRect(0,0,120,80)
      ctx.fillStyle='#888';ctx.fillRect(0,0,120,40)
      model.paint(source)
      model.draw((u,v)=>[u*120,v*80,0])
      r.next=pixels()
      if(model.live){
        model.draw((u,v)=>[120*u,80*v,75*u],{light:[1,0,.5],strength:.8})
        r.tilt=pixels()
        try{model.draw(()=>[1,1,Infinity])}catch{r.invalid=true}
      }
      model.dispose()
      try{model.draw()}catch{r.disposed=true}
      return r
    },{url,fallback})
    if(fallback)assert.equal(r.live,false)
    else t.diagnostic('WebGL 2 available · '+r.live)
    assert.deepEqual(r.first,[[255,0,0,255],[0,0,255,255]])
    assert.deepEqual(r.next,[[136,136,136,255],[0,0,0,0]])
    if(r.live){
      assert.equal(r.invalid,true)
      assert.ok(r.tilt[0][0]<120)
    }
    assert.equal(r.disposed,true)
  }
})

