import {design} from '../design/command.js'

export default design('reference', "Save a signed-out, responsive study with actual paint, scale and framing.", `magpie reference URL --as NAME [--widths 1440,390] [--wait MS] [--theme light|dark]
  [--stops 25,55,90] [--board] [--early] [--crops] [--wheel 3200]
With --wheel, stops are percentages of the supplied cumulative wheel distance in CSS px.
Aim at the viewport centre. A script can move the scene without scrolling the document.
Without --wheel, a large central scroll panel is used when the document has no range.
--crops records which part of an image the CSS object-fit box shows, in source %.
magpie reference [NAME[:WIDTH]]    list studies or inspect one offline
magpie reference NAME[:WIDTH] --at X,Y [--at e12 ...] [--board]
Pick up to eight points or box IDs on one original frame, e.g. print@55:390.
See the pixel, nearby boxes, gaps and common edges. The first saved width is the default.
magpie reference https://example.org --at X,Y [--widths 1440] [--effects layer,ink] [--scroll Y]
An explicit HTTP(S) URL and one point run a fresh paint test. Check the subject on the
returned board. The live page can change. Use magpie help peel for specialist controls.
Measure a few chapters by percentage of available document scroll. Use NAME@55 for the third view.
If the page collapses on scroll, retry one stop with --stops 55 --early under a fresh name.
This samples just after scrolling and can miss late images or motion.
Public pages use fresh isolated visits. Use files or loopback only for trusted local builds.
Studies live inside this project's private refs. A name is never overwritten.`, {multi:['at'],bool:['board','early','crops']})
