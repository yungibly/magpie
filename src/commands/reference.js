import {design} from '../design/command.js'

export default design('reference', "Save a signed-out, responsive study with actual paint, scale and framing.", `magpie reference URL --as NAME [--widths 1440,390] [--wait MS] [--theme light|dark]
  [--stops 25,55,90] [--board]
magpie reference [NAME]    list studies or inspect one offline
Measure a few chapters by percentage of available document scroll. Use NAME@55 for the third view.
Public pages use fresh isolated visits. Use files or loopback only for trusted local builds.
Studies live inside this project's private refs. A name is never overwritten.`, {bool:['board']})
