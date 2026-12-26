import {readFile, writeFile, stat} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {resolve, basename} from 'node:path'
import {workspace,parseWidths} from './library.js'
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
    const inline=i>0&&path.includes('{')&&path.trimEnd().endsWith('}')&&!existsSync(path)
    return {name,css:inline?path:await input(path)}
  }))
}

// Disjoint modes keep review unambiguous. Reject ignored switches before
// opening a tab or running any steps against the local application.
function route(cmd,{args,flags:f}) {
  const any=keys=>keys.split(' ').some(k=>f[k]!==undefined&&f[k]!==false)
  const mode=(name,keys)=>{
    const allowed=new Set(('json help session home fields widths '+keys).split(' '))
    const bad=Object.keys(f).find(k=>f[k]!==false&&!allowed.has(k))
    if(bad)throw Error('Cannot use --'+bad+' here. See magpie help '+cmd+'.')
    return name
  }
  if(cmd==='reference'&&any('at effects scroll')){
    if(args.length!==1||!f.at)throw Error('Choose a study or URL with --at X,Y.')
    if(/^https?:\/\//i.test(args[0])) {
      if(f.at.length!==1||!/^\s*\d+\s*,\s*\d+\s*$/.test(f.at[0])||f.widths!==undefined&&parseWidths(f.widths).length!==1)
        throw Error('Use one --at X,Y and one width for a live paint test.')
      return mode('peel','at effects scroll theme wait board')
    }
    return mode('points','at board')
  }
  if(cmd==='direction'&&f.live&&!f.type&&!f.art&&!f.shape){
    if(args.length||any('widths'))throw Error('Use --live alone for drawing tools or with --type and --font for lettering.')
    return mode('ink','live out')
  }
  if(cmd==='direction'&&f.live&&(!f.type||f.art||f.shape))throw Error('Use --live with --type and --font. Map the shape in your own code.')
  if(cmd==='direction'&&(f.svg||f.live)&&!f.art&&f.type){
    if(args.length||any('widths'))throw Error('Use lettering with a local font and without studies or --widths.')
    return mode('lettering','type font weights tracks ink svg out shape live')
  }
  if(cmd==='direction'&&f.shape)throw Error('Use --shape with --type, --font and --svg.')
  if(cmd==='direction'&&any('art ink ground out svg')){
    if(!f.art||f.widths!==undefined)throw Error('Use --art with local files and no --widths.')
    if(f.type)return mode('compose','art ink ground out type font weights')
    return mode('print','art ink ground out svg')
  }
  if(cmd==='direction'&&any('type font tracks weights lines heights max clamp theme')){
    if(args.length>1)throw Error('Use one study with --type.')
    return mode('typeset','type font tracks weights lines heights max clamp theme')
  }
  if(cmd==='review') {
    if(f.vary||f.states!==undefined){
      if(!f.vary||args.length!==1)throw Error('Use --vary with one local HTML study.')
      return mode('variations','vary states mobile wait ref edit')
    }
    const shared='theme wait ref '
    if(f.mobile&&f.bind)throw Error('Use --bind on one page without --mobile. For a running journey use --track name=selector with --mobile.')
    if(f.against!==undefined){
      if(args.length!==1)throw Error('Choose one local sketch for --against TOUR.')
      if(/^(v-[a-z0-9]{6}(:\d+)?|t-[a-z0-9]{6})$/i.test(args[0]))
        return f.panel===undefined?mode('proof','against pair'):mode('panel','against pair panel goal')
      return f.panel===undefined?mode('proof','theme wait mobile ideas against'):mode('panel','theme wait mobile ideas against panel goal')
    }
    if(f.ideas&&f.flow!==undefined&&args.length===2)
      return f.panel===undefined?mode('proof','theme wait mobile ideas flow'):mode('panel','theme wait mobile ideas flow panel goal')
    if(f.ideas||f.keep!==undefined)return f.panel===undefined?mode('proof',shared+'ideas sheet trace png mobile'+(args.length===2?' try cut edit':' keep')):
      mode('panel',shared+'ideas panel goal mobile')
    if(f.panel!==undefined)return mode('panel',shared+'panel goal route flow mobile full'+(args.length===1?' try cut':''))
    // A single running app with --mobile is still a journey. Local files,
    // competing drafts and explicit sheets can request the same emulation.
    const mobileSheet=f.mobile && args.length>0 && (args.length>1 || any('sheet png scope') ||
      /^file:/i.test(args[0]) || existsSync(args[0]))
    if (any('route track flow live crops') || (f.mobile&&!mobileSheet) ||
        (f.full && args.length===1 && any('ref trace edit cut try'))) {
      if(args.length!==1)throw Error('Use one local origin for a journey.')
      return mode('tour',shared+'route track flow live mobile crops goal css trace full cut try edit')
    }
    if (mobileSheet||f.edit||f.try||f.cut||f.sheet||f.trace||f.png||args.length>1 || (f.ref?.length||0)+args.length>1)
      return mode('proof',shared+'scope edit try cut sheet trace png mobile')
  }
  return cmd
}

export async function execute(name,ctx) {
  const cmd=route(name,ctx)
  const {flags:f,args:[arg,...args]}=ctx
  const print=(data,summary)=>ctx.print(clean(summary),data)
  if(cmd==='guide') {
    const {guide}=await import('./guide.js')
    const result=await guide(ctx.store,ctx.args,f)
    return print(result,result.guide)
  }
  if(args.length&&!['direction','print','compose','proof','typeset','match','panel'].includes(cmd)) throw Error('Unexpected arguments. See magpie '+cmd+' --help.')
  const lib=await workspace(ctx.store)
  const connect=async()=>({browser:(await ctx.browser()).context.browser()})
  if(cmd==='ink'){
    const {ink}=await import('./ink.js')
    const result=await ink(lib,f)
    return print(result,result.summary)
  }
  if(cmd==='lettering'){
    const {lettering}=await import('./lettering.js')
    const result=await lettering(lib,f,connect)
    return print(result,result.summary)
  }
  if(cmd==='compose'){
    const {compose}=await import('./compose.js')
    const result=await compose(lib,ctx.args,f,connect)
    return print(result,result.summary)
  }
  if(cmd==='print'){
    const {printArt}=await import('./print.js')
    const {report,summary}=await printArt(lib,ctx.args,f)
    return print(report,summary)
  }
  if(cmd==='points'){
    const {inspect,describePoints}=await import('./pick.js')
    const data=await inspect(lib,arg,f)
    return print(data,describePoints(data))
  }
  if(cmd==='typeset'){
    const {typeset}=await import('./typeset.js')
    const result=await typeset(lib,{...ctx,args:f.type||[],study:arg},connect)
    return print(result,result.summary)
  }
  if(cmd==='variations'){
    const {variations}=await import('./variations.js')
    const result=await variations(lib,arg,{...f,waitMs:number(f.wait)},connect)
    return print(result,result.summary)
  }
  if(cmd==='proof'){
    const {proof,describe}=await import('./proof.js')
    const result=await proof(lib,ctx.args,{...f,waitMs:number(f.wait),styles:await styles(f.try)},connect)
    return print(result,describe(result))
  }
  if(cmd==='match'||cmd==='panel') {
    const {match}=await import('./match.js')
    const result=await match(lib,ctx.args,f.try?{...f,styles:await styles(f.try)}:f,cmd==='panel'?connect:undefined)
    return print(result,[result.goal,...result.packets,...(result.warnings||[]),result.next].join('\n'))
  }
  if(cmd==='decide') {
    if(!arg||!f.votes&&!arg.startsWith('m-')) throw Error('Use magpie decide RUN --votes FILE.')
    if(arg.startsWith('m-')){
      if(f.remember)throw Error('Use --remember with CSS comparisons.')
      const {decideMatch}=await import('./match.js')
      const d=await decideMatch(lib,arg,f.votes===undefined?undefined:await input(f.votes,true))
      if(d.ratings)return print(d,(await import('./model/inspection.js')).describe(d))
      const pairs=(d.pairwise||[]).map(p=>p.inputs.map(n=>n+1).join(' v ')+'   '+
        d.axes.map(k=>k+' '+p[k].first+'–'+p[k].second+' ('+p[k].ties+' tied)').join(' · '))
      const conflicts=(d.conflicts||[]).map(c=>d.inputs[c.preferred]+' led on '+c.axis+
        ' · '+d.inputs[c.overall]+' won overall in this pair · see '+(c.reviewers.length===1?'reviewer ':'reviewers ')+c.reviewers.join(', '))
      const ideas=d.develop?[
        'Develop next · '+(d.develop.preferred||'No majority'),
        ...d.results.filter(r=>r.develop?.valid).map(({develop:v})=>
          (v.winner===null?'Tie':d.inputs[v.winner])+' · Keep '+v.keep+(v.test?' · Test '+v.test:' · Leave as drawn')),
        ...(d.develop.missing?[d.develop.missing+' missing or invalid idea votes']:[])
      ]:[]
      return print(d,[d.goal,...d.inputs.map((s,i)=>s+' · '+d.wins[i]+' wins'),
        ...pairs,d.ties+' ties · '+d.excluded+' excluded',(d.develop?'As shown · ':'')+(d.preferred||'No majority'),
        ...conflicts,...ideas,d.path].join('\n'))
    }
    const {decide}=await import('./compare.js')
    const {describeDecision}=await import('./model/ballot.js')
    const d=await decide(lib,arg,await input(f.votes,true),f.remember)
    return print(d,describeDecision(d))
  }
  if(cmd==='reference'||cmd==='direction'||cmd==='tour') {
    const mod=await import('./direction.js')
    const context=cmd==='tour'?{...ctx,flags:{...f,
      ...(f.css!==undefined&&{css:await input(f.css)}),...(f.try&&{styles:await styles(f.try)})}}:ctx
    const result=await mod[cmd](lib,context,connect)
    const extra=result.edits?'\nFinal state\n'+(await import('./proof.js')).describe(result.edits):''
    return print(result,mod.describe(result)+extra)
  }
  if(cmd==='review'&&f.ref&&f.wait!==undefined)throw Error('Use --wait while capturing a reference. A saved frame cannot change.')
  if(!arg&&!f.ref) throw Error('Choose a target. See magpie '+cmd+' --help.')
  if(cmd==='peel'||cmd==='sequence') {
    const spec={url:arg,selector:f.selector,at:name==='reference'?f.at[0]:f.at,near:f.near,depth:number(f.depth),width:number(f.width??f.widths),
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
  const opts={url:arg,ref:f.ref?.[0],goal:f.goal,scope:f.scope,theme:f.theme,recall:f.recall,map:f.map,full:f.full,pairs:f.pair,waitMs:number(f.wait),
    widths:f.widths,guard:f.guard,bindings:targets(f.bind),cases:f.stress?await input(f.stress,true):[],candidates:await styles(files)}
  if(cmd==='compare'){
    const {compare,describeComparison}=await import('./compare.js')
    const result=await compare(lib,opts,await connect())
    return print(result,describeComparison(result))
  }
  const {review}=await import('./review.js')
  const {compactReview,describeReview}=await import('./model/critique.js')
  const result=await review(lib,opts,opts.ref?{}:await connect())
  const report=compactReview(result)
  return print(f.raw?result:report,describeReview(report))
}
