import {design} from '../design/command.js'

export default design('review', 'Review sketches beside references, test edits or follow a whole journey.', `magpie review FILE|:PORT/path [SKETCH ...] [--ref NAME ...] [--widths 1440,390]
  [--sheet] [--edit] [--cut CSS ...] [--try [NAME=]file.css ...] [--trace] [--png]
  [--scope CSS] [--wait MS] [--theme light|dark]
Open the sheet of drafts and references (NAME or NAME@35). --trace abstracts the compositions.
Use one sketch to try temporary edits. --edit quiets frames and introductory labels.
Each --cut hides matching elements and lets the layout close up. Each --try applies one style.
Alternatives share a tab per width. Inspect what they cost. --png saves lossless frames.
Use --scope to start at a section. Use --sheet with only saved references to work offline.

magpie review :PORT --route / --route /catalog [--ref NAME] [--mobile] [--crops]
  [--flow path.json] [--track actions=.buy] [--live MS] [--css file.css] [--goal TASK]
Use --flow instead of routes for a scripted journey. See magpie help tour for the step format.

magpie review FILE|:PORT/path [--goal TASK] [--bind title=h1 --bind action=.buy]
  [--pair title,action] [--map] [--full] [--stress cases.json] [--css file.css] [--recall TOPIC] [--raw]
magpie review --ref NAME[:WIDTH] [--bind title=e12] [--map]
With a single source, read hierarchy, wrapping and spacing. Bind in intended reading order.
--pair measures separation. --map shows contrast. --full checks below the fold.
--stress accepts [{"name":"long","text":{"h1":"A longer title"}}]. --raw --json gives all findings.
Use trusted local builds and styles. --wait allows up to 10000 ms to render.`,
{multi:['ref','cut','try','route','track','bind','pair'],bool:['sheet','edit','trace','png','mobile','crops','map','full','raw']})
