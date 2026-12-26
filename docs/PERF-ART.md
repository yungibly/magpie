# Local tour and review timings

We compared `1c5c037` with a development build that collected layout, labels and warnings together, reused storage during pixel analysis and composed both WebP previews with Sharp. Each capture still used Playwright's PNG screenshot, the same readiness checks and a fresh context per width.

Each row shows three alternating pairs of warm batch calls at 1360 and 390 px. We used Node 24.22.3, Playwright 1.62.1 and Sharp 0.35.6 on a shared four-vCPU Linux host. Tours used `--mobile`, default reduced motion and no extra wait. Timings include writing the images and report. The two full sites were the assisted builds in [the site trial](../bench/design/SITES.md).

| Task | Frames | Median before, ms | Median after, ms | Median paired time saved |
| --- | ---: | ---: | ---: | ---: |
| Rule of Three, tour of home, work and estimate | 6 | 4,895 | 3,828 | 15.5% |
| Tidal Index, six stops from Shore key to field notes | 12 | 10,924 | 6,905 | 36.1% |
| Rule of Three, home page review | 2 | 3,431 | 2,777 | 20.2% |
| Small text fixture, three routes | 6 | 2,398 | 2,197 | 15.1% |
| Same fixture, three routes and two button presses | 10 | 4,029 | 3,099 | 26.0% |

All 15 pairs ran faster. The median reduction within pairs was 24.6%. Estimated CPU time fell in 14 pairs, with a median reduction of 22.5%, counting Node, the local server and the Chromium process tree. Median output size rose 0.2%. These small samples exclude browser startup and network sites. Host contention varied.

Of 108 full-size PNG pairs, 106 had matching hashes. Each difference was confined to a just-tapped button on Tidal Index. Each version captured a transient state once. Preview dimensions and WebP quality 94 stayed fixed, though labels and resampling differ. After timing, the renderer began copying tiles into place as they finished and adopted CSS grayscale weights to preserve the brightness of saturated colors.

## Reopening studies from the shell

We compared separate Node CLI processes on the same host with commit `1c5c037`. We alternated which version ran first. The inputs were the same private Aardvark Book Club and Noho studies at 1440 and 390 px. This exercise excludes network capture. A cache miss is substantially slower than a hit.

| Task | Pairs | Median before, ms | Median after, ms | Stdout before → after, bytes |
| --- | ---: | ---: | ---: | ---: |
| Default help | 8 | 400 | 70 | 2,736 → 491 |
| First two-study board | 1 | 1,549 | 869 | 22,239 → 7,626 |
| Reopen board with full JSON | 6 | 582 | 132 | 22,239 → 7,626 |
| Request board and type sizes | 4 | 550 | 142 | 22,239 → 195 |

Default help now covers the main workflow. Use `magpie help all` for the full index. The last row compares requesting the previous full JSON with selecting only the needed fields. In both versions the measurement values in the full response agreed after excluding paths. JSON whitespace and paths differ.

Run `magpie direction books noho --board --json` once and repeat with the same home. Then replace `--json` with `--fields 'board,sources.*.views.*.type.px'`. Use fresh directories containing only the saved sources for the first pair. The eleven calls previously wrote eleven boards totalling 11,563,090 bytes. The revised calls reused one 1,125,441-byte PNG. The new renderer uses lower PNG compression and different rounding. Cache keys include frame bytes, order, dimensions and labels. Changing a label or frame builds another sheet. The cache is private under `refs/.design/analysis`.

A separate signed-out capture check found a fixed introduction on [Aardvark](https://aardvarkbookclub.com) that could return 844 px of document height and no direct text boxes on a phone despite visible lettering. Three captures after the change returned 10,057 px and 50 text boxes. The apparent loader at [Noho](https://noho.ink) was behind opaque content. The revised capture ignores covered decorative loaders but still checks explicit busy indicators. Motion within a fixed area can still defeat these checks.

## Exploring and typesetting

The live explorer now shares the decoded image between color analysis, crops, edge sampling and overlays. A scriptless page with no late resources or motion can skip an extra scroll pass and wait. The browser still visits the viewports to capture the overview.

In three paired development runs on a 3,724 px static fixture, median `open` took 2.68 s after the change and 6.42 s before. A first `look` took 2.61 s and 10.94 s respectively. Overview, marked and plain PNGs matched, along with section and item data. The same shortcut offers little to a photographic gallery. In that case fresh visits changed little and the cached `look` median increased from 1.33 s to 1.83 s. Five paired runs on already captured photographs isolated CPU time for overlays, edge sampling and ten media crops. It fell from 881 to 400 ms on a 1440 × 900 image and from 867 to 353 ms on a 1440 × 2700 image.

The standard local review tests a short paragraph ending with real wrapping in Chromium and reports a change only when the words and box survive. On 36 prior example pages at two widths it found six additional verified alternatives and replaced one prediction with a measurement. The other 65 views kept their typography findings. The paired runs on the shared host took 154.6 s before and 159.5 s after. The targeted extra measurement took 26–33 ms and a healthy fixture needed no extra browser call. A measured alternative can still be a poor editorial choice.

## Isolating the cost of a photo and a paint test

We tried a lossless fast PNG in the compositor. Keeping those files directly used substantially more disk. The selected path recompresses with Sharp before storing the PNG, and applies only to local viewport captures with a large image, canvas or video. Text pages, full document shots, after-action captures, live motion and focused text fields keep the Playwright screenshot path.

In 16 alternating pairs against the earlier screenshot path at `34c5833` we saw 11 wins, 13.4% median paired time saved, 9.1% median CPU saved and 0.12% more output. This includes concurrent changes to the paint measurements. Each of four cases ran four times. The differences in host load were large relative to the smaller gains.

| Local case | Median paired time saved | Median paired CPU saved |
| --- | ---: | ---: |
| Hoist, three routes | 18.1% | 4.2% |
| Veld, three routes | 2.9% | −6.3% |
| Rule of Three, home review | 32.9% | 28.5% |
| Small text fixture, three routes | 0.2% | 3.5% |

These were paired calls as above, with 1440 and 390 px for Hoist and Veld. Decoded RGB matched in 74 of 80 viewport pairs. Four Hoist pairs differed on six pixels of a rounded button, by at most four levels. Two Veld pairs differed on 19 pixels along a small image edge, by at most 14 levels. A CSS experiment still replays its baseline to check for drift.

For `peel` we replayed the exact same 1440 × 900 input PNGs from [Stripe](https://stripe.com), [Casa Momo](https://www.casamomo.at/) and [Aardvark](https://aardvarkbookclub.com). Each site contributed one layer removal and one text ink removal, including restored baselines. All 24 paired runs agreed on every report value and every mask byte. After one warm-up per input, 18 alternating pairs had median times of 1,006 ms in a disposable tab and 147 ms in Node with Sharp. Median paired time fell 86.4%. WebP change maps grew 2.7% in the median pair. This times only analysis and map encoding, excluding loading the site and taking screenshots. Stripe warned of moving content even though the tested layers replayed cleanly.

## End-to-end comparison with the starting CLI

For the local comparison, the starting point was `1c5c037` and the measured build was `0805d58`. These were alternating warm batch calls against the same local inputs. Both versions ran with the same browser, server, store, dimensions and motion settings. Four pairs per case covered 24 comparisons. All 24 completed faster. The median within-pair change was **34.8% less wall time, 35.0% less estimated CPU time and 0.5% more output**. This measures these local review and tour tasks. It excludes public capture, agent reasoning, design time and first browser startup.

| Case | Median before, ms | Median after, ms | Paired time saved | Paired CPU saved |
| --- | ---: | ---: | ---: | ---: |
| Hoist, three routes | 7,362 | 4,798 | 38.2% | 36.0% |
| Veld, three routes | 4,958 | 3,355 | 32.3% | 29.8% |
| Common Kiln, three routes | 4,793 | 3,595 | 24.7% | 29.7% |
| Text fixture, five steps | 3,861 | 2,999 | 23.8% | 21.2% |
| Rule of Three, home review | 4,436 | 2,636 | 41.5% | 37.0% |
| Common Kiln, home review | 3,570 | 1,529 | 56.6% | 54.1% |

The three new sites used 1440 and 390 px. The text fixture and Rule of Three used 1360 and 390 px. The estimated CPU includes Node, the server and the browser process tree. Out of 128 pairs of PNGs, 72 were byte-identical and 124 had the same RGB pixels. Three pairs differed at a rounded button on Hoist and one at the edge of an image on Veld. Each difference affected at most 19 pixels. Later work on mobile tap highlights, tracked details and live panels is outside this measurement.

## Installed package

We installed both local npm tarballs in clean folders with the same versions of Playwright and Sharp. From `1c5c037` to `a237b3a`, the archive went from 720,459 to 768,496 bytes. The installation grew from 26,068 to 26,228 KiB, excluding browser binaries. Runtime dependencies stayed the same. The archive includes the README, so later documentation edits can change its size.

For each operation we alternated fresh CLI processes against the same Aardvark Book Club and Noho captures. Each version had a separate private store. After one warm-up per operation, the revised CLI was faster in 25 of 27 comparisons. Timings were especially sensitive to concurrent rendering on this machine. Use the within-pair changes when comparing versions.

| Warm operation | Pairs | Median paired time saved | Stdout before → after, bytes |
| --- | ---: | ---: | ---: |
| Default help | 7 | 84.3% | 2,736 → 491 |
| Two-study direction with board | 6 | 74.7% | 22,284 → 7,857 |
| Saved reference with board | 4 | 47.8% | 28,985 → 10,395 |
| Saved review | 5 | 48.4% | 3,271 → 2,001 |
| Saved review with map | 5 | 40.4% | 3,905 → 2,524 |

Default help now covers three workflows and points to the full index. JSON can change with file paths and analysis fields. For the shortest response pass the fields actually needed, for example `--fields board`. A cache hit may avoid composing a new board entirely.

## Preparing independent reviews

We compared two ways to prepare a three-person panel at `c72e4c7`. In one, run three full journeys and pass their full-page folders to `match`. In the other, run `review --panel 3` on the three builds with the same steps. Each build still executes every step at 1440 px and again with touch at 390 px. The live panel omits the extra reports, intermediate boards and permanent originals. Choose separate reviews if you need those.

We ran both orders on Veld, Common Kiln and First Set. The panel needed one batch request instead of four. It won all six time comparisons, with median paired savings of 16.4% elapsed time and 32.4% retained bytes. We counted each inode once in the run directories. All 156 full-page PNGs matched after normalization. An earlier test had caught a transient mobile tap highlight. The measurements here include the fix.

## Building the blind folders from saved screenshots

A separate experiment started from `1ad2be3`. We used Veld, Common Kiln and Nib. Each provided three local builds, four states and two widths. We timed the preparation of three independent reviewer folders in one Node process. Each pair used the same source images. We alternated order and included all four pairs per client. Random board rotations and the sample for the identity check can differ.

Keeping up to 32 MiB of thumbnails as raw pixels saved 8.2% median elapsed time in a preliminary nine pairs, winning five. The selected implementation also changed the WebP encoder settings on the boards. It won 12 of 12 pairs with median savings of **34.9% elapsed and 29.3% process CPU**. The median paired directory size grew 0.7% including directories. These results describe the measured encoder and tile changes in isolation. Do not add them to the live panel figures.

Each pair had identical normalized full-page PNG hashes, 288 comparisons. The overview boards use lossy WebP. To check the change, we took the first rotation with the first input on the left in each first-round run, at both widths. We reconstructed the uncompressed board for that layout and decoded both encodings. The two runs happened to use the same order for each client, giving six distinct boards, each measured twice. The new encoding reduced mean absolute error on all six. The median fell from 1.36 to 1.29 RGB levels out of 255. The sample check is lossless.

## Repeating the measurements near the end of the study

We repeated the six warm local cases from the end-to-end comparison using the review and journey code from `dc32b07` against `1c5c037`. The shared host was also rendering other sites, so timing varied and absolute times were higher. The revised calls were faster in 23 of 24 pairs, with a median paired saving of **35.8% elapsed and 35.5% estimated CPU**. Median paired output grew 0.5%. One five-step text fixture took 5,391 ms against 4,937 ms previously. Across these six cases 72 of 128 PNGs matched byte for byte and 122 had identical RGB. Each of the four Hoist differences affected six pixels with a maximum channel difference of four. Each of the two Veld differences affected 19 pixels by up to 14 levels.

The local timing keys use an earlier numbering scheme. `07:route` means Hoist, `08:route` means Veld and `09` means Common Kiln. `00:flow` is the five-step text fixture and `04:review` is Rule of Three. Round −1 is setup.

We also repeated the installed CLI test using `c3eeb07` with the study README and the same baseline, comparing fresh processes after one warm-up. The archive grew from 720,459 to 771,691 bytes and the installed footprint from 26,068 to 26,244 KiB, excluding Chromium. The dependencies stayed the same. Round zero warms up each operation.

| Warm operation | Faster pairs | Median paired time saved |
| --- | ---: | ---: |
| Default help | 7 / 7 | 86.4% |
| Reopen a two-study board | 6 / 6 | 79.0% |
| Reopen a saved reference with its board | 4 / 4 | 84.7% |
| Review a saved study | 4 / 5 | 73.6% |
| Review a saved study with its map | 4 / 5 | 29.3% |

The output lengths in the earlier table were unchanged for both versions. Screen captures, browser launch and internet speed can dominate a first visit. These figures describe local repeat workloads. [Recompute the comparisons](../bench/design/CRAFT.md#recompute-the-comparisons).

## How much of the report reaches the agent?

We replayed 43 saved sketch reviews and 18 recorded journeys through the terminal formatters from `8c01c00` and `6eec0ee`. These were the revised builds from 01–07 and 09, plus both new Nib editions. For each journey with an edit we included its final sketch sheet once, in that journey's output. We used the original file paths, updated the wording of the type and limitations summaries and counted UTF-8 bytes including one final newline. We checked for the original frame warnings, reports and picture paths.

| Replies | Before, total bytes | After, total bytes | Median paired reduction |
| --- | ---: | ---: | ---: |
| 43 sketch comparisons | 56,008 | 34,130 | 39.2% |
| 18 journeys | 76,198 | 56,390 | 26.9% |
| All 61 | 132,206 | 90,520 | 36.6% |

Every reply was shorter. These are text summaries of saved work. The detailed JSON still carries the counts and measurements. Paths, warnings and command options affect the lengths. The changes say nothing about reasoning tokens, image cost or the time spent deciding.

## Rendering sketch and reviewer boards

We compared `a7cd179` with `c3dfa85` on a shared four-vCPU Linux host using Node 24.22.3, Sharp 0.35.6 and Playwright 1.62.1. The renderer copies opaque RGB tiles directly, keeps alpha compositing for transparent tiles and can encode up to three reviewer rotations together. Each reviewer still gets independent files. The browser visits and image encoder settings stayed the same.

We alternated the order of the builds in one Node process. Each saved case ran four pairs. The percentages are medians of changes within pairs. CPU includes the Node process and its image workers.

| Saved inputs | Faster pairs | Median before → after, ms | Time saved | CPU saved |
| --- | ---: | ---: | ---: | ---: |
| Two studies, sketch sheet | 3/4 | 325 → 237 | 35.4% | 26.2% |
| Same studies with a trace | 3/4 | 546 → 381 | 34.2% | −4.6% |
| Full-page contact PNG only | 8/12 | 265 → 250 | 16.7% | 37.2% |
| Three independent reviewer folders | 12/12 | 3,552 → 1,470 | 56.7% | 13.6% |

For the first two rows run `review --ref books --ref noho --sheet` on saved Aardvark Book Club and Noho captures, then replace `--sheet` with `--trace`. For each of Veld, Common Kiln and Dog Ear, use the same four saved states at 1440 and 390 px. Time `contact(rows,false,true)` on one build for the full-page overview, and `match DIR1 DIR2 DIR3 --panel 3 --goal "Select one for production."` on all three builds. Exclude the initial warm-up with a traced study and one match per build. Host load varied. Two slow Common Kiln overviews outweighed two wins on that client.

The saved sheets, traces, 288 normalized full-page PNGs and 72 reviewer boards matched by hash, comparing boards with the same column order. The random identical-image check can use different samples. Median total packet bytes rose 0.12% within pairs.

## Trying alternatives during the same commission

[Raw observations](../bench/design/studio-timings.jsonl) include warm-ups, slower runs and the checks on saved files. These samples are from a shared Linux host. Other work continued during the measurements. Each comparison changes a specific operation. You cannot add the savings together.

| Task | Timed pairs | Faster | Median saving within pairs | What matched |
| --- | ---: | ---: | ---: | --- |
| Process photographs with two columns at a time | 18 | 16 | 19.8% | 144 proof and asset files |
| Change type on a previously prepared set of photos | 10 | 10 | 20.0% | 90 boards, sketches and assets |
| Change ink and reprocess the photographs | 6 | 6 | 15.9% | 54 boards, sketches and assets |
| Compare three treatments after the same actions | 6 | 6 | 50.2% | 36 final-state images |

### Sketches

For three designs at 1440 and 390, try three separate files, then gather the same markup in one file using `data-idea` per alternative. Run `review --mobile` on the separate files, then `review rough.html --ideas --mobile`. Check all six images. Add `--fields board` to the second invocation to get the sheet alone. Each variant ran once to warm up, then four more times in rotating order, with a new CLI process per call. The complete reports had identical frame hashes. The labels differ.

| Sketch workflow | Median seconds | Median bytes written to review |
| --- | ---: | ---: |
| Three files at `c3dfa85` | 5.841 | 942,849 |
| Three files at `8582f9e` | 5.987 | 942,849 |
| One file with three ideas | 3.447 | 942,043 |
| One file, sheet only | 2.777 | 289,356 |

Separate files took about as long as before. Putting alternatives in a shared context reduced six visits to two. Use separate files when scripts, styles or state could leak between studies.

### Artwork

For `plates` compare `printArt` at `b05e34f` and `f7e6f95` with the same one- or three-photo set and a new private output folder. The paired CPU saving was 1.7%. A faster four-column variant cost more CPU and was dropped.

For `retitle` compare `9a811ba` and `fe51fb0`. Use `direction --art` with one butterfly and a title, then three performances with three selectable names. Change the font on every round and change the words on the single-photo poster. For `newInk` compare `9a811ba` and `be1f6c6` and also change the ink on every round to force a rebuild. Each pair used the same files, a shared warm browser and a fresh CLI process per call. Alternate which version goes first. Compare the sketch HTML, proof, rendered layout and all photo assets by SHA-256. Font files are outside the counts. Times include writing the reports. Retitling saved a median 45.8% of CLI process CPU time, including image workers. Rebuilding saved 9.1% overall but **used 5.9% more** on the single-photo subset. CPU here excludes the shared Chromium daemon.

### Same final state

The `edits` trial used First Bite. Compare a site and two CSS treatments on three servers against one site with `--cut` and `--try`. Each call captures the full final state on the phone and desktop and makes three anonymous reviewer folders. Each visit opened the guide, chose a butterfly, then changed six plant selections. The separate audit recorded all 48 and 16 clicks respectively in order. Across six timed pairs, the new approach used two visits and 56 requests per run, down from six and 168. Median elapsed time fell from 12.44 s to 6.14 s. All 216 packet PNGs matched their private records. This check covers the final state. Use separate sites to compare different scripts, interactions or earlier steps.

### Public pages

In `scroll` compare `8cf8a2e` with the early exposure in `be70537`. Two rounds alternated the order of each version against Stripe, Mammoth Murals and Escape Coffee. Stripe used `--wait 4000 --stops 24,63`. A late change in page height could put the footer in the frame for 63%. One of 24 scroll frames was marked unstable before, zero of 24 after. Four of the revised frames used provisional recovery and should still be inspected. The median for a whole visit increased from 14.95 s to 15.67 s. This is a small field check of a recovery path. Network state and moving pages varied.

### Reading the timing data

`saved` and `live` are the board measurements above, with milliseconds and round `i` starting at zero after warm-up. For `sketch`, use rounds above zero and `t` in seconds. The modes are base, pilot, ideas and sheet in table order. For `plates`, `retitle` and `newInk`, use rounds above zero. Arrays give the earlier build first even when it ran second. Plate times are milliseconds. Retitling and ink times are seconds. For `edits` compare timed rows only, grouping by pair. The `scroll` visits include both rounds, with the earlier version numbered zero.

## First look at a working journey

Run `magpie review :5173 --flow steps.json --mobile --fields board` to see the actual choices before spending time on measurements. Ask for `board,id` to retain PNGs and a reusable report. With ordinary viewport steps, just asking for the board now writes one file. The command still waits for fonts and media and checks navigation at each stop.

We ran four warm pairs per site against `a144eff` in the same Node process and Chromium session. Each call starts with fresh pages at 1440 and 390 px, four stops and eight views. Alternating order, one untimed pair per site. Somersault opens the home page and acts, then chooses Ricochet and Vela. First Bite opens the home page, guide and patch, then adds nettle. Night Post opens the home page and carriers, selects Moth and turns the sky to midnight.

| Site | Earlier median ms | Sheet median ms | Median paired time saved | CLI CPU saved | Bytes saved |
| --- | ---: | ---: | ---: | ---: | ---: |
| Somersault 07 | 4,404 | 3,290 | 26.3% | 48.7% | 83.3% |
| First Bite 08 | 3,968 | 3,028 | 25.1% | 41.3% | 83.3% |
| Night Post 09 | 4,008 | 3,023 | 21.6% | 42.5% | 78.1% |

Across the 12 timed pairs the sheet was faster in 12, with median paired savings of 24.3% elapsed time, 45.9% process CPU and 83.3% disk bytes. CPU excludes Chromium. The host was shared. Ten pairs produced identical boards. On First Bite the earlier command varied twice within one 29 × 32 px rectangle on the last row, at most six levels per channel on an 8-bit scale. All five sheets for each site matched one another. See `journey` records in [the measurements](../bench/design/studio-timings.jsonl), with the earlier result first and warm-ups numbered zero. The directory prefix for quick passes changed after timing.
