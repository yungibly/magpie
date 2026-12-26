# What should a book lover see?

In [round 03](STUDIO.md), every judge chose the older Magpie build of Half Drop. It showed two overlapping sheets of paper. The losing design had a promising illustration of an open book. Its waves broke at the seams. On a phone the proof slipped out of view as you worked.

We kept the book. Choose a pattern, change its ink and spacing, then click **Half Drop**. The book now opens on the endpapers you just made.

![Earlier winner on the left and the book on the right. Desktop and phone openings above the matching press views.](half-drop.webp)

The first view on a phone is a single bookplate. The press gives the sheet most of the page, then fits the ink, spacing and download underneath. The same drawing routine makes the endpaper, the samples, the working proof and the PNG. Pip has seeds in pomegranates on a curling vine. Fish swim in opposite directions through the waves of Ripple. The folds of Kite form eight-pointed stars.

## What it took

First, two fresh builders, GPT-6 Luna and GPT-6.1 Terra, each got the losing site, notes on its problems and the same Magpie 0.2.0 package. Both had the brief and the desktop and phone studies of [Daylight](https://www.awwwards.com/sites/daylight) and [Telepathic Instruments](https://www.awwwards.com/sites/telepathic-instruments). Both improved on the earlier winner for restraint. Both lost to it 0–3 on craft and overall.

**The sheet and the site gave different answers.** A separate panel saw only the actual 1800 × 2400 downloads. Luna beat each rival 2–1 overall. It had fixed the repeat in the file. All three site judges still saw breaks in the separately drawn opening.

The book above was a further art direction pass with access to earlier work, critique and extra time. We redrew the plates and rebuilt the pages, retaining a helper from Luna’s version. The book beat both the earlier winner and Terra’s revision 3–0 on every axis. Two reviewers still found Kite too fine on a phone at eight repeats. On the prints alone, the book beat the earlier winner and Luna 3–0 each for craft and overall. It **lost on restraint** to both. Intricate endpapers can compete with an ornate title page.

We tried teaching the move. Two more builders started from the same losing site. A new guide paragraph asked for a competing sketch from a blank page, starting with the object the visitor gets. Luna sketched one result per idea. Terra sketched two, though its second repeat count differed from the live comparison. Terra’s new site beat the first Terra revision 2–1 overall. Luna’s lost to its first revision 0–3. All three judges noticed the phone proof had shrunk to roughly 82 pixels wide. Neither displaced the earlier winner. We kept the sketch exercise and made it cheaper to repeat.

## Compare another drawing

```sh
magpie review :5173 --mobile --flow steps.json --fields id,board
magpie review rough.html --against TOUR --fields board
```

Use your flow and replace `TOUR` with the returned ID. Give the sketch a `data-idea` and match its `data-scene` values to the captured labels. You can stop the server after the first command. Change the sketch and repeat the second. A saved download step shows the rendered file. Run the real journey again to verify a new build.

| Sketch and site | Record once | Replay median | Saved median | App requests per comparison |
| --- | ---: | ---: | ---: | ---: |
| Thread and Somersault | 10.71 s | 6.98 s | 1.63 s | 34 → 0 |
| Table and Half Drop | 4.01 s | 10.77 s | 4.17 s | 32 → 0 |

[Measurements and image hashes](saved-journeys.jsonl) come from a shared Linux host. Each site had three scenes at 1440 and 390 px. Before timing, we verified all 24 pairs of decoded RGB images matched. We alternated order in a warm batch session, discarding one warm-up pair per site. All eight timed pairs were faster with saved frames. The median saving within pairs was 70.1%, excluding the first recording. Chromium still renders the sketch.

## Reading the evidence

[Ballots, the experimental paragraph and PNG hashes](redesign.json) accompany this study. Each panel used three fresh GPT-6.3 Astra contexts with anonymous, rotated assignments. The scores and evidence follow the input list. Rank 1 is best. The order field maps A, B and C to zero-based input indices. The panels called `sheets` and `ink` judged downloads. The other four judged sites. In the inputs, `prior` means the earlier winner, `bind` the book, `east` the second Luna and `west` the second Terra.

We checked three routes at five widths and two full journeys per site. For the book we also checked all 63 combinations. Each phone download matched the canvas pixels at both widths and carried 300 ppi metadata. Three settings had downloads at both widths. We did not test a physical press.

These are extra trials outside the main study. Each site verdict combined both widths. The reviewers share a model, time varied and the book had more help. Even the same prints can change places. With the book in the lineup, a new panel preferred the earlier winner to Luna 3–0 overall. Terra compared sketches with the live site. Luna compared sketches alone. Both sketch boards flagged missing fonts because the files were outside the sketch folder. The finished sites loaded their fonts. Saved comparisons came later, including a reconstruction of the book sketch. The timings measure iteration cost. The effect of the shipping guide on design quality remains open.
