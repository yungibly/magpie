// Build editable image/type relationships. The markup contains only the
// project's own text, type and images. No pixels or markup from the study.
import {light} from './plates.js'
import {fit} from './fit.js'
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const n=x=>Math.round(10*x)/10

// The visible mass is often well off the centre of the file. Scale the
// darker or opaque core into the requested rectangle and allow the soft
// edges to run out of it. Coordinates below are in viewBox units.
function place(image,key,x,y,w,h,rotate=0){
  const [l,t,r,b]=key==='photo'?[0,0,image.w,image.h]:image.extent
  const k=Math.min(w/(r-l),h/(b-t))
  return `<image href="${image[key]}" x="${n(x-(r+l)*k/2)}" y="${n(y-(t+b)*k/2)}" width="${n(image.w*k)}" height="${n(image.h*k)}" transform="rotate(${n(rotate)} ${n(x)} ${n(y)})"/>`
}

export function arrange({images,lines,title,weight,face,stats,colours,rhythm,bright}){
  const {ink,paper,accent,brightAccent}=colours
  const view=(w,h)=>images.length===1&&images[0].clear&&fit(images[0],lines,stats,w,h,rhythm[w<h?'tall':'wide']?.display)
  const wide=view(1440,900),tall=view(390,844)
  const last=wide&&tall?'fit':'sequence'
  function design(name,w,h){
    const small=w<h
    // Fit actual ink, including overshoots and low descenders.
    function text(s,x,y,width,height,color){
      const m=stats[s],scale=Math.min(width/m.w,height/m.h)
      return `<text x="${n(x+(width-m.w*scale)/2+m.left*scale)}" y="${n(y+(height-m.h*scale)/2+m.up*scale)}" font-size="${n(scale*200)}" fill="${color}">${esc(s)}</text>`
    }
    const element=(base,inside)=>`<svg class="${small?'tall':'wide'}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="background:${base}">\n${inside.join('\n')}\n</svg>`
    const image=images[0]
    if(name==='fit'){
      const {title,photo:p}=small?tall:wide
      const bg=image.back?'#'+Buffer.from(image.back).toString('hex'):paper
      const fg=!image.back||Math.abs(light(image.back)-light(Buffer.from(ink.slice(1),'hex')))>115?ink:
        light(image.back)<128?'#fff':'#111'
      return element(bg,[`<image href="${image.photo}" x="${n(p.x)}" y="${n(p.y)}" width="${n(p.w)}" height="${n(p.h)}"/>`,
        ...title.map(t=>text(t.s,t.x,t.y,t.w,t.h,fg))])
    }
    if(name==='cross'){
      const blocks=lines.map((line,i)=>{
        const half=lines.length===2
        const cy=half?(i?.68:.32):.5
        const size=half?.343:.77
        return text(line,w*.026,h*(cy-size/2),w*.948,h*size,!bright&&brightAccent?accent:'#fff')
      })
      const subject=place(image,image.clear?'screen':'ink',w*(small?.54:.57),h*.5,w*(small?.88:.6),h*.85,small?10:-12)
      return element(ink,[bright?'<g style="filter:brightness(0)">':'<g style="filter:brightness(0) invert(1)">',subject,'</g>',`<g style="mix-blend-mode:difference">`,...blocks,'</g>'])
    }
    if(name==='arc'){
      const img=images[1]||image
      const high=small?.19:.035
      const y=h*high,rise=h*(small?.16:.33)
      const id=small?'arch-t':'arch-w'
      const m=stats[title],size=Math.min(w*.27,w*.93*200/(m.advance+m.h*1.05))
      const path=`M ${n(w*.015)} ${n(y+rise+size*.78)} q ${n(w*.485)} ${n(-rise*2)} ${n(w*.97)} 0`
      const subject=img.edge?place(img,'photo',w*.5,h*.67,w*1.05,h*.84):place(img,'photo',w*.5,h*(small?.58:.655),w*(small?.92:.63),h*(small?.52:.54))
      return element(paper,[
        subject,
        `<path id="${id}" fill="none" d="${path}"/>`,
        `<text fill="${ink}" font-size="${n(size)}" text-anchor="middle"><textPath href="#${id}" startOffset="50%">${esc(title)}</textPath></text>`
      ])
    }
    const row=[]
    const mh=Math.min(h*(small?.27:.37),w*.94*stats[title].h/stats[title].w)
    const stage=h-mh-h*.115
    const source=rhythm[small?'tall':'wide']
    for(let i=0;i<3;i++){
      const img=images[i%images.length]
      const center=source?.offsets[i]??(i%2?.62:.38)
      const bias=Math.max(-1,Math.min(1,(center-.5)*6))
      const x=small?w*(.5+.15*bias):w*(i+1)/4
      const y=(source?.top?mh+h*.115:0)+stage*(small?.18+i*.32:.51+.12*bias)
      row.push(place(img,img.clear&&!img.edge?'photo':'screen',x,y,small?w*.65:w*.357,stage*(small?.415:.7),bias*12))
    }
    return element(paper,[...row,text(title,w*.03,source?.top?h*.05:h*.95-mh,w*.94,mh,ink)])
  }
  const ideas=['cross','arc',last]
  const html=`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
@font-face{font-family:Display;src:url('${face}');font-weight:1 1000}
body{margin:0}
svg{display:block;width:100%}
text{font-family:Display;font-weight:${weight};font-synthesis:none}
.tall{display:none}
@media(max-width:700px){.wide{display:none}.tall{display:block}}
</style>
${ideas.map(name=>`<section data-idea="${name}">\n${design(name,1440,900)}\n${design(name,390,844)}\n</section>`).join('\n')}`
  return {html,ideas}
}
