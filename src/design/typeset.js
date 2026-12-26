import {readFile,stat,lstat} from 'node:fs/promises'
import {basename,extname,join} from 'node:path'
import {newRun,save} from './frames.js'
import {fit} from './typeset-fit.js'
import {sheet} from './typeset-sheet.js'

function settings({args,flags:f}) {
  function numbers(flag,initial,min,max,count=1) {
    const values=String(f[flag]??initial).split(',')
    if(values.length>count||values.some(v=>!(/^-?(?:\d+|\d*\.\d+)$/.test(v)&&
      +v>=min&&+v<=max&&(flag==='tracks'||Number.isInteger(+v)))))
      throw Error('Use --'+flag+' with '+(count===1?'one value':'up to '+count+' values')+' from '+min+' to '+max+'.')
    return values.map(Number)
  }
  const widths=numbers('widths','960,342',96,2560,3)
  if((!f.fromSource||f.clamp)&&new Set(widths).size!==widths.length||f.clamp&&widths.length!==2)
    throw Error('Use distinct text box widths. --clamp needs two.')
  function perWidth(flag,initial,min,max) {
    const values=numbers(flag,initial,min,max,widths.length)
    if(values.length===1)return widths.map(()=>values[0])
    if(values.length!==widths.length)throw Error('Use one --'+flag+' value or one per width.')
    return values
  }
  const limits=perWidth('lines',2,1,4)
  const heights=f.heights===undefined?[]:perWidth('heights',null,20,1600)
  const boxes=widths.map((width,i)=>({width,height:heights[i],limit:limits[i]}))
  const copy=args.map(s=>s.replace(/\\n|\r\n?/g,'\n').split('\n').map(t=>t.trim().replace(/[ \t]+/g,' ')).join('\n'))
  if(!copy.length||copy.length>3||copy.some(s=>s.length>160||s.split(/[ \n]/).length>24||s.split('\n').some(t=>!t)))
    throw Error('Use 1–3 quoted phrases of up to 24 words and 160 characters, without empty lines.')
  if(copy.some(s=>s.split('\n').length>Math.min(...limits)))throw Error('Raise --lines to allow the requested breaks.')
  const fonts=f.font||[],weights=numbers('weights',400,1,1000,6),tracks=numbers('tracks',0,-.12,.25,6)
  if(!fonts.length||fonts.length>6)throw Error('Use --font with 1–6 local WOFF2, TTF or OTF files.')
  if(new Set(weights).size!==weights.length||new Set(tracks).size!==tracks.length)
    throw Error('Use distinct weights and tracking values.')
  if(fonts.length*weights.length*tracks.length*copy.length>16)throw Error('Choose at most 16 combinations of face, weight, tracking and phrase.')
  if(!['light','dark'].includes(f.theme??'light'))throw Error('Use --theme light or dark.')
  return {copy,boxes,fonts,weights,tracks,max:numbers('max',240,8,360)[0],clamp:!!f.clamp,dark:f.theme==='dark'}
}

export async function readFaces(fonts) {
  const names=new Set(),faces=[]
  let total=0
  for(const spec of fonts) {
    const split=spec.indexOf('='),path=spec.slice(split+1)
    const name=split>=0?spec.slice(0,split):basename(path,extname(path))
      .replace(/[^\p{L}\p{N}.()]+/gu,' ').trim().replace(/\b[a-z]/g,c=>c.toUpperCase())
    if(!/^[\p{L}\p{N} ._()-]{1,60}$/u.test(name)||!name.trim()||names.has(name.toLowerCase()))
      throw Error('Give each font a distinct short name, e.g. --font Display=face.woff2.')
    names.add(name.toLowerCase())
    if(!/\.(woff2|ttf|otf)$/i.test(path)||/^(?:[a-z]+:)?[\\/]{2}|^file:/i.test(path))
      throw Error('Use a trusted local .woff2, .ttf or .otf font file.')
    const file=await stat(path).catch(()=>null)
    if(!file?.isFile()||!file.size||(total+=file.size)>12000000||file.size>4000000)
      throw Error('Expected a local font up to 4 MB, 12 MB total. Check '+name+'.')
    const bytes=await readFile(path)
    if(!['wOF2','OTTO','true','\0\x01\0\0'].includes(bytes.toString('latin1',0,4)))
      throw Error('Invalid font file for '+name+'.')
    faces.push({name,family:'Specimen'+faces.length,data:bytes.toString('base64')})
  }
  return faces
}

// CDP reports the actual variable range and any platform fallback. A resolved
// FontFace alone says nothing about coverage of the particular headline.
export async function loadFaces(page,faces,{copy,weights},warnings) {
  const cdp=await page.context().newCDPSession(page)
  const meta=new Map()
  cdp.on('CSS.fontsUpdated',({font})=>{if(font)meta.set(font.fontFamily,font)})
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const failed=await page.evaluate(async ({faces,copy})=>{
    for(const {name,family,data} of faces){
      try{
        const font=new FontFace(family,Uint8Array.from(atob(data),s=>s.charCodeAt(0)),{weight:'1 1000'})
        document.fonts.add(await font.load())
      }catch{return name}
      for(const text of copy){
        const el=document.createElement('div')
        el.style.font='32px '+family
        el.textContent=text
        document.body.append(el)
      }
    }
    await document.fonts.ready
  },{faces,copy})
  if(failed)throw Error('Chromium could not load '+failed+'. Check the font file.')
  const {root}=await cdp.send('DOM.getDocument')
  const {nodeIds}=await cdp.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'body > div'})
  const fallback=await Promise.all(nodeIds.map(async nodeId=>{
    const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId})
    return fonts.filter(f=>!f.isCustomFont).map(f=>f.familyName)
  }))
  await cdp.detach()
  return faces.map(({family,name},i)=>{
    const info=meta.get(family),axis=info?.fontVariationAxes?.find(a=>a.tag==='wght')
    const missing=fallback.slice(i*copy.length,(i+1)*copy.length)
    missing.forEach((fonts,j)=>{
      if(fonts.length)warnings.push(name+' · phrase '+(j+1)+' also uses '+fonts.join(', ')+'. Check glyph coverage.')
    })
    const range=axis?[Math.max(1,axis.minValue),Math.min(1000,axis.maxValue)]:undefined
    const actual=range?[...new Set(weights.map(n=>Math.min(range[1],Math.max(n,range[0]))))]:info?[400]:weights
    if(!info)warnings.push(name+' · weight range unavailable. Check the requested weights.')
    else if(String(actual)!==String(weights))warnings.push(name+' · '+(range?'weight range '+range.join('–')+'. Showing '+actual.join(', ')+'.':'fixed cut. Showing once with synthesis disabled.'))
    const axes=(info?.fontVariationAxes||[]).filter(a=>['wght','wdth','opsz'].includes(a.tag))
    return {name,family,weights:actual,range:range??(info?[400]:undefined),missing,axes}
  })
}

function describe({board,specimens,warnings,source}) {
  const rows=specimens.map(s=>{
    const lines=s.views.map(v=>v.lines?.join(' / '))
    const shared=new Set(lines).size===1&&lines[0]
    const values=s.views.map((v,i)=>v.width+' → '+(v.size?v.size+'/'+v.leading+' px'+(shared?'':'  '+lines[i]):'no fit'))
    return [s.id+'  '+s.font+'  '+(s.fixed?'fixed':s.weight)+'  '+s.track+'em',...values,shared,s.fluid?.size].filter(Boolean).join('   ·   ')
  })
  const blocks=(source||[]).map(s=>s.viewport+'px · estimated display ink ['+s.rect+'] · '+s.lines.length+' lines · '+s.image)
  return [board,...blocks,...rows,...warnings,'Size/leading in px. Use --json for the exact CSS, insets and breaks.'].join('\n')
}

export async function typeset(lib,ctx,connect) {
  const input=ctx.study?await (await import('./type-source.js')).fromStudy(lib,ctx.study,ctx.flags):ctx
  const {source}=input
  const opts=settings({args:ctx.args,flags:input.flags})
  const [path]=opts.fonts
  if(opts.fonts.length===1&&!/^(?:[a-z]+:)?[\\/]{2}|^file:|=/i.test(path)&&
    (await lstat(path).catch(()=>null))?.isDirectory()){
    const {display}=await import('./display.js')
    return display(lib,ctx,opts,path,connect)
  }
  const files=await readFaces(opts.fonts)
  const warnings=source?.flatMap(s=>s.warnings.map(w=>s.viewport+'px · '+w))||[]
  if(source)opts.boxes.forEach((b,i)=>b.stencil=source[i].lines)
  const {browser}=await connect()
  const page=await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
  try{
    const faces=await loadFaces(page,files,opts,warnings)
    const result=await page.evaluateHandle(fit,{...opts,fonts:faces})
    const {specimens,image}=await result.evaluate(sheet)
    for(const s of specimens){
      if(s.views.some(v=>!v.size))warnings.push(s.id+' · no fit verified (minimum 8 px). Check glyphs, space and line limits.')
      else if(opts.clamp&&!s.fluid)warnings.push(s.id+' · could not validate fluid type. Use the separate fits.')
    }
    const bytes=Buffer.from(image,'base64')
    if(!bytes.length)throw Error('Could not render the specimen sheet.')
    const {dir}=await newRun(lib,'type')
    const board=join(dir,'specimen.png')
    await save(board,bytes)
    const fonts=faces.map(({name,range})=>({name,weight:range?.join(' ')}))
    const data={board,source,boxes:opts.boxes.map(({stencil,...box})=>box),fonts,specimens,warnings,
      use:'Register each file under its name and weight with @font-face. Join lines with newlines in a block. '+
        (opts.clamp?'Use container-type: inline-size on its parent. ':'')+
        'Ink is x, y, width, height in CSS px. Recheck these Chromium samples in your layout.'}
    return {...data,summary:describe(data)}
  }finally{await page.close().catch(()=>{})}
}
