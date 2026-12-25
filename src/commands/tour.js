import {design} from '../design/command.js'

export default design('tour', "Review a whole local journey side by side, including populated states and narrower widths.", `magpie tour :PORT [--route / --route /work --route /price] [--widths 1440,390]
  [--flow steps.json] [--goal "task"] [--theme light|dark] [--wait MS]
Loads each route in order in one fresh local tab per width, sharing state. Or use --flow with a JSON
array of steps like [{"route":"/"},{"click":".add"},{"route":"/basket","label":"full"}].
One action per step, using route, click, hover, fill or select. For fill/select add "value".
Set "capture":false to skip intermediate pictures. Only run trusted steps against your local app.`, {"multi":["route"]})
