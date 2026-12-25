import {describe} from 'node:test'
import test from 'node:test'
import assert from 'node:assert/strict'
import {compareEffects,effectBrief,validateEffect} from '../../../src/design/model/effect.js'

describe('effect',()=>{
  const paint=(x=.125,cell=0,strength=.05)=>effectBrief({width:390,height:844,target:{role:'heading'},host:'secret.example',tests:[{
    state:'observed',rect:[10,20,33,44],effect:'blend',index:0,colors:['#fff'],style:{secret:'private'},
    coverage:.25,footprint:{strength,center:[x,.16],lighter:1,grid:Array.from({length:12},(_,i)=>+(i===cell))}
  }]})
  test('effect briefs preserve relative impact and placement without site content',()=>{
    const a=paint()
    assert.doesNotMatch(JSON.stringify(a),/secret|\.example|rect|#fff|private/)
    const [same]=compareEffects(a,a).results
    assert.match(compareEffects(a,{...a,role:'button'}).warnings[0],/Role changed/)
    assert.deepEqual(same.shift,[0,0])
    assert.equal(same.redistributed,0)
    assert.equal(same.factor,1)
    const [moved]=compareEffects(a,paint(.875,3,.025)).results
    assert.deepEqual(moved.shift,[.75,0])
    assert.equal(moved.redistributed,1)
    assert.equal(moved.factor,.5)
  })
  test('unmeasured effects, partial results and implausible input never become matches',()=>{
    const a=paint()
    const b=effectBrief({width:620,height:900,warnings:['private'],tests:[{state:'observed',effect:'blend'}]})
    const c=compareEffects(a,b)
    assert.equal(c.warnings.length,2)
    assert.equal(c.results[0].state,'unknown')
    assert.equal(c.results[0].factor,undefined)
    b.effects[0].effect='shadow'
    assert.equal(compareEffects(a,b).results[0].target,'missing')
    for(const invalid of [paint(1.01),paint(.2,12),paint(.1,0,-1),{...a,effects:[...a.effects,...a.effects]},{}])
      assert.throws(()=>validateEffect(invalid),/portable effect/)
  })
})
