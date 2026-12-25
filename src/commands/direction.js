import {design} from '../design/command.js'
import {typeOptions} from '../design/type-options.js'

export default design('direction', "Mix measured studies offline or set original copy in project fonts.", `magpie direction [NAME ...] [--take type=NAME --take layout=OTHER --take media=NAME --take palette=OTHER]
  [--goal "client task"] [--widths 1440,390] [--board] [--against TOUR[:N]]
  [--crop NAME=0,25,100,50]
Use --crop to sample x,y,width,height in viewport percentages. Returned bounds are patch-relative.
Use --against with the Nth captured state of a tour to compare whole-frame changes.
Use NAME@55 to pick a saved scroll stop.
Inspect one or more sources, or select just the relationships you want from each. Mixed briefs
preserve evidence and width changes. Images, type and proportions need interpretation.

${typeOptions.usage}`, {multi:['take','crop',...typeOptions.flags.multi],bool:['board',...typeOptions.flags.bool]})
