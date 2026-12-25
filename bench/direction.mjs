// Pass two study directories, e.g. .magpie/refs/.design/sources/{a,b}.
// Copies inputs into a disposable home. Results contain no page text or URLs.
import {cpSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'

const [a,b,count='9']=process.argv.slice(2)
assert(a&&b&&Number.isInteger(+count)&&+count>=3,'Usage: node bench/direction.mjs STUDY_A STUDY_B [rounds]')
const root=mkdtempSync(join(tmpdir(),'magpie-direction-'))
const bin=fileURLToPath(new URL('../bin/magpie.js',import.meta.url))
const sources=join(root,'refs','.design','sources')
const args=['direction','one','two','--json']
const precision=x=>Math.round(x*10)/10
const median=xs=>xs.toSorted((a,b)=>a-b)[Math.floor(xs.length/2)]
const samples={fresh:[],repeat:[],batch:[]}
let expected
function check(report) {
  for(const s of report.sources)for(const frame of s.views)delete frame.image
  const digest=createHash('sha256').update(JSON.stringify(report)).digest('hex')
  expected??=digest
  assert.equal(digest,expected)
}
function run(home,argv,input) {
  const start=performance.now()
  const r=spawnSync(process.execPath,[bin,...argv,'--home',home],{input,encoding:'utf8',timeout:60000,maxBuffer:8000000})
  assert.equal(r.status,0,r.stderr||r.error?.message)
  return {text:r.stdout,ms:precision(performance.now()-start)}
}
try{
  mkdirSync(sources,{recursive:true})
  cpSync(a,join(sources,'one'),{recursive:true})
  cpSync(b,join(sources,'two'),{recursive:true})
  check(JSON.parse(run(root,args).text))
  for(let i=0;i<+count;i++){
    const home=join(root,String(i))
    cpSync(sources,join(home,'refs','.design','sources'),{recursive:true})
    for(const kind of i%2?['repeat','fresh']:['fresh','repeat']){
      const {text,ms}=run(kind==='fresh'?home:root,args)
      check(JSON.parse(text))
      samples[kind].push(ms)
    }
  }
  const rows=run(root,['batch'],(JSON.stringify(args)+'\n').repeat(+count+1)).text.trim().split('\n')
  assert.equal(rows.length,+count+1)
  for(const [i,line] of rows.entries()){
    const {ok,data,ms}=JSON.parse(line)
    assert.ok(ok)
    check(data)
    if(i)samples.batch.push(ms)
  }
  console.log(JSON.stringify({node:process.version,platform:process.platform,
    mediansMs:Object.fromEntries(Object.entries(samples).map(([k,v])=>[k,median(v)])),samplesMs:samples,digest:expected},null,2))
}finally{rmSync(root,{recursive:true,force:true})}
