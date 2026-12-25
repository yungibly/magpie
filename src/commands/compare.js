import {design} from '../design/command.js'

export default design('compare', "Render competing CSS trials blind and check regressions at unseen widths.", `magpie compare <file|:port/path> --goal "customer task" --try [NAME=]a.css [--try b.css]
  [--widths 1440,390] [--guard 320,768] [--bind name=selector] [--scope CSS]
  [--stress cases.json] [--theme light|dark]
Each of one to three CSS files is applied independently. Give only the blind directory to a reviewer.
Use decide to read their ballot. Use trusted local pages and styles.`, {"multi":["try","bind"]})
