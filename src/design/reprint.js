import {join,dirname,basename} from 'node:path'
import {readFile,lstat,rename} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import sharp from 'sharp'
import {folder,newRun,persist,readRecord,save} from './frames.js'
import {printArt,input} from './print.js'

const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const paths=r=>[r.board,...r.items.flatMap(i=>Object.values(i.outputs))]

// Index only the first, unedited art in a private run. Sketches, type and
// browser output never come from the index. Copy verified bytes into each
// new draft so hand edits in either folder cannot reach the other.
async function restore(lib,path,files){
  const {id,hashes}=await readRecord(path,8192)
  if(typeof id!=='string'||!/^a-[a-zA-Z0-9]{6}$/.test(id))return
  const dir=join(await folder(lib.root,'reviews'),id)
  if(!(await lstat(dir)).isDirectory())return
  let next=0
  async function verified(file,limit){
    const stat=await lstat(file)
    if(!stat.isFile()||stat.size>limit)throw Error('Missing plate.')
    const bytes=await readFile(file)
    if(digest(bytes)!==hashes[next++])throw Error('Changed plate.')
    return bytes
  }
  const report=JSON.parse(await verified(join(dir,'art.json'),65536))
  if(report.items.length!==files.length)return
  const images=[]
  let space=48*1024**2
  for(const path of paths(report)){
    if(dirname(path)!==dir||!/(^|[\\/])(proof|[1-6]-[\w-]{1,38}-(cut|photo|ink|screen))\.webp$/.test(path))return
    const bytes=await verified(path,space)
    images.push(bytes)
    space-=bytes.length
  }
  return {report,images}
}

export async function composeArt(lib,files,{ink,ground='auto'}){
  const options={ink,ground,compose:true}
  // Bound retained compressed inputs. Larger jobs still stream one at a time.
  const buffers=[]
  let space=24*1024**2
  for(const file of files){
    const stat=await lstat(file).catch(()=>null)
    if(!stat||stat.size>space)return (await printArt(lib,files,options)).report
    const bytes=await input(file)
    space-=bytes.length
    buffers.push(bytes)
  }
  const key=digest(JSON.stringify(['compose-v1',sharp.versions,ink,ground,files,buffers.map(digest)]))
  const index=join(await folder(lib.root,'analysis'),key+'.json')
  const cached=await restore(lib,index,files).catch(()=>null)
  if(cached){
    const {report,images}=cached
    const {dir,id}=await newRun(lib,'a')
    const move=path=>join(dir,basename(path))
    report.id=id
    report.board=move(report.board)
    report.path=join(dir,'art.json')
    for(const {outputs} of report.items)for(const k of Object.keys(outputs))outputs[k]=move(outputs[k])
    for(const [i,path] of paths(report).entries())await save(path,images[i])
    await persist(report.path,report)
    return report
  }
  const {report}=await printArt(lib,files,{...options,buffers})
  const tmp=index+'.'+randomUUID()
  const hashes=[]
  for(const file of [report.path,...paths(report)])hashes.push(digest(await readFile(file)))
  await persist(tmp,{id:report.id,hashes})
  await rename(tmp,index)
  return report
}
