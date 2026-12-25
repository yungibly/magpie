import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readFile,mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'

const [site,n=5]=process.argv.slice(2)
const root=await mkdtemp(join(tmpdir(),'mp-stream-'))
const page=await readFile(site)
let visits=0
const server=createServer((req,res)=>{
  if(req.url!=='/')return res.writeHead(404).end()
  visits++
  res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}).end(page)
}).listen(0,'127.0.0.1')
await once(server,'listening')
const url='http://127.0.0.1:'+server.address().port
let t=performance.now()
const cli=spawn(process.execPath,['bin/magpie.js','batch','--home',root],{stdio:['pipe','pipe','ignore']})
const exit=once(cli,'close')
const lines=createInterface({input:cli.stdout})[Symbol.asyncIterator]()
const call=async args=>{
  cli.stdin.write(JSON.stringify(args)+'\n')
  const res=JSON.parse((await lines.next()).value)
  if(!res.ok) throw Error(res.error)
  return res
}
try{
  for(let i=0;i<Number(n);i++){
    if(i)t=performance.now()
    const {data,ms:run}=await call({id:i,args:['open',url,'--as','sample'],select:['sections.*.handle','sections.*.y','overview.file']})
    const ms=Math.round(performance.now()-t)
    const image=await readFile(data['overview.file'])
    console.log(JSON.stringify({ms,run,handles:data['sections.*.handle'],positions:data['sections.*.y'],image:createHash('sha256').update(image).digest('hex')}))
  }
  if(visits!==Number(n))throw Error('Expected a fresh load per command')
}finally{server.close();await call(['close']);cli.stdin.end();await exit}
