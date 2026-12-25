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

