import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtemp,readdir,rm,mkdir,symlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import sharp from 'sharp'
import {invoke} from '../src/commands/batch.js'
import {Store} from '../src/core/store.js'
import {workspace} from '../src/design/library.js'

test('guide uses real local studies and never inserts page text, arbitrary names or example URLs',async t=>{
  const home=await mkdtemp(join(tmpdir(),'magpie-guide-'))
  t.after(()=>rm(home,{force:true,recursive:true}))
  const store=new Store(home)
  const guide=(...args)=>invoke(['guide',...args],store)
  const empty=await guide()
  assert.deepEqual(empty.studies,[])
  assert.doesNotMatch(empty.guide,/https?:/)
  await assert.rejects(guide('--board'),/saved/)
  assert.deepEqual(await readdir(home),[])
  const lib=await workspace(store)
  const sample=async (width,tone)=>({title:'secret text',width,height:180,boxes:[],
    image:await sharp({create:{width,height:180,channels:3,background:tone}}).webp().toBuffer()})
  const frames=await Promise.all([390,600].map(async w=>({...await sample(w,'red'),sections:[{...await sample(w,'blue'),stop:55}]})))
  await lib.put('poppy',frames)
  await lib.put('fern',frames)
  await mkdir(join(lib.sources,'other name'))
  await symlink(join(lib.sources,'poppy'),join(lib.sources,'alias'),'dir')
  const local=await guide()
  assert.deepEqual(local.studies,['fern','poppy'])
  assert.match(local.guide,/magpie reference fern --board --fields board/)
  assert.match(local.guide,/--vary .* --ref fern --ref poppy/)
  assert.doesNotMatch(local.guide,/secret text|alias|other name|https?:/)
  for(const invalid of [['rose'],['https://example.org'],['fern','fern'],['..'],['alias']])
    await assert.rejects(guide(...invalid),/local names/)
  const {studies,boards,guide:copy}=await guide('poppy','--board')
  assert.deepEqual(studies,['poppy'])
  assert.deepEqual(boards,[(await invoke(['reference','poppy','--board','--fields','board'],store)).board])
  assert.ok(copy.includes(boards[0]))
  assert.doesNotMatch(copy,/secret text|fern|https?:/)
  assert.ok(!store.read('browser.json'))
})
