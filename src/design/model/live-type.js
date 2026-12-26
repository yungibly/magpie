// Give the caller the ink, not the font. All exported data are numbers.
// Emit 14-bit unit coordinates. Keep the paths closed and preserve counters.
export function normalized(loops){
  let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity
  for(const loop of loops)for(const [x,y] of loop){
    l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y)
  }
  if(!(r>l&&b>t))throw Error('No area in this word.')
  const scale=(n,a,z)=>Math.round((n-a)*16383/(z-a))
  const data=loops.map(line=>line.flatMap(([x,y])=>[scale(x,l,r),scale(y,t,b)]))
  return {aspect:Math.round(1e5*(r-l)/(b-t))/1e5,data}
}

// Reuse the very same ink for a canvas, a live SVG path and an export.
// Calling a user's mapping happens only in their own application.
function lettering(map,index=0){
  if(typeof map!=='function'||!Number.isInteger(index)||!words[index])
    throw Error('Use lettering((u,v)=>[x,y], index) with a zero-based title index.')
  const coord=n=>{
    if(!Number.isFinite(n))throw Error('Return two finite coordinates.')
    return Math.round(100*n)/100
  }
  let d=''
  for(const points of words[index]){
    for(let i=0;i<points.length;i+=2){
      const [x,y]=map(points[i]/16383,points[i+1]/16383)
      d+=(i?' ':'M')+coord(x)+' '+coord(y)
    }
    d+='Z'
  }
  return d
}

export function liveType(items){
  return [
    '// Import {lettering,aspect} in a module. Words follow --type order, starting at 0.',
    '// Map normalized ink points to a path in your artwork, using fill-rule="evenodd".',
    '// const d=lettering((u,v)=>[u*900, v*900/aspect[0] + 70*Math.sin(Math.PI*u)])',
    '// path.setAttribute("d",d)   or   ctx.fill(new Path2D(d),"evenodd")',
    '// Keep real text accessible. Check the original font licence.',
    'export const aspect='+JSON.stringify(items.map(item=>item.aspect)),
    'export '+lettering.toString(),
    'const words='+JSON.stringify(items.map(item=>item.data)),''
  ].join('\n')
}
