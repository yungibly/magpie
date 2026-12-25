import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeCss } from '../src/commands/mix.js'

const part = (id, facet, css) => ({ move: { id, facet, knobs: [] }, css })
const values = result => Object.fromEntries(result.knobs.map(k => [k.name, k.value]))

test('shared formulas follow each move’s own base, even through a chain in reverse order', () => {
  const defaults = base => `:root {
    --size: calc(var(--unit) * 3); --unit: var( --base ); --base: ${base}px;
    --ink: #111; --text: var(--ink)
  }`
  const result = mergeCss([
    part('title', 'type', defaults(8) + ' h1 { font-size: var(--size) }'),
    part('gutter', 'space', defaults(24) + ' article { padding: var(--size) }')
  ])
  assert.deepEqual(values(result), {
    '--size-type': 'calc(var(--unit-type) * 3)', '--unit-type': 'var( --base-type )', '--base-type': '8px',
    '--size-space': 'calc(var(--unit-space) * 3)', '--unit-space': 'var( --base-space )', '--base-space': '24px',
    '--ink': '#111', '--text': 'var(--ink)'
  })
  assert.equal(result.parts[0].body, 'h1 { font-size: var(--size-type) }')
  assert.equal(result.parts[1].body, 'article { padding: var(--size-space) }')
})

test('generated knob names avoid authored names and local overrides', () => {
  const result = mergeCss([
    part('title', 'type', ':root { --base: 8px; --base-type: 50px } h1 { font-size: var(--base-type); margin: var(--base) }'),
    part('minor', 'type', ':root { --base: 12px; --title-base: 4px } p { --title-base-2: 6px; font-size: var(--base) }')
  ])
  assert.deepEqual(values(result), {
    '--title-base-3': '8px', '--base-type': '50px', '--minor-base': '12px', '--title-base': '4px'
  })
  assert.equal(result.parts[0].body, 'h1 { font-size: var(--base-type); margin: var(--title-base-3) }')
  assert.equal(result.parts[1].body, 'p { --title-base-2: 6px; font-size: var(--minor-base) }')
})

test('two moves in one facet keep different generated names through responsive overrides', () => {
  const result = mergeCss([
    part('title', 'type', ':root { --base: 8px; --size: calc(var(--base) * 3) }'),
    part('caption', 'type', ':root { --base: 4px; --size: calc(var(--base) * 3) }\n' +
      '@media (max-width: 640px) { :root { --base: 5px } } p { font-size: var(--size) }')
  ])
  assert.deepEqual(values(result), {
    '--base-type': '8px', '--size-type': 'calc(var(--base-type) * 3)',
    '--caption-base': '4px', '--caption-size': 'calc(var(--caption-base) * 3)'
  })
  assert.equal(result.parts[1].body, '@media (max-width: 640px) { :root { --caption-base: 5px } } p { font-size: var(--caption-size) }')
})
