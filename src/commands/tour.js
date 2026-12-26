import {design} from '../design/command.js'

export default design('tour', "Review a whole local journey side by side, including populated states and narrower widths.", `magpie tour :PORT [--route / --route /work --route /price] [--widths 1440,390]
  [--flow steps.json] [--goal "task"] [--theme light|dark] [--wait MS] [--live MS] [--mobile] [--css trial.css]
  [--track entries=.item --track actions=.buy] [--crops] [--ref NAME ...] [--trace] [--full]
--full adds a whole-page sheet and a folder for match. It preserves each viewport too.
--ref puts saved studies above the actual stops. --trace compares their compositions.
--crops pairs original images with their object-fit crops on a local sheet.
Open art for the same images as seen on the page, including filters, text and masks.
Use --track for repeated elements. Measure how many are fully in view, including after actions.
Multiple widths also flag groups of short labels that disappear on narrower layouts.
Across routes, check links to items whose heading appears only at another stop.
Use --css for a second art direction across all stops. Compare the two tour IDs with match.
--live keeps motion on and samples horizontal overflow on animation frames for 100–5000 ms.
--mobile uses touch and mobile viewport emulation for widths below 768px.
Loads each route in order in one fresh local tab per width, sharing state. Or use --flow with a JSON
array of steps like [{"route":"/"},{"click":".add"},{"route":"/basket","label":"full"}].
One action per step, using route, click, hover, fill, select, download or {"reload":true}. For fill/select add "value".
For a delayed route change add "expect":"/receipt" on the click, even with "capture":false.
Set "capture":false to skip intermediate pictures. Only run trusted steps against your local app.`, {multi:['route','track','ref'],bool:['mobile','crops','trace','full']})
