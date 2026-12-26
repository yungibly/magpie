import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,readdir,writeFile} from 'node:fs/promises'
import {dirname,join} from 'node:path'
import {workbench} from './fixtures/explore/workbench.js'

test('visible labels stand in for custom choices and share a control across edits',async t=>{
  const {cli,store,close}=await workbench()
  t.after(close)
  const draft=join(store.home,'draft.html')
  await writeFile(draft,`<!doctype html>
    <input type=checkbox id=a hidden><label for=a>Apple</label><label for=a>Fruit</label>
    <label><input type=radio>Oak</label>
    <label><input type=radio disabled hidden>Birch</label>
    <label inert><input type=checkbox hidden>Cherry</label>
    <label style="pointer-events:none"><input type=checkbox hidden>Pear</label>
    <label for=missing>Persimmon</label>`)
  const {data:r}=await cli('review',draft,'--widths','390','--cut','label[for=a]:first-of-type','--cut','label[for=a]')
  assert.deepEqual(r.rows.map(row=>row.views[0].controls),[2,2,1])
  assert.deepEqual(r.rows.map(row=>row.views[0].lost),[0,0,1])
})

test('an empty automatic edit leaves the original, explicit cuts and CSS in order',async t=>{
  const {cli,store,close}=await workbench()
  t.after(close)
  const draft=join(store.home,'draft.html'),css=join(store.home,'control.css')
  await writeFile(draft,'<!doctype html><h1>Title</h1><button>Buy</button>')
  await writeFile(css,'body{background:white}')
  const {data:r,text}=await cli('review',draft,'--widths','390,800','--edit','--cut','button','--try',css,'--trace')
  assert.equal(r.visits,2)
  assert.deepEqual(r.rows.map(row=>row.label),['original','cut 1','control'])
  assert.deepEqual(r.trace.map(row=>row.length),[2,2,2])
  assert.match(r.note,/Skipped --edit.*visible/)
  assert.ok(text.includes(r.note)&&text.includes(r.map)&&text.endsWith(r.path))
  assert.equal(JSON.parse(await readFile(r.path,'utf8')).note,r.note)
  assert.match(r.rows[1].views[0].warnings.join(' '),/controls left view/)
  assert.equal(r.rows[2].views[0].controls,1)
  const files=await readdir(dirname(r.path))
  assert.deepEqual(files.filter(f=>f.endsWith('.jpg')).sort(),
    ['390-1.jpg','390-2.jpg','390-3.jpg','800-1.jpg','800-2.jpg','800-3.jpg'])
})

test('a responsive edit keeps widths aligned and reuses unchanged frames',async t=>{
  const {cli,store,close}=await workbench()
  t.after(close)
  const draft=join(store.home,'draft.html')
  await writeFile(draft,`<!doctype html><style>
    body{min-width:500px} @media(min-width:600px){article{border:1px solid}}
  </style><article><h1>Title</h1></article>`)
  const {data:r,text}=await cli('review',draft,'--widths','390,800','--edit','--png','--trace')
  assert.deepEqual(r.rows.map(row=>row.label),['original','edit'])
  assert.deepEqual(r.trace.map(row=>row.length),[2,2])
  const [base,edit]=r.rows.map(row=>row.views)
  assert.equal(edit[0].image,base[0].image)
  assert.deepEqual(edit[0].warnings,base[0].warnings)
  assert.match(edit[0].warnings.join(' '),/overflow/)
  assert.equal(edit[0].unchanged,true)
  assert.match(text,/edit\n  390px.*unchanged/)
  assert.equal(edit[1].simplified,1)
  assert.notEqual(edit[1].image,base[1].image)
  assert.doesNotMatch(text,/Skipped --edit/)
})

test('a repair shares its original visit and keeps the other sketch for comparison',async t=>{
  const {cli,store,close}=await workbench()
  t.after(close)
  const [a,b,small,other]=['a.html','b.html','small.css','other.css'].map(f=>join(store.home,f))
  await writeFile(a,'<!doctype html><button>Read</button>')
  await writeFile(b,'<!doctype html><style>body{margin:0}article{width:410px;height:80px}</style><article><button>Study</button><button>Save</button></article>')
  await writeFile(small,'article{max-width:100%}')
  await writeFile(other,'button{display:none}')
  const {data:r,text}=await cli('review',a,b,'--widths','390,800','--try',small,'--try',other,'--trace')
  assert.equal(r.visits,4)
  assert.doesNotMatch(text,/px display|borders\/shadows/)
  assert.match(text,/390px · 800px/)
  assert.match(text,/20px overflow/)
  assert.ok(r.rows[0].views[0].display>0&&r.rows[0].views[0].chars>0)
  assert.deepEqual(r.rows.map(row=>row.label),['draft 1','draft 2','draft 2 + small','draft 2 + other'])
  assert.deepEqual(r.rows.map(row=>row.views[0].controls),[1,2,2,0])
  assert.deepEqual(r.rows.map(row=>row.views[0].overflow),[0,20,0,20])
  assert.equal(r.shifts.length,10)
  assert.deepEqual(r.shifts.filter(s=>s.width===390&&s.to.endsWith('small')).map(s=>s.from),['draft 1','draft 2'])
  await assert.rejects(cli('review',a,b,'--try',small,'--cut','button'),/one local target/)
})
