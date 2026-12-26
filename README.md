# magpie

**Study a real site, borrow a design idea and test it in your own build.** Magpie is a CLI for people and coding agents. It works from a shell or a stream of JSON requests. You supply the brief and the judgment.

[Install](#install) · [Agent guide](skill/design.md) · [Complete workflow](docs/DESIGN.md) · [Benchmarks](bench/README.md)

## Start with reference, direction and review

| Task | Command |
| --- | --- |
| Save a responsive study | `magpie reference https://example.org --as print --stops 40 --board` |
| Compose your own picture and title | `magpie direction print --art rose.jpg --type "Rose" --font display.woff2 --out studies` |
| Compare editable ideas with the source | `magpie review studies/rough.html --ideas --ref print --mobile` |
| Put a new sketch beside an earlier journey | `magpie review rough.html --against TOUR` |
| Try your words in the measured space | `magpie direction print --type "Summer season" --font display.woff2` |
| Measure the gap between two points in a saved frame | `magpie reference print:1440 --at 260,334 --at 254,540 --board` |
| See what a cut costs | `magpie review :5173 --edit --cut .banner` |
| Follow a complete local site | `magpie review :5173 --route / --route /work --ref print --mobile` |

Substitute your URL, local files, selectors and routes. Open the image paths it prints. For a small machine reply, append `--fields board` to the sketch comparison. Add `--trace --fields board,map` to include the layout map. Use `magpie help review` for options, `magpie guide` for the design process or `magpie help all` for the full command list. Existing command names work in scripts. You can also put shared options first, as in `magpie --home .work --fields board direction print --board`.

If someone has already collected the references, start with `magpie guide --board`. This prints the guide with the actual sheets from the project. Pass up to four saved names to select studies, as in `magpie guide print studio --board --fields boards`. It works offline and includes the saved scroll positions.

## Start with the thing someone gets to do

For a plant guide, try choosing a tree by its leaves. Use photographs you own or have permission to use. Give each photo its name, in order.

```sh
magpie direction print --art ash.jpg oak.jpg --type Ash --type Oak --font display.woff2 --out trees
magpie review trees/rough.html --ideas --mobile --keep spread
```

Open the first two sheets, then `trees/spread.html`. Try a name or picture and use the arrow keys to change your choice. The file includes two starting selections. Keep the first for the site. Edit its CSS and compare the actual page to the study.

```sh
magpie review trees/rough.html :5173 --ideas --mobile
magpie review :5173 --flow '[{"route":"/"},{"click":"[data-scene=first] label:nth-of-type(2)"}]' --mobile --full
```

Supply your own steps and selector. If the product is a saved image, add `{"download":".save"}` to the flow. Check the result someone keeps. Try `--panel 3 --goal "Choose a tree"` to prepare independent critiques. Reviewers supply the judgments. Magpie keeps the assignments private and checks the returned ballots with `magpie decide RUN`.

## Redesign a site without losing the original

Save the result of a real choice before you change the code. For example, this visitor opens a shop and chooses a print. Adjust the selector for your build.

```sh
magpie review :5173 --mobile --flow '[{"route":"/","label":"cover"},{"click":".print","label":"chosen"}]' --fields id,board
```

Draw a different way to choose. Keep fonts and images in the sketch folder or its subfolders. In a local `rough.html` put the opening in `<main data-idea="fold" data-scene="cover">` and the chosen design in a second main with `data-idea="fold" data-scene="chosen"`. Use the returned tour ID in place of `TOUR`.

```sh
magpie review rough.html --against TOUR --fields board
```

Only the sketch runs. The app can be closed. Try a new arrangement and repeat the second command. You can pick just one scene, use `shot-2` for the second captured stop, or add a second idea with the same scenes. A download step shows the rendered file. For a blind comparison, replace `--fields board` with `--panel 3 --goal "Choose a print"` to get the packet paths. When the new build is ready, run the original flow again to check the interaction.

[See an example](bench/design/REDESIGN.md) where the visitor’s pattern becomes the endpaper of an open book. Compare the sites, the drawings people saved and the cost of revisiting both designs.

## Work with scanned illustrations

For a single, connected illustration on pale paper, try `magpie direction --art scan.jpg --ground paper --out studies`. This estimates the colour and uneven lighting of the page and finds the main connected drawing. Compare it at full size with the original, especially thin strokes, enclosed white space and details separated from the main subject. Add `--svg` for editable single-colour artwork. Use licensed scans, keep the source and retain the credit.

## Let one drawing do the work

Try a structural change across a pair of real choices before you build the page. For example, a diagram can be a legend next to the controls or it can be the control.

```sh
magpie review study.html --vary form=legend,inside --states choice=a,b --mobile
```

Your local HTML supplies the artwork and responds to the settings. Use CSS such as `html[data-form="inside"]` or read `new URLSearchParams(location.search).get("choice")`. Open the returned sheet to see all eight frames. You can add one more axis, such as `--vary scale=.7,1,1.4`. Keep to 24 frames including widths. Each render starts fresh. [Work through a drawing](docs/DESIGN.md#try-a-drawing-at-several-settings) with live lettering.

To see whether an alternative holds up beside the work you studied, include one or two saved frames.

```sh
magpie review study.html --vary form=legend,inside --states choice=a,b --mobile --ref print --ref studio@40
```

Open `lineup` for a row at each shared width. It shows each study and a column for each value of the first `--vary` setting. Other settings and the visitor choice stay at their first value here. The main `board` keeps every combination. No additional visits. The report includes the overlap in contrast distribution between alternatives. A similar distribution can be intentional. Use this to inspect where the visual weight sits. Judge the idea from the actual drawings.

Keep the v- ID and your favourite number. Compare the untouched original to another alternative or the finished journey from disk. Match visitor choices by label, or use `--pair` to count the saved stops on each side from one. Magpie puts the actual downloaded image beside your sketch.

```sh
magpie review v-ABCDEF:2 --against v-ABCDEF:1 --fields board
magpie review v-ABCDEF:2 --against TOUR --pair 1,4 --pair 2,5 --fields board
```

## Draw with pressure

Run `magpie direction --live --out drawing` for a sample sheet and a standalone module with three drawing functions. Use the same marks in a page and in a download. Everything runs locally without a font, browser session or additional library.

```js
import {stroke,hatch,follow} from './drawing/ink.js'

const line = [[10,60,0],[80,30,1],[140,55,.6],[200,10,0]]
const gesture = stroke(line,{width:24,rough:.7,dry:.4,seed:7})
const cuts = hatch((u,v)=>[200*u,100*v+15*Math.sin(u*6),Math.sin(Math.PI*u)],
  {lines:15,width:3})
const positions = follow(line,9)
```

Fill the resulting paths with SVG or `ctx.fill(new Path2D(gesture))`. The third coordinate is pressure, defaulting to 1. You can pass a function of t from 0 to 1 in place of a list of points. `follow` returns evenly spaced positions with `x,y,p,angle,t` including the endpoints. Angles are radians. `dry` splits the nib into bristles. Start with smooth marks. For a detailed shape, calculate the paths once and reuse them. The generated file includes more examples.

## Give the drawing a physical form

The same `direction --live` folder has a second optional module. To get just the mesh, add `--fields surface` with a new `--out` folder. Call it on its own canvas and supply a decoded same-origin image, ImageBitmap or canvas. Keep a flat original for print.

```js
import {surface} from './drawing/surface.js'
const view = surface(canvas, artwork)
const {width:w, height:h} = canvas
view.draw((u,v) => [w*u, h*v, w*.05*Math.cos(u*6)])
```

Map the unit square into canvas pixels. Positive z comes towards you. The default camera is orthographic. A second argument to `draw` can set `{distance:3*w, light:[-.6,-.4,.7], strength:.5}`. Keep objects between the near and far planes. Set `{columns:32,rows:20}` in the third argument to `surface` to change mesh resolution. A flat mesh preserves the original colours. A curved mesh uses its surface normals for the lighting.

Call `view.paint(artwork)` after changing the texture, then draw again. After resizing the canvas, update the dimensions and draw. This uses WebGL 2. Where it is unavailable, `view.live` is false and draw paints the flat image across the canvas. Check that fallback at its actual aspect ratio. Keep real text, controls and an accessible description in the page. Redraw only when necessary, respect reduced motion and call `view.dispose()` at teardown.

## Check the ink where two letters meet

On a measured review of a sketch or local journey, open `spacing.webp` if present. For touching letters the sheet shows the actual page crop, the glyphs at measured positions and an experiment with more space. Red marks shared ink. The em value describes the shift of that pair. Test it at page scale with `--try` since a whole line may reflow.

```sh
magpie review :5173 --route / --mobile --fields board,spacing
magpie review :5173 --sheet --mobile --try 'space=h1 { line-height: .96 }'
```

A separate check looks for text crossing the side of a button or painted container. The sheet shows the crop, a magnified detail and the measured edge in red. The page itself may still fit perfectly. Inspect the result before changing your layout. This uses browser text ranges and skips some transformed, scrolling and deliberately truncated content.

The letter comparison samples large Latin letters and digits in the visible DOM. It can miss transformed text, custom font settings, drawn letters, mixed sizes, shaping and collisions outside the sample. A deliberate join may be right. Fast board-only previews skip text measurement.

## Draw the space for a title

For a circus poster we wanted the word to hang from the silks in one scene and support an acrobat in another. Draw the upper and lower edges in SVG coordinates, separated by a slash. Supply your own licensed font.

```sh
magpie direction --type Somersault --font display.woff2 --svg --out lettering \
  --shape 'M10 0 Q500 245 990 0 / M10 247 Q500 280 990 247' \
  --shape 'M10 124 Q500 -122 990 124 / M10 265 Q500 110 990 265'
```

The two SVGs share path points. Try switching between their paths in the same viewBox. Keep an accessible name and respect reduced motion. Watch a real transition with `magpie review :5173 --flow '[{"click":".next"}]' --mobile --live 800`. If the recorder catches a distinct intermediate frame, open the film it prints.

## Build from two references

Suppose you like the space around the type on a specimen page and the way a product site crops a photograph on phones. Bring those choices into the same view.

```sh
magpie guide
magpie reference https://neuemontreal.com --as print --wait 6000 --stops 40,85 --board
magpie reference https://faunarobotics.com --as studio --wait 5300 --stops 40 --board --crops
magpie direction --take type=print --take layout=print@40 --take media=studio@40 --board
```

Open the pictures. Name the relationship you want to try. Write your own markup, imagery and type. On a local app, see how the result holds together from the landing page to the decision.

```sh
magpie review :5173 --route / --route /work --route /estimate --ref print --track choices=.option --mobile --live 1200 --crops
magpie direction --take type=print --take media=studio@40 --against TOUR:2 --board
```

Replace `TOUR` with the printed run ID. The second command compares the second recorded view with the sources at matching widths. Inspect any place where the design changes in opposite directions on a phone. Open the crop sheets to see which parts of your images still fit. Keep a difference if it helps your visitor.

Use `review --flow` to test a filled estimate or an edited order. Use `review small.html --bind title=h1 --widths 390` for reading order and clipping. With `--mobile`, a single file opens a comparison sheet and a running app starts a journey. Use `--track title=h1` on the journey to follow an element. For a promising sketch with a fixable flaw, try `magpie review a.html b.html --try repair.css --mobile`. It shows both originals and the second sketch with the CSS applied. For a blind comparison, give `review --panel 3` two or three builds. Sketch reviewers can choose which idea to develop separately from which execution works today. [Walk through a complete example](docs/DESIGN.md).

## Keep a reusable decision

For a single effect, try `peel` to isolate a painted layer or `sequence` to follow a transition. To trace a decision through the actual CSS, follow the [section study](#an-example) below. You can keep the result as a **move** with

- a claim about what the decision causes, and where it stops working
- a small runnable example with invented content, and settings you can turn
- a picture of the same page with and without it

![The same page with and without one decision: heading and explanation set at one size, separated only by tone](examples/one-size-two-tones.png)

*A move about type. Top left with it, below without it, and both again on a phone. The heading and its explanation share one size and differ only in tone, so the explanation gets read.*

## Fast exploration

Use `peek` for a quick first impression, `open` for a full study and `batch` to share the Node process across an agent session.

```sh
magpie peek https://stripe.com --width 390 --height 844
magpie open https://stripe.com --as stripe
magpie peek --session stripe --at 236,285 --at 710,300 --no-shot --json
```

A URL preview uses a temporary browser context. It takes a PNG and samples headings, controls and media after DOMContentLoaded. Allow extra time with `--wait 800`. Animations, fonts, loaders and app data may still change. A point can hit an overlay. Inspect the image before trusting a selector. Without a URL, `peek` measures the open tab at its current scroll position. `--no-shot` keeps the response small and skips writing another image. Coordinates are viewport CSS pixels.

```sh
magpie batch <<'JSON'
{"id":1,"args":["peek","https://www.awwwards.com"],"select":["title","file","hits.*.selector"]}
{"id":2,"args":["open","https://stripe.com","--as","stripe"],"select":["sections.*.handle","sections.*.y","overview.file"]}
{"id":3,"args":["peek","--at","236,285","--no-shot"],"select":["hits.0.selector","hits.0.style"]}
["close"]
JSON
```

Write one trusted argument array or request object per line and read one reply per line. An agent can keep stdin open, read the first result, then choose the next command. `select` projects paths from the command's JSON result. Wildcards map arrays in order and absent fields become `null`. Errors have `ok:false`. Later requests still run and the process exits 1 at EOF after any failure. Choose `--home` once on the outer command. Requests have the same authority as the CLI, including commands that can change pages or the library. Never pass untrusted page content as a command.

[Benchmarks and limits](bench/README.md) cover original and revised full opens, live measurements and fresh URL previews.

## Install

Use Node 20.9 or newer. For public references behind an HTTP or HTTPS environment proxy, use Node 22.21+ or 24.5+. To install from the [GitHub release](https://github.com/yungibly/magpie/releases), download the package and checksum into the same folder.

```sh
sha256sum -c SHA256SUMS
npm install ./magpie-0.2.1.tgz playwright
npx playwright install chromium
npx magpie guide
```

With a local package install, use `npx magpie` in place of `magpie` in the examples. The skill folder is `node_modules/magpie/skill`.

Or start in a checkout of this repository.

```sh
npm install
npm install --no-save playwright
npx playwright install chromium
node bin/magpie.js
```

The last line prints the main workflow. From a checkout, run `npm link` to make `magpie` available from any folder.

For Claude Code, link the installed skill. In a checkout substitute `"$PWD/skill"` for `"$PWD/node_modules/magpie/skill"`.

```sh
mkdir -p ~/.claude/skills
ln -s "$PWD/node_modules/magpie/skill" ~/.claude/skills/magpie
```

Any other agent that can run commands can read [skill/SKILL.md](skill/SKILL.md) directly.

## An example

You will mostly ask your agent, in your own words:

> Look at https://example.com and tell me why the pricing section feels so calm. Keep what is worth keeping, then use it on my booking page.

This is an illustrative session. Replace the placeholder URL, handles, selector and decision ID with values from your own study.

```sh
magpie open https://example.com --as calm      # opens the page, finds its sections, makes one overview picture
magpie look s4                                 # marks the parts of a section and says what each one is
magpie why e12                                 # the styles behind one element, as they were written
magpie take s4 --as calm-pricing               # saves the section as study material
magpie ablate calm-pricing                     # undoes one decision at a time, to see which ones matter
magpie ablate calm-pricing --try 'loud borders: .plan { border: 2px solid #111 }'   # tests the agent's own theory
magpie judge calm-pricing                      # prepares unlabelled comparisons
# Inspect the pictures and write answers.json as shown in magpie judge --help.
magpie judge calm-pricing --answers answers.json
magpie act e12 hover                           # what changes on hover, focus or click, and with which timing
magpie motion s4                               # what moves while the page loads and scrolls, as a recipe to rebuild
magpie sweep s4                                # the widths where a section changes, and the rule in between
magpie canvas s1                               # animated artwork: reads its shader and undoes one control at a time
magpie move new moves/quiet-price --from calm-pricing:d3   # d3 is one of the decisions ablate found
# Edit the demo and fill in its JSON file before adding the move.
magpie move add moves/quiet-price.json         # checks the example, takes the two pictures, stores it
```

The `--try` step is the one that teaches most. The agent writes down why it thinks a section works, removes exactly that, and looks at what is left. Good-sounding reasons often turn out to be wrong: on one page the headline seemed to blend into the artwork because of its blend mode, but undoing that changed almost nothing. What did it was the layering, with one copy of the words under the artwork and one over it.

From the checkout, import the starter moves and use them in a new design.

```sh
magpie move add examples/moves/*.json
magpie find "make the main action obvious" --sheet
magpie mix "a booking page for a small workshop"           # lists the moves there are, to choose from
magpie mix --colour spend-the-accent-once --composition one-off-centre-line "a booking page for a small workshop"
# After building the page, compare it with the sections you saved.
magpie similar booking.html
```

`find` searches your moves. `mix` combines the ones your agent picks into one brief for whoever builds the page. It points out where they pull against each other, warns when more than two come from the same website, and puts them on one page together to see whether anything breaks: a picture that ends up over the headline, text that can no longer be read, or words that disappear too soon while the page scrolls. `similar` compares the finished page with everything you studied and says whether it is inspired, leaning, or too close, and what to change. One drawing, photo or icon set taken from a source is too close by itself, even recoloured or resized.

**Your taste matters most.** When you save something, say why you liked it (`--note "it feels like a printed ticket"`). Your reason stays with the move, helps it come up first when an agent searches, and is meant to outrank anything the tool measures.

## Does it lead to better pages?

In the [latest study](bench/design/STUDIO.md), we followed four commissions from their first sketches to the results people keep. A circus programme by GPT-6 Luna and a butterfly guide by GPT-6.1 Terra won every comparison against both controls on craft, restraint and overall preference after additional development. A separate reviewer panel preferred a promising sketch for development even though a different drawing looked more finished. Initial builds were mixed. The study includes the losses, the extra critique and a script to recalculate the results.

In an earlier [four-client comparison](bench/design/CRAFT.md), the revised workflow won **11 of 12 restraint votes** against browser tools and 11 of 12 against earlier Magpie. It split overall preference 6–6 against browser tools and lost 2–10 to earlier Magpie. It missed the craft goal. All twelve complete sites passed their functional checks. In one gift shop, the cleaner page left the visitor's greeting out of the gift preview.

We changed the guide, added ways to inspect work at the point of choice and ran follow-ups. The comparisons used one build per condition, extra design instructions and reviewers from the same model family. They tell us where to look when reviewing a design. See the [previous study](bench/design/SITES.md), [paired timings](docs/PERF-ART.md) and [reference capture tests](bench/design/README.md).

Earlier experiments asked whether handing an agent references would improve a design from a brief.

- **Twenty pages** from four briefs, ranked by six agents who did not know which was which. Pages made without any reference came out best. Moves did no better than clean code.
- **Three homepages** from one brief, shown unlabelled to one person: from the brief alone, with screenshots of an admired site, and with those plus its type scale, spacing and colours as magpie measured them. The one from the brief alone was picked.
- **Three animated ribbons**, compared the same way: all three looked good, and only the one from the brief alone had a convincing end to its cloth.

Those tests were small, and one model built everything. If you already have a reference in mind, give it a specific job. Test the change against what a visitor needs to do.

## What it will not do

- **Judge beauty.** magpie measures how much a decision changes, never whether the result is better. That takes eyes, yours or your agent's.
- **Copy for you.** A move is refused if it carries over phrases, distinctive class names, pictures, drawings or fonts from the section it came from. Pages you capture are private study material and stay out of git.
- **Promise you are in the clear.** `similar` catches copied words, pictures, icons and code, and a look taken from one source. It only knows the references you saved with `take`, and it says which ones it left out and what it could not measure. A section of only a few parts, such as a list of three short rows, is too little to recognise a layout by. It compares what a page loads, so it cannot judge canvas, video or the overall idea, and a picture that was cropped hard or redrawn by hand can slip past it. So can a layout that was mirrored or given other column widths. It is a second opinion, not legal advice.
- **Get past closed doors.** It does not log in, and it does not disguise itself. Some sites turn it away, and it says so.
- **See everything.** It waits for pictures that arrive late and names the sections that still look unfinished, but it can miss some. Some embedded frames can be photographed but not read. `magpie canvas` reads most WebGL and 2D canvases, but not how their 3D models and pictures were made, and it lists what it could not try. Timings written in CSS are exact. Motion driven by a script is estimated from the frames it saw, and on heavy pages `magpie motion` gives a range or says that it cannot tell.

It is young. Expect rough edges, and expect the commands to change.

## Where things are kept

Everything lives in a `.magpie` folder in the directory you run it from (or wherever `MAGPIE_HOME` points). `moves/` is meant to be shared. Open pages and captured sections are ignored by git automatically.

Saved reference studies, tours and reviewer packets live under `refs/.design/`. They can include private screenshots and page text. Keep them local. Share only the intended reviewer's folder with permission.

Run `magpie close` when you are done, to shut the browser it keeps open. It also closes by itself after half an hour of quiet.

## Working on magpie

`npm test` runs the tests. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the pieces fit together.
