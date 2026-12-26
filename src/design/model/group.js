// Inline spans can be separate heading samples. A point on one line
// belongs to both that line and its heading. Only extend up the measured
// parent chain, never to a second heading that happens to overlap it.
export function groupOf(boxes,box) {
  if(!box)return
  let current=box
  for(let i=0;i<16&&current.parent;i++){
    const parent=boxes.find(b=>b.id===current.parent)
    if(!parent||!['heading','button','link'].includes(parent.role))break
    if(current.role!==parent.role&&!['text','group'].includes(current.role))break
    current=parent
  }
  return current
}
