import sharp from 'sharp'

// Counterfactual paint is only as reliable as its replay. Keep full pixel
// coordinates and never reinterpret a noisy screenshot as an empty effect.
function dimensions(png) {
  if (!Buffer.isBuffer(png) || png.length < 33 || png.length > 64*1024*1024 ||
      png.toString('hex',0,8) !== '89504e470d0a1a0a' || png.toString('latin1',12,16) !== 'IHDR')
    throw Error('Expected lossless PNG screenshots.')
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
  if (!width || !height || width > 16384 || height > 16384 || width*height > 16_000_000)
    throw Error('Unsupported paint capture size.')
  for (let i = 8; i+12 <= png.length; i += png.readUInt32BE(i)+12) {
    if (png.toString('latin1',i+4,i+8) === 'acTL') throw Error('Expected static PNG screenshots.')
  }
  return [width,height]
}

function sameSize(images) {
  const sizes=images.map(dimensions), [w,h]=sizes[0]
  if(sizes.some(([x,y])=>x!==w||y!==h))throw Error('Paint frames must have the same dimensions.')
  return [w,h]
}

// These are static compositor PNGs. Keep the comparison at full resolution
// and reuse the baseline on exact replays, with the same paper as saved studies.
async function read(image) {
  const pixels=await sharp(image,{limitInputPixels:16000000}).flatten({background:'#fff'})
    .toColourspace('srgb').ensureAlpha().raw().toBuffer()
  return new Uint8ClampedArray(pixels.buffer,pixels.byteOffset,pixels.length)
}

const diff = (a,i,c,j) => Math.max(Math.abs(a[i]-c[j]),Math.abs(a[i+1]-c[j+1]),Math.abs(a[i+2]-c[j+2]))

export async function drift(a,b) {
  if(a.equals(b))return {pixels:0,max:0}
  sameSize([a,b])
  const [x,y]=await Promise.all([read(a),read(b)])
  let pixels=0,max=0
  for(let i=0;i<x.length;i+=4) {
    const d=diff(x,i,y,i)
    if(d)pixels++
    if(d>max)max=d
  }
  return {pixels,max}
}

async function compareFrames({width,height,rect,frames,mask}) {
  const first=read(frames[0])
  const [before,without,replay]=await Promise.all([first,
    frames[0].equals(frames[1])?first:read(frames[1]),
    frames[0].equals(frames[2])?first.then(data=>data.slice()):read(frames[2])])
  const [l,t,r,b] = rect, area = (r-l)*(b-t), n = width*height
  const margin = Math.max(16, Math.min(80,Math.min(r-l,b-t)/3))
  let changed = 0, unstable = 0, unstableInside = 0, unstableNear = 0, noise = 0, faint = 0, inside = 0, far = 0
  let x0 = width, y0 = height, x1 = 0, y1 = 0
  const delta = new Uint8Array(n)
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++,p++) {
      const i = p*4
      const local = x>=l && x<r && y>=t && y<b
      const near = x>=l-margin && x<r+margin && y>=t-margin && y<b+margin
      const movement = diff(before,i,replay,i)
      // Rounded corners can replay a level or two off. Count that noise
      // separately and require the reveal to differ from both endpoints.
      if (movement && movement<=2) noise++
      const d = Math.min(diff(before,i,without,i), diff(replay,i,without,i))
      if (movement>2) {
        unstable++
        if (local) unstableInside++
        if (near) unstableNear++
        replay[i] = 64; replay[i+1] = 217; replay[i+2] = 253
      } else if (d >= 3) {
        delta[p] = d
        changed++
        if (local) inside++
        if (!near) far++
        x0 = Math.min(x0,x); y0 = Math.min(y0,y)
        x1 = Math.max(x1,x+1); y1 = Math.max(y1,y+1)
        replay[i] = 184+71*Math.sqrt(d/255); replay[i+1] = 82+141*Math.sqrt(d/255); replay[i+2] = 53
      } else {
        if (d) faint++
        const value = (.21*before[i]+.72*before[i+1]+.07*before[i+2])*.31
        replay[i] = value+14; replay[i+1] = value+19; replay[i+2] = value+31
      }
    }
  }
  const limits = []
  if (unstableNear || unstable > Math.max(16,n*.001))
    limits.push('Replay changed near the target or across the frame. The effect cannot be isolated.')
  if (far > 16 || changed && !inside)
    limits.push('Changes extend away from the target. Check for unrelated motion or displaced descendants.')
  const state = limits.length ? 'unresolved' : changed ? 'observed' : 'no-visible-effect'
  const report = {state,changed,unstable,unstableInside,inside,outside:changed-inside,noise,faint,
    bounds:changed ? [x0,y0,x1-x0,y1-y0] : null, coverage:Math.round(1e6*inside/area)/1e6,
    colors:[],contrast:null,limits}
  if (state === 'observed') {
    // Prefer locally supported stroke/fill samples to antialiased fringes.
    // Test foreground agreement, allowing the uncovered photo to vary.
    const core = new Uint8Array(n)
    let count = 0
    for (let y=t; y<b; y++) {
      for (let x=l,p=y*width+l; x<r; x++,p++) {
        if (!delta[p]) continue
        let matches = 0, peak = delta[p]
        for (const q of [x>l?p-1:-1,x+1<r?p+1:-1,y>t?p-width:-1,y+1<b?p+width:-1]) {
          if (q<0 || !delta[q]) continue
          if (diff(before,4*p,before,4*q)<=20) matches++
          peak = Math.max(peak,delta[q])
        }
        if (matches>=2 && delta[p]>=.7*peak) { core[p] = 1; count++ }
      }
    }
    const useCore = count>=Math.max(8,.05*inside)
    const samples = useCore ? count : inside
    const linear = Float64Array.from({length:256},(_,i) => {
      const s = i/255
      return s<=.04045 ? s/12.92 : ((s+.055)/1.055)**2.4
    })
    const light = (a,i) => .05+.2126*linear[a[i]]+.7152*linear[a[i+1]]+.0722*linear[a[i+2]]
    const histogram = new Uint32Array(2101)
    // Equal pixel counts can describe a subtle blend or a disappearing
    // subject. Keep the distribution of distances in rendered sRGB → OKLab.
    const distance=new Uint32Array(1501)
    let distinct=0, mass=0, mx=0, my=0, lighter=0
    const binsOfChange=new Float64Array(12)
    const lab=(rgb,i)=>{
      const r=linear[rgb[i]],g=linear[rgb[i+1]],b=linear[rgb[i+2]]
      const l=Math.cbrt(.41222147*r+.53633254*g+.05144599*b)
      const m=Math.cbrt(.21190350*r+.68069955*g+.10739696*b)
      const s=Math.cbrt(.08830246*r+.28171884*g+.62997870*b)
      return [.21045426*l+.79361779*m-.00407205*s,1.9779985*l-2.4285922*m+.4505937*s,.02590404*l+.78277177*m-.80867577*s]
    }
    for(let p=0;p<delta.length;p++) if(delta[p]){
      const labA=lab(before,p*4),labB=lab(without,p*4)
      const d=Math.hypot(labA[0]-labB[0],labA[1]-labB[1],labA[2]-labB[2])
      distance[Math.min(1500,Math.round(d*1000))]++
      if(d>=.02)distinct++
      const x=p%width,y=Math.floor(p/width)
      if(x>=l&&x<r&&y>=t&&y<b){
        const u=(x+.5-l)/(r-l),v=(y+.5-t)/(b-t)
        mass+=d
        mx+=d*u
        my+=d*v
        if(light(before,p*4)>light(without,p*4))lighter+=d
        binsOfChange[Math.floor(v*3)*4+Math.floor(u*4)]+=d
      }
    }
    const percentile=q=>{
      let target=Math.ceil(q*changed)
      for(let i=0;i<distance.length;i++)if((target-=distance[i])<=0)return i/1000
    }
    report.deltaOK={median:percentile(.5),p90:percentile(.9),atLeast002:distinct}
    if(mass){
      const round=x=>Math.round(x*10000)/10000
      report.footprint={strength:Math.round(mass/area*1e6)/1e6,center:[round(mx/mass),round(my/mass)],
        lighter:round(lighter/mass),grid:Array.from(binsOfChange,x=>round(x/mass))}
    }
    // Paired 3-bit-per-channel bins preserve a variety of revealed colours
    // behind the same ink. Keep sums of the original 8-bit observations.
    const bins = new Map()
    const key = (a,i) => (a[i]>>5)*64 + (a[i+1]>>5)*8 + (a[i+2]>>5)
    for (let y=t; y<b; y++) {
      for (let p=y*width+l; p<y*width+r; p++) {
        if (useCore ? !core[p] : !delta[p]) continue
        const i = 4*p, ratio = light(before,i)/light(without,i)
        histogram[Math.round(100*Math.max(ratio,1/ratio))]++
        const k = key(before,i)*512+key(without,i)
        let bin = bins.get(k)
        if (!bin) bins.set(k,bin = [0,0,0,0,0,0,0])
        bin[0]++
        for (let j=0;j<3;j++) { bin[1+j] += before[i+j]; bin[4+j] += without[i+j] }
      }
    }
    const hex = (bin,k) => '#'+bin.slice(k,k+3).map(n => Math.round(n/bin[0]).toString(16).padStart(2,'0')).join('')
    const quantile = q => {
      let target = Math.ceil(q*samples)
      for (let i=0;i<histogram.length;i++) if ((target-=histogram[i])<=0) return i/100
    }
    report.samples = samples
    report.sampling = useCore ? 'interior' : 'all-inside'
    report.colors = [...bins.values()].sort((a,b)=>b[0]-a[0]).slice(0,5).map(bin=>({
      before:hex(bin,1),without:hex(bin,4),share:Math.round(1e5*bin[0]/samples)/1e5
    }))
    report.contrast = {p10:quantile(.1),median:quantile(.5),p90:quantile(.9)}
    limits.push('Composite pixels versus the revealed layer. These ratios cannot certify text contrast.')
    if (!useCore) limits.push('Little solid interior. Edges and texture can influence the samples.')
  }
  if (faint) limits.push('Differences below 3 channel levels were excluded.')
  const map=await sharp(replay,{raw:{width,height,channels:4}}).webp({quality:94,effort:1}).toBuffer()
  return {report,map,...(mask&&state==='observed'&&{mask:Buffer.from(delta.buffer)})}
}

export async function paintDelta({before,without,after,rect,mask=false}) {
  const images = [before,without,after]
  const [w,h] = sameSize(images)
  if (!Array.isArray(rect) || rect.length!==4 || !rect.every(Number.isFinite)) throw Error('Invalid paint rectangle.')
  const [x,y,width,height] = rect
  const l = Math.max(0,Math.floor(x)), t = Math.max(0,Math.floor(y))
  const r = Math.min(w,Math.ceil(x+width)), b = Math.min(h,Math.ceil(y+height))
  if (width<=0 || height<=0 || l>=r || t>=b) throw Error('Choose a visible paint rectangle.')
  return compareFrames({width:w,height:h,rect:[l,t,r,b],mask,frames:images})
}
