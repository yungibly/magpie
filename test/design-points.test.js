import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import sharp from 'sharp'
import {workspace} from '../src/design/library.js'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('point study groups split headings, keeps overlaps and measures two picks without opening a browser',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const lib=await workspace(store)
  const width=390,height=844
  const image=await sharp({create:{width,height,channels:3,background:'#2474d0'}}).webp({lossless:true}).toBuffer()
  const box=(id,role,x,y,w,h,chars=0,parent)=>({id,role,x,y,w,h,parent,style:{size:role==='heading'?48:16,chars}})
  const boxes=[box('e1','page',0,0,width,height),box('e2','heading',28,90,318,110),
    box('e3','heading',28,145,300,55,25,'e2'),box('e4','heading',28,90,318,110),
    box('e5','button',28,240,140,48,8)]
  await lib.put('print',[{width,height,image,boxes,warnings:[],url:'https://example.org/'}])
  const cmd=(...args)=>invoke(['reference',...args],store)
  const {points,board,gaps}=await cmd('print:390','--at','65,183','--at','53,261','--at','312,490','--board')
  assert.deepEqual(points.map(p=>p.id),['e2','e5',undefined])
  assert.equal(points[0].fragment,'e3')
  assert.deepEqual(points[0].alternatives,['e3','e4'])
  assert.equal(points[2].pixel,'#2474d0')
  const marked=await sharp(board).metadata()
  assert.deepEqual([marked.width,marked.height],[width,height])
  assert.deepEqual(gaps,[{from:'e2',to:'e5',gap:[0,40],aligned:['left'],sizeRatio:3},null])
  const frame=await cmd('print:390')
  assert.deepEqual(frame.sources[0].views[0].type.block,{id:'e2',role:'heading',rect:[28,90,318,110]})
  const fragment=await cmd('print','--widths','390','--at','e3')
  assert.equal(fragment.points[0].id,'e3')
  assert.equal(fragment.board,undefined)
  for(const args of [['--at','390,1'],['--at',' ,1'],['--at','e999'],['--at','1,2','--widths','390,700'],
    ['--at','50,60','--as','other'],['--at','40,50','--effects','ink'],['--scroll','500']])
    await assert.rejects(cmd('print',...args))
  assert.ok(!store.read('browser.json'))
})

test('a paint test needs an explicit URL and exactly one point',async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const server=createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'text/html'})
    res.end('<!doctype html><style>body{margin:0}h1{margin:20px;color:teal}</style><h1>Display face</h1>')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const cmd=(...args)=>invoke(['reference',url,'--at','40,32',...args],store)
  for(const args of [['--at','41,42'],['--widths','390,700'],['--as','other'],['--stops','35']])
    await assert.rejects(cmd(...args))
  assert.ok(!store.read('browser.json'))
  const answer=await cmd('--widths','390','--effects','ink')
  assert.equal(answer.format,'magpie/peel@1')
  assert.equal(answer.width,390)
  assert.equal(answer.tests[0].state,'observed')
  assert.ok(answer.tests[0].changed>100)
})
