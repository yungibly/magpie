import {join} from 'node:path'
import {readFile, readdir, lstat, mkdtemp, mkdir, rename, writeFile, rm} from 'node:fs/promises'
export const safeId=s=>typeof s==='string'&&/^[\w][\w-]{0,63}$/.test(s)
export const studyId=s=>typeof s==='string'&&/^[\w][\w-]{0,63}(?:@(?:[1-9]\d?|100))?$/.test(s)
export async function studyNames(path) {
  return (await readdir(path,{withFileTypes:true})).filter(s=>s.isDirectory()&&safeId(s.name)).map(s=>s.name).sort()
}
export function parseWidths(value) {
  const widths = String(value ?? '1440,390').split(',').map(Number)
  if (widths.length>6 || new Set(widths).size!==widths.length || widths.some(n=>!Number.isInteger(n)||n<320||n>2560)) throw Error('Choose one to six distinct widths from 320 to 2560 px.')
  return widths
}
export function validateCases(list) {
  if(!Array.isArray(list)||list.length>8) throw Error('Use a JSON array of up to 8 stress cases.')
  const seen=new Set(['base'])
  for(const c of list) {
    const pairs=Object.entries(c?.text||{})
    if(!safeId(c?.name)||seen.has(c.name)||!pairs.length||pairs.length>20||pairs.some(([k,v])=>!k||k.length>256||typeof v!=='string'||v.length>4000))
      throw Error('Each stress case needs a unique name and a text object mapping CSS selectors to replacement strings.')
    seen.add(c.name)
  }
}

// Resolve only project-local frame names. Never follow imagePath from an imported record.
async function directory(path) {
  await mkdir(path, {recursive:true, mode:0o700})
  if (!(await lstat(path)).isDirectory()) throw Error('Expected a project directory.')
  return path
}

export async function workspace(store) {
  const root = await directory(join(store.dir('refs'), '.design'))
  const sources = await directory(join(root, 'sources'))
  async function get(name) {
    const match = /^([^:]+)(?::(\d{3,4}))?$/.exec(name)
    if (!match || !studyId(match[1])) throw Error('Use a reference name or name:width.')
    const [,id,width] = match
    const [base,stop]=id.split('@')
    const dir = join(sources,base)
    const prefix=stop?'stop-'+stop+'-':''
    if (!await lstat(dir).then(s=>s.isDirectory(),()=>false))
      throw Error('No study named '+id+'. Use magpie reference URL --as '+id+'.')
    const file = join(dir, prefix+(width ? width+'.json' : 'sample.json'))
    const info = await lstat(file).catch(()=>null)
    if (!info?.isFile() || info.size>16000000) throw Error('Missing or oversized reference frame '+name+'.')
    const sample = JSON.parse(await readFile(file,'utf8'))
    if (!Number.isInteger(sample.width) || (width && sample.width!==Number(width)) || !Array.isArray(sample.boxes))
      throw Error('Invalid frame '+name+'.')
    return { ...sample, imagePath:join(dir,prefix+sample.width+'.webp'),
      ...(sample.hasSettled&&{settledPath:join(dir,prefix+sample.width+'-settled.webp')}) }
  }
  async function put(id, frames) {
    if (!safeId(id)) throw Error('Give the study a short name.')
    const target = join(sources,id)
    const dir = await mkdtemp(join(sources,'.capture-'))
    try {
      const save = (name,data) => writeFile(join(dir,name),data,{mode:0o600,flag:'wx'})
      const stops=frames[0].sections?.map(s=>s.stop)||[]
      for(const [i,stop] of [0,...stops].entries()){
        const prefix=stop?'stop-'+stop+'-':''
        const samples=[]
        for (const frame of frames) {
          const {image,sections,settledImage,...sample}=stop?frame.sections[i-1]:frame
          if(settledImage){
            await save(prefix+sample.width+'-settled.webp',settledImage)
            sample.hasSettled=true
          }
          await save(prefix+sample.width+'.webp',image)
          await save(prefix+sample.width+'.json',JSON.stringify(sample))
          samples.push(sample)
        }
        await save(prefix+'sample.json',JSON.stringify({...samples[0],stops:stop?[]:stops,
          responsive:samples.slice(1).map(({width})=>({width}))}))
      }
      await rename(dir,target)
    } catch(e) {
      await rm(dir,{recursive:true,force:true})
      if (['EEXIST','ENOTEMPTY'].includes(e.code)) throw Error('This reference exists. Choose a new name.')
      throw e
    }
    return get(id)
  }
  return {root,sources,get,put}
}

export async function screenshot(lib,ref,measurement) {
  const {imagePath} = measurement || await lib.get(ref)
  const info = await lstat(imagePath)
  if (!info.isFile() || info.size>32000000) throw Error('Expected a saved WebP image.')
  return readFile(imagePath)
}
