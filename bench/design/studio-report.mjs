// Run from a checkout. Optionally pass the frames directory from the
// evidence archive to compare the preserved, full-size PNGs with this record.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const data=JSON.parse(await readFile(new URL('studio.json',import.meta.url)))
const {matches,outputs}=data
const root=process.argv[2]
let images=0
for(const [k,v] of Object.entries(outputs)){
  const [arm,id]=k.split('-')
  const m=matches.find(r=>r.round===id)
  assert.ok(m&&data.armOrder.includes(arm))
  assert.equal(v.checks.routesPassed,15,k)
  assert.equal(v.checks.flowsPassed,2,k)
  assert.equal(v.checks.layoutChecks,17,k)
  assert.equal(Object.keys(v.frames).length,8,k)
  for(const [name,hash] of Object.entries(v.frames)){
    assert.match(name,/^(390|1440)-[1-4]\.png$/)
    assert.match(hash,/^[0-9a-f]{64}$/)
    if(root){
      const file=join(root,[m.brief.replaceAll(' ','-'),id,arm].join('-'),name)
      const actual=createHash('sha256').update(await readFile(file)).digest('hex')
      assert.equal(actual,hash,file)
      images++
    }
  }
}
function counts(votes,axis,a,b){
  const diffs=votes.map(r=>r[axis][a]-r[axis][b])
  const first=diffs.filter(i=>i<0).length,second=diffs.filter(i=>i>0).length
  return {first,second,ties:votes.length-first-second}
}
for(const m of matches){
  const votes=m.ballots.filter(v=>v.valid)
  assert.equal(votes.length,3)
  for(const v of votes){
    assert.deepEqual([...v.order].sort(),[0,1,2])
    assert.equal(v.rating.length,3)
    assert.ok(v.rating.every(n=>Number.isInteger(n)&&n>=0&&n<=4))
  }
  for(const i of [0,1,2]){
    assert.ok(outputs[data.armOrder[i]+'-'+(i===2?m.round:m.controls)])
    assert.deepEqual(m.ballots.map(r=>r.order[i]).sort(),[0,1,2])
    assert.equal(m.soleFirst[i],votes.filter(r=>r.overall[i]===1&&r.overall.filter(n=>n===1).length===1).length)
  }
  assert.equal(m.sharedFirst+ m.soleFirst.reduce((a,b)=>a+b,0),votes.length)
  const pairs=m.pairwise.filter(p=>p.inputs[1]===2)
  assert.deepEqual(pairs.map(p=>p.inputs),[[0,2],[1,2]])
  const cells=[]
  for(const axis of ['craft','restraint','overall']){
    for(const p of m.pairwise)assert.deepEqual(p[axis],counts(votes,axis,...p.inputs))
    cells.push(pairs.map(p=>{
      const {first,second,ties}=p[axis]
      return second+'–'+first+(ties?'–'+ties:'')
    }).join(' / '))
  }
  const scores=votes.map(v=>v.rating[2])
  const passes=scores.filter(n=>n>=3).length>=2&&scores.includes(4)&&
    pairs.every(p=>p.craft.second>=2&&p.overall.second>=2&&p.restraint.second>=p.restraint.first)
  console.log([m.round,m.brief,...cells,scores.join(' / '),passes?'meets panel criteria':''].join('   '))
}
for(const [key,d] of Object.entries(data.dev)){
  if(!d.results)continue
  const votes=d.results.filter(r=>r.valid)
  assert.equal(votes.length,3,key)
  assert.deepEqual(d.wins,d.inputs.map((_,i)=>votes.filter(v=>v.winner===i).length),key)
  assert.equal(d.ties+d.wins.reduce((a,b)=>a+b,0),votes.length,key)
  if(d.inputs.length===3){
    for(const p of d.pairwise)for(const axis of ['craft','restraint','overall']){
      assert.deepEqual(p[axis],counts(votes.map(v=>v.scores),axis,...p.inputs),key)
    }
  }
}
console.log(Object.keys(outputs).length+' builds'+(root?' · '+images+' external frame hashes checked':''))
