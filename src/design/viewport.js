// The compositor can encode a lossless PNG quickly, at the cost of a
// larger intermediate buffer. Recompress outside the page before storing
// the image. Never take the fast path through an active text caret.
export function camera(page) {
  let session
  const regular=()=>page.screenshot({type:'png',timeout:8000})
  return async function viewport(sample,staging=false) {
    // Encoding dominates on large photographic canvases. Small text pages
    // and motion samples are cheaper to leave with the regular capture.
    if(!staging && (!sample || !sample.boxes.some(b=>['image','canvas','video'].includes(b.role)&&
      b.w*b.h>=.10*sample.width*sample.height)))return regular()
    const safe=await page.evaluate(()=>{
      const active=document.activeElement
      return document.fonts.status==='loaded'&&visualViewport?.scale===1&&
        (!active||active===document.body||active.matches('button,a'))&&
        !active?.isContentEditable&&!active?.shadowRoot
    })
    if(!safe)return regular()
    session??=await page.context().newCDPSession(page)
    let timer
    try {
      const {data}=await Promise.race([
        session.send('Page.captureScreenshot',{format:'png',optimizeForSpeed:true}),
        new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out capturing the viewport.')),8000)})
      ])
      const pixels=Buffer.from(data,'base64')
      const {width,height}=page.viewportSize()
      if(pixels.readUInt32BE(16)!==width||pixels.readUInt32BE(20)!==height)
        return regular()
      // Panel staging files are decoded and re-encoded by the anonymizer.
      if(staging)return pixels
      const {default:sharp}=await import('sharp')
      return sharp(pixels).png({compressionLevel:4,adaptiveFiltering:true}).toBuffer()
    } finally { clearTimeout(timer) }
  }
}
