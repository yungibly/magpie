# Measurement notes

## How much does the design workflow cost?

Use `node bench/direction.mjs PATH_A PATH_B 9` from the checkout. Supply two whole saved study directories from `.magpie/refs/.design/sources/`. For each timed call the CLI combines the measurements at all saved widths into a JSON brief. The input has been captured already. No remote page loads or model calls are timed.

| Two saved studies, nine observations per series | Median ms |
| --- | ---: |
| First analysis in an empty cache, standalone | 558.4 |
| Reuse the analysis, standalone | 97.1 |
| Reuse the analysis in an open batch | 6.0 |

The [raw series](direction.json) uses a disposable home, alternates cold and warm calls, and checks equal output after removing image paths. Standalone includes starting and exiting Node. Batch uses the CLI's per-request timer after one warmup. The persistent cache key includes the captured image, viewport, measured boxes and analysis version. Crops are measured afresh.

In a [second nine-round run](direction-journal.json) on the final CLI, Monolog and OH Architecture took 1,039.5 ms for the first analysis, 148.7 ms for a standalone repeat and 17 ms for a repeat in a batch. Both studies included 1440 and 390 px views. This used a different input pair and the shared machine was also doing other work. Compare the modes within each run.

## Original commands

The [dispatch benchmark](../dispatch.md) runs three separate Node processes to list sessions, search a one-move library and print command help. Each pair runs both checkouts, alternating order. These offline operations exercise command discovery and loading. [The browser benchmarks](../README.md) cover navigation and preview separately.

| Baseline | Pairs | Median baseline loop, ms | Median integrated loop, ms | Integrated wins |
| --- | ---: | ---: | ---: | ---: |
| [Original Magpie, 8f800d9](dispatch-original.json) | 18 | 1,112.3 | 468.9 | 18 |
| [Fast visits, 1679b20](dispatch-1.json) and [replication](dispatch-2.json) | 48 | 531.2 | 604.4 | 24 |

Output hashes matched across all 396 calls. Versus the fast visits revision, the median *within-pair* difference was +5.6 ms and the median peak memory difference was +0.22 MiB. The columns above take separate medians, so their difference can be much larger. The shared four-vCPU host was noisy. These numbers establish no speed advantage over fast visits. A module trace found no design imports for any of the three commands. The timings were taken during development before the last capture changes. The command paths measured here were unchanged.

## Full visits after installation

We repeated the [static page test](../README.md) with the installed tarball at `6b3507c` and the original checkout at `8f800d9`, using the same Node, Playwright and Chromium versions for both. [All 30 observations](install-open.json) produced the same overview PNG digest and section positions as the original benchmark. Each row below starts with a fresh project and browser. The medians exclude the first visit. The scripts visit the page again each time.

| Run order | First visit, ms | Median of five repeats, ms |
| --- | ---: | ---: |
| Installed CLI | 2,740 | 1,193 |
| Installed CLI in `batch` | 2,186 | 384 |
| Original Magpie | 5,541 | 4,897 |
| Installed CLI | 2,459 | 1,088 |
| Installed CLI in `batch` | 1,835 | 364 |

This page fits in a single viewport and has no scripts or external assets. A live site can spend much longer on its own network requests, fonts or animation.

## Installation footprint

These measurements use `npm pack --json` with npm 11.19.1 on Linux. They exclude installed dependencies and the browser.

| Package | Packed bytes | Unpacked bytes |
| --- | ---: | ---: |
| Original Magpie | 775,591 | 2,118,172 |
| Fast visits | 591,421 | 1,683,761 |
| Motif CLI 0.3.0 | 223,760 | 652,560 |
| Integrated Magpie | 720,459 | 2,026,519 |

Adding these commands costs 129,038 packed bytes over the fast visits package. The result is 7.1% smaller than the original Magpie package. It uses the existing dependencies, shared Chromium process and optional Playwright installation. The study reports and test data live in the repository and stay out of the package.

## Preparing a blind comparison

We timed `magpie match` on the two Tidal Index builds. Each input had eight full-page PNGs covering three routes and a populated result at 1360 and 390 px. Both versions decoded and normalized the files, randomized assignments, built labeled sheets, generated identical-image controls and saved a private key. The earlier implementation at `a09d633` regenerated each board per person and kept an extra set of originals. The revised command composes each ordering once, encodes directly to WebP and writes independent reviewer files.

| Panel | Pairs | Earlier median ms | Revised median ms | Earlier median MB | Revised median MB |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3 | 5 | 7,488 | 4,265 | 68.65 | 52.27 |
| 9 | 3 | 23,918 | 9,020 | 172.85 | 157.11 |

The revised version ran faster in all eight [alternating pairs](match.jsonl). `wall` and `cpu` are milliseconds. `bytes` sums logical file lengths. Timing runs through exit, excluding subsequent validation. Each normalized frame and labeled board matched the earlier reference hash for the same assignment. The randomly selected identical-image checks vary in size. These are local samples on one image set. The original six comparisons used the earlier version. Follow-up panels used the revised command.

## Public sites

[Visits](visits.json) gives the signed-out URLs, Awwwards credits, flags, elapsed times, reported type sizes, scroll positions and warnings for a fresh batch of 50 frames on nine deployments. The 390 px capture is a narrow browser window. All timing includes the specified waits. Each site is one observation. The results include the failed views, and no publisher's images, CSS or source text.

- The two views of 21 Hrs On The Moon caught the opening scene before its lettering appeared. The initial report returned no measurable type. With a 10,000 ms wait the 1440 and 390 px views returned 300 and 80 px display type. The animation was still live.
- On Stripe a desktop scroll triggered a failed module load. During a repeat visit the document shrank from 15,000 to 1,818 px. At that point even hitting 85% exactly produced the wrong content. A fresh, early sample of each stop reached offsets 5,640 and 11,985 px. The text was visible while some imagery was still pending. Check for these limitations before drawing conclusions from a frame.
- The masthead at Creative Giants includes image content. Largest measurable type and largest visible lettering can differ. The sample from Anime.js includes a moving graphical sequence where several frames have no measurable type. Inspect the captures.

These visits check the capture path separately from the [paired website builds](SITES.md). Every pair of builders received the same frozen source images from an earlier visit.

## How much of a photograph fits?

A [separate check](crops.json) on OH Architecture, MONOLOG and Fauna Robotics used `reference --crops` at 1440 and 390 px, at the opening and 40% scroll. Twenty of 30 image boxes showed partial crops. An independent calculation using rounded box dimensions agreed within 0.31 percentage points. An offline `direction --take media=…` returned the same records for all 12 frames.

On OH Architecture, the desktop frame kept 93.8% of the source height and the narrow one kept 30.8% of the width. Two hero images overlapped. On MONOLOG a box intersected the viewport even though that image was absent from the visible page. A crop describes how a source fits its own element. Inspect the screenshot to see the effect of layers above it. On Fauna Robotics the desktop opening used video, and the study correctly reported no image crops there.

## Motion and changing layers

On Anime.js, a 1,500 px sequence found a stationary canvas while scrolling through the animation. The last aligned frame changed over 30.1% of the picture. The actual sampling intervals ran longer than the requested 250 ms. A separate `peel` probe on PP Neue Montreal at 330,460 found a viewport-sized group with a visible layer effect and no detectable ink effect. The individual background, blend and filter probes were inconclusive.

The 390 px lunar view had only 4 px of document scroll. The original 1,200 px sequence moved the document those four pixels and stayed on the opening scene. A revised run sent wheel input, kept document travel at zero and reached the lunar surface. The last frame changed over 58.3% of the picture compared with 6.1% in the first run. Both had animated backgrounds. This is a visual check of two visits to a moving page. The change percentages alone do not establish a cause.
