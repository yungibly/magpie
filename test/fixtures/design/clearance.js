import {describe} from 'node:test'
import test from 'node:test'
import assert from 'node:assert/strict'
import {nearestInk} from '../../../src/design/model/clearance.js'

describe('clearance',()=>{
  test('empty masks give no measurement, and the threshold is inclusive', () => {
    const a = Buffer.from([90, 0, 0, 89, 0]), b = Uint8Array.of(0, 89, 0, 0, 91)
    assert.equal(nearestInk(a, b, 5, 1, 91), null)
    assert.equal(nearestInk(b, a, 5, 1, 91), null)
    assert.deepEqual(nearestInk(a, b, 5, 1, 90), {gap: 3, from: [0,0], to: [4,0], overlap: 0})
    assert.deepEqual(nearestInk(b, a, 1, 5, 90), {gap: 3, from: [0,4], to: [0,0], overlap: 0})
  })

  test('touching edges and corners have zero gap, shared pixels take priority', () => {
    const a = Uint8Array.of(1,0,0,0), b = Uint8Array.of(0,0,0,1)
    assert.deepEqual(nearestInk(a, b, 2, 2, 1), {gap: 0, from: [0,0], to: [1,1], overlap: 0})
    b[1] = 1
    assert.deepEqual(nearestInk(a, b, 2, 2, 1), {gap: 0, from: [0,0], to: [1,0], overlap: 0})
    a[1] = a[3] = 1
    const r = nearestInk(a, b, 2, 2, 1)
    assert.equal(r.overlap, 2)
    assert.equal(r.gap, 0)
    assert.deepEqual(r.from, r.to)
    assert.equal(r.from[0], 1)
  })

  test('the closest pair of squares can differ from the closest pair of centers', () => {
    const a = new Uint8Array(48), b = new Uint8Array(48)
    a[0] = b[5*6 + 5] = b[7*6] = 255
    assert.deepEqual(nearestInk(a, b, 6, 8, 255), {gap: Math.hypot(4,4), from: [0,0], to: [5,5], overlap: 0})
  })

  test('random small masks match exhaustive search and report a minimizing pair', () => {
    let seed = 73
    const random = () => (seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 2**32
    const gap = ([x,y], [u,v]) => Math.hypot(Math.max(0, Math.abs(x-u)-1), Math.max(0, Math.abs(y-v)-1))
    for (let trial = 0; trial < 1000; trial++) {
      const w = 1 + Math.floor(random()*14), h = 1 + Math.floor(random()*12)
      const mask = () => Uint8Array.from({length: w*h}, () => random()*256)
      const a = mask(), b = mask(), t = [0,128,205,235,247,252][trial % 6]
      const pixels = data => Array.from(data, (v,i) => v >= t && [i%w, Math.floor(i/w)]).filter(Boolean)
      const left = pixels(a), right = pixels(b), result = nearestInk(a, b, w, h, t)
      if (!left.length || !right.length) {
        assert.equal(result, null)
        continue
      }
      let best = Infinity, overlap = 0
      for (const p of left) for (const q of right) {
        if (p[0] === q[0] && p[1] === q[1]) overlap++
        best = Math.min(best, gap(p, q))
      }
      assert.equal(result.overlap, overlap)
      if (overlap) assert.deepEqual(result.from, result.to)
      assert.ok(left.some(([x,y]) => x === result.from[0] && y === result.from[1]))
      assert.ok(right.some(([x,y]) => x === result.to[0] && y === result.to[1]))
      assert.equal(gap(result.from, result.to), best)
      assert.equal(result.gap, best)
    }
  })
})
