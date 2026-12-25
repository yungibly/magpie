import {design} from '../design/command.js'

export default design('reference', "Save a signed-out, responsive study with actual paint, scale and framing.", `magpie reference URL --as NAME [--widths 1440,390] [--wait MS] [--theme light|dark]
magpie reference [NAME]    list studies or inspect one offline
Public pages use fresh isolated visits. Use files or loopback only for trusted local builds.
Studies live inside this project's private refs. A name is never overwritten.`, {})
