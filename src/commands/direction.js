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

magpie direction --art PHOTO [PHOTO ...] [--ink '#153073'] [--ground auto|keep|paper|HEX] [--svg] [--out DIR]
Make a proof and transparent WebP files from 1–8 local JPEG, PNG or WebP images you can use.
Inspect the source, cut, continuous ink and halftone. A mostly flat edge can be lifted.
--ground keep skips removal. With HEX give the colour at the edge. A dark ground reverses the ink.
Use --ground paper for one connected illustration on light, uneven stock. Inspect pale areas, edges
and detached details against the original. Separate marks can be lost. Keep the artist credit.
The longest side is at most 1800px. --out writes assets to a new directory.
With --svg make one-colour vector illustrations instead. Compare a smooth mark and a hatched print.
Check details and stray shapes against the source. Edit the paths or change the root fill to recolour.
Use --fields board alone to preview without writing assets.

magpie direction [NAME ...] --art PHOTO [PHOTO ...] --type "Your title" --font face.woff2 [--out DIR]
Study three editable image and type arrangements on desktop and phone. Choose up to two saved
studies for colours and one to three project photos. Use | to split a word or \\n to split a line.
With one isolated subject check fit, which places the type against the shape at each size.
Use one --weights value (default 800). --out writes a new folder with the project font and assets.
Try your own interpretation in rough.html, then review it with --ideas --mobile.

magpie direction [NAME ...] --art a.jpg b.jpg --type "First" --type "Second" --font face.woff2
For 2–6 pictures, give one --type per picture in order to make the art itself selectable.
Try both the words and the pictures with a keyboard or touch. --out keeps editable HTML and assets.
Use review rough.html --keep spread --mobile to develop a choice.

magpie direction --live --out drawing
Write ink.js for original SVG or canvas drawings. Import {stroke,hatch,follow} as an ES module.
Use pressure points [x,y,pressure] or a function to draw a line. Fill the returned path data.
stroke([[0,50,0],[50,20,1],[100,60,0]],{width:25,rough:.6,dry:.3})
hatch((u,v)=>[200*u,100*v+20*Math.sin(5*u)],{lines:20,width:2})
follow(points,7) places seven marks at equal intervals. Read x,y and angle in radians.
Use surface.js to light an image or canvas on a 3D mesh. Import {surface} from surface.js.
const view=surface(canvas,image) then view.draw((u,v)=>[x,y,z]) in canvas pixels, z towards you.
Use view.paint(image) when the texture changes. Draw again. Flat fallback without WebGL 2.
Use --fields module or --fields surface for just one file without the sample sheet.

magpie direction --type "Small Hours" --font face.woff2 --live --out art
Draw with type in your own SVG or canvas. Import {lettering,aspect} from './art/lettering.js'.
lettering((u,v)=>[u*800,v*140+50*Math.sin(u*6.28)]) returns SVG path data from normalized ink.
Use evenodd fill. Pass a zero-based title index as the second argument. Keep real text accessible.
Use up to four titles. --live exports a standalone ES module. Add --svg to keep the static drawings too.

magpie direction --type "Small Hours" --font face.woff2 --svg --out lettering
Compare flat, arch, wave and waist lettering as self-contained SVG paths. Use up to four
--type titles, one --weights value (default 800), one --tracks value and an optional --ink HEX.
Check spacing, fine strokes and the font licence. Keep the words accessible in the page.
To draw your own space instead, put the top and bottom SVG paths in reading order.
  --shape 'M0 60 Q300 -60 600 60 / M0 160 Q300 80 600 160'
Repeat up to four times. Each result keeps your drawing coordinates and corresponding path points.

${typeOptions.usage}`, {multi:['take','crop','shape',...typeOptions.flags.multi],bool:['board','art','svg','live',...typeOptions.flags.bool]})
