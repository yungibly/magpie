const {min, max, abs, floor, ceil, round} = Math
const distance = (data, i, ink) =>
  max(abs(data[i]-ink[0]), abs(data[i+1]-ink[1]), abs(data[i+2]-ink[2]))

export function bounds({width, height, boxes, view}, {width:W, height:H}) {
  // Keep DOM counts but omit overlays when Chromium scales the phone layout.
  if(view?.visibleWidth && view.visibleWidth!==width)return []
  return boxes.map(({x,y,w,h,role,style})=>({
    l:max(0,round(x*W/width)), r:min(W,round((x+w)*W/width)),
    t:max(0,round(y*H/height)), b:min(H,round((y+h)*H/height)),
    role, style, em:style?.size*H/height
  })).filter(p=>p.l<p.r && p.t<p.b)
}

// A line can be much narrower than its CSS box. Look for the actual ink,
// first projecting onto rows, then measuring the span of each painted line.
function project({data,width,height}, {l,t,r,b,em,style}, pieces) {
  const ink = [1,3,5].map(i=>parseInt(style.ink.slice(i,i+2),16))
  const rows = new Uint16Array(b-t), hits = new Uint8Array((r-l)*(b-t))
  // Allow for antialiasing in smaller type and chroma loss in JPEG / WebP.
  const tolerance = em<14 ? 96 : em<50 ? 53 : 30
  const margin = ceil(em*.28)
  let peak=0, inside=0, outside=0, samples=0
  for (let y=max(0,t-margin); y<min(height,b+margin); y++) {
    let count=0
    for (let x=l,p=4*(y*width+l); x<r; x++,p+=4) {
      if (distance(data,p,ink)>=tolerance) continue
      count++
      if (y>=t && y<b) hits[(y-t)*(r-l)+x-l]=1
    }
    if (y<t || y>=b) { outside+=count; samples+=r-l }
    else { rows[y-t]=count; inside+=count; peak=max(peak,count) }
  }
  // An opaque layer can hide a label, yet contain plenty of its ink colour.
  const surround=outside/(samples||1)
  if (!peak || surround>.1 && surround>=inside/hits.length) return

  const pitch=em*(style.leading||1.2), n=round((b-t)/pitch)
  const tight=pitch>=.65*em && pitch<1.4*em && n>=2 && abs(b-t-n*pitch)<.25*em
  for (let i=0; i<rows.length; i++) {
    if (rows[i]<peak*.10) continue
    let end=i
    for (let j=i+1; j<rows.length && j-end<=max(1,.12*em); j++) {
      if (rows[j]>=peak*.10) end=j
    }
    // Tightly set lines sometimes touch. Use pitch only to split a joined band.
    if (tight && end-i+1>em*1.1) end=min(end,max(i,round((floor((i+.5)/pitch)+1)*pitch)-1))
    const h=end-i+1
    if (h>=em*.28 && h<=em*1.1) {
      let start=-1, last=-1, count=0
      for (let x=0; x<=r-l; x++) {
        let col=0
        if (x<r-l) for (let y=i; y<=end; y++) col+=hits[y*(r-l)+x]
        if (col) {
          if (start<0) start=x
          last=x
          count+=col
        }
        if (start<0 || x<r-l && x-last<=em*.55) continue
        const density=count/((last+1-start)*h)
        if (last-start>=em*.11 && density>=.035 && density<=.76 && pieces.length<800)
          pieces.push({l:l+start, r:l+last+1, t:t+i, b:t+end+1, em,density,ink,tolerance})
        start=-1
        count=0
      }
    }
    i=end
  }
}

export function textLines(raster, boxes) {
  const pieces=[], lines=[]
  let budget=5*raster.width*raster.height
  for (const box of boxes) {
    const {l,r,t,b,style,role,em}=box
    // A heading built from animated spans may have no direct text node.
    if (!style?.chars && !['heading','paragraph'].includes(role)) continue
    if (!Number.isFinite(em) || em<3 || em>2*raster.height || !/^#[\da-f]{6}$/i.test(style.ink)) continue
    budget-=(r-l)*(b-t)
    if (budget<0 || pieces.length===800) break
    project(raster,box,pieces)
  }
  // Reassemble letter and word spans. Stacked slides can put several DOM
  // boxes over one patch of paint, so collapse coincident estimates.
  for (const p of pieces.sort((a,b)=>a.l-b.l)) {
    const q=lines.find(q=>abs(q.em-p.em)<p.em*.12 && abs(q.t+q.b-p.t-p.b)<p.em*.45 && p.l<=q.r+p.em*.55)
    if (!q) { lines.push(p); continue }
    const added=max(0,p.r-q.r)
    q.density+=(p.density-q.density)*added/(q.r-q.l+added)
    q.r=max(q.r,p.r)
    q.t=min(q.t,p.t)
    q.b=max(q.b,p.b)
  }
  const unique=[]
  for (const p of lines.sort((a,b)=>b.em-a.em)) {
    if (!unique.some(q=>min(p.r,q.r)-max(p.l,q.l)>(p.r-p.l)*.4 &&
        min(p.b,q.b)-max(p.t,q.t)>(p.b-p.t)*.4)) unique.push(p)
  }
  return unique
}

const jump = (a,i,j) => max(abs(a[i]-a[j]),abs(a[i+1]-a[j+1]),abs(a[i+2]-a[j+2]))

// Long, aligned changes include CSS rules, panel edges and photographic
// horizons. Only draw a rule if the colour returns on the other side.
export function edges({data,width,height}, lines, vertical) {
  const length=vertical?height:width, count=vertical?width:height
  const step=vertical?4:4*width, stride=vertical?4*width:4
  const score=new Float32Array(count), rules=[]
  for (let i=1; i<count; i++) {
    let start=0
    for (let j=0,p=i*step; j<=length; j++,p+=stride) {
      if (j<length && jump(data,p,p-step)>=18) continue
      const span=(j-start)/length
      if (span>=.06) score[i]+=span*.66
      if (span>=.22 && i+3<count) {
        const mid=floor((j+start)/2)*stride+i*step
        if (jump(data,mid-step,mid+3*step)<12) rules.push({i,start,end:j})
      }
      start=j+1
    }
  }
  for (const {l,r,t,b} of lines) {
    const weight=min(.29,.10+(vertical?b-t:r-l)/length)
    for (const x of vertical?[l,r]:[t,b]) if (x<count) score[x]+=weight
    // Centred stacks can share no left or right edge.
    if (vertical && r-l>width*.12) score[round((l+r)/2)]+=.17
  }
  // Cluster nearly shared edges, then thin out neighbouring marks.
  const candidates=[], ticks=[]
  for (let i=1; i<count; i++) {
    let sum=0
    for (let j=max(1,i-3); j<min(count,i+4); j++) sum+=score[j]
    if (score[i] && sum>=.32) candidates.push({i,weight:sum+score[i]})
  }
  for (const {i} of candidates.sort((a,b)=>b.weight-a.weight)) {
    if (ticks.every(k=>abs(k-i)>count*.04)) ticks.push(i)
    if (ticks.length===4) break
  }
  return {ticks:ticks.sort((a,b)=>a-b), rules}
}

// Confirm a rectangle in the pixels before drawing it as a solid shape.
// Transparent, stacked or animated artwork often has a much larger DOM box.
export function panels({width,height,data}, regions) {
  function border(p,d,s) {
    let hits=0
    const step=s===1?4*width:4
    for (let i=0; i<24; i++) {
      const k=4*(p+floor((i+.5)/24*d)*s)
      if (jump(data,k+step,k-2*step)>18 &&
          min(jump(data,k+step,k+2*step),jump(data,k-2*step,k-3*step))<9) hits++
    }
    return hits>=13
  }
  const seen=new Set()
  return regions.filter(({l,r,t,b,role,style})=>{
    const w=r-l, h=b-t, share=w*h/(width*height)
    if (min(w,h)<12 || share<.003 || share>.34 ||
        !(style?.fill || ['image','video','canvas'].includes(role))) return false
    const key=[l,r,t,b,role].join()
    if (seen.has(key)) return false
    seen.add(key)
    const vertical=l>=3 && border(t*width+l,h,width) || r<=width-3 && border(t*width+r,h,width)
    const horizontal=t>=3 && border(t*width+l,w,1) || b<=height-3 && border(b*width+l,w,1)
    if (vertical && horizontal) return true
    // Abstract high contrast marks (including SVG lettering) by their extent.
    if (role!=='image' || share>.08) return false
    let dark=0, light=0
    for (let i=0; i<16; i++) for (let j=0; j<16; j++) {
      const p=4*((t+floor((j+.5)*h/16))*width+l+floor((i+.5)*w/16))
      const luma=.21*data[p]+.72*data[p+1]+.07*data[p+2]
      if (luma<64) dark++
      if (luma>192) light++
    }
    return min(dark,light)>25 && dark+light>206
  })
}

// Alpha-weighted reduction will interpolate the backing from nearby pixels.
// Only remove the ink itself when text sits over a photograph.
export function mask({data,width}, images, lines) {
  for (const {l,t,r,b} of images)
    for (let y=t; y<b; y++) for (let k=4*(y*width+l)+3; k<4*(y*width+r); k+=4) data[k]=0
  for (const {l,t,r,b,ink,tolerance} of lines)
    for (let y=t; y<b; y++) for (let k=4*(y*width+l); k<4*(y*width+r); k+=4)
      if (distance(data,k,ink)<=tolerance+48) data[k+3]=0
}
