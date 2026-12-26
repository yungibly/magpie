# Designing from web references

For an existing site, try the whole task first. Put the opening next to the result of a real choice. Could a visitor predict what they would get? In a print shop, open the actual download with a long name on it. If the name disappears into the illustration, improving the margins of the gallery can wait.

Start a new design with the hardest thing to get right. Compose that personalised print. Then ask how the opening could make someone want it. One reference might suggest how to let the print fill the page. Another might show how to keep three editions easy to compare on a phone.

Run `magpie guide` for the working instructions an agent can follow. All commands have `--help` and `--json`. The examples below use an imagined print shop served at `http://localhost:5173`. Substitute your own routes and selectors.

## Study something specific

```sh
magpie reference https://neuemontreal.com --as print --wait 6000 --stops 40,85 --board
magpie reference https://faunarobotics.com --as studio --wait 5300 --stops 40 --crops --board
magpie reference
magpie direction print@40 studio@40 --board
```

The browser visits each width in a fresh context. Default widths are 1440 and 390 CSS pixels. Pass `--widths 1440,768,390` for another breakpoint. Check the images before using the numbers. A carousel, loader, permission prompt or late font can change everything. The waits here allowed two particular intros to play. Revisit with a new name if needed.

A stop normally means a percentage of available document scroll, sampled in order during the same visit. `print@40` identifies that stop in both widths, wherever the document landed. Inspect `requestedY` and `offset`. When there is no meaningful page range, Magpie looks for a large scrollable pane at the centre. It records the pane’s requested and actual positions under `capture.travel`. Lazy loading, snapping and virtualization can put different content in the two pictures.

Some sites use a wheel gesture to turn an object or advance an animated scene. The document can stay at zero the entire time.

```sh
magpie reference https://www.agrumeafarm.it/en --as orchard --wheel 2800 --stops 35,100 --board
magpie direction orchard orchard@35 orchard@100 --board
```

This sends 980 CSS pixels of wheel input at the viewport centre, then another 1,820. `capture.travel.sent` records cumulative input. It cannot tell you how far an object moved, whether time drove the transition, or what fraction of the site you saw. Check the images. Magpie flags exact duplicates. For arbitrary pointer placement or a recording over time, use `sequence --wheel`.

If a lazy block moves the scroll anchor, Magpie retargets the stop once and records the original position in `capture.retarget`. A final miss over 24 CSS pixels, severe shrinkage, motion during capture or a large reflow blocks `direction --against` at that width.

When a scripted site fills a single screen with a canvas and has substantial text in the page but none visible, Magpie allows up to 18 seconds for the lettering to arrive. It waits briefly for the text count to settle. A moving background can appear long before a title. Check any “No visible text yet” warning against the picture, especially on a busy machine. A purely visual opening may be intentional.

For the largest jump on a scripted public page, if it spans over three screen heights, Magpie also takes an early picture during the usual settling time. It can recover the target in that same visit if the document collapses or the requested percentage shifts by more than a viewport as the document shrinks. Look for `capture.recovery.sameVisit`. For a remaining collapse with a script error or unstable position, Magpie tries one fresh visit per affected width. A replacement is marked provisional on the board and in warnings. It retains the original geometry and error count in `capture.recovery`. Open `settledImage` to inspect the failed pixels beside the early view. If the retry itself has script errors, Magpie uses it only for a known miss when the requested and recorded scroll positions and all three page heights agree with the original target within 24 pixels. No change of URL, moving viewport, reflow, flat frame or scrolling panel is accepted. Local pages and wheel studies never trigger this second visit. You can also take a single early frame explicitly with `magpie reference https://stripe.com --as stripe40 --stops 40 --early`. Check for missing media, typography and effects before relying on it.

```sh
magpie direction --take type=print --take layout=print@40 --take media=studio@40 \
  --goal "Compare runs without losing the unit price" --board
magpie direction --take palette=studio --crop studio=10,15,70,55 --board
```

Study names and source images remain local. These remixes run offline. A crop uses x, y, width, height as percentages of each viewport. The output points to the cropped images. Pixel coordinates now start at the patch. Choose which relationship to try, which details to leave behind and what would count as a failure.

| Field | What to look for | Common trap |
| --- | --- | --- |
| `type` | Largest measured lettering, its line height, tracking, split pieces and ratio to smaller type | A wordmark can be drawn in an SVG or canvas. A large heading can sit under another layer. |
| `layout` | Contrast across thirds, low-detail area and the largest contiguous quiet rectangle | Quiet pixels can be part of a photo. Contrast is an estimate of local variation. |
| `media` | Largest visible media boxes, their clipped bounds and area relative to the viewport | Backgrounds and stacked elements can give the same box very different visual weight. |
| `palette` | Approximate color shares and centers from the rendered frame, including images | A color covering 1% of the screen might be the most important one. |

### Check what actually changed

The sketch summary shows the pictures, changes in controls and warnings. Use `--fields rows` for the full counts. The `display` value is the largest sampled CSS text size. A huge illustrated wordmark can leave a 22 px paragraph as the largest measurable text on the page.

The `img-stretched` check compares geometry. A square SVG can keep a perfect circle inside a wide image box. Compare the subject with the source before changing its fit. Similarly, check what is visible when the boxes of tilted images intersect. An edge of the box may be transparent.

### Check competing focal points

`magpie review --ref print --map` works offline without a browser. Open each contrast map next to the original. Saved studies and local reviews use the same color samples over white. A bright area can be an edge, a line of text or fine texture. Only the picture can tell you which. Inspect `layout.hotspot` and the optional `layout.alternate` in `direction` or the corresponding `contrast` fields in a compact review. A second patch is shown when its local contrast energy is at least 95% of the strongest and their centers are more than one patch width and one sixth of the shorter viewport dimension apart. A tiny difference in rendering can reverse their order. Where do you actually want the visitor to look?

### See where the image is cut

Use `--crops` when saving a reference and on a local tour. A crop record explains the image's CSS `object-fit` and `object-position`. Its `visible` rectangle is x, y, width, height in percentages of the source. For example, `[37.5,0,50,100]` means the middle-right half of the original photograph fits. When measurable, `objectRect` gives the signed x, y, width and height of the fitted image inside its content box in CSS pixels before transforms. A local tour prints a sheet with the yellow frame over the source at left and the fitted result at right. Grey gutters show unused box space. Look for a feature the copy asks someone to notice. Does the frame still show it?

Magpie considers up to six loaded `img` elements per viewport, ranked by intersecting box area. These measurements describe the image inside its own box. Compare with the page screenshot for masks, ancestor clipping, transforms, overlaps, motion or a replacement image from `srcset`. SVGs without explicit dimensions can have fallback sizes. CSS backgrounds and canvas scenes have no such box.

On a local journey, open the `art` sheet first. Each row begins with a source preview, followed by the actual pixels around that image on the page. Step numbers include skipped actions. Look at the same detail across screens, what the type covers and what a mask or a filter costs. Check the original viewport too. Each tile is scaled independently. Identical preview pixels share a row and duplicate thumbnails are omitted.

```sh
magpie review :5173 --route / --route /shop --mobile --crops --fields board,art
```

Try `--full --crops` for a catalogue that stacks on a phone. Check the bottom entry as well as the first. A tile marked `page` comes from the full screenshot. The separate crop diagrams and numerical rectangles still describe the viewport. Magpie does not scroll to force lazy content to load.

The sheet uses up to six eligible images at each step, including images inside inline SVG. With `--full` it takes up to twelve, giving priority to images fully in view. It samples rectangles at least 56 CSS pixels per side at normal viewport scale, with at most 18 rows. Canvas, CSS backgrounds and inaccessible images can be missing. SVG source previews use the image element's declared size. The SVG tile covers its enclosing SVG viewport. Artwork outside that area may be missing. Keep these files private.

For a local image with a simple rectangular crop, `inView` reports estimated source percentages after clipping by the browser viewport and ancestor boxes when they differ materially from `visible`. It can account for a positive CSS zoom or scale. Estimates are omitted for ambiguous geometry, rotation, masks, borders or padding. Rounded edges and overlapping paint still require inspection. A missing estimate does not guarantee a clear view.

A public study records only geometry for this check. A local sheet reuses decoded images without extra requests and skips previews the browser cannot read. The tour warns if the image geometry changed during the screenshot. With crop data on both sides, `direction --take media=studio@40 --against TOUR` also compares the share of the largest image retained.

### Measure the relationship between two points

Open an original image at native size. On the saved screenshot, choose a point inside the headline and one inside the first action.

```sh
magpie reference print:1440 --at 260,334 --at 254,540 --board
magpie reference print@40:390 --at e12 --fields 'points.*.rect,points.*.type'
magpie reference https://stripe.com/ --at 260,334 --effects layer,ink --wait 3600
```

The first two commands work offline. For two to eight points, `gaps` reports the horizontal and vertical space between successive visible rectangles, edges aligned within one CSS pixel and the first type size divided by the second. A zero gap includes overlapping projections. These measurements use box edges. For the distance between painted strokes see `peel --near`. Box IDs are specific to a saved frame. An exact ID selects that box. A coordinate prioritizes small text, media and controls and includes the enclosing heading, link or button where the saved hierarchy supports it. Check the numbered overlay and `alternatives`, especially for overlapping layers. Coordinates belong to the original, unscaled frame.

The last command visits the explicit URL and runs the same experiment as `peel` on one point. On a Stripe visit, `h1` matched multiple elements. The visible heading contained inline fragments, including one that covered only its last three lines. Picking its second line identified a shared left edge with the action, a 40 px vertical gap and a 3× size ratio. The paint experiment on a fresh visit found the same 1018 × 221 px heading area. It also reported moving content. A new visit can change the layout. Check the original frame before trusting the result.

For an element whose appearance is hard to account for, mute and restore layers around it. Or sample a scroll, hover or animation. Network and animation timing can vary between runs.

```sh
magpie peel https://neuemontreal.com --at 350,420 --wait 6000 --out lettering.json
magpie peel :5173 --selector h1 --against lettering.json
magpie sequence https://animejs.com --scroll 900 --steps 6 --interval 200 --wait 3500
magpie sequence https://www.21hrs.space/ --width 390 --wait 9500 --scroll 1200 --wheel --at 195,422
```

`peel` compares actual pixels after local changes to the rendered page. Open the evidence when the result is uncertain. `sequence` records frames and differences. For authored CSS and the original move library, use `open`, `look`, `why` and `take`. A handle such as `e12` belongs to the capture or open session that produced it. `reference` does not add a move or include a page in `similar`.

For a virtual scene or nested scroll panel, use `--wheel` with `--scroll` to send actual wheel input. `--at` chooses where it lands. A script can react without changing the document scroll offset. The recorder also selects wheel input automatically when the document has no room to move or only a few stray pixels for a long gesture. Compare the initial frames at rest with the later frames and use the recorded timestamps.

To aim inside a panel, try `magpie sequence :5173 --scroll 600 --wheel --selector .results`. The first match needs an exposed area inside the viewport. Without a scroll distance, the selector triggers a hover.

## Work with your own photographs

For a short title that needs to work without a webfont, make lettering studies. Try the actual words in context before committing to a treatment.

```sh
magpie direction --font display.woff2 --type "Small Hours" --type "Night walk" \
  --svg --weights 750 --tracks=-.02 --ink '#152237' --out lettering
```

Chromium shapes each title as a whole. Magpie traces the rendered ink and draws four versions in self-contained SVG paths. There is no font in the exported drawing. The outlines are approximate, particularly on fine strokes and long words. Inspect the flat setting alongside the arch, wave and waist versions at their actual display size. Supply one font, one weight, one tracking value and at most four short single-line titles up to 42 characters each. Platform fallback is rejected. Use in accordance with the font licence. Keep text for reading, search and accessibility. An image alone needs an accessible name.

An illustration can leave a space with curved edges. Draw its top and bottom separately in the coordinates of your SVG. Fit the actual title to that space. A second pair can show a different state of the same object.

```sh
magpie direction --type "Night Post" --font display.woff2 --svg --out titles \
  --shape 'M0 60 Q300 -60 600 60 / M0 160 Q300 80 600 160' \
  --shape 'M0 0 C200 0 250 180 600 40 / M0 160 C200 40 400 290 600 160'
```

The two edges go in reading order. Separate them with `/`. Supply up to four `--shape` values in place of the standard treatments. Magpie pairs points at equal fractions of each edge's length. Avoid crossing curves and very tight bends. Check the counters and joins. In a larger drawing, copy the `path` with its even-odd fill rule and set the ink. The coordinates match the original space. Different shapes of the **same** title in a single run have corresponding path points. That lets you interpolate the `d` attribute inside one shared viewBox. Check intermediate positions and respect reduced motion.

Try one or two images from the project. Put a treatment beside the original before building around it.

```sh
magpie direction --art photos/dancer.jpg photos/stage.png --ink '#ea3016' --fields board
magpie direction --art photos/dancer.jpg --ink '#ea3016' --out public/plates
magpie direction --art photos/dancer.jpg photos/stage.png --svg --out public/prints
```

If the photographs need to work on a pass, a small control or a printed page, try --svg. It produces one-colour, self-contained SVGs from project images. Open the proof and compare both treatments with the original. The mark smooths the contour. The hatched version varies the width of diagonal cuts with the light. Each uses a single compound path with an even-odd fill. Change the root fill to recolour. Preserve the viewBox and fill rule when using the drawing inline. Keep attribution and use only images you have the right to adapt.

The tracing grid is 490 samples along its longest side. The art is intentionally simplified. Inspect the forms at their intended size for lost details, merged shapes and isolated flecks. Empty treatments are skipped. If both are empty, try a tighter crop or a photograph with more contrast. A visible marking used to identify an animal may disappear in one ink. Keep the original where that matters.

For WebP open the board. The first column shows the source. Next are a possible cut, continuous ink and a halftone. Try the ink on coloured paper, or layer the photograph through a headline. Keep the original if it has the better silhouette or expression.

This runs offline. Use one to eight still JPEG, PNG or WebP images you have permission to use, up to 24 MiB and 36 megapixels each. The board alone skips file generation. A regular run saves WebP files in the review folder. With `--out`, assets go directly into a **new** directory under an existing parent. JSON gives the file paths and crop [left, top, width, height] after orientation and resizing to a maximum edge of 1800 pixels.

A mostly uniform border suggests a colour to remove. Only matching pixels connected to the edge can be lifted. Existing transparency takes precedence. Use `--ground '#eee'` for a known background or `--ground keep` to keep the entire frame. Ink reverses on a dark removed ground. A cut is omitted if no ground or transparency was found, and solid ink needs no screen. Inspect hair, shadows and similarly coloured clothes at full size. The tool cannot tell a subject from a backdrop.

### Try the artwork as a control

When people choose between objects, put the words and pictures to work. Give each local image its own name in order. The studies here are optional.

```sh
magpie direction print studio@40 --art ash.jpg oak.jpg yew.jpg --type Ash --type Oak --type Yew --font face.woff2 --out studies
magpie review studies/rough.html --keep spread --mobile
```

Open the comparison. In `index`, selecting a name brings a picture forward. In `spread`, the pictures are the choices and the selected one opens up in place. Both studies have native radio inputs. Try Tab and the arrow keys, then touch. A pair of examples in each sketch starts with different choices, so the proof shows both ends of the interaction. Keep one instance when adapting the HTML.

Choose two to six images and distinct one-line names up to 40 characters each. Name widths use the project's actual font. The first study supplies the palette. The last study's contrast offsets set the tilt of the index pictures at each orientation. Inspect silhouettes and labels, especially long names on small phones. Use `--ground keep` if the original crop is stronger. The sketches are starting material. Wire your project's data to the inputs and keep asset licences.

### Put artwork and type in the same frame

Before a new site's first page, try the project name with two or three pictures in a display face. Set aside a private working folder, outside the site you will ship.

```sh
magpie direction print studio@40 --art acrobat.jpg silks.jpg --type 'SOMER|SAULT' --font headline.woff2 --out studies
magpie review studies/rough.html --ideas --mobile --ref print
```

Open the first sheet for the arrangements, then the second to compare them with the photographs. The three rows ask different questions.

* Does crossing the subject with type produce a stronger silhouette? Read the whole word, especially at small sizes.
* Does the line of type follow the gesture of the photograph? Move the curve and subject in the SVG until they relate.
* Can type and art fit together without one swallowing the other? With one isolated subject, look at `fit`. With multiple photos, or without a usable silhouette, look at `sequence` to see how a repeating subject changes a collection.

Try `magpie direction print --art acrobat.jpg --type 'Open\nAir' --font headline.woff2`. Magpie shapes the lines in your font and samples their ink and the subject on separate 128 × 128 grids. It tries the title against the picture from opposite sides, using the last study’s largest visible text box as one position cue. For a subject cut off by the original frame it favours that edge and may restore the background colour. Check both the art and the title for detail lost in the fit, particularly fine lines and objects barely touching. The algorithm sees silhouettes, including shadows and stray marks. It cannot tell which detail matters. Use `--ground keep` for the intact photograph.

`rough.html` has an editable pair of SVGs for each idea at 1440 × 900 and 390 × 844. Compare your own alternatives by changing their markup. Any part may be the seed of the project. A poster alone cannot tell you how the rest of the site should work.

The first saved study supplies colour samples, with defaults for missing contrast. The last supplies the rhythm of the sequence. Magpie divides the image into thirds along its longer axis and measures the centre of local contrast in each third. It uses those offsets to shift and turn the pictures. Large measured lettering near the top can put the title first. JSON shows the sampled widths and offsets. No study pixels, site fonts or page markup enter the sketch. With a single study it supplies both cues. Both studies are optional.

Use one short title and one local font. `|` splits a word across lines. `\n` separates words. Use `--weights 600` for another weight. `--out` copies the font, local WebP assets and sketch to a new folder. Keep any licences if you use these assets in your project. Without it the sketch lives with the private artwork. These are rough compositions. Check cropping, reading order and font coverage before reusing anything.

When you change the lettering, Magpie can reuse an unchanged set of photo plates from this project. It checks the source bytes, file order, names, ink, background treatment and image library version, then verifies the private art files before copying them into a fresh sketch directory. Changed or missing files trigger a rebuild. The index contains a run ID and checksums. It does not keep a second set of images. Large sets over 24 MiB of compressed inputs or 48 MiB of outputs skip reuse. The page, font measurements and pictures of the new layout are rendered again.

## Set your own type

```sh
magpie direction print --type "Print after dark" --font Foundry=display.woff2 --font text.otf
magpie direction --type "Print after dark" --type "Open studio" --font display.woff2 \
  --widths 920,342 --lines 1,2 --tracks=-0.035,0 --weights 400,750
```

Use your own licensed fonts. Open the specimen sheet. With a study, the first row shows estimated ink at the largest cluster of display lines. Check that the rectangles correspond to the part you wanted. Measurement combines visible pixels and DOM information. An animated wordmark, a photograph or outlined type can defeat it. The text boxes use the measured width, add 0.22 em of vertical room and allow up to four lines. Override the line limit with `--lines`. With a study, `--widths` selects viewports. Without one, set the text box widths and optional heights yourself.

Read `--json` for breaks, fallback glyphs, ink bounds and the CSS for each fit. The browser tests real font metrics and checks the rendered lines for overhang. Automatic breaks use spaces. Use `\n` for a required break. Two widths with `--clamp` request one set of breaks across both. Use the emitted CSS inside an inline-size container. Verify the three intermediate samples and the final implementation. A conspicuous heading can be smaller than its largest possible fit.

## Compare sketches and test removals

You can use a single HTML file while the composition is still open. Share the words, assets and styles that should stay fixed. Change where the idea comes from.

```html
<meta name="viewport" content="width=device-width">
<style>
  html[data-idea=print] img { width: 90vw }
  html[data-idea=letters] h1 { font-size: 15vw }
</style>
<header>Night school</header>
<main data-idea="print"><img src="etching.jpg" alt="An oak at dusk"></main>
<main data-idea="letters"><h1>Make a mark</h1></main>
<a href="/sessions">See workshops</a>
```

```sh
magpie review rough.html --ideas --mobile --fields board
magpie review rough.html --ideas --mobile --ref print --trace
```

Inside the body, mark elements with two to six short `data-idea` names. Several elements may belong to one idea. Keep groups separate without nesting. Each render sets the name on `html` and hides other groups. Use the same names in the same order at every width. A single visit per width keeps shared assets and state together. For independent scripts, use separate sketches. Sketch groups fit up to twelve pairs and 24 frames including references. Use at most 16 with --trace.

### Try the idea where people use it

A cover can be striking and lead to an ordinary form. Sketch the moment someone has made a choice. Use real content. Then try the opening that leads to it. Put the same scene names on each idea.

```html
<main data-idea="letters" data-scene="result">…</main>
<main data-idea="letters" data-scene="cover">…</main>
<main data-idea="print" data-scene="result">…</main>
<main data-idea="print" data-scene="cover">…</main>
```

This uses the same `review rough.html --ideas --mobile` command. Magpie sets both attributes on `html` during review. It shows one idea and scene at a time in first-appearance order, matching scenes by name, in the same visit per width. With up to three ideas and two widths, read across to compare alternatives for a scene and down to follow one direction. Larger groups wrap after six frames. Each pair keeps its own row in JSON. A panel gives each idea one consistent letter across scenes and widths. Describe the row order in `--goal`. The private names stay out of the panel.

### What made it into the build?

When the drawing has several scenes, keep one idea and compare it with the same moments in the live product. Say the drawing showed a finished print first (`data-scene="print"`), then the entrance (`data-scene="start"`). The real actions go the other way.

```sh
magpie review rough.html --keep fold --mobile
magpie review fold.html :5173 --ideas --mobile --flow '[
  {"route":"/","label":"start"},
  {"click":".choose","capture":false},
  {"download":".save","label":"print"}
]'
```

Read across each row. Did the gesture in the drawing survive the actual choice? Is it still visible on the exported image? The rows follow sketch order. `views[].step` in each live row is the original one-based action number, including skipped steps. This compares viewport pixels and files. Run the journey on its own for DOM details or full pages. Add `--fields board` for just the sheet.

Use one or two ideas plus the running site. Each scene gets exactly one matching captured label. Use `"capture":false` for other actions. The CLI checks this pairing before acting on the running site. You can also add `--panel 3 --goal "Select and save a print"` to compare the ideas and working result blind. The site is called `current` at reveal. Keep this name free. Limit the combined sheet to twelve rows of frames and 24 frames in all.

With `--ideas --fields board` alone, the quick pass skips DOM measurements and writes only the sheet. Omit `--fields` to keep individual images and reports. Ideas can have different controls without triggering warnings about a lost button between designs.

Once you choose a direction, start the actual page from it. Keep assets beside the sketch or below it. A file proof only serves files under its own directory.

```sh
magpie review rough.html --keep letters --mobile
magpie review rough.html letters.html --ideas --mobile
magpie review rough.html :5173 --ideas --mobile --try quieter.css
```

`--keep` implies `--ideas`. For a local static HTML file up to 2 MB it writes a new sibling `letters.html`. It parses the original source, retains shared elements, styles and scripts, removes the other groups and sets `html[data-idea]`. When you use scenes, it keeps all the chosen idea's sections together in source order for you to develop. It leaves the sketch untouched and refuses to replace an existing file. Check the standalone page. HTML gets reserialized, selectors that depend on siblings can change, and scripts may expect the other groups. Runtime DOM changes and form state stay out of the file.

Add a second target to place the working page beside the sketches. Only that page gets `--try`, `--edit` or `--cut`. Check which relationships survived at both sizes. Consider deleting something added during implementation before redrawing the art.

For two or three ideas, you can go straight to an independent review. This loads the sketch once per width. It sends the rendered PNGs to the same blind review as separate files without writing an intermediate copy.

```sh
magpie review rough.html --ideas --mobile --panel 3 --goal "Choose a workshop"
```

Give each reviewer only their folder. Keep design names out of the visible sketch and goal. After they write their ballots, `magpie decide RUN` reveals the idea names and distinguishes what to develop from what works now.

For a small experiment, name a CSS rule directly.

```sh
magpie review :5173 --sheet --mobile --try 'room=.name { letter-spacing: -.03em }'
```

The sheet and journey modes check for possible joins in tightly spaced display type. They compare rasterized glyph edges with the browser's letter positions. This is a prompt to inspect the word at reading size. Keep an intentional wordmark if it reads better. The check starts with twelve large text boxes at 36 px or larger and samples at most 120 Latin letters or digits. For stacked lines of the same size in one title, it also checks whether the projected ink overlaps across lines. Verify this in the picture, including text split into separate spans. Try --try 'leading=h1{line-height:.92}' on a sheet. The sample covers horizontal left-to-right text. Only upright letters are checked for horizontal joins. Shaping, variable fonts, ligatures, transforms and effects can change the actual ink. Quick board and whole-site panel captures skip this check.

To give a promising idea a fair test, try `magpie review first.html second.html --try repair.css --mobile --trace`. You get the two originals and a third row with the CSS applied to the **last** sketch. Repeat `--try` for independent treatments of that sketch. The comparison uses one tab per original per width. Each repair gets a contrast comparison with both the first draft and its own original. Keep `--edit` and `--cut` to one local target.

Use `--mobile` for the same phone scaling and touch emulation as a blind panel below 768 px. For a single running app, request `--sheet --mobile` to stay in the sketch view. A single app with `--mobile` alone starts a journey. Check the pictures if the visible width differs from the device width. Even transparent corners on a rotated image can make Chromium shrink the whole layout. In scaled views the trace keeps the picture and omits measurements that would put type and images in the wrong place.

```sh
magpie review a.html b.html --ref print --ref studio@40 --trace
magpie review :5173 --ref print --cut ".badge,.kicker" --edit --try sparse.css --trace
magpie review :5173 --scope .work --cut .caption --widths 1200,360 --png
```

Use trusted local files or loopback addresses. A sheet holds up to eight rows and sixteen frames. Each draft gets a fresh tab at each width. With saved studies the sheet defaults to their common widths. `--sheet` also works with one draft or just saved studies. Add `--trace` to compare the distribution of colour and empty space with estimated type, images and shared edges. Grouping, opacity, canvas and occlusion can all mislead. Inspect the actual pictures.

Use `--trace --fields board,map,shifts` on alternatives. At each matching viewport, `shifts` compares each local alternative with the first draft, skipping reference rows. The overlap is the shared percentage of normalized contrast in an 8×8 grid with soft cell boundaries. The largest losses and gains in a 3×3 grid are percentage points of total contrast. An empty frame has no comparison. A colour inversion can preserve almost all of the placement. Different subjects can have the same reading. Use the result to locate a change and look at it. Avoid optimizing the percentage.

With one draft, each CSS file, cut selector or edit produces an independent variant. A comma groups elements into one cut. Repeated `--cut` arguments give separate alternatives. `--edit` tests a quieter treatment of framed containers and small labels before headings. Controls and semantic regions are excluded from this automatic experiment. No source files change. Alternatives share a tab with its clock paused, so page scripts, observers and network responses can still change the result. Confirm any change on a fresh load. JPEGs are quick previews. Choose `--png` for lossless frames.

Read the measurements for concrete consequences. Character counts are capped DOM samples, a control leaving view may just have scrolled, and repeated destinations can serve different reading paths. Check what is lost as well as what is gained. Use `compare` with guard widths for an independent CSS trial.

### Reuse an earlier journey

When you are redesigning, make the working site the first option. Save the current journey before editing. Choose one assumption about where the visitor acts and try a different composition in a new file. Put a real result at the centre of the experiment.

```sh
magpie review :5173 --mobile --flow '[
  {"route":"/","label":"start"},
  {"click":".choose","capture":false},
  {"download":".save","label":"print"}
]' --fields id,board,downloads
magpie review fold.html --against TOUR --fields board
```

Replace `TOUR` with the returned `t-` ID. Only the local HTML sketch runs on the second command. You can revise the drawing and compare again with the same original after closing the app. Keep the sketch’s fonts and images in its folder. The comparison uses saved viewport PNGs and shows the rendered file for download steps. It inherits viewport widths and phone emulation. Use `--widths 390` to select just that size if available.

Pick one or more recorded moments in any order. A scene named `print` or `shot-2` in this example uses the second capture, which is the third action. Long labels can always be addressed by position unless the same alias labels another stop. Use a unique label to resolve ambiguity. Each sketch needs the same scenes, once each. To compare one or two sketches and the saved result blind, replace `--fields board` with `--panel 3 --goal "Pick a print"`. Send each reviewer their own packet. The tour ID identifies the saved option at reveal. Keep its name free.

This is a check of drawings. After implementation, run the flow again on the build to verify the interactions and compare fresh results.

## Start with a difficult state

Try a populated result before polishing the opening screen. For a print shop, people need to read four settings, understand three charges and find the total. What can they see together? How do they change one setting without losing the others?

```sh
magpie tour :5173 --route / --route /work --route /estimate \
  --widths 1440,768,390 --track rows=.charge --track actions=.download --mobile --crops
```

Inspect the grayscale glance, the board and the individual viewport images. A route in a different visual language often shows up at thumbnail size. Each width gets a new local tab. Steps at one width share state. For the actual customer journey, save a JSON file as `job.json`.

```json
[
  {"route":"/work"},
  {"click":"[data-run='ferry']", "label":"Estimate for the poster"},
  {"select":"select[name=paper]", "value":"oat", "capture":false},
  {"fill":"input[name=copies]", "value":"200", "label":"Revised total"}
]
```

```sh
magpie review :5173 --full --flow job.json --widths 1440,390 --mobile --live 1200 \
  --track rows=.charge --track actions=.download --wait 250
magpie direction --take type=print --take layout=studio --against TOUR:3 --board
```

Use the printed ID in place of `TOUR`. Here the third captured state is step four. The comparison uses common widths, widest first. Look for relationships that change in opposite directions, then decide whether that helps the task. For instance, a dominant photograph on a phone might push the second option offscreen. A deliberate departure is often a good outcome.

- With `--full` the same visit saves the viewport and the whole page, including the populated state. Open `pages` for the overview and `sources.*.views.*.full` for individual PNGs. Give two or three `fullDir` paths to `match` to compare entire pages. Journey IDs still compare the original viewports. Full captures stop at 12,000 CSS pixels or 12 megapixels, whichever comes first. They encourage native lazy images to load without scrolling the app. Custom scroll effects and sticky layers need checking against the viewport.
- A flow has at most 24 steps, eight captured stops and 24 pictures total. Actions are `route`, `click`, `fill`, `hover`, `scroll`, `select`, `download` and `reload`. A selector must resolve to one element. The page keeps the scroll position after an action. No hidden assertion establishes that the order actually saved.
- If the page fits within one viewport, the two names for the identical PNG may be hard links to one file. Treat captures as immutable and copy one before editing. Separate reviewers always receive independent files.
- For a quick visual pass use `magpie review :5173 --route / --route /shop --mobile --fields board`. With just viewport steps Magpie runs the actions and writes one colour sheet. It skips the layout analysis, separate PNGs, grayscale glance and saved tour. Use `--fields board,id` if you need that record for later. Downloads, live motion, edits, full pages, cropping, tracking and tracing still run their normal analysis.
- To compare edits on a populated result, end on a captured step and run `magpie review :5173 --flow job.json --mobile --cut ".scenery" --try closer.css --fields board,edits.board`. Open both images. After the final action and waits, Magpie pauses the page clock and records the original viewport. Each edit starts from that state, preserving the vertical position when space permits. The separate `edits` report reuses the final PNG as its unedited row, with zero extra visits. Network updates or a live canvas may still change. Explicit cuts must match a selector. Compare `matched` with `hidden`, the number of matching boxes visible in the viewport before the cut. An automatic `--edit` without targets is skipped.
- For an asynchronous navigation use `{"click":".submit","expect":"/receipt","capture":false}` to wait for the destination, even on a step that omits the picture. A query or hash in the expected path must also match. Magpie can retry a measurement after a navigation without repeating the click.
- Compare two or more widths to see `omissions` on narrower views. A signal means at least two distinct short labels, half or more of their group on the widest layout, disappeared on the same route. The check looks below the fold and accepts moved text. Only counts and selector hints are kept by this check. A mobile rewrite, expandable menu or different data can trigger it. It can miss clipped text, an isolated label or a missing detail repeated elsewhere. Inspect the images before making a change.
- Across routes `unnamedLinks` pairs an action with the captured stop where another link names the same destination in a heading. For example, does “Price this run” give any clue which poster it opens? The check looks for the other heading anywhere in the visible page text, including below the fold. It compares exact local URLs including query and fragment, skips navigation and footers, and makes no extra visits. It can miss alternative wording or items rendered entirely as graphics. The two text comparisons sample up to 6,000 text nodes per page and 200 links. They keep selector hints and counts or stop numbers in the tour.
- `--mobile` enables Chromium's mobile viewport and taps below 768 CSS pixels. `--live 1200` permits motion and watches document overflow on animation frames for 1.2 seconds per stop. Otherwise the browser requests reduced motion. These checks sample a browser on this machine. Still test on target hardware.
- Try `magpie review :5173 --flow '[{"click":".next"}]' --mobile --live 800 --fields board,film`. Open `film` to see the page before the gesture, one actual frame during the change and the final viewport. For clicks, hovers and selections, Magpie samples the compositor on the same visit without repeating the action. A skipped opening can still wait for visible media before the gesture. It keeps the sample most different from both ends at thumbnail scale. Times (`motion.sampleMs`) start just before the browser action, including any automatic scroll or wait for the control. A tap highlight or font swap can appear. Fast or small transitions can be missed. If there is no distinct sample, that row or the entire sheet is omitted.
- `--track name=selector` observes the first 400 matches in each group. Read the counts for full, partial, covered and offscreen items. A bar or clipping ancestor can cut into the visible area. For a single partially clipped box where the browser confirms visibility, `clip` reports the percentage of the bounding rectangle in view and the clipped edges. It measures geometry. Check the image itself for meaning. `nextPx` is a geometric shortfall for a partially visible item. A full fit marked `paintUncertain` needs inspection. A translucent texture can prevent the browser from confirming visibility. Pointer samples cannot verify keyboard access, legibility or a successful action.
- Open `details` to read a tracked element with its neighbours. For example, `magpie review :5173 --mobile --flow order.json --track price=.line-price --track amount=.total --fields details` shows how a unit price becomes a line total. Each cell starts from the first complete match in document order, falling back to a partial one. The label gives step, viewport width and box size in CSS pixels. Large crops show their downscaling percentage. A partial crop can include the bar covering the item. Choose more specific selectors to follow one particular product. Magpie skips scaled or mismatched viewports and limits the sheet to 48 examples, keeping the beginning and end of long sequences.
- `review` goes deeper on one route, with role bindings, line breaks, separation and full-page views. List bindings in intended reading order. Use `--ref print:390` to inspect a saved frame with its own element IDs.

```sh
magpie review :5173/estimate --full --map --bind total=.total \
  --bind action=.download --pair total,action
```

### Open the actual download

A preview inside an app can use fonts, images and styles the visitor's file will lack. Add a download step to a trusted local flow. For example, use the following as `print.json`.

```json
[
  {"route":"/print","capture":false},
  {"fill":"#name","value":"Zoë","capture":false},
  {"download":".save","label":"First print"},
  {"fill":"#name","value":"Alexandria","capture":false},
  {"download":".save","label":"Longer name"}
]
```

```sh
magpie review :5173 --flow print.json --mobile --fields downloads
```

Open the sheet to compare the page with the delivered work. If a result runs below the fold, first inspect what was visible after the choice. Then try `{"scroll":".pass"}` before the download. It brings that element into view if needed without hovering or clicking it. Scrolling can trigger the app's own handlers. Check the next view if the save button is far from the pass.

To check how a pass reads on a phone, add `--track preview=.pass`. Name the group `preview` and select one fully visible element. Open `downloads`. The extra row shows the actual element and the saved file at the same width, preserving both aspect ratios. Look at the smallest information someone needs. Could a friend find the time and venue? Check `download.preview.shownWidth` against `width` for downscaling. If the preview is missing, clipped or ambiguous, Magpie reports why it skipped that pair.

The step clicks or taps the control and reads a local file download. Use a still PNG, JPEG, WebP or self-contained SVG up to 12 MiB. Raster inputs are limited to 36 megapixels. The private report keeps a rendered PNG up to 1800 pixels on the long edge. SVGs are decoded as images in an isolated offline tab. SVG dimensions in JSON are the browser's intrinsic size. Check print dimensions and fonts separately. No original download or suggested filename is kept.

For a blind panel the download step shows just the export, fitted to the viewport on white. Include the preceding step to show the page as well.

### Check the file someone gets after coming back

```sh
magpie review :5173 --flow '[
  {"route":"/write","capture":false},
  {"fill":"#name","value":"Zoë","capture":false},
  {"download":".save"},
  {"reload":true,"capture":false},
  {"download":".save"}
]' --mobile --fields 'downloads,sources.*.views.*.download.pixels'
```

`{"reload":true}` reloads the current page in the same tab. Each download after the first compares its rendered preview with the previous download at that width. `fromStep` counts actions including skipped stops. `changed` counts differing RGBA pixels and `bounds` gives their enclosing x, y, width and height in preview pixels from the top left. Different preview sizes give `sizeChanged` and the two sizes. Check the actual images. A change might be intentional, and large files and SVGs use bounded previews. A zero count only means the previews match. Panel comparisons still show pictures only.

For a compact reply, use `--fields changes,downloads` with two or more download steps. The `width` in each change is the browser width, and `step` and `fromStep` refer to the flow. The sheet includes a close-up of both renders for small local changes on a large print, up to six pairs on shorter sheets.

Try changing only the final letter of the longest name or greeting the form allows. In one postcard study the field held the new letter and the downloaded image was identical. The greeting had run off the drawing. A positive count can also come from a whole line moving, so read the words in the picture.

## Try a change and ask someone else

Both `review` and `compare` open a fresh context. Set up a fixture or a URL that restores the populated result. If reaching it requires a sequence of actions, repeat the same `tour --flow` with `--css` and compare the tours using `match`.

Use a temporary stylesheet to test a different structure. A small visual change can hide a button on a width you did not check. Save a case such as `[{"name":"long","text":{".download":"Download the updated estimate"}}]` in `stress.json`.

```sh
magpie compare :5173/estimate --goal "Read the total and take it away" \
  --try compact.css --try split.css --bind action=.download \
  --guard 320,768 --stress stress.json
magpie decide RUN --votes votes.json --remember estimates
magpie review :5173/estimate --recall estimates
```

`compare` includes the original. Give only the blind folder to a reviewer. Letters shuffle independently by width. Have them follow the ballot in `task.txt`. Replace `RUN` with the printed ID. The reveal includes measured regressions. Review them even if the reviewer likes the change.

For a complete site, repeat the first tour with `--css compact.css` or point at a second local build. Keep the steps and widths identical. Then use the two printed IDs.

```sh
magpie match TOUR_A TOUR_B --goal "Choose a print and revise its price" --panel 3
magpie decide MATCH --votes panel.json --json
```

### One working site

You can ask for independent criticism before you have a second build.

```sh
magpie review :5173 --flow seats.json --mobile --full --panel 3 --goal "Choose a date and two seats together"
magpie decide RUN
```

Or run `magpie match TOUR --goal "Choose seats" --panel 3` on an existing tour. Use the tour's `fullDir` for its full-page images. Each reviewer gets an independent folder with the goal, boards and the original views in `A/`. Give each reviewer only their folder and ask for `ballot.json` there. Magpie does not contact a model. Reviewers see the design itself, so the branding may still be recognizable.

Ask what they would protect. Each reviewer rates the work from 0 to 4, cites evidence and can propose **one** experiment on a specific frame with the risk it introduces. A reviewer can leave the work as drawn. `decide` checks the image hashes, excludes failed duplicate checks and lists the frames reviewers would revisit. Several people can notice the same frame for different reasons. Read the dissent, run a small reversible trial and check the entire interaction again. These are individual judgments, not a calibrated score.

### Comparing builds

If the builds are running locally, prepare the same blind folders in one command.

```sh
magpie review :5173 :5174 :5175 --flow seats.json --mobile --full \
  --goal "Choose a date and seats" --panel 3
```

To settle a disagreement over a change, give the same final state to each treatment. Magpie makes one visit per width and sends only that state for review. You can also use a single sketch file without steps.

```sh
magpie review :5173 --flow seats.json --mobile --full \
  --cut .extra-summary --try 'larger=.total { font-size: 1.5rem }' \
  --goal "Check the date, seats and price before buying" --panel 3
```

Use up to two edits in total. Both start from the original. The same action happens once, even if it changes the document. Each review folder conceals which treatment is the original. Capture the final step and omit downloads for this comparison. Keep the flow and CSS for your own use. The decision names the original, each numbered cut and each CSS trial by name. Inspect a losing treatment for a useful detail before discarding it.

Before a server exists, try `magpie review a.html b.html --panel 3 --goal "Choose a print"`. You can include a third sketch. Local HTML files load with their sibling assets and support a single opening view per width.

Without `--flow` or `--route`, a live panel of multiple entries treats them as sketches. It asks which idea deserves a design pass and then which execution works today. Reviewers can choose the same design, different designs or a tie. Each names a relationship to keep. Set `develop.test` to null to leave it as drawn, or propose a change with a clear benefit for the visitor. A deliberate overlap can give an illustration depth. Compare what the visitor sees with the boxes the browser measures.

Read `magpie decide RUN --fields 'inputs,preferred,develop,results.*.develop'`. The top-level preference is the execution vote. The separate `develop` object reports votes in original input order. Each reviewer's `develop.winner` is a zero-based input index or null for a tie. Missing idea votes, including older ballots, cannot create a majority. A choice between identical pictures is invalid. Check `valid` before using a reviewer's notes. Review the repair with real content and retest the entire task.

For journeys use one to three loopback URLs. Run only trusted steps on resettable test data. Each build executes the shared steps in a fresh context for each width. A form submission still reaches the application. `--route` can replace `--flow`. With neither, each build opens its own URL. Magpie reads the script once, checks every route against its origin and prepares any requested reference boards before starting. A later interaction failure stops the run. Earlier actions may already have completed.

This path keeps only the anonymous packets and a private record. It skips per-site reports and extra sheets. With `--full` a page beyond the usual height or pixel limit stops the comparison. Omit `--full` for viewports. On a scaled phone, short pages keep the device screenshot. A longer page is captured across the visible CSS width and resampled to the device width. Warnings flag overflow and resampling. Check them before sharing the individual folders and run `magpie decide RUN` after the ballots arrive. The goal and rendered pages can still give away identities. Use neutral content. For different steps per build, collect independent journeys first.

`match` also accepts two directories of matching `WIDTH-STEP.png` files. For example, `390-2.png` is step two at 390 pixels wide. Each reviewer gets a separate anonymous folder. A and B stay consistent across routes and widths for that person. Keep the key private. Collect the JSON objects in reviewer order as an array. `decide` verifies that the supplied review images and instructions have stayed intact, excludes failed identical-image checks and reports ties, costs and dissent. Check actual workflows separately. Neither command calls a model or makes a taste prediction.

### Compare three complete designs

```sh
magpie match TOUR_A TOUR_B TOUR_C --panel 3 --goal "Choose a date and seats" --ref print
magpie decide MATCH --json
```

Replace IDs with your own. The optional `--ref` includes pictures of the saved study in **every reviewer folder**. Use it only where appropriate. No captured reference is included by default. For each reviewer share only their folder. Have each reviewer save `ballot.json` there. Run `decide` after all votes are fixed. You can still supply `--votes FILE` with an ordered array.

For three inputs, each reviewer ranks craft, restraint and overall separately. Group tied letters together, best group first. Each complete set of three reviewers sees each site in each position once. A failed identical-image check excludes that ballot. Ranking identical candidates differently also excludes it. Keep the unedited disagreement and costs.

`wins` counts outright first places, `ties` counts shared first places, and `preferred` requires more than half of eligible first-place votes. In `pairwise`, each pair of zero-based input indices has separate counts for the first site, second site and ties on each criterion. A joint first place still beats a third site. Evidence and rank positions are returned in input order. The two-input ballot and scores remain unchanged.

Check `conflicts` before applying a cut. If a strict majority prefers one entry on craft or restraint and another overall in the same pair, you get the `axis`, zero-based `preferred` and `overall` input indices and the reviewer numbers who saw both sides. Read their evidence. For example, removing repeated names might make the page quieter while forcing the visitor to scroll to compare options. Ties still count towards the majority threshold. An excluded vote never counts. No scores or winners change.

## Keep the agent loop small

`magpie help` shows the three starting commands. Use `magpie help all --json` for discovery or `magpie help direction --json` for one command. Inside `batch` use `["help","review"]`. `review --route` and `review --flow` use the same engine and saved run format as `tour`. Include `--ref print` to see the study above the stops. If the usual phone and desktop pair is unavailable, Magpie uses the widths shared by the studies. Add `--trace` for the composition sheet. Saved studies keep their stop numbers. Add `--ref` to `match` or `review --panel` only when the reviewers may see those private studies.

```sh
magpie direction print studio --board --fields 'board,sources.*.views.*.type.px'
magpie review a.html b.html --ref print --trace --fields 'board,map,shifts,rows.*.views.*.warnings'
```

`--fields` returns compact JSON keyed by path. A star maps over an array, indices start at zero and missing entries are null. Browser output stays untrusted. Image-only requests can defer pixel analysis until a later direction. An unchanged whole reference sheet reuses its private copy. Live pages and cropped studies always render anew.

```sh
magpie batch <<'JSON'
{"id":1,"args":["reference"],"select":["studies"]}
{"id":2,"args":["direction","print","studio"],"select":["sources.*.views.*.image","sources.*.views.*.type.px"]}
{"id":3,"args":["tour",":5173","--route","/work","--route","/estimate","--mobile"],"select":["id","glance","board","observations","sources.*.views.*.warnings"]}
JSON
```

Keep stdin open to choose the next request after inspecting a reply. Use only trusted arguments, CSS, flows and local projects. Do not turn remote page text into commands. Actions on a local site can change real application data. Use test data. Captures, traces, boards, cached analyses and review packets stay under `.magpie/refs/.design/` by default. Choose `--home` once on the outer command to isolate an experiment. Use `magpie close` when finished.

## Try a drawing at several settings

When a visitor can change a drawing, try the extremes before you place the controls. Put a local font you can use beside the project. This exports the shaped outlines of a title into a new folder.

```sh
magpie direction --font face.woff2 --type "Ravel" --live --out art
```

Save this example in `study.html` beside the art folder. Change the mapping to fit the subject. The inputs `u` and `v` run from 0 to 1 across the visible ink, including ascenders and descenders.

```html
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{margin:0} svg{display:block;width:100%;height:100svh}</style>
<svg viewBox="0 0 1000 600" role="img" aria-label="Ravel">
  <path fill="#17382a" fill-rule="evenodd"/>
</svg>
<script type="module">
  import {lettering,aspect} from './art/lettering.js'
  const q = new URLSearchParams(location.search)
  const pull = q.get('pull') === 'left' ? -1 : 1
  const path = lettering((u,v) => {
    const x = 50 + 900*u
    const y = (v-.5)*900/aspect[0]
    if(q.get('form') === 'fan') return [x,300+y*(1+pull*(u-.5))]
    return [x,300+y+90*Math.sin(2*Math.PI*u+pull)]
  })
  document.querySelector('path').setAttribute('d',path)
</script>
```

```sh
magpie review study.html --vary form=fan,swell --states pull=left,right --mobile
```

Each entry on the sheet has a short ID. The number identifies the variant and the letter identifies the choice. Each query starts in a fresh offline page. Use the chosen parameters as your own defaults in the app. Magpie sets matching `data-*` attributes on the HTML root for CSS experiments during review. To reproduce the CSS outside Magpie, set the attributes yourself. Inspect the individual PNGs and warnings via `--fields board,path,warnings`. A repeated image can mean a parameter never reached the drawing.

Use one or two `--vary` settings and optionally one `--states` setting. The names start with a lowercase letter and allow lowercase letters, digits and hyphens. Give each name 2–6 distinct short labels or decimal numbers, with up to 24 renders in total. For asynchronous drawings add `--wait 300` to give the sketch another 300 ms. Keep all resources in the sketch directory or its subfolders.

For up to four titles repeat `--type` in one call. Supply a zero-based index as the second argument to `lettering` and use the corresponding `aspect[index]` for width divided by height. You can render the very same path with `ctx.fill(new Path2D(path), 'evenodd')` or keep it for export. No client dependency or font file is required to draw these particular paths. Check the licence, spacing and counters. Include real accessible text and respect reduced motion.
