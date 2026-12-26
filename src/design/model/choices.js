// Working, editable studies. Names belong to real radio inputs, so arrow
// keys, focus and changes of selection work before there is an app.
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const n=v=>Math.round(v*100)/100

export function choices({images,labels,face,colours,stats,rhythm,weight,bright}){
  const count=images.length
  const paper=bright?colours.ink:colours.paper,ink=bright?colours.paper:colours.ink
  const fit=labels.map(s=>200/Math.max(stats[s].advance,stats[s].w))
  // The short-axis accents in the saved frame set the tilt of the
  // photographs. Read the two orientations independently.
  const axis=(i,key)=>{
    const pos=i/(count-1)*2,lo=Math.floor(pos)
    const v=rhythm[key]?.offsets||[.22,.72,.39]
    return n(Math.max(-13,Math.min(13,((v[lo]-.5)*(1-pos+lo)+(v[Math.ceil(pos)]-.5)*(pos-lo))*55)))
  }
  function block(idea,scene,selected){
    const options=images.map(({photo,cut},i)=>{
      const vars=`--turn:${axis(i,'wide')}deg;--lean:${axis(i,'tall')}deg;--fit:${n(fit[i])}`
      return `  <label style="${vars}">
    <input type="radio" name="${idea}-${scene}" value="${i+1}"${selected===i?' checked':''}>
    <span>${esc(labels[i])}</span>
    <img class="${cut?'cut':'full'}" alt="" src="${photo}">
  </label>`
    })
    return `<section data-idea="${idea}" data-scene="${scene}" class="${idea}">
${options.join('\n')}
</section>`
  }
  return `<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
@font-face{font-family:Display;src:url('${face}');font-weight:1 1000}
*{box-sizing:border-box}
body{--paper:${paper};--ink:${ink};--accent:${colours.accent};--count:${count};--scale:${n(Math.min(...fit))};margin:0;font:${weight} 1rem/1 Display,sans-serif;letter-spacing:-.035em}
section{height:max(100svh,calc(var(--count)*84px));display:flex;position:relative;isolation:isolate;overflow:hidden;color:var(--ink);background:var(--paper)}
label{display:flex;cursor:pointer;align-items:center;min-width:0;min-height:0}
input{position:absolute;width:1px;height:1px;clip-path:inset(50%);overflow:hidden}
input:focus-visible+span{outline:3px solid;outline-offset:4px}
span{z-index:2;white-space:nowrap}
img{position:absolute;pointer-events:none}
.index{flex-direction:column;justify-content:center;padding:4svh 0 4svh 4vw}
.index label{width:52%;height:calc(90svh / var(--count));min-height:44px;max-height:15vw}
.index span{font-size:min(calc(49vw * var(--scale)),calc(90svh / var(--count)),15vw)}
.index label:not(:has(:checked)) span{opacity:.62}
.index label:has(:checked) span{transform:translateX(1.9vw)}
.index label:has(:checked) span::before{content:"";position:absolute;right:calc(100% + .7vw);top:40%;width:min(.2em,3vw);aspect-ratio:1;border-radius:50%;background:var(--accent)}
.index::before{content:"";position:absolute;left:53%;top:50%;transform:translateY(-50%);width:41vw;aspect-ratio:1;border-radius:50%;background:var(--accent)}
.index img{left:52%;top:5%;width:46%;height:90%;object-fit:contain;opacity:0;transform:scale(.84) rotate(0)}
.index input:checked~img{opacity:1;transform:rotate(var(--turn))}
.index img.full{left:55%;width:41%}
.spread{color:var(--paper);background:var(--ink)}
.spread label{position:relative;overflow:hidden;flex:1 0 0;align-items:end;justify-content:center;container-type:inline-size}
.spread label:has(:checked){flex-grow:${count+1};background:var(--paper);color:var(--ink)}
.spread label+label{border-left:1px solid color-mix(in srgb,var(--paper) 35%,transparent)}
.spread span{margin-bottom:3.5svh;font-size:min(16svh,calc(88cqw * var(--fit)))}
.spread img{width:100%;height:75%;top:2%;object-fit:contain}
.spread input:not(:checked)~img{object-fit:cover;filter:grayscale(1);opacity:.78}
@media(min-width:721px),(orientation:landscape){
  .spread input:not(:checked)+span{font-size:min(4svh,30cqw,calc(29svh * var(--fit)));writing-mode:vertical-lr;transform:rotate(180deg);text-orientation:sideways}
  .spread input:not(:checked)~img{height:60%}
}
@media(max-width:720px) and (orientation:portrait){
  .index{padding:0 6vw 4svh;justify-content:end}
  .index label{width:100%;height:calc(45svh / var(--count));max-height:25vw;min-height:44px}
  .index span{font-size:min(calc(82vw * var(--scale)),calc(45svh / var(--count)),25vw)}
  .index label:has(:checked) span{transform:translateX(3.5vw)}
  .index label:has(:checked) span::before{right:calc(100% + 1.5vw);width:5vw}
  .index::before{width:min(76vw,39svh);top:25%;left:50%;transform:translate(-50%,-50%)}
  .index img,.index img.full{top:4%;left:5%;width:90%;height:41%}
  .index input:checked~img{transform:rotate(var(--lean))}
  .spread{flex-direction:column}
  .spread label+label{border-left:none;border-top:1px solid color-mix(in srgb,var(--paper) 35%,transparent)}
  .spread label:not(:has(:checked)){align-items:center;justify-content:start}
  .spread input:not(:checked)+span{margin:0 0 0 5vw;font-size:min(5svh,calc(52cqw * var(--fit)))}
  .spread input:not(:checked)~img{inset:0 0 0 auto;width:38%;height:100%}
  .spread input:checked+span{margin-bottom:2.4svh;font-size:min(11svh,calc(88cqw * var(--fit)))}
  .spread input:checked~img{height:65%;top:4%}
}
@media(prefers-reduced-motion:no-preference){
  .spread label{transition:flex-grow .46s cubic-bezier(.23,.7,.21,1)}
  .index img,.index span{transition:opacity .2s,transform .44s cubic-bezier(.2,.8,.22,1)}
}
</style>
${['index','spread'].flatMap(idea=>[block(idea,'first',0),block(idea,'last',count-1)]).join('\n')}
`
}
