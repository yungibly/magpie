// No DOM data here. A text label and a canvas painting of that label must
// produce the same field. The raster contains 4 × 4 sRGB samples per cell.
export function paintField({data, width, height}) {
  const w = width / 4, h = height / 4, n = w * h
  const plane = () => new Float32Array(n)
  const y = plane(), a = plane(), b = plane(), fine = plane()
  const nearby = plane(), detail = plane(), quiet = plane(), contrast = plane(), energy = plane()
  const bins = new Uint32Array(4096), bin = new Uint16Array(n)
  let avgA = 0, avgB = 0
  for (let i = 0; i < n; i++) {
    let l = 0, u = 0, v = 0, sq = 0
    const at = (Math.floor(i / w) * width + i % w) * 16
    for (let row = at; row < at + 16 * width; row += 4 * width) {
      for (let k = row; k < row + 16; k += 4) {
        const r = data[k] / 255, g = data[k+1] / 255, blue = data[k+2] / 255
        // Luma and two attenuated opponent channels. This is deliberately
        // sensitive to boundaries between colours of similar brightness.
        const L = .2126*r + .7152*g + .0722*blue, A = .38*(r-g), B = .32*(blue-(r+g)/2)
        l += L; u += A; v += B
        sq += L*L + A*A + B*B
      }
    }
    l /= 16; u /= 16; v /= 16
    y[i] = l; a[i] = u; b[i] = v
    avgA += u; avgB += v
    fine[i] = 2 * Math.sqrt(Math.max(0, sq / 16 - l*l - u*u - v*v))
    bin[i] = Math.min(15, Math.floor(l*16))*256 + Math.floor((u+.5)*16)*16 + Math.floor((v+.5)*16)
    bins[bin[i]]++
  }

  // Summed-area table. At the viewport edge use only observed neighbours.
  const stride = w + 1, table = new Float64Array((h+1) * stride)
  function mean(src, radius) {
    const out = plane()
    for (let row = 0, i = 0; row < h; row++) {
      let sum = 0
      for (let col = 0, k = row*stride + 1; col < w; col++, k++) {
        sum += src[i++]
        table[k+stride] = table[k] + sum
      }
    }
    for (let row = 0, i = 0; row < h; row++) {
      const t = Math.max(0, row-radius), d = Math.min(h, row+radius+1)
      for (let col = 0; col < w; col++) {
        const l = Math.max(0, col-radius), r = Math.min(w, col+radius+1)
        out[i++] = (table[d*stride+r] - table[t*stride+r] -
          table[d*stride+l] + table[t*stride+l]) / ((d-t)*(r-l))
      }
    }
    return out
  }

  const mid = plane(), broad = plane()
  for (const channel of [y,a,b]) {
    const local = mean(channel, 3), soft = mean(channel, 1), context = mean(channel, 13)
    for (let i = 0; i < n; i++) {
      mid[i] += (channel[i]-local[i])**2
      broad[i] += (soft[i]-context[i])**2
      // Include edges that happen to fall precisely between two cells.
      if (i % w) {
        const jump = Math.abs(channel[i]-channel[i-1])
        nearby[i] = Math.max(nearby[i],jump)
        nearby[i-1] = Math.max(nearby[i-1],jump)
      }
      if (i >= w) {
        const jump = Math.abs(channel[i]-channel[i-w])
        nearby[i] = Math.max(nearby[i],jump)
        nearby[i-w] = Math.max(nearby[i-w],jump)
      }
    }
  }
  for (let i = 0; i < n; i++) {
    detail[i] = +(Math.max(fine[i],nearby[i]) > .18)
    quiet[i] = +(Math.max(fine[i],nearby[i]) < .10 && mid[i] < .08**2 && broad[i] < .14**2)
    // Flat, common surrounding colours would otherwise inherit a halo of
    // emphasis from nearby strokes or the bright side of a picture edge.
    const rarity = 1/(1+50*bins[bin[i]]/n)
    const support = Math.min(1, fine[i]*4 + nearby[i]*1.5 + rarity)
    // Broad fields of unusual colour (e.g. a gradient) can be conspicuous
    // without many edges. Ignore the portion shared by the whole viewport.
    const colour = Math.max(0, Math.sqrt((a[i]-avgA/n)**2 + (b[i]-avgB/n)**2)-.055)
    const rms = Math.sqrt(.20*fine[i]**2 + mid[i] + .58*broad[i] + .56*colour**2)
    contrast[i] = Math.min(1, rms)
    energy[i] = support * Math.max(0, rms-.035)**2
  }
  // Discount repeated detail in a busy neighbourhood. Even completely
  // textured artwork still contributes. Do not impose a central gaze prior.
  const isolation = mean(quiet, 10)
  for (let i = 0; i < n; i++) energy[i] *= (.48 + .52*isolation[i])**2
  const heat = mean(energy, 2), radius = 5, patch = mean(energy, radius)
  // Partial patches at a cropped edge have less evidence. Otherwise a
  // single clipped corner can outvote a whole unoccluded patch.
  const support = (x,limit,r) => (1+Math.min(r,x)+Math.min(r,limit-1-x))/(2*r+1)
  for (let i = 0; i < n; i++) {
    const x = i%w, y = Math.floor(i/w)
    heat[i] *= support(x,w,2)*support(y,h,2)
    patch[i] *= support(x,w,radius)*support(y,h,radius)
  }
  return {w,h,detail,quiet,contrast,energy,heat,patch,radius}
}
