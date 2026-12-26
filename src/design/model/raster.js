import {quietAreas} from './quiet.js'
import sharp from 'sharp'
import {paintField} from './attention-field.js'
import {describeAttention} from './attention.js'

// A saved reference and a local review must agree on where the contrast
// comes from. Make one bounded sRGB raster, four samples per cell per axis.
export async function measurePaint(sample,image) {
  const {width,height,boxes}=sample
  if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=16384)||width*height>16000000||boxes.length>240)
    throw Error('Expected a viewport frame.')
  const source=sharp(image,{limitInputPixels:16000000})
  const info=await source.metadata()
  if(info.width!==width||info.height!==height||info.pages>1)throw Error('Frame dimensions do not match the measurements.')
  const cell=Math.max(4,width/320,height/320)
  const w=4*Math.ceil(width/cell),h=4*Math.ceil(height/cell)
  const data=await source.resize(w,h,{fit:'fill'}).flatten({background:'#fff'}).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  const raster={width:w,height:h,data}
  const field=paintField(raster)
  const areas=quietAreas(field)
  return {raster,field,areas,report:describeAttention(field,raster,sample,areas)}
}
