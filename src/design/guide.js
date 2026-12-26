import {join} from 'node:path'
import {readFile,lstat} from 'node:fs/promises'
import {studyNames,workspace} from './library.js'

// Discover names without opening a project or reading third-party text into
// the instructions. Full images are only accessed on an explicit request.
async function available(home){
  let path=home
  for(const folder of ['refs','.design','sources']){
    path=join(path,folder)
    if(!await lstat(path).then(s=>s.isDirectory(),()=>false))return []
  }
  return studyNames(path)
}

export async function guide(store,names,{board}){
  const doc=await readFile(new URL('../../skill/design.md',import.meta.url),'utf8')
  const local=await available(store.home)
  if(names.length>4||new Set(names).size!==names.length||names.some(s=>!local.includes(s)))
    throw Error('Choose up to four distinct local names from magpie reference.')
  const studies=names.length?names:local.slice(0,4)
  if(!studies.length){
    if(board)throw Error('No saved studies here. See magpie help reference.')
    return {guide:doc,studies}
  }
  const lines=[],boards=[]
  if(!names.length&&local.length>studies.length){
    if(board)throw Error('Choose up to four studies. Use magpie reference to list them.')
    lines.push('Showing four of '+local.length+'. Use magpie reference to list them all.')
  }
  if(board){
    const lib=await workspace(store)
    const {reference}=await import('./direction.js')
    for(const name of studies){
      const result=await reference(lib,{args:[name],flags:{board:true,fields:'board'}})
      boards.push(result.board)
      lines.push(name+'   '+result.board)
    }
  }else{
    for(const name of studies)lines.push('    magpie reference '+name+' --board --fields board')
  }
  const intro='Open the local studies below. Each sheet includes the saved widths and scroll stops. Work from these images offline.'
  const refs=studies.slice(0,2).map(name=>' --ref '+name).join('')
  const guide=doc.replace(/^Start with the studies saved .*$/m,()=>intro+'\n\n'+lines.join('\n'))
    .replace('--states choice=a,b --mobile',s=>s+refs)
  return {guide,studies,...(board&&{boards})}
}
