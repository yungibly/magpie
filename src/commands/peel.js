import {design} from '../design/command.js'

export default design('peel', "Isolate which layers paint a visible effect and test the same idea in your build.", `magpie peel <url|file|:port/path> (--at X,Y [--depth N] | --selector CSS)
  [--effects ink,shadow] [--width 1440] [--theme light|dark] [--scroll Y] [--wait MS]
  [--near CSS | --against effect.json] [--css local.css] [--out effect.json] [--raw]
Mute and restore layers around a point. Use --near for a second subject or --out for one reusable
effect. Effects include layer, ink, background, blend, shadow, filter, mask, border, before and after.
--raw --json returns all layer tests. CSS trials require a trusted local target.`, {"bool":["raw"]})
