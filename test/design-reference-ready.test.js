import test,{before,after} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {launchBrowser,observePage} from '../src/design/capture.js'
import {createServer} from 'node:http'
import {once} from 'node:events'

let browser,dir
before(async()=>{
  browser=await launchBrowser()
  dir=await mkdtemp(join(tmpdir(),'magpie-reference-'))
})
after(async()=>{
  await browser?.close()
  if(dir)await rm(dir,{recursive:true,force:true})
})

test('document replacement explains the fallback without exposing its query or replaying navigation',async t=>{
  let visits=0
  const server=createServer((req,res)=>{
    if(req.url!=='/favicon.ico')visits++
    res.writeHead(200,{'content-type':'text/html'}).end('<h1>Start</h1>')
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+'/'
  for(const path of ['unsupported','en/unsupported-browser.html','exhibition']){
    const shared={async newContext(options){
      const context=await browser.newContext(options)
      const session=context.newCDPSession.bind(context)
      context.newCDPSession=async page=>{
        const cdp=await session(page)
        const send=cdp.send.bind(cdp)
        cdp.send=async(method,params)=>{
          if(method==='Runtime.evaluate'){
            await page.goto(url+path+'?private=1')
            throw Error('Cannot find context with specified id')
          }
          return send(method,params)
        }
        return cdp
      }
      return context
    }}
    await assert.rejects(observePage({url},undefined,{browser:shared}),e=>{
      assert.match(e.message,path==='exhibition'?/final destination/:/unsupported-browser/)
      assert.doesNotMatch(e.message,/private/)
      return true
    })
  }
  assert.equal(visits,6)
})

async function capture(html,shared=browser) {
  const url=join(dir,'index.html')
  await writeFile(url,'<!doctype html><style>body{margin:0}</style>'+html)
  return observePage({url,width:390,height:844},null,{browser:shared})
}

test('a fixed intro with a colorful SVG and hidden heading is measured after the page unlocks',async()=>{
  const frame=await capture(`
    <style>
      main{height:3500px;background:linear-gradient(tomato,white)}
      main.start{position:fixed;inset:0;height:100vh;overflow:hidden}
      h1{margin:0;padding-top:140px;font-size:48px}
      .start span{opacity:0}
      svg{position:absolute;inset:0;width:100%;height:100%;display:none}
      .start svg{display:block}
      p{margin-top:1400px}
    </style>
    <main class=start>
      <h1><span>Settled</span></h1>
      <p>The rest of this article stays far below the colorful entrance until normal document scrolling returns.</p>
      <svg><circle r="150" cx="180" cy="200" fill="yellow"/></svg>
    </main>
    <script>setTimeout(()=>document.querySelector('main').classList.remove('start'),600)</script>
  `)
  assert.equal(frame.pageHeight,3500)
  assert.ok(frame.boxes.some(b=>b.role==='heading'&&b.style.chars===7&&b.style.size===48))
  assert.ok(!frame.warnings.some(s=>s.includes('intro')))
})

test('a painted canvas can precede the type in a single-screen scene',async()=>{
  const frame=await capture(`<style>
      canvas{position:fixed;inset:0;width:100%;height:100%;background:linear-gradient(tomato,white)}
      main{position:relative;opacity:0;padding:40px}
    </style><canvas></canvas>
    <main><h1>Archive</h1>
      <p>This site stays in the same viewport. The scene paints first and its lettering appears afterwards.</p></main>
    <script>
      setTimeout(()=>document.querySelector('main').style.opacity=1,750)
      setTimeout(()=>document.querySelector('h1').textContent='Full archive',1400)
    </script>`)
  assert.equal(frame.pageHeight,844)
  assert.ok(frame.boxes.some(b=>b.role==='heading'&&b.style.chars===12))
})

test('a preloader under an opaque hero is ignored while visible and explicit loaders still warn',async()=>{
  async function warning(cover='',attrs='') {
    const result=await capture(`
      <style>.preloader,main{position:fixed;inset:0}
        .preloader{background:purple;z-index:999}
        main{background:white;z-index:1000;${cover}}</style>
      <div class=preloader ${attrs}></div>
      <main><h1>Welcome</h1></main>
    `)
    return result.warnings.some(s=>s.includes('loading screen'))
  }
  assert.equal(await warning(),false)
  assert.equal(await warning('opacity:.45'),true)
  assert.equal(await warning('inset:60px'),true)
  assert.equal(await warning('z-index:900'),true)
  assert.equal(await warning('','aria-busy=true'),true)
})

// Change layout exactly between the DOM read and the compositor snapshot,
// independently of machine speed and network timings.
async function race(always) {
  let shots=0
  const shared={async newContext(options) {
    const context=await browser.newContext(options)
    const session=context.newCDPSession.bind(context)
    context.newCDPSession=async page=>{
      const cdp=await session(page)
      const send=cdp.send.bind(cdp)
      cdp.send=async(method,params)=>{
        if(method==='Page.captureScreenshot'&&(++shots===1||always))await page.evaluate(()=>{
          document.body.style.height=document.scrollingElement.scrollHeight+1600+'px'
          document.querySelector('h1').style.fontSize='72px'
        })
        return send(method,params)
      }
      return cdp
    }
    return context
  }}
  const frame=await capture(`<style>body{background:linear-gradient(to right,red,blue)}
    h1{margin:0;padding-top:140px;font-size:30px}</style><h1>Receipt</h1><script></script>`,shared)
  assert.equal(shots,2)
  return frame
}

test('a page growing during the opening screenshot gets fresh measurements and pixels',async()=>{
  const frame=await race(false)
  assert.equal(frame.pageHeight,2444)
  assert.ok(frame.boxes.some(b=>b.style.size===72))
  assert.equal(frame.capture,undefined)
})

test('a second reflow is flagged for comparison instead of retrying forever',async()=>{
  const frame=await race(true)
  assert.equal(frame.capture.reflow,true)
  assert.equal(frame.capture.measuredHeight,2444)
  assert.equal(frame.capture.afterHeight,4044)
  assert.match(frame.warnings.join(' '),/moved during capture/)
})
