import {sourceRect} from './crop-geometry.js'

// Geometry is available on a public visit. Only a trusted local tour can
// also request a diagram, drawn from already decoded origin-clean images.
function inspectImages(sourceRect,draw) {
  const list=[]
  for(let i=0;i<Math.min(1600,document.images.length);i++){
    const img=document.images[i]
    if(!img.complete||!img.naturalWidth||!img.naturalHeight||
      !img.checkVisibility({opacityProperty:true,visibilityProperty:true}))continue
    const b=img.getBoundingClientRect()
    const w=Math.min(b.right,innerWidth)-Math.max(b.left,0)
    const h=Math.min(b.bottom,innerHeight)-Math.max(b.top,0)
    if(w>=24&&h>=24)list.push({img,b,area:w*h})
  }
  const crops=[]
  const items=list.sort((a,b)=>b.area-a.area).slice(0,6)
  for(const {img,b} of items) {
    const {naturalWidth,naturalHeight}=img
    const style=getComputedStyle(img)
    const px=k=>parseFloat(style[k])||0
    const size=(key,a,b)=>px(key)-(style.boxSizing==='border-box'?
      px('padding'+a)+px('padding'+b)+px('border'+a+'Width')+px('border'+b+'Width'):0)
    const width=size('width','Left','Right'),height=size('height','Top','Bottom')
    const fit=style.objectFit,position=style.objectPosition
    const visible=sourceRect({width,height,naturalWidth,naturalHeight,fit,position})
    const hint=el=>{
      const cls=[...el.classList].find(c=>/^[a-z][\w-]{0,47}$/i.test(c))
      return el.localName+(cls?'.'+cls:'')
    }
    const selector=(img.parentElement?hint(img.parentElement)+' > ':'')+hint(img)
    crops.push({selector,fit,position,visible,source:[naturalWidth,naturalHeight],
      box:[width,height].map(Math.round),rect:[b.x,b.y,b.width,b.height].map(Math.round)})
  }
  if(!draw||!items.length)return {crops}
  // The geometry is useful even in browsers that cannot export a canvas.
  try {
    const diagram=preview()
    if(diagram)return {crops,diagram}
  }catch{}
  return {crops}

  function preview(){
    const sheet=document.createElement('canvas')
    sheet.width=856
    sheet.height=284*items.length
    const c=sheet.getContext('2d')
    c.fillStyle='#22252a'
    c.fillRect(0,0,sheet.width,sheet.height)
    c.font='15px monospace'
    c.imageSmoothingQuality='high'
    for(const [i,{img}] of items.entries()){
      const {selector,source:[w,h],visible}=crops[i]
      const y=i*284
      c.fillStyle='white'
      c.fillText((i+1)+'   '+selector,18,y+24,390)
      c.fillText('Visible source  '+(visible?'['+visible.join(', ')+'] %':'unresolved'),438,y+24,400)
      if(!visible||visible[2]<=0||visible[3]<=0)continue
      // A tainted canvas cannot be exported. Test each image separately so
      // an external image cannot prevent diagrams for the local ones.
      const probe=document.createElement('canvas')
      probe.width=probe.height=1
      try{
        const ctx=probe.getContext('2d')
        ctx.drawImage(img,0,0,1,1)
        ctx.getImageData(0,0,1,1)
      }catch{
        crops[i].preview=false
        c.fillText('Source preview unavailable',18,y+145)
        continue
      }
      const factor=Math.min(400/w,228/h)
      const x=218-w*factor/2,top=y+152-h*factor/2
      c.drawImage(img,x,top,w*factor,h*factor)
      const [sx,sy,sw,sh]=visible.map((n,j)=>n*(j%2?h:w)/100)
      const dest=[x+sx*factor,top+sy*factor,sw*factor,sh*factor]
      c.fillStyle='rgba(18,22,30,0.42)'
      c.beginPath()
      c.rect(x,top,w*factor,h*factor)
      c.rect(...dest)
      c.fill('evenodd')
      c.strokeStyle='#ffdc5d'
      c.lineWidth=2
      c.strokeRect(...dest)
      const zoom=Math.min(400/sw,228/sh)
      // naturalWidth is density-corrected. Source coordinates in the
      // nine-argument drawImage may instead address the original pixels.
      // Clip the destination, scaling the whole decoded image as above.
      const left=638-sw*zoom/2,t=y+152-sh*zoom/2
      c.save()
      c.beginPath()
      c.rect(left,t,sw*zoom,sh*zoom)
      c.clip()
      c.drawImage(img,left-sx*zoom,t-sy*zoom,w*zoom,h*zoom)
      c.restore()
    }
    return sheet.toDataURL('image/webp',.93).split(',')[1]
  }
}

export const cropScript=(local=false)=>`(${inspectImages})(${sourceRect},${local})`
