import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as turn} from 'node:timers/promises'
import {across} from '../src/design/frames.js'

test('slots refill independently and preserve source order',async()=>{
  const slots=[]
  let active=0,peak=0
  const job=across(['a','b','c','d'],name=>new Promise(resolve=>{
    peak=Math.max(peak,++active)
    slots.push(()=>{active--;resolve(name)})
  }),2)
  assert.equal(slots.length,2)
  slots[1]()
  await turn()
  assert.equal(slots.length,3)
  slots[2]()
  await turn()
  slots[3]()
  slots[0]()
  assert.deepEqual(await job,['a','b','c','d'])
  assert.equal(peak,2)
  assert.deepEqual(await across([],()=>assert.fail()),[])
})

test('a failed slot stops admissions, drains peers and surfaces the earliest input failure',async()=>{
  const tasks=[]
  let settled=false
  const job=across([0,1,2,3],i=>{
    if(i===2)throw Error('later input')
    return new Promise((resolve,reject)=>tasks.push({i,resolve,reject}))
  })
  const done=assert.rejects(job,/earlier input/).then(()=>{settled=true})
  await turn()
  assert.deepEqual(tasks.map(t=>t.i),[0,1])
  tasks[1].reject(Error('earlier input'))
  await turn()
  assert.equal(settled,false)
  tasks[0].resolve(42)
  await done
})

