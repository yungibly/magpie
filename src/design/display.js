import {opendir} from 'node:fs/promises'
import {join} from 'node:path'
import {newRun,save} from './frames.js'
import {readFaces,loadFaces} from './typeset.js'

// Use only registered axes the browser reported for this face. Each line
// stays real text. Width and optical size are independent from point size.
export function cuts({name,axes,missing},file,track){
  const axis=k=>axes.find(a=>a.tag===k)
  const w=axis('wght'),width=axis('wdth'),optical=axis('opsz')
  const list=[]
  for(const cut of [0,1,2]){
    const weight=!w?400:cut===0?Math.max(w.minValue,Math.min(400,w.maxValue)):
      cut===1||width?w.maxValue:w.minValue
    const wdth=width&&(cut===2?width.minValue:cut?width.maxValue:width.defaultValue)
    const opsz=optical&&(cut?optical.maxValue:optical.defaultValue)
    const pairs=[wdth!=null&&['wdth',wdth],opsz!=null&&['opsz',opsz]].filter(Boolean)
    const settings=pairs.map(([k,v])=>'"'+k+'" '+v).join(',')
    const css='font-weight:'+weight+';font-synthesis:none;letter-spacing:'+track+'em;'+
      (settings?'font-variation-settings:'+settings+';':'')
    if(list.some(s=>s.css===css))continue
    const caption=[w?weight:'fixed',...pairs.map(p=>p.join(' '))].join(' · ')
    const font=file+'#'+(list.length+1)
    list.push({name,file,font,weight,settings,css,caption,fallback:!!missing[0].length})
  }
  return list
}

function compose({rows,text,dark,cols}){
  const doc=document.body
  doc.replaceChildren()
  doc.style.cssText='display:grid;grid-template-columns:repeat('+cols+',1fr);margin:0;background:'+
    (dark?'#151514;color:#efeee8':'#f7f6f2;color:#171817')
  const samples=[]
  for(const {id,family,source,css,caption,fallback} of rows){
    const cell=document.createElement('div'),word=document.createElement('span'),label=document.createElement('div')
    cell.style.cssText='height:150px;min-width:0;display:grid;grid-template-rows:119px auto;justify-items:center;align-items:center;border:1px solid #80808035;box-sizing:border-box'
    word.style.cssText=css+'font-family:"'+family+'";font-size:90px;white-space:pre;line-height:1'
    word.textContent=text
    label.style.cssText='font:12px monospace;align-self:start;opacity:.78;white-space:nowrap;max-width:485px;overflow:hidden'
    label.textContent=id+'   '+source.slice(-30)+'   '+caption+(fallback?'   CHECK GLYPHS':'')
    cell.append(word,label)
    doc.append(cell)
    samples.push(word)
  }
  for(let i=0;i<3;i++){
    const sizes=samples.map(el=>Math.min(90,parseFloat(getComputedStyle(el).fontSize)*426/Math.max(1,el.getBoundingClientRect().width)))
    samples.forEach((el,j)=>{el.style.fontSize=sizes[j]+'px'})
  }
}

export async function display(lib,ctx,opts,path,connect){
  const {flags:f}=ctx
  if(ctx.study||opts.copy.length!==1||opts.copy[0].includes('\n')||opts.copy[0].length>50||
    opts.tracks.length!==1||['weights','widths','heights','lines','max','clamp'].some(k=>f[k]!=null))
    throw Error('For a font folder use one short line up to 50 characters. Choose individual files for fitting or specific weights.')
  const names=[]
  for await(const entry of await opendir(path)){
    if(!entry.isFile()||!/[.](ttf|otf|woff2)$/i.test(entry.name))continue
    if(/[=\x00-\x1f]/.test(entry.name))throw Error('Use font filenames without = or control characters.')
    names.push(entry.name)
    if(names.length>16)break
  }
  if(!names.length||names.length>16)throw Error('Use a folder with 1–16 local .woff2, .ttf or .otf files.')
  const files=names.sort().map(name=>join(path,name))
  const faces=await readFaces(files)
  const {browser}=await connect()
  const page=await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
  try{
    const warnings=[]
    const fonts=await loadFaces(page,faces,opts,warnings)
    const rows=fonts.flatMap((face,i)=>cuts(face,files[i],opts.tracks[0]))
    rows.forEach((r,i)=>{r.id=String(i+1).padStart(2,'0')})
    const cols=Math.min(3,rows.length)
    await page.setViewportSize({width:500*cols,height:150*Math.ceil(rows.length/cols)})
    const samples=rows.map(({id,file,font,css,caption,fallback})=>{
      const i=files.indexOf(file)
      return {id,source:names[i]+font.slice(file.length),family:fonts[i].family,css,caption,fallback}
    })
    await page.evaluate(compose,{text:opts.copy[0],rows:samples,cols,dark:opts.dark})
    const bytes=await page.screenshot({type:'png'})
    const {dir}=await newRun(lib,'type')
    const board=join(dir,'cuts.png')
    await save(board,bytes)
    return {board,cuts:rows,warnings,summary:[board,...rows.map(r=>r.id+'   '+r.font+'   '+r.caption),...warnings,
      'Use --json for CSS. Register each face separately. For outlined lettering pass the path with # and its cut number to --font with --live or --svg.'].join('\n')}
  }finally{await page.close()}
}
