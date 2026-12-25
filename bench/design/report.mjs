// Recompute preferences from blinded A/B ballots and the key for each voter.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const {axes,cases}=JSON.parse(readFileSync(new URL('./sites.json',import.meta.url)))
assert.deepEqual(cases.map(c=>c.id),['01','02','03','04','05','06'])
assert.equal(axes.length,5)
for(const c of cases)assert.equal(c.development,Number(c.id)<3)
const sum=a=>a.reduce((a,b)=>a+b,0)
const mean=a=>sum(a)/a.length

function report(development) {
  const rows=cases.filter(c=>c.development===development)
  let choices=0,majorities=0,ties=0,excluded=0,ballots=0,checks=0,flows=0
  const byArm=[[],[]]
  console.log(development?'Development only':'Held out')
  for(const {id,client,votes,checks:results} of rows){
    assert.deepEqual(Object.keys(results).sort(),['assisted','standard'])
    for(const result of Object.values(results)){
      assert.ok(result.final)
      assert.equal(result.flowsPassed,2)
      assert.equal(result.routesPassed,15)
      assert.equal(result.layoutChecks,17)
      assert.equal(result.captures,8)
      for(const key of ['overflows','pageErrors','viewportMismatches','unresolvedImages'])assert.equal(result[key],0)
      checks+=result.layoutChecks
      flows+=result.flowsPassed
    }
    const valid=votes.filter(v=>v.valid)
    assert.equal(valid.length,3)
    excluded+=votes.length-valid.length
    const wins=valid.filter(r=>r.pick===r.assisted).length
    const even=valid.filter(r=>r.pick==='tie').length
    choices+=wins
    ties+=even
    ballots+=valid.length
    if(wins>valid.length/2)majorities++
    for(const r of valid){
      assert.ok(['A','B'].includes(r.assisted))
      assert.ok(['A','B','tie'].includes(r.pick))
      assert.equal(r.check,'tie')
      for(const letter of ['A','B']){
        const scores=r[letter]
        assert.equal(scores.length,axes.length)
        assert.ok(scores.every(x=>Number.isInteger(x)&&x>=0&&x<=4))
        byArm[Number(letter===r.assisted)].push(scores)
      }
    }
    console.log(id,client,'·',wins,'assisted,',valid.length-wins-even,'control,',even,'ties')
  }
  console.log(choices+'/'+ballots,'assisted preferences,',majorities+'/'+rows.length,'majorities,',ties,'ties,',excluded,'excluded')
  console.log(checks,'layout samples,',flows,'workflow runs')
  console.table(axes.map((dimension,i)=>{
    const [control,assisted]=byArm.map(scores=>mean(scores.map(row=>row[i])))
    return {dimension,control:control.toFixed(2),assisted:assisted.toFixed(2),difference:(assisted-control).toFixed(2)}
  }))
  if(!development)console.log('Preference threshold met',rows.length===4&&ballots===12&&choices>=9&&majorities>=3)
}

report(true)
report(false)

const phone=JSON.parse(readFileSync(new URL('./phone.json',import.meta.url)))
assert.equal(phone.length,8)
for(const arm of ['assisted','standard']){
  const records=phone.filter(r=>r.arm===arm)
  assert.deepEqual(records.map(r=>r.id),['03','04','05','06'])
  for(const r of records)assert.equal(sum(Object.values(r.commands)),r.actions)
  console.log(arm,records.filter(r=>r.state).length+'/4 completed phone tasks in',sum(records.map(r=>r.actions)),'actions')
}


const followups=JSON.parse(readFileSync(new URL('./followups.json',import.meta.url)))
assert.ok(followups.postHoc&&followups.id==='03')
console.log('Tidal Index follow-ups only')
for(const turn of followups.steps){
  assert.equal(turn.checks.flowsPassed,2)
  assert.equal(turn.checks.routesPassed,15)
  for(const rival of ['previous','control']){
    const matched=turn[rival].filter(v=>v.valid)
    assert.ok(matched.every(v=>v.check==='tie'&&['A','B'].includes(v.revision)))
    const win=matched.filter(v=>v.pick===v.revision).length
    const tie=matched.filter(v=>v.pick==='tie').length
    console.log('Revision',turn.step,'vs',rival,'·',win,'wins,',matched.length-win-tie,'losses,',tie,'ties,',turn[rival].length-matched.length,'excluded')
  }
}
