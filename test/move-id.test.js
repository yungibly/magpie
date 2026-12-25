import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/core/store.js'
import { EXAMPLES, getMove, moveFile, moveId, removeMove, saveMove } from '../src/core/library.js'
import { invoke } from '../src/commands/batch.js'

function library(t) {
  const home = mkdtempSync(join(tmpdir(), 'magpie-move-id-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const store = new Store(home)
  saveMove(store, { id: 'existing' }, { 'demo.html': 'keep me' })
  return store
}

test('a name without an ASCII slug keeps a stable ID and leaves other moves intact', async t => {
  const store = library(t)
  const example = JSON.parse(readFileSync(join(EXAMPLES, 'one-size-two-tones.json'), 'utf8'))
  assert.equal(moveId(example.name), 'one-size-two-tones')
  const name = '静かな見出し', file = store.file('localized.json')
  writeFileSync(file, JSON.stringify({ ...example, name, demo: join(EXAMPLES, example.demo) }))
  const { moves: [move] } = await invoke(['move', 'add', file], store)
  assert.match(move.id, /^move-[a-f0-9]+$/)
  assert.equal(move.id, moveId(name))
  assert.notEqual(move.id, moveId('大きな見出し'))
  assert.equal((await invoke(['move', 'show', move.id], store)).name, name)
  await invoke(['move', 'rm', move.id], store)
  assert.deepEqual(store.list('moves').sort(), ['existing', 'existing.json'])
  assert.equal(readFileSync(moveFile(store, 'existing', 'demo.html'), 'utf8'), 'keep me')
})

test('library writes and removals require one nonempty move ID', t => {
  const store = library(t)
  for (const id of ['', '.', '..', 'group/one', 'group\\one', null]) {
    assert.throws(() => saveMove(store, { id }, {}), /Invalid move ID/)
    assert.throws(() => removeMove(store, id), /Invalid move ID/)
  }
  assert.equal(getMove(store, 'existing').id, 'existing')
  assert.equal(readFileSync(moveFile(store, 'existing', 'demo.html'), 'utf8'), 'keep me')
})
