import {join} from 'node:path'
import sharp from 'sharp'
import {sheet} from '../core/image.js'
import {across,save} from './frames.js'

// A brief compositor subscription around one real gesture. Do not act on
// the page or poll the DOM here. The journey owns navigation and timing.
export async function watch(page,ms){
  const cdp=await page.context().newCDPSession(page)
  const samples=[]
  let start,ready,timer,first
  const initial=new Promise(resolve=>{ready=resolve})
  const frame=({sessionId,metadata,data})=>{
    cdp.send('Page.screencastFrameAck',{sessionId}).catch(()=>{})
    if(!metadata.timestamp||data.length>600000)return
    const at=Math.round(metadata.timestamp*1000)
    if(!start){first=Buffer.from(data,'base64');ready();return}
    const time=at-start
    if(time<=0)return
    if(samples.length&&time-samples.at(-1).time<Math.max(25,ms/14))return
    // The target may become actionable well after observation starts.
    if(samples.length===14)samples.shift()
    samples.push({time,buf:Buffer.from(data,'base64')})
  }
  async function stop(){
    clearTimeout(timer)
    cdp.off('Page.screencastFrame',frame)
    await cdp.send('Page.stopScreencast').catch(()=>{})
    await cdp.detach().catch(()=>{})
    if(first&&samples.length)return {first,samples}
  }
  cdp.on('Page.screencastFrame',frame)
  try{
    await cdp.send('Page.startScreencast',{format:'jpeg',quality:85,maxWidth:512,maxHeight:580,everyNthFrame:1})
    await Promise.race([initial,new Promise(resolve=>{timer=setTimeout(resolve,180)})])
    start=Date.now()
    return stop
  }catch{
    await stop()
  }
}

// A transition need not be half done halfway through its duration.
// Keep the real sample that differs most from its nearer endpoint.
// Ignore slight JPEG noise and keep comparisons at thumbnail scale.
function distance(a,b){
  let total=0
  for(let i=0;i<a.length;i++)total+=Math.max(0,Math.abs(a[i]-b[i])-14)
  return total
}

export async function choose({first,samples},last){
  const small=buf=>sharp(buf).removeAlpha().toColourspace('srgb').resize(48,48,{fit:'fill'}).raw().toBuffer()
  const [a,b,...frames]=await across([first,last,...samples.map(s=>s.buf)],small)
  let best,score=a.length/4
  for(const [i,v] of frames.entries()){
    const d=Math.min(distance(a,v),distance(b,v))
    if(d>score){best=samples[i];score=d}
  }
  if(best)return {first,middle:best.buf,time:best.time}
}

export async function film(rows,dir){
  const items=[]
  for(const row of rows)for(const {gesture:g,view,tile} of row){
    if(!g)continue
    view.motion.sampleMs=g.time
    items.push({buf:g.first,label:tile.label+'px · before'},
      {buf:g.middle,label:'+'+g.time+' ms'},{buf:tile.image,label:'end of observation'})
  }
  if(!items.length)return
  const path=join(dir,'film.webp')
  const maxCell=Math.min(580,Math.floor(13000/(items.length/3)))
  await save(path,await sheet(items,{width:1580,cols:3,maxCell,bg:'#232324',webp:{quality:93,effort:1}}))
  return path
}
