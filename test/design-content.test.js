import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {workbench} from './fixtures/explore/workbench.js'
import {invoke} from '../src/commands/batch.js'

const birds=[
  ['Hirundo rustica','Barn Swallow','Open fields'],
  ['Ardea alba','Great Egret','Shallow water'],
  ['Sitta europaea','Eurasian Nuthatch','Mature woodland']
]

function guide(reflow) {
  return `<!doctype html><meta name="viewport" content="width=device-width">
    <title>${reflow?'Habitats':'Birds'}</title>
    <style>
      body{font:18px Arial}
      .phone{display:none}
      .glyph{font-size:0;display:inline-block;width:28px;height:28px}
      .birds article:last-child{margin-top:1100px}
      @media(max-width:500px){
        .details,.desktop{display:none}
        .phone{display:block}
        .habitats{padding-top:1100px}
      }
    </style>
    <main class="${reflow?'habitats':'birds'}"><h1>Field guide</h1>
    <span class="desktop">One address<br>Second line</span>
    ${birds.map(([latin,name,habitat])=>`<article>
      <h2>${latin}</h2>
      <div class="details"><span class="common-name">${name}</span></div>
      <span class="glyph">${name}</span>
      <span class="desktop">Species profile</span>
      <aside hidden>Archive entry for ${latin}</aside>
      ${reflow?`<strong class="phone">${name}</strong>
        <p class="desktop">${habitat}</p>
        <p class="phone"> ${habitat.replace(' ','  \n  ')} </p>`:''}
    </article>`).join('')}</main>`
}

async function tour(t,widths,...routes) {
  const {store,close}=await workbench()
  const server=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'text/html; charset=utf-8'})
    res.end(guide(req.url==='/habitats'))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async()=>{server.close();await close()})
  const url='http://127.0.0.1:'+server.address().port
  return invoke(['tour',url,'--widths',widths,...routes.flatMap(r=>['--route',r])],store)
}

function checkLostNames(result) {
  const {views}=result.sources[0]
  const narrow=views.find(v=>v.width===390)
  assert.equal(narrow.omissions.length,1)
  const [loss]=narrow.omissions
  assert.match(loss.selector,/\.(common-name|details)\b/)
  assert.equal(loss.count,3) // The third bird is below the fold even on desktop.
  assert.equal(loss.fromWidth,1360)
  assert.deepEqual(views.find(v=>v.width===1360).omissions??[],[])
  assert.ok(result.observations.some(line=>line.includes('390')&&line.includes(loss.selector)))
}

test('tour flags names hidden by an ancestor only at the stop that loses them',async t=>{
  const result=await tour(t,'1360,390','/birds','/habitats')
  checkLostNames(result)
  // On the second route names move to another element below the fold, habitat
  // labels change whitespace, and the archive stays hidden at both widths.
  const phone=result.sources[1].views.find(v=>v.width===390)
  assert.deepEqual(phone.omissions,[])
})

test('tour still finds lost names when the phone width is requested first',async t=>{
  checkLostNames(await tour(t,'390,1360','/birds'))
})
