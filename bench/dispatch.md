# Command startup in a short agent loop

Three sequential CLI calls took a median **856 ms upstream and 414 ms with on-demand command loading**. The revised loop used 52% less wall time and 15% less peak resident memory. Every call started a new Node process. No browser or network was involved.

| Command in order | Upstream ms | Revised ms | Upstream peak MiB | Revised peak MiB |
| --- | ---: | ---: | ---: | ---: |
| `open --json` listing zero sessions | 284 | 113 | 70.0 | 50.8 |
| `find --facet type --json` returning one move | 296 | 175 | 69.8 | 59.3 |
| `why --help` printing usage | 257 | 110 | 69.9 | 50.9 |
| **Whole loop** | **856** | **414** | **70.1** | **59.3** |

All 12 paired loops finished sooner in the revised checkout. Loop times ranged from 687 to 1,093 ms upstream and 336 to 736 ms here. **Search improved least.** It still imports Sharp and CSS Tree, and in the last pair it took 349 ms here versus 257 ms upstream. Each of the 72 measured calls exited successfully with empty stderr and byte-identical stdout for its command.

## Measurement

The [script](dispatch.mjs) ran one warm-up loop per checkout, then alternated which checkout ran first across 12 pairs. It measures wall time from before spawning Node through command exit and output collection. An identical Node preload in both arms reads `process.resourceUsage().maxRSS` at exit and writes it to a separate pipe. Timing includes the probe. The [raw samples](dispatch.json) use milliseconds and KiB in the command order above. Each table cell is a median. For the loop row, each observation sums the three times and takes the highest of the three peak RSS readings.

We compared upstream `8f800d9` and this branch on shared Linux x64 with four vCPUs, Node 24.22.3, Sharp 0.35.6 and CSS Tree 3.2.1. The dependency trees matched. Filesystem caches could stay warm. These results compare whole checkouts, so they cannot isolate the exact cost of the registry change. Global help still loads all commands. Page visits, live CSS analysis, large libraries and persistent batches need separate measurements.

## Repeat offline

From this branch, use an upstream checkout with the same dependencies installed. The test home needs one saved move with an ID. The JSON files in `examples/moves` are inputs for `move add` and lack saved IDs.

```sh
upstream=/path/to/upstream
fixture=$(mktemp -d)
mkdir "$fixture/moves"
cat > "$fixture/moves/garden.json" <<'JSON'
{"id":"garden","facet":"type","name":"Heading","claim":"a large italic heading","fails":"with many lines of text","effect":"clear reading","source":{"basis":"typography"}}
JSON
node bench/dispatch.mjs "$upstream" "$fixture" 12
```
