import sharp from 'sharp'
import {measurePaint} from './model/raster.js'

// Pass only measured geometry and paint hints to the contrast estimator.
// Check dimensions *before* decoding any untrusted image.
function prepare({sample, image, targets = {}}) {
  const {width,height,boxes,warnings = []} = sample
  if (![width,height].every(n => Number.isInteger(n) && n > 0 && n <= 16384) ||
      width*height > 16_000_000 || !Array.isArray(boxes) || boxes.length > 240)
    throw Error('Expected a bounded viewport sample.')
  if (!Buffer.isBuffer(image) || image.length < 30 || image.length > 64*1024*1024)
    throw Error('Expected a PNG or WebP screenshot buffer.')
  let w, h
  if (image.toString('hex',0,8) === '89504e470d0a1a0a' && image.toString('latin1',12,16) === 'IHDR') {
    w = image.readUInt32BE(16); h = image.readUInt32BE(20)
  } else if (image.toString('latin1',0,4) === 'RIFF' && image.toString('latin1',8,12) === 'WEBP') {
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
  return {width,height,boxes:regions,targets,
    unstable:warnings.some(s => /still loading|still be loading|loading screen|still moving/i.test(s)),
    truncated:warnings.some(s => /kept .* visible|scan limit/i.test(s))}
}

async function contrastMap({w,h,heat},image,{width,height}) {
  const pixels=new Uint8ClampedArray(w*h*4)
  let peak=.001
  for(const v of heat)peak=Math.max(peak,v)
  for(let i=0;i<heat.length;i++) {
    const t=Math.sqrt(heat[i]/peak)
    pixels[4*i]=255
    pixels[4*i+1]=65+175*t
    pixels[4*i+2]=48+85*t
    pixels[4*i+3]=Math.min(245,360*t)
  }
  const scale=Math.min(1,1920/Math.max(width,height))
  const size={width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale)),fit:'fill'}
  const gray=[.2126,.7152,.0722].map(v=>v*.38)
  const [base,tint]=await Promise.all([
    sharp(image,{limitInputPixels:16000000}).resize(size).flatten({background:'#fff'}).toColourspace('srgb')
      .recomb([gray,gray,gray]).linear([1,1,1],[10,14,25]).raw().toBuffer(),
    sharp(pixels,{raw:{width:w,height:h,channels:4}}).resize({...size,kernel:'linear'}).raw().toBuffer()
  ])
  // libvips may premultiply while resizing. The resulting raw buffer is
  // straight RGBA even when the resize reports premultiplied processing.
  const raw=channels=>({width:size.width,height:size.height,channels})
  return sharp(base,{raw:raw(3)}).composite([{input:tint,raw:raw(4)}]).webp({quality:92,effort:1}).toBuffer()
}

export async function attention(options) {
  const input=prepare(options)
  const {field,report}=await measurePaint(input,options.image)
  return {report,...(options.map&&{map:await contrastMap(field,options.image,input)})}
}
