import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {copyFile,mkdir,symlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import sharp from 'sharp'
import {cuts} from '../src/design/display.js'
import {invoke} from '../src/commands/batch.js'
import {workbench} from './fixtures/explore/workbench.js'

test('a face only offers distinct settings on its actual axes',()=>{
  const face={name:'Local',axes:[],missing:[[]]}
  const sheet=()=>cuts(face,'local.woff2',-.01)
  assert.equal(sheet().length,1)
  face.axes.push({tag:'wght',minValue:200,maxValue:720},{tag:'opsz',defaultValue:12,maxValue:96})
  assert.deepEqual(sheet().map(r=>r.weight),[400,720,200])
  face.axes.push({tag:'wdth',minValue:72,defaultValue:100,maxValue:115})
  const [normal,broad,narrow]=sheet()
  assert.equal(normal.settings,'"wdth" 100,"opsz" 12')
  assert.equal(broad.settings,'"wdth" 115,"opsz" 96')
  assert.equal(narrow.settings,'"wdth" 72,"opsz" 96')
  assert.equal(narrow.weight,720)
  assert.match(narrow.css,/letter-spacing:-0.01em/)
  assert.equal(narrow.font,'local.woff2#3')
})

const font=['/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
  '/System/Library/Fonts/Supplemental/Times New Roman.ttf','C:/Windows/Fonts/times.ttf'].find(existsSync)

test('the same cut on a folder sheet can become live lettering',{skip:!font},async t=>{
  const {store,close}=await workbench()
  t.after(close)
  const dir=join(store.home,'faces'),file=join(dir,'My Face.ttf')
  await mkdir(dir)
  await copyFile(font,file)
  await mkdir(join(dir,'more'))
  await writeFile(join(dir,'more','bad.ttf'),'')
  await writeFile(join(dir,'license.txt'),'terms')
  if(process.platform!=='win32')await symlink(font,join(dir,'link.ttf'))
  const name='My Own'
  const run=(path,...args)=>invoke(['direction','--type',name,'--font',path,...args],store)
  const r=await run(dir,'--theme','dark')
  assert.equal(r.cuts.length,1)
  assert.equal(r.cuts[0].font,file+'#1')
  assert.equal((await sharp(r.board).metadata()).format,'png')
  const direct=await run(file,'--live')
  const selected=await run(r.cuts[0].font,'--live')
  assert.deepEqual(selected.aspect,direct.aspect)
  await assert.rejects(run(file+'#2','--svg'),/No such display cut/)
  await assert.rejects(run(file+'#1','--live','--weights','500'),/includes its weight/)
  await assert.rejects(run(dir,'--widths','640'),/font folder/)
  await assert.rejects(run(dir,'--type','More'),/font folder/)
  for(let i=0;i<16;i++)await writeFile(join(dir,i+'.ttf'),'')
  await assert.rejects(run(dir),/1–16/)
})
