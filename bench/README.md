# Magpie benchmarks

Start with [the complete site trials and blind reviews](design/STUDIO.md). For earlier work see [the three-way craft study](design/CRAFT.md), [paired performance measurements](../docs/PERF-ART.md), [reference capture and startup cost](design/README.md) and [earlier site comparisons](design/SITES.md).

On [one static page](fixture.html), the median repeat `open` took **5,003 ms upstream, 1,159 ms in this branch and 579 ms in a batch**. All 18 opens produced byte-identical overview PNGs and the same section handles and vertical positions. The preview timings below measure a different task.

We ran Node 24.22.3, Playwright 1.62.1 and Chromium 156.0.8078.79 on a shared Linux x64 machine with four vCPUs. The viewport was 1440 × 900 CSS pixels. All tables show elapsed wall time in milliseconds.

## Full studies on the static page

| Command and raw results | First open | Median of next 5 | Range of next 5 |
| --- | ---: | ---: | ---: |
| [Upstream `open` at `8f800d9`](original.jsonl) | 7,223 | 5,003 | 4,926–5,420 |
| [Revised `open`](optimized.jsonl) | 3,812 | 1,159 | 1,042–1,620 |
| [Revised `open` in `batch`](stream.jsonl) | 3,116 | 579 | 440–745 |

Each series started with a fresh Magpie home and included browser startup in the first observation. Every command navigated to the local HTTP server with caching disabled, found sections, saved the session and wrote an overview. The SHA-256 digest of the PNG matched across all 18 rows. Sections `s1`, `s2` and `s3` started at 0, 66 and 708 CSS pixels respectively. The two standalone runs also recorded matching heights of 66, 596 and 66 pixels.

The standalone commands start Node each time and reuse Chromium. The batch keeps Node running, runs commands sequentially and returns selected fields. The `ms` column measures through CLI exit or receipt of the batch reply. Reading and hashing the file happens afterwards. The batch script also checks that the server received six page requests.

The repeat medians give a **4.3×** speedup for the standalone CLI and **8.6×** for the batch relative to upstream on this fixture. It fits in one viewport and has no scripts, external assets or active animations. The revised CLI loads commands on demand. When the received HTML and live page pass the static checks, `open` can skip waits and scroll probes. In the upstream logs, checking for a scroller alone took about 2.3 seconds. These small samples cannot predict the gain on a long page or a JavaScript application.

## Previewing a scripted page

[The preview script](peek.mjs) adds a script that changes the heading and removes itself. This keeps the page on the normal study path. The [recorded run](dynamic.jsonl) used one batch in the order below. Its first URL preview took **1,795 ms** including browser startup. The table uses the client’s `wall` field for the remaining requests.

| Request | Samples | Median | Range |
| --- | ---: | ---: | ---: |
| Fresh URL, `peek` with automatic sampling and PNG | 5 | 365 | 340–512 |
| Fresh URL, `peek` at two points with `--no-shot` | 5 | 219 | 177–518 |
| Fresh URL, full `open` | 3 | 4,037 | 3,825–4,664 |
| Open tab, `peek` at two points with `--no-shot` | 5 | 38 | 33–64 |
| Open tab, `peek` at two points with PNG | 5 | 71 | 69–82 |

The server counted 14 fresh navigations. The last ten requests read the existing tab without navigating. The two points were `125,150` and `1230,155` in viewport CSS pixels.

A URL preview opens a temporary context and samples one viewport after `DOMContentLoaded`. It leaves overlays in place and can miss pending fonts, images or later changes. The page can even change between sampling and capture. A full `open` waits for the page, checks scrolling and overlays, finds sections and saves a study. **A speedup ratio here would compare different work.**

## Public pages

Each cell represents a single fresh URL preview with a PNG, in order within one batch per site. The second request sampled two points. The third added a 600 ms wait.

| Site and raw results | First preview | Two points | Extra wait |
| --- | ---: | ---: | ---: |
| [Stripe](stripe.jsonl) | 2,373 | 1,181 | 2,103 |
| [Awwwards](awwwards.jsonl) | 4,986 | 2,432 | 3,343 |

All six requests returned HTTP 200 and reported loaded fonts at sampling time. Neither observation establishes visual completeness. Network conditions, page content and browser startup vary. These samples have no upstream comparison.

## Reproduce

Start in a fresh copy of this branch on Linux. These commands put the upstream checkout and new results in a temporary directory and leave the recorded JSON Lines files intact. The commands install Playwright's bundled browser build. Our environment supplied Debian Chromium 156 through Playwright's browser path. The bundled build may differ, which can affect rasterization and timings.

```sh
run=$(mktemp -d)
git clone https://github.com/yungibly/magpie.git "$run/upstream"
git -C "$run/upstream" checkout --detach 8f800d912cf717276a67a3f6c8e794b66e2b3d55
(cd "$run/upstream" && npm ci && npm install --no-save playwright@1.62.1)
npm ci
npm install --no-save playwright@1.62.1
npx playwright install chromium

node bench/open.mjs "$run/upstream" bench/fixture.html 6 > "$run/original.jsonl"
node bench/open.mjs . bench/fixture.html 6 > "$run/optimized.jsonl"
node bench/stream.mjs bench/fixture.html 6 > "$run/stream.jsonl"
node bench/peek.mjs > "$run/dynamic.jsonl"
echo "$run"
```

To repeat the optional public visits in the same shell, run

```sh
node bench/peek.mjs https://stripe.com > "$run/stripe.jsonl"
node bench/peek.mjs https://www.awwwards.com > "$run/awwwards.jsonl"
```

The first timing comparison preceded the HTTP `Refresh` check and a fix for viewport persistence across reconnects. After those changes, we took [six more standalone measurements](final-open.jsonl) and [six in a stream](final-stream.jsonl). Five-repeat medians were 820 and 456 ms respectively. All twelve PNG hashes still matched the first eighteen. Load on the shared host varied. Use both runs to judge the range.

A separate run passed 21 targeted tests, including delayed updates, redirects, inner and scripted scrolling, pending resources, overlay hits, PNG pixels and preservation of the live session. A further regression test checks the native viewport when a command reconnects. The browser now asks Chromium for the *content* size and falls back to setting outer bounds on older shells. A background tab sharing a native window can still defer a resize until activated. To rerun the checks, use

```sh
node --test --test-concurrency=2 test/cli.test.js test/batch.test.js test/peek.test.js test/open-guard.test.js test/css.test.js test/resize.test.js
node bench/http-tests.mjs
```

The last command runs twelve upstream suites against the same HTML served over loopback on systems where the browser cannot open local file URLs. It changes fixture references in temporary test copies and substitutes the exact local HTTP address for the one assertion expecting a file URL. Use `npm test` with file access for the complete upstream suite.

See also [startup and peak memory](dispatch.md) for twelve paired measurements of commands that do not use Chromium.
