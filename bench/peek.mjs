import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync,mkdtempSync,statSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
const root=mkdtempSync('/tmp/peek-bench-')
const doc=readFileSync('bench/fixture.html','utf8')+`<script>document.querySelector('h1').textContent='New field notes'; document.currentScript.remove()</script>`
let visits=0
const server=createServer((req,res)=> {if(req.url!=='/') return res.writeHead(404).end(); visits++
  res.writeHead(200, {'content-type':'text/html; charset=utf-8', 'cache-control':'no-store'}).end(doc)
}).listen(0,'127.0.0.1')
await once(server,'listening')
const url=process.argv[2]||'http://127.0.0.1:'+server.address().port
const cli=spawn(process.execPath,['bin/magpie.js','batch','--home',root],{stdio:['pipe','pipe','inherit']})
const exit=once(cli,'close')
const replies=createInterface({input:cli.stdout})[Symbol.asyncIterator]()
const call=async args=>{
  const t0=performance.now()
  cli.stdin.write(JSON.stringify(args)+'\n')
  const r=JSON.parse((await replies.next()).value)
  if(!r.ok)throw Error(r.error)
  const d=r.data
  console.log(JSON.stringify({cmd:args[0]+(args[1]?.startsWith('--')?'':args[1]?' url':''),shot:!args.includes('--no-shot'),ms:r.ms,wall:Math.round(performance.now()-t0),status:d.status,fonts:d.fonts,bytes:d.file&&statSync(d.file).size}))
}
try {
  await call(['peek',url])
  if(process.argv[2]){
    await call(['peek',url,'--at','675,350','--at','750,385'])
    await call(['peek',url,'--wait','600'])
  }else {
    const points=['--at','125,150','--at','1230,155']
    for(let i=0;i<5;i++)await call(['peek',url])
    for(let i=0;i<5;i++)await call(['peek',url,...points,'--no-shot'])
    for(let i=0;i<3;i++)await call(['open',url,'--as','ref'])
    for(let i=0;i<5;i++)await call(['peek',...points,'--no-shot'])
    for(let i=0;i<5;i++)await call(['peek',...points])
    if(visits!==14) throw Error('Expected 14 fresh URL visits')
  }
}finally{server.close();await call(['close']);cli.stdin.end();await exit}
