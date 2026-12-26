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
