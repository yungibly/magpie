import {paintField} from './model/attention-field.js'
import {describeAttention} from './model/attention.js'

// Pass only measured geometry and paint hints to an empty, offline document.
// Check dimensions *before* decoding any untrusted image.
function prepare({sample, image, targets = {}, map = false}) {
  const {width,height,boxes,warnings = []} = sample
  if (![width,height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) ||
      width*height > 16_000_000 || !Array.isArray(boxes) || boxes.length > 240)
    throw Error('Expected a bounded viewport sample.')
  if (!Buffer.isBuffer(image) || image.length < 30 || image.length > 64*1024*1024)
    throw Error('Expected a PNG or WebP screenshot buffer.')
  let mime, w, h
  if (image.toString('hex',0,8) === '89504e470d0a1a0a' && image.toString('latin1',12,16) === 'IHDR') {
    mime = 'image/png'
    w = image.readUInt32BE(16); h = image.readUInt32BE(20)
  } else if (image.toString('latin1',0,4) === 'RIFF' && image.toString('latin1',8,12) === 'WEBP') {
    mime = 'image/webp'
    const tag = image.toString('latin1',12,16)
    if (tag === 'VP8X' && !(image[20] & 2)) {
      w = image.readUIntLE(24,3)+1; h = image.readUIntLE(27,3)+1
    } else if (tag === 'VP8 ') {
      w = image.readUInt16LE(26) & 0x3fff; h = image.readUInt16LE(28) & 0x3fff
    } else if (tag === 'VP8L') {
      const size = image.readUInt32LE(21)
      w = (size & 0x3fff)+1; h = ((size >> 14) & 0x3fff)+1
    }
  }
  if (width !== w || height !== h) throw Error('Expected a PNG or WebP screenshot matching the sample dimensions.')
  const seen = new Set()
  const regions = boxes.map(({id,parent,x,y,w,h,role,style = {}}) => {
    if (!id || seen.has(id) || ![x,y,w,h].every(Number.isFinite) || w <= 0 || h <= 0)
      throw Error('Invalid sample box.')
    seen.add(id)
    const {chars,fill,ink,border,shadow} = style
    return {id,parent,x,y,w,h,role,style:{chars,fill,ink,border,shadow}}
  })
  return {width,height,boxes:regions,targets,map,src:'data:'+mime+';base64,'+image.toString('base64'),
    unstable:warnings.some(s => /still loading|still be loading|loading screen|still moving/i.test(s)),
    truncated:warnings.some(s => /kept .* visible|scan limit/i.test(s))}
}

async function analyze(input) {
  const {width,height} = input
  const image = new Image()
  image.src = input.src
  await image.decode()
  if (image.naturalWidth !== width || image.naturalHeight !== height) throw Error('Screenshot size mismatch.')
  const canvas = document.createElement('canvas')
  const cell = Math.max(4,Math.max(width,height)/320)
  canvas.width = 4*Math.ceil(width/cell)
  canvas.height = 4*Math.ceil(height/cell)
  const ctx = canvas.getContext('2d',{willReadFrequently:true})
  ctx.fillStyle = 'white'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  const raster = ctx.getImageData(0,0,canvas.width,canvas.height)
  const field = paintField(raster)
  const report = describeAttention(field,raster,input)
  if (!input.map) return {report}

  const {w,h,heat} = field
  const tint = document.createElement('canvas')
  tint.width = w; tint.height = h
  const pen = tint.getContext('2d'), pixels = pen.createImageData(w,h)
  let peak = .001
  for (const value of heat) peak = Math.max(peak,value)
  for (let i = 0; i < heat.length; i++) {
    const t = Math.sqrt(heat[i]/peak)
    pixels.data.set([255,65+175*t,48+85*t,Math.min(245,360*t)],4*i)
  }
  pen.putImageData(pixels,0,0)
  const scale = Math.min(1,1920/Math.max(width,height))
  canvas.width = Math.max(1,Math.round(width*scale))
  canvas.height = Math.max(1,Math.round(height*scale))
  ctx.fillStyle = '#101628'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.filter = 'grayscale(1)'
  ctx.globalAlpha = .38
  ctx.drawImage(image,0,0,canvas.width,canvas.height)
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  ctx.drawImage(tint,0,0,canvas.width,canvas.height)
  return {report,map:canvas.toDataURL('image/webp',.92).split(',')[1]}
}

export async function attentionBatch(browser) {
  const page = await browser.newPage({offline:true,serviceWorkers:'block',acceptDownloads:false})
  try {
    await page.addScriptTag({content:paintField+'\n'+describeAttention})
    return {
      async attention(options) {
        const {report,map} = await page.evaluate(analyze,prepare(options))
        return {report,...(map && {map:Buffer.from(map,'base64')})}
      },
      close:() => page.close()
    }
  } catch (error) {
    await page.close()
    throw error
  }
}

export async function attention({browser,...options}) {
  const batch = await attentionBatch(browser)
  try { return await batch.attention(options) }
  finally { await batch.close() }
}
