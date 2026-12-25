import test, {before,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'
import {connect} from '../src/core/browser.js'
import {pauseClock} from '../src/design/prove.js'

let bench
before(async()=>{bench=await workbench()})
after(async()=>{await bench.close()})
const run=(...args)=>invoke(args,bench.store)
function file(name,data) {
  const path=bench.store.file(name)
  writeFileSync(path,typeof data==='string'?data:JSON.stringify(data))
  return path
}
function ballot(pick) {
  return file('vote.json',{390:{pick,first:'Title',because:'Clear order button',cost:'Less space for details'}})
}

test('a delayed clock response is retried with a fresh browser timestamp',async()=>{
  const link=await connect(bench.store)
  const page=await link.context.browser().newPage()
  try {
    await page.clock.install()
    let calls=0
    await pauseClock({
      clock:page.clock,
      async evaluate(fn){
        const now=await page.evaluate(fn)
        return ++calls===1 ? now-1000 : now
      }
    })
    assert.ok(calls>=2)
    const stopped=await page.evaluate(()=>Date.now())
    await new Promise(resolve=>setTimeout(resolve,80))
    assert.equal(await page.evaluate(()=>Date.now()),stopped)
    await assert.rejects(pauseClock({evaluate:()=>0,clock:{pauseAt(){throw Error('disconnected')}}}),/disconnected/)
  } finally {await page.close();await link.disconnect()}
})

test('review and compare wait for a delayed action before pausing the app',async()=>{
  const page=file('delayed.html',`<!doctype html><meta charset="utf-8">
    <h1>Please wait</h1><script>setTimeout(()=>{
      document.body.innerHTML='<h1>Cart</h1><button>Order</button>'
    },500)</script>`)
  const common=[page,'--widths','390','--bind','order=button','--wait','650']
  const review=await run('review',...common)
  assert.equal(review.views[0].pins.order.reachable,true)
  const trial=file('dark.css','h1{color:navy}')
  const comp=await run('compare',...common,'--try',trial,'--goal','Order')
  const decision=await run('decide',comp.id,'--votes',ballot('B'))
  assert.equal(decision.status,'consistent')
  await assert.rejects(run('review',page,'--wait','10001'),/10000/)
})

test('a loading screen with identical findings across trials still needs inspection',async()=>{
  const page=file('pending.html','<!doctype html><meta charset="utf-8"><h1>Please wait</h1>')
  const trial=file('pending.css','h1{color:navy}')
  const comp=await run('compare',page,'--widths','390','--try',trial,'--goal','Order')
  const decision=await run('decide',comp.id,'--votes',ballot('A'))
  assert.equal(decision.status,'inspect')
  assert.ok(decision.concerns.some(c=>c.name==='baseline'&&c.warnings.some(w=>w.includes('--wait'))))
  await assert.rejects(run('review',page,'--widths','390','--bind','order=button'),/390px .*matched 0 elements.*--wait/)
})

test('guard widths report covered, pointer-disabled, clipped and stressed targets',async()=>{
  const page=file('fruit.html',`<!doctype html><meta charset="utf-8"><style>
    body{margin:0} h1{margin:0;font:32px/1.2 sans-serif} button{width:150px;height:50px}
    </style><header><h1>Fruit</h1><button><span>Order</span></button><p>Free shipping</p></header>`)
  const trial=(name,color,rules)=>file(name+'.css','h1{color:'+color+'}@media(max-width:350px){'+rules+'}')
  const overlay=trial('overlay','navy','header::after{content:"";position:absolute;inset:0;background:white;z-index:1}')
  const pointer=trial('pointer','maroon','button{pointer-events:none}')
  const clip=trial('clip','indigo','button{position:fixed;bottom:-25px}h1{line-height:160px}')
  const stress=file('names.json',[{name:'long',text:{h1:'Red plum '.repeat(15)}}])
  const comp=await run('compare',page,'--goal','Order','--widths','390','--guard','320',
    '--bind','order=button','--bind','detail=p','--stress',stress,'--try',overlay,'--try',pointer,'--try',clip)
  const result=await run('decide',comp.id,'--votes',ballot('A'))
  const flagged=(name,kind,el,scenario='base')=>result.concerns.some(c=>c.width===320&&c.name===name&&
    c.problems.some(p=>p.kind===kind&&p.el===el&&p.case===scenario))
  assert.ok(flagged('overlay','target-blocked','order'))
  assert.ok(flagged('pointer','target-blocked','order'))
  assert.ok(flagged('clip','target-partial','order'))
  assert.ok(flagged('clip','target-out-of-frame','detail','long'))
  assert.ok(!result.concerns.some(c=>c.width===390))
})

test('a changed blind frame, board or task prevents a reveal and a saved lesson',async()=>{
  const page=file('buy.html','<!doctype html><meta charset="utf-8"><button>Order</button>')
  const trial=file('buy.css','button{padding:20px}')
  const comp=await run('compare',page,'--goal','Order','--widths','390','--try',trial)
  const votes=ballot('A')
  for(const path of [comp.screens[0].images.B,comp.board,comp.glance,comp.task]){
    const original=readFileSync(path)
    writeFileSync(path,'changed')
    await assert.rejects(run('decide',comp.id,'--votes',votes,'--remember','buy'),/changed/)
    writeFileSync(path,original)
  }
  assert.equal(existsSync(join(bench.store.home,'refs','.design','lessons','buy.json')),false)
  assert.equal((await run('decide',comp.id,'--votes',votes)).status,'consistent')
})
