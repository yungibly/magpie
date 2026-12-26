// Read two paths as data on a blank offline page. No SVG markup is loaded.
// Pair points by distance along each edge so the strip can turn or taper.
export function envelope(shapes){
  function edge(d){
    d=d.replace(/[\r\n\t]+/g,' ')
    if(!d||d.length>768||!/^[Mm][0-9EeCcSsTtVvHhLlQqAa+.,\s-]+$/.test(d)||
      !CSS.supports('d','path("'+d+'")'))throw Error('Use a single open SVG path for each edge of --shape.')
    const p=document.createElementNS('http://www.w3.org/2000/svg','path')
    p.setAttribute('d',d)
    const size=p.getTotalLength()
    if(!(size>=1&&size<=50000))throw Error('Use edges between 1 and 50000 units long.')
    return Array.from({length:257},(_,i)=>{
      const {x,y}=p.getPointAtLength(size*(i/256))
      if(!(Math.abs(x)<=50000&&Math.abs(y)<=50000))throw Error('Keep --shape coordinates within ±50000.')
      return [x,y]
    })
  }
  return shapes.map(shape=>{
    const parts=shape.split('/').map(s=>s.trim())
    if(parts.length!==2)throw Error('Separate the top and bottom paths in --shape with a slash.')
    const [a,b]=parts.map(edge)
    // A fold can turn a counter inside out. Check both ends of every
    // ruling against the tangent on each side of it.
    for(let i=1;i<a.length;i++)for(const line of [a,b]){
      const dx=line[i][0]-line[i-1][0],dy=line[i][1]-line[i-1][1]
      for(const j of [i-1,i])if(!(dx*(b[j][1]-a[j][1])>dy*(b[j][0]-a[j][0])))
        throw Error('The edges of --shape fold over. Draw both paths in reading order and ease the turns.')
    }
    return [a,b]
  })
}

// Keep the coordinates of the drawing, even when the lettering is exported
// alone. Preserve identical path commands across states of the same word.
export function between([a,b],loops,ink){
  let l=Infinity,t=Infinity,r=-Infinity,d=-Infinity
  for(const line of loops)for(const [x,y] of line){
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);d=Math.max(d,y)
  }
  const at=([x,y])=>{
    const p=(a.length-1)*(x-l)/(r-l),i=Math.min(a.length-2,Math.floor(p)),v=(y-t)/(d-t)
    const along=(line,c)=>line[i][c]+(line[i+1][c]-line[i][c])*(p-i)
    return [0,1].map(c=>Math.round((along(a,c)*(1-v)+along(b,c)*v)*1000)/1000).join(' ')
  }
  const path=loops.map(line=>'M'+line.map(at).join(' ')+'Z').join('')
  const extent=c=>[...a,...b].map(point=>point[c])
  const x=extent(0),y=extent(1),left=Math.min(...x),top=Math.min(...y)
  const viewBox=[left-.01,top-.01,Math.max(...x)-left+.02,Math.max(...y)-top+.02]
    .map(v=>Math.round(v*1000)/1000)
  // A path drawn in large units should not allocate a huge proof raster.
  const scale=Math.min(1340/viewBox[2],400/viewBox[3])
  const w=Math.max(1,Math.round(viewBox[2]*scale)),h=Math.max(1,Math.round(viewBox[3]*scale))
  return Buffer.from(`<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox.join(' ')}" fill="${ink}"><path fill-rule="evenodd" d="${path}"/></svg>`)
}
