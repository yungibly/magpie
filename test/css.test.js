import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cascade, substitute } from '../src/core/css.js'

// Shaped like the protocol's answer: authored entries carry `text`, and a shorthand holding a var() lists no longhands.
const rule = (selector, ...props) => ({ rule: { selectorList: { text: selector }, origin: 'regular', style: { cssProperties: props.map(([name, value, longs, important]) => ({ name, value, text: `${name}:${value}`, important, ...(longs && { longhandProperties: longs.map(n => ({ name: n })) }) })) } } })
const wins = (...rules) => Object.fromEntries(cascade(rules).map(d => [`${d.selector} ${d.prop}`, d.wins]))

test('a later shorthand with a var() beats the single property before it', () => {
  assert.deepEqual(wins(rule('.a', ['padding-left', '4px']), rule('.b', ['padding', 'var(--p)'])), { '.a padding-left': [], '.b padding': ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'] })
})
test('a single property after the shorthand takes only its own side', () => {
  assert.deepEqual(wins(rule('.a', ['padding', 'var(--p)']), rule('.b', ['padding-left', '4px'])), { '.a padding': ['padding-top', 'padding-right', 'padding-bottom'], '.b padding-left': ['padding-left'] })
})
test('logical and physical names compete for the same side', () => {
  assert.deepEqual(wins(rule('.a', ['margin-left', '4px']), rule('.b', ['margin-inline', '8px', ['margin-inline-start', 'margin-inline-end']])), { '.a margin-left': [], '.b margin-inline': ['margin-left', 'margin-right'] })
})
test('important holds against later rules', () => {
  assert.deepEqual(wins(rule('.a', ['border-radius', 'var(--r)', null, true]), rule('.b', ['border-top-left-radius', '0']))['.b border-top-left-radius'], [])
})
test('var() is resolved with its fallback, nested ones included', () => {
  assert.equal(substitute('calc(var(--a) + var(--b, var(--c, 2px)))', { '--a': '1px' }), 'calc(1px + 2px)')
})
