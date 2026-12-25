import {design} from '../design/command.js'

export default design('sequence', "Record a hover, scroll or idle sequence with frame differences and motion evidence.", `magpie sequence <url|file|:port/path> [--scroll PIXELS] [--at X,Y | --selector CSS]
  [--steps 6] [--interval 200] [--width 1440] [--theme light|dark] [--wait MS]
Scroll a distance in steps or hover a point. Omit both to sample autoplay. Inspect the filmstrip and
timings. A viewport recording does not recover the source animation code.`, {})
