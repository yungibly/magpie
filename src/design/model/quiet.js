// One histogram scan finds both the largest low-detail area and one
// large enough on both axes to consider placing copy there.
export function quietAreas({quiet,w,h}) {
  const heights = new Uint32Array(w)
  const lefts = new Uint32Array(w), levels = new Uint32Array(w)
  let largest = 0, usable = 0, open = null, clear = null
  for(let y=0;y<h;y++) {
    let depth=0
    for(let x=0;x<=w;x++) {
      const v = x===w ? 0 : heights[x] = quiet[y*w+x] ? heights[x]+1 : 0
      let left=x
      while(depth && levels[depth-1]>v) {
        const height=levels[--depth]
        left=lefts[depth]
        const cells=height*(x-left)
        if(cells>largest) {
          largest=cells
          open=[left,y-height+1,x-left,height]
        }
        if(cells>usable && x-left>=6 && height>=6) {
          usable=cells
          clear=[left,y-height+1,x-left,height]
        }
      }
      if(v && (!depth || levels[depth-1]<v)) {
        lefts[depth]=left
        levels[depth++]=v
      }
    }
  }
  return {open,clear}
}
