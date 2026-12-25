import {readFile, writeFile, stat} from 'node:fs/promises'
import {resolve, basename} from 'node:path'
import {workspace} from './library.js'
import {clean} from './command.js'

async function input(path,json=false) {
  if (path==='-') throw Error('Provide a local file. Standard input is reserved for magpie batch.')
  const info=await stat(path)
  if (!info.isFile() || info.size>2000000) throw Error('Expected a file up to 2 MB.')
  const text=await readFile(path,'utf8')
  if (!json) return text
  try {return JSON.parse(text)} catch {throw Error('Invalid JSON in '+path+'.')}
}
function number(value) {
  if(value===undefined)return
  if(!/^\d+$/.test(value))throw Error('Expected a positive integer or zero.')
  return Number(value)
}
async function styles(files=[]) {
  return Promise.all(files.map(async item=>{
    const i=item.indexOf('='),path=item.slice(i+1)
    const name=i>0?item.slice(0,i):basename(path,'.css').replace(/[^\w-]/g,'_')
    return {name,css:await input(path)}
  }))
}

export async function execute(cmd,ctx) {
  const {flags:f,args:[arg,...args]}=ctx
  const print=(data,summary)=>ctx.print(clean(summary),data)
  if(cmd==='guide') {
    const guide=await readFile(new URL('../../skill/design.md',import.meta.url),'utf8')
    return print({guide},guide)
  }
  if(args.length&&cmd!=='direction'&&!(cmd==='match'&&args.length===1)) throw Error('Unexpected arguments. See magpie '+cmd+' --help.')
  const lib=await workspace(ctx.store)
  const connect=async()=>({browser:(await ctx.browser()).context.browser()})
  if(cmd==='match') {
    const {match}=await import('./match.js')
    const result=await match(lib,ctx.args,f)
    return print(result,[result.goal,...result.packets,result.next].join('\n'))
  }
  if(cmd==='decide') {
    if(!arg||!f.votes) throw Error('Use magpie decide RUN --votes FILE.')
    if(arg.startsWith('m-')){
      if(f.remember)throw Error('Use --remember with CSS comparisons.')
      const {decideMatch}=await import('./match.js')
      const d=await decideMatch(lib,arg,await input(f.votes,true))
      return print(d,[d.goal,...d.inputs.map((s,i)=>s+' · '+d.wins[i]+' wins'),
        d.ties+' ties · '+d.excluded+' excluded',d.preferred||'No majority',d.path].join('\n'))
    }
    const {decide}=await import('./compare.js')
    const {describeDecision}=await import('./model/ballot.js')
    const d=await decide(lib,arg,await input(f.votes,true),f.remember)
    return print(d,describeDecision(d))
  }
  if(cmd==='reference'||cmd==='direction'||cmd==='tour') {
    const mod=await import('./direction.js')
    const context=cmd==='tour'&&f.css!==undefined?{...ctx,flags:{...f,css:await input(f.css)}}:ctx
    const result=await mod[cmd](lib,context,connect)
    return print(result,mod.describe(result))
  }
  if(cmd==='review'&&f.ref&&f.wait!==undefined)throw Error('Use --wait while capturing a reference. A saved frame cannot change.')
  if(!arg&&!f.ref) throw Error('Choose a target. See magpie '+cmd+' --help.')
  if(cmd==='peel'||cmd==='sequence') {
    const spec={url:arg,selector:f.selector,at:f.at,near:f.near,depth:number(f.depth),width:number(f.width),
      css:f.css!==undefined?await input(f.css):undefined,against:f.against!==undefined?await input(f.against,true):undefined,
      scroll:number(f.scroll),wheel:f.wheel,waitMs:number(f.wait),theme:f.theme,effects:f.effects,steps:number(f.steps),interval:number(f.interval)}
    if(cmd==='sequence'){
      const {sequence}=await import('./sequence.js')
      const result=await sequence(lib,spec,await connect())
      return print(result,result.summary)
    }
    if(f.near!==undefined&&f.out!==undefined)throw Error('Use --out with one subject. Omit it for --near.')
    const {peel,describePeel}=await import('./peel.js')
    const result=await peel(lib,spec,await connect())
    if(f.out){
      const {effectBrief}=await import('./model/effect.js')
      await writeFile(result.out=resolve(f.out),JSON.stringify(effectBrief(result),null,2)+'\n',{mode:0o600,flag:'wx'})
    }
    const {stack,media,surroundings,tests,...short}=result
    if(stack)short.stack=stack.map(({depth,role,hit})=>({depth,role,...(hit&&{hit})}))
    short.tests=tests.map(({effect,index,neighbor,rect,sampleRect,style,state,changed,deltaOK,footprint,limits})=>({effect,index,neighbor,rect,sampleRect,style,state,changed,deltaOK,
      ...(footprint&&{center:footprint.center,strength:footprint.strength}),...(state==='unresolved'?{why:limits[0]}:{})}))
    return print(f.raw?result:short,describePeel(result))
  }
  const {targets}=await import('./frames.js')
  const files=f.css!==undefined?['trial='+f.css]:f.try
  const opts={url:arg,ref:f.ref,goal:f.goal,scope:f.scope,theme:f.theme,recall:f.recall,map:f.map,full:f.full,pairs:f.pair,waitMs:number(f.wait),
    widths:f.widths,guard:f.guard,bindings:targets(f.bind),cases:f.stress?await input(f.stress,true):[],candidates:await styles(files)}
  if(cmd==='compare'){
    const {compare,describeComparison}=await import('./compare.js')
    const result=await compare(lib,opts,await connect())
    return print(result,describeComparison(result))
  }
  const {review}=await import('./review.js')
  const {compactReview,describeReview}=await import('./model/critique.js')
  const result=await review(lib,opts,await connect())
  const report=compactReview(result)
  return print(f.raw?result:report,describeReview(report))
}
