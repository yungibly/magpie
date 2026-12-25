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
