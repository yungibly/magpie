import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'
import {workspace} from '../src/design/library.js'
import {sheet} from '../src/core/image.js'

test('opaque boards match the compositor, including mixed tiles, alpha and tall cells',async()=>{
  for(const channels of [3,4]){
    const tile=sharp({create:{width:160,height:218,channels,background:'#ff482281'}})
    const [raw,png]=await Promise.all([tile.clone().raw(),tile.clone().png()].map(async img=>{
      const {data:buf,info:thumb}=await img.toBuffer({resolveWithObject:true})
      return {buf,thumb,label:'A < B & C'}
    }))
    for(const maxCell of [120,280])for(const webp of [undefined,{quality:93,effort:1},{lossless:true,effort:1}]){
      const render=(a,b)=>sheet([a,b,a],{width:380,maxCell,webp,bg:'#777'})
      const expected=await render(png,png)
      assert.ok(expected.equals(await render(raw,raw)))
      assert.ok(expected.equals(await render(raw,png)))
    }
  }
})

async function setup(t){
  const {store,close}=await workbench()
  t.after(close)
  const dirs=[]
  for(const [i,background] of ['red','green','blue'].entries()){
    const dir=join(store.home,'version-'+i)
    await mkdir(dir)
    dirs.push(dir)
    for(const width of [390,980]){
      const src=sharp({create:{width,height:940,channels:3,background}})
      await src.withMetadata().png().toFile(join(dir,width+'-1.png'))
    }
  }
  const lib=await workspace(store)
  await lib.put('print',[{width:390,height:940,boxes:[],
    image:await sharp(join(dirs[0],'390-1.png')).webp().toBuffer()}])
  const file=join(store.home,'ballots.json')
  return {dirs,run:(...args)=>invoke(args,store),vote:async(id,answers)=>{
    await writeFile(file,JSON.stringify(answers))
    return invoke(['decide',id,'--votes',file],store)
  }}
}

const ballot={check:'tie',craft:[['A'],['B'],['C']],restraint:[['C'],['A','B']],overall:[['A','C'],['B']],
  evidence:{A:'Portrait',B:'Still life',C:'Landscape'},tradeoff:'Density',change:'Move the caption'}

test('three anonymous sites rotate positions, retain full images and reveal ties per criterion',async t=>{
  const {run,dirs,vote}=await setup(t)
  const r=await run('match',...dirs,'--goal','Buy a print','--panel','3','--ref','print')
  const {key}=JSON.parse(await readFile(join(r.packets[0],'..','record.json')))
  for(const j of [0,1,2])assert.deepEqual(key.map(r=>r.order[j]).sort(),[0,1,2])
  for(const dir of r.packets){
    assert.doesNotMatch(await readFile(join(dir,'task.txt'),'utf8'),/version-/)
    const meta=await sharp(join(dir,'C','390-1.png')).metadata()
    assert.equal(meta.height,940)
    assert.equal(meta.exif,undefined)
    assert.equal((await sharp(join(dir,'reference-1.png')).metadata()).format,'png')
  }
  const replies=key.map(({order})=>{
    const [a,b,c]=dirs.map((_,i)=>'ABC'[order.indexOf(i)])
    return {...ballot,overall:[[a],[b,c]],craft:[[a,b],[c]]}
  })
  const outcome=await vote(r.id,replies)
  await assert.rejects(run('decide',r.id),/ballot.json in reviewer-1/)
  for(const [i,dir] of r.packets.entries())await writeFile(join(dir,'ballot.json'),JSON.stringify(replies[i]))
  assert.deepEqual((await run('decide',r.id)).pairwise,outcome.pairwise)
  assert.equal(outcome.preferred,dirs[0])
  assert.deepEqual(outcome.wins,[3,0,0])
  assert.deepEqual(outcome.pairwise[0].craft,{first:0,second:0,ties:3})
  assert.deepEqual(outcome.pairwise[1].craft,{first:3,second:0,ties:0})
  assert.deepEqual(outcome.pairwise[2].overall,{first:0,second:0,ties:3})
  assert.deepEqual(outcome.results[0].evidence[key[0].order[1]],'Still life')
  assert.deepEqual(outcome.conflicts,[])
  const split=await vote(r.id,replies.map((v,i)=>{
    const [a,b,c]=dirs.map((_,j)=>'ABC'[key[i].order.indexOf(j)])
    return {...v,restraint:i===2?[[a,b],[c]]:[[b],[a],[c]],overall:i===0?[[a,b],[c]]:v.overall}
  }))
  assert.deepEqual(split.conflicts,[{axis:'restraint',preferred:1,overall:0,reviewers:[2]}])
  const excluded=await vote(r.id,[ballot,ballot,{...ballot,check:'right'}])
  assert.deepEqual(excluded.conflicts,[])
  assert.equal(excluded.ties,2)
  assert.equal(excluded.excluded,1)
  assert.equal(excluded.preferred,null)
  await assert.rejects(vote(r.id,[ballot,ballot,{...ballot,overall:[['A'],['A'],['C']]}]),/ballot/)
  await writeFile(join(r.packets[2],'reference-1.png'),'modified')
  await assert.rejects(vote(r.id,replies),/changed/)
})

test('an identical pair inside a triad must tie in all three rankings',async t=>{
  const {run,dirs,vote}=await setup(t)
  const r=await run('match',dirs[0],dirs[0],dirs[2],'--goal','Study the collection')
  assert.equal((await vote(r.id,ballot)).excluded,1)
  const ties=[['C','B','A']]
  const decision=await vote(r.id,{...ballot,overall:ties,craft:ties,restraint:ties})
  assert.equal(decision.ties,1)
  assert.equal(decision.excluded,0)
  assert.equal(decision.preferred,null)
})

test('repeated rotations share encoded boards but keep independent reviewer files',async t=>{
  const {run,dirs}=await setup(t)
  const {packets}=await run('match',...dirs.slice(0,2),'--goal','Choose a cover','--panel','3')
  const {key}=JSON.parse(await readFile(join(packets[0],'..','record.json')))
  const repeated=key.filter(({order:[first]})=>first===0).length===2?0:1
  const [a,b]=packets.filter((_,i)=>key[i].order[0]===repeated)
  for(const name of ['390.webp','980.webp','A/390-1.png']){
    const original=await readFile(join(a,name))
    assert.ok(original.equals(await readFile(join(b,name))))
    await writeFile(join(a,name),'changed')
    assert.ok(original.equals(await readFile(join(b,name))))
  }
})

test('one build receives independent criticism anchored to the actual frames',async t=>{
  const {run,dirs,vote}=await setup(t)
  const r=await run('match',dirs[0],'--goal','Select one print','--panel','4')
  const text=await readFile(join(r.packets[0],'task.txt'),'utf8')
  assert.match(text,/one high-value experiment/)
  assert.doesNotMatch(text,/version-0|A and B|Rank separately|develop.pick/)
  const issue={frame:'390-1.png',cost:'The button competes with the print.',change:'Set the label in ink.',risk:'Lose the entry point.'}
  const ballot={check:'tie',rating:3,keep:'Type crossing the print',reason:'The silhouette survives.',test:issue}
  const votes=[ballot,{...ballot,rating:2},{...ballot,rating:4,test:null},{...ballot,check:'left'}]
  const d=await vote(r.id,votes)
  assert.deepEqual(d.ratings,[3,2,4])
  assert.equal(d.excluded,1)
  assert.equal(d.leave,1)
  assert.deepEqual(d.inspect,[{frame:'390-1.png',reviewers:[1,2]}])
  assert.equal(d.wins,undefined)
  assert.deepEqual(d.results[0].test,issue)
  for(const invalid of [{test:{...issue,frame:'390-2.png'}},{test:{...issue,risk:''}},{rating:5},{rating:2.5},{keep:''}]){
    await assert.rejects(vote(r.id,[{...ballot,...invalid},...votes.slice(1)]),/Reviewer 1/)
  }
  await writeFile(join(r.packets[2],'A','390-1.png'),'edited')
  await assert.rejects(vote(r.id,votes),/frame has changed/)
})
