import {design} from '../design/command.js'

export default design('review', "Read hierarchy, line breaks and spacing on a local build or a captured reference.", `magpie review <file|:port/path> [--goal "what must read first"] [--widths 1440,390]
  [--scope CSS] [--bind title=h1 --bind action=.buy --pair title,action] [--map] [--full]
  [--stress cases.json] [--css trial.css] [--recall TOPIC] [--theme light|dark] [--raw]
magpie review --ref NAME[:WIDTH] [--bind title=e12] [--map]

The order of the bindings states the intended reading order. --pair measures actual separation.
Use --map to see local contrast, --full to check below the fold and --raw --json for all findings.
Use --stress with a JSON array like [{"name":"long","text":{"h1":"A longer title"}}].
Trust local pages and CSS. The local review loads them and pauses their clocks.`, {"bool":["map","full","raw"],"multi":["bind","pair"]})
