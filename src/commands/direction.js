import {design} from '../design/command.js'

export default design('direction', "Compose a responsive brief from measured ideas in saved studies, offline.", `magpie direction [NAME ...] [--take type=NAME --take layout=OTHER --take media=NAME --take palette=OTHER]
  [--goal "client task"] [--widths 1440,390]
Inspect one or more sources, or select just the relationships you want from each. Mixed briefs
preserve evidence and width changes. Images, type and proportions need interpretation.`, {"multi":["take"]})
