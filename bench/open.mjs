import {execFile} from 'node:child_process'
import {readFile,mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
const run=promisify(execFile)
const [path,site,n=4]=process.argv.slice(2)
const cli=resolve(path,'bin/magpie.js')
const root=await mkdtemp(join(tmpdir(),'mp-perf-'))
const page=await readFile(site)
const server=createServer((req,res)=>{
  if(req.url!=='/')return res.writeHead(404).end()
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}).end(page)
}).listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
const call=(...args)=>run(process.execPath,[cli,...args],{env:{...process.env,MAGPIE_HOME:root,MAGPIE_TIME:1},timeout:60000})
try{
  for(let i=0;i<Number(n);i++){
    const t=performance.now()
    const {stderr}=await call('open',url,'--as','sample')
    const ms=Math.round(performance.now()-t)
    const session=JSON.parse(await readFile(join(root,'sessions/sample/session.json')))
    const image=await readFile(session.overview.file)
    console.log(JSON.stringify({ms,sections:session.sections.map(s=>[s.handle,s.y,s.height]),image:createHash('sha256').update(image).digest('hex'),log:stderr.trim().split('\n').filter(l=>l.match(/^\d/))}))
  }
}finally{server.close();await call('close')}
