import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import act from '../src/commands/act.js'
import { inBrowser } from './fixtures/behaviour/harness.js'

const { on, store } = inBrowser()
const find = (data, prop, element) => { for (const c of data.changes) if (!element || (c.element + (c.pseudo || '')).includes(element)) for (const m of c.moves) if (m.prop === prop) return m; assert.fail(`no change of ${prop} on ${element || 'anything'} in ${JSON.stringify(data.changes.map(c => [c.element, c.moves.map(m => m.prop)]))}`) }

describe('in the browser', { concurrency: 6 }, () => {
  test('hover: every change with its written timing, on the element and inside it, undone after', () => on('states', { slow: 4 }, async p => {
    const { data, text } = await p.run(act, ['.card', 'hover']), sh = find(data, 'box-shadow'), ar = find(data, 'translateX', 'arrow')
    assert.equal(sh.durationMs, 180); assert.equal(sh.easing.css, 'cubic-bezier(.4, 0, .2, 1)'); assert.match(text, /--fast = 180ms/); assert.deepEqual([ar.to, ar.durationMs, ar.delayMs], ['6px', 300, 50]);
    const badge = data.changes.find(c => c.element.includes('badge')) || assert.fail(text); assert.deepEqual(badge.moves.map(m => [m.prop, m.durationMs]), [['background-color', 300]], 'its own drifting is left out, its answer to the hover is not'); assert.equal(data.undone, true)
    const u = await p.run(act, ['.link', 'hover']), line = find(u.data, 'scaleX', '::after'); assert.deepEqual([line.from, line.to, line.durationMs], ['0', '1', 400])
    const as = await p.run(act, ['.asym', 'hover']); assert.doesNotMatch(as.text + text + u.text, /drift/, 'labels that move by themselves are not blamed on the pointer'); assert.match(as.text, /leaving differs: .*600ms/)
  }))
  test('hover driven by a script and by the pointer position', () => on('states', { slow: 2 }, async p => {
    const m = find((await p.run(act, ['#js', 'hover'])).data, 'translateY'); if (!m.cutOff) assert.equal(m.to, '-12px'); if (m.easing.certainty !== 'unsure') assert.match(m.easing.name, /lerp 0\.(19|2)|expo\.out/)
    assert.match((await p.run(act, ['#tilt', 'hover'])).text, /follows the pointer/)
  }))
  test('hover on something covered, and on a tab that stays switched', () => on('states', { slow: 2 }, async p => {
    assert.match((await p.run(act, ['#cover a', 'hover'])).data.how, /forced/)
    const tab = await p.run(act, ['#tab', 'hover']); assert.match(tab.text, /#pane.*stays after leaving/); assert.equal(tab.data.undone, true)
  }))
  test('press and focus, saved into a reference without touching the rest of it', () => on('states', {}, async p => {
    store().saveRef({ name: 'states', note: 'mine', behaviour: { sweep: { s1: { kept: true } } } })
    const press = find((await p.run(act, ['#btn', 'press'], { ref: 'states' })).data, 'scale'); assert.deepEqual([press.to, press.durationMs], ['0.96', 120])
    assert.match(JSON.stringify((await p.run(act, ['#btn', 'focus'], { ref: 'states' })).data.changes), /outline/)
    const r = store().ref('states'), saved = Object.values(r.behaviour.act); assert.equal(r.note, 'mine'); assert.deepEqual(r.behaviour.sweep, { s1: { kept: true } })
    assert.deepEqual(Object.keys(r.behaviour.act).map(k => k.split(' ')[1]).sort(), ['focus', 'press']); assert.equal(saved.length, 2)
    for (const x of saved) for (const f of x.images) assert.ok(existsSync(path.join(store().home, 'refs/states', f)), f)
  }))
  test('click: undone, no form sent, no page left', () => on('states', {}, async p => {
    const click = await p.run(act, ['#btn', 'click']); assert.equal(find(click.data, 'height', 'panel').durationMs, 250); assert.equal(click.data.undone, true)
    const form = await p.run(act, ['#form button', 'click']); assert.equal(await p.page.evaluate(() => window.submitted), 0); assert.match(form.text, /block/i)
    assert.equal(p.page.url(), p.session.url)
  }))
  test('a button that answers with other words, and a clock beside it that is not blamed on the click', () => on('states', {}, async p => {
    const { text, data } = await p.run(act, ['#copy', 'click']); assert.match(text, /text "Copy link" → "Copied"/); assert.doesNotMatch(JSON.stringify(data.changes), /clock/)
  }))
  test('a refused picture is taken again, and one that comes too late is said to be late', () => on('states', {}, async p => {
    const take = p.page.screenshot; let n = 0, meddle = false
    p.page.screenshot = async function (...a) { if (++n % 2) { if (meddle && n > 2) await p.page.evaluate(() => { document.querySelector('.card').style.setProperty('outline', '9px solid red') }); throw new Error('page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot') } return take.apply(this, a) }
    const calm = await p.run(act, ['.card', 'hover']); assert.ok(n >= 4, `${n} tries`); assert.ok(calm.data.changes.length); assert.doesNotMatch(calm.text, /moment late/)
    n = 0; meddle = true; const late = await p.run(act, ['.card', 'hover']); assert.match(late.text, /moment late/); assert.doesNotMatch(JSON.stringify(late.data.changes), /outline/)
  }))
})
