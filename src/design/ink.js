import {join} from 'node:path'
import {readFile,mkdir} from 'node:fs/promises'
import {newRun,save,persist} from './frames.js'
import {stroke,hatch,follow} from './model/ink.js'

function samples(){
  const swash=[[25,208,0],[122,65,.6],[318,159,1],[435,216,.45],[562,52,0]]
  const turn=t=>[40+520*t,178+56*Math.cos(6*t),1]
  const field=(u,v)=>[28+532*u,133+(v-.5)*(90+72*Math.sin(u*2*Math.PI)**2)+
    38*Math.sin(7*u+v*1.4),Math.sin(u*Math.PI)**.5]
  const marks=follow(turn,23).map(({x,y,angle,t})=>{
    const size=31+60*Math.sin(t*Math.PI)
    return stroke(u=>[x+size*u*Math.sin(angle+.5),y-size*u*Math.cos(angle+.5),Math.sin(Math.PI*u)],
      {width:7+11*t,rough:.8,steps:24})
  }).join('')
  return [
    ['stroke · width 82',stroke(swash,{width:82})],
    ['stroke · rough 1.5 · dry .8',stroke(swash,{width:82,rough:1.5,dry:.8,steps:160})],
    ['hatch · 24 lines',hatch(field,{lines:24,width:3.4,steps:68})],
    ['follow · 23 marks',marks]
  ]
}

async function examples(board){
  const {default:sharp}=await import('sharp')
  const {sheet}=await import('../core/image.js')
  const tiles=await Promise.all(samples().map(async ([label,d],i)=>{
    const colour=['#223337','#db492b','#293493','#157664'][i]
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="600" height="280"><path fill="'+colour+'" d="'+d+'"/></svg>'
    return {label,buf:await sharp(Buffer.from(svg)).png().toBuffer()}
  }))
  await save(board,await sheet(tiles,{cols:2,width:1280,bg:'#f9f4e7',webp:{quality:94,effort:1}}))
}

export async function ink(lib,{out,fields}){
  const {dir,id}=await newRun(lib,'a')
  const quick=fields&&fields.split(',').every(k=>k==='module'||k==='surface')
  const board=quick?null:join(dir,'ink.webp'),path=join(dir,'ink.json')
  const dest=out??dir
  if(out!==undefined)await mkdir(out,{mode:0o700}).catch(()=>{throw Error('Use a new directory under an existing parent for --out.')})
  if(board)await examples(board)
  async function emit(name){
    const file=join(dest,name)
    await save(file,await readFile(new URL('./model/'+name,import.meta.url)))
    return file
  }
  const module=fields==='surface'?null:await emit('ink.js')
  const surface=fields==='module'?null:await emit('surface.js')
  const result={format:'magpie/ink@1',id,board,path,module,surface}
  await persist(path,result)
  const summary=[module,board,
    'Import {stroke,hatch,follow} from ink.js. Stroke and hatch return filled SVG path data.',
    'stroke([[10,50,0],[60,20,1],[130,55,0]],{width:25,rough:.5,dry:.3})',
    'hatch((u,v)=>[200*u,100*v+20*Math.sin(5*u)],{lines:20,width:2})',
    'follow(points,7) returns seven positions with tangent angles in radians.',
    surface,'Map your own drawing onto a lit mesh. Import {surface} from surface.js.',
    'const view=surface(canvas,image)  // view.draw((u,v)=>[x,y,z]) in canvas pixels'].join('\n')
  return {...result,summary}
}
