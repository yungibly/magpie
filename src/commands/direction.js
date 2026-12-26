import {design} from '../design/command.js'
import {typeOptions} from '../design/type-options.js'

export default design('direction', "Mix studies, prepare artwork or set copy in project fonts.", `magpie direction [NAME ...] [--take type=NAME --take layout=OTHER --take media=NAME --take palette=OTHER]
  [--goal "client task"] [--widths 1440,390] [--board] [--against TOUR[:N]]
  [--crop NAME=0,25,100,50]
Use --crop to sample x,y,width,height in viewport percentages. Returned bounds are patch-relative.
Use --against with the Nth captured state of a tour to compare whole-frame changes.
Use NAME@55 to pick a saved scroll stop.
Inspect one or more sources, or select just the relationships you want from each. Mixed briefs
preserve evidence and width changes. Images, type and proportions need interpretation.

magpie direction --art PHOTO [PHOTO ...] [--ink '#153073'] [--ground auto|keep|HEX] [--out DIR]
Make a proof and transparent WebP files from 1–8 local JPEG, PNG or WebP images you can use.
Inspect the source, cut, continuous ink and halftone. A mostly flat edge can be lifted.
--ground keep skips removal. With HEX give the colour at the edge. A dark ground reverses the ink.
The longest side is at most 1800px. --out writes assets to a new directory.
Use --fields board alone to preview without writing assets.

${typeOptions.usage}`, {multi:['take','crop',...typeOptions.flags.multi],bool:['board','art',...typeOptions.flags.bool]})
