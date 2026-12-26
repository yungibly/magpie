# What survived the edit?

We asked agents to create a dance season, a pottery shop, a swim programme and a soda gift shop. Each client had a complete visitor task, an identity to invent and two Awwwards references. Three agents per client built entire working sites from scratch. Three more agents per client reviewed the results blind.

**Reviewers preferred the revised sites for restraint in 11 of 12 votes against each alternative. The workflow missed our goals for craft and overall preference.** We kept the engineering gains, changed the guide and tested the changes on further projects. The numbers below belong to the versions tested.

## Frozen comparison

Each cell is wins / losses / ties for the first named workflow. A single reviewer makes all three comparisons by ranking three anonymous entries. Each criterion has its own ranking. The last column counts clients with two or more strict overall votes.

| Comparison | Craft | Restraint | Overall | Clients won |
| --- | ---: | ---: | ---: | ---: |
| Revised vs browser tools | 3 / 9 / 0 | 11 / 1 / 0 | 6 / 6 / 0 | 2 of 4 |
| Revised vs earlier Magpie | 6 / 6 / 0 | 11 / 1 / 0 | 2 / 10 / 0 | 0 of 4 |
| Earlier Magpie vs browser tools | 2 / 8 / 2 | 10 / 2 / 0 | 11 / 1 / 0 | 4 of 4 |

Every site passed 15 direct visits and two workflows on its first attempt. All 204 checks passed. The revised sites averaged 35.2 words and 7.0 controls in the initial desktop view across the three direct routes. The browser sites averaged 40.6 and 7.8. On phones the gap was much smaller at 32.2 and 7.0 versus 33.6 and 7.2. Nobody was rewarded for a low count. Removing an explanation can make a task harder.

| Client and task | Strict revised votes vs browser tools | Strict revised votes vs earlier Magpie |
| --- | --- | --- |
| Veld · reserve two seats | 3 craft, 2 restraint, 2 overall | 3 craft, 3 restraint, 1 overall |
| Common Kiln · assemble a pottery enquiry | 0 craft, 3 restraint, 0 overall | 0 craft, 2 restraint, 0 overall |
| First Set · plan a week of swims | 0 craft, 3 restraint, 3 overall | 3 craft, 3 restraint, 1 overall |
| Nib · fill a crate and make a gift card | 0 craft, 3 restraint, 1 overall | 0 craft, 3 restraint, 0 overall |

### The decisions behind the votes

**Veld.** Both alternatives opened on a performer against red stage light. The revised builder put the dancer in front of giant lettering on paper, with successive vermilion silhouettes tracing one arm. Every reviewer gave it the edge in craft. Two preferred the atmosphere of the earlier tool's performance photographs overall. We added a way to see original photographs beside their actual crops across the site. A designer can now look for the particular gesture or quality of light a treatment loses.

**Common Kiln.** The new shop had a clear, compact release page. Some buyers could still mistake the price of a pair for a unit price. A height illustration that would have helped was behind a control. A tracked detail sheet now puts the actual choice and nearby information from several screens together at reading size. We used this site for a second pass under critique.

**First Set.** The browser version had the strongest identity for the judges. The revised one won every comparison with it on overall usefulness. The revised plan placed the meeting time close to the start. Two reviewers preferred the earlier tool overall, where all five starts, prices and a gate note fit in one phone view. This was a reason to keep the craft, restraint and overall votes independent.

**Nib.** The revised shop previewed the six bottles but left the greeting in the input field. The earlier tool's site drew the actual message on the postcard. It let someone inspect the gift they were about to send. All three reviewers preferred it. An early sketch for the revised shop had a hand-drawn name behind the bottles. The builder set it aside after worrying about the caps crossing the lettering and nine pixels of phone overflow.

### When a warning and a design problem look alike

At 390 px, the outer bottles' rectangular images crossed the edge of the screen. The visible parts of the bottles still had roughly 17 and 15 px of clearance. An exploratory outline around the caps cut into the shape of the name. It addressed the wrong problem.

The overhang did matter on a phone. Chromium scaled 399 CSS pixels into 390 and exposed a blue strip on the right and bottom. A narrow desktop window hid the effect. The smallest working repair kept the lettering and the angles intact.

```css
@media (max-width: 800px) {
  main { overflow-x: clip }
}
```

Here the whole `main` was a single piece of artwork. Check what that container holds before clipping anything. On the 1440 px desktop the two PNGs matched. At 390 px in desktop mode just 30 of 329,160 pixels differed by up to eight RGB levels. With touch emulation the page filled the screen again. Seven narrow widths from 320 to 768 px cleared document overflow in both modes.

The sketch comparison now supports the same touch and phone scaling as the blind review. In a replay across twelve sketches from the first six clients, all 24 desktop and phone PNGs matched the corresponding blind views pixel for pixel. Only Nib's second sketch showed the width mismatch. Try this with your own two drafts and a stylesheet containing one proposed change.

```sh
magpie review a.html b.html --mobile --try repair.css --trace --png
```

The last row shows the change on the second sketch. The two originals stay visible. Look at the relationship that made the idea worth saving, then check the effect on someone using the page.

We found a second trap while replaying the finished gift shop. The terminal report called a 22 px paragraph the display type. The dominant lettering was a drawing. The image check also flagged three flavour illustrations with wide CSS boxes. We rendered each SVG separately in its box at 480 × 423 px. The edges of the dark ink stayed within one pixel of a render with `object-fit: contain`. Forcing `preserveAspectRatio="none"` moved some edges over 40 px. The check had measured the box correctly. It could not tell whether the illustration stretched.

Sketch summaries now put changes to the controls and visible warnings ahead of contrast comparisons. The full counts remain in JSON. Journey reports label the largest sampled DOM text and ask for a visual check of image proportions. On 61 saved replies the median reduction in terminal bytes was 36.6%.

## Development and follow-ups

**Hoist.** The pilot let people design and download a flag. The candidate beat browser tools on all three measures in all three votes. It lost all three restraint votes to earlier Magpie. A picturesque setting could compete with the flag in the actual maker. We added CSS and removal trials to the last populated step of a journey. The four-client comparison began after that change.

**Near Earth.** Three fresh builders independently split the same planet into the same two photographs. The revised exhibition won all three craft and overall votes against each alternative. Reviewers pointed to a later screen. Small line drawings connected a shape in one landscape with a similar shape in another. The phone collection was longer, and browser tools won every restraint comparison with it. This is a separate one-client result after adding crop comparisons. It cannot establish which part of the process made the difference.

**Common Kiln second edition.** Each new editor got just its own build and the three reviewers’ observations for that build. There were no votes or other sites in the assignment. The revised version now labelled the prices per pair. It brought the height drawing forward to the shelf and drew the customer's actual mix in the bag. It beat the browser version 2–1 overall, then lost 1–2 to earlier Magpie. Both alternatives still beat it 3–0 for craft. The other builders also responded to feedback. The comparison cannot isolate the effect of any one change.

## Which idea deserves another pass?

We deliberately revisited two discarded openings. The art direction for Nib already favoured the second one. Four fresh reviewers per pair saw both **untreated** sketches on a desktop and a phone, plus the reference boards. Nobody told them the earlier choice or what anyone else preferred. The alternatives traded places between reviews.

| Opening | What worked today | What to develop |
| --- | --- | --- |
| Nib | All four chose the discarded sketch | All four chose the discarded sketch |
| Near Earth | All four chose the selected sketch | All four chose the selected sketch |

All eight passed the duplicate-image check. For Nib, the bottles interrupting the big wordmark made a single shape the shop could own. All four noticed the blue edge of the cream background on the phone. Every reviewer rated that sketch lower on responsive usability, 3 versus 4, and still preferred it overall. Three suggested extending it to the edges. For Near Earth, a fan of physical prints showed the range, but obscured the texture of each landscape. The split globe kept both places legible. All four suggested making a channel in the water line up with a contour in the desert across the cut.

There was no split between execution and potential in either vote. That limits what we can say about asking both questions. The useful difference was between the builder's decision and a fresh read of the images. A unanimous model panel can also repeat the same suggestion. Test the suggestion against the pictures before making it permanent.

### Nib as a complete site

Two new editors started from the same finished Nib site, original sketches, sources, guide and client requirements. One developed the previously chosen opening. One brought back the discarded one. Before they started, both were asked to preserve the strongest relationships and work on changes with a visitor benefit. The second editor also received a specific request for direct overlap without cut-outs and the diagnosis of the overflow. Neither editor saw any votes. This is an art-directed revision study. Both editors used the same CLI.

Both changed the hardest screen. The live greeting, six actual bottles and chosen quantities now sit on the card itself. One editor used an airmail border, a gull carrying a letter and fruit drawings with the flavours. The other repeated the harbour, kept the bottles in front of the name and made the first bottle choose the stamp.

All three reviewers preferred each new site to the original on craft and overall. The revision based on the discarded sketch won 2–1 for craft and 2–1 for restraint against the other revision. It lost 1–2 overall. The airmail edition traded away restraint, losing 0–3 to the original. On a phone there were fruit drawings, bottle characters and buttons all asking for attention.

The useful criticism was about a different part of the page. A person who starts in the crate may have missed the flavour descriptions. Every reviewer noticed the airmail version's tasting notes beside the counters. We kept those few words in a separate unscored example with the original overlapping opening. We also tried a 50-character message. Looking at the exported card next to the preview let us check how it would arrive.

### Dog Ear and the actual print

The fresh brief was to make a bookplate for someone you love. Each builder had to illustrate three editions, make them work in one ink, fit a name and deliver a 1200 × 1600 PNG.

**Browser tools won all three votes for craft and overall against both Magpie sites.** Its first screen showed a fan of signed bookplates. Each animal had its own silhouette and border. The hare arched across the hills, right under the arc of the lettering. The trade was slower comparison on a phone. The last of the three big prints was a long scroll away.

The earlier Magpie build had a dog running with a finished plate. The revised site put a bespectacled dog between the words Dog and Ear. It had a terrific studio mark, and you could see all three editions at once on the phone. But you could reach the end of the second page without seeing the gift with a name on it. The download gave pixel dimensions without a suggestion of how big to print it. Earlier Magpie beat browser tools 2–1 for restraint. The revised site beat earlier Magpie 2–1 for craft and lost 1–2 overall and 1–2 for restraint.

Would the choice change if reviewers could see just the prints? Three other reviewers saw the nine actual downloads, with the same ink and name for each edition across studios. The shortest name was three characters. The longest filled all 32. All three picked the browser set again. The revised set beat earlier Magpie 2–1. All three noticed the small type on the earlier set’s longest name. Two worried about fine white marks closing up on the browser set. Physical print quality remains untested.

### Editing the same shop

We held the illustrations fixed. Three new editors began with identical copies of the revised Dog Ear site. They had the same brief and references, with no access to the votes or critiques. One used browser tools alone. Both others used Magpie at `8c01c00`, one with the guide at that revision, one with a shorter guide that starts by asking the editor to put the opening beside the actual result of a choice.

The shorter-guide editor put a named print inside an open book, with the dog reading on the facing page. A folded corner made a joke of the name. The red endpaper came back behind the actual print as the visitor typed. The two other editors kept the dog between the words on the desktop opening. All three added a size in inches to the press. We compared two downloads from each edit with the original site's corresponding files. All six matched byte for byte.

All three reviewers put the shorter-guide edit **first for craft, first overall and last for restraint**. Every one thought the red endpaper competed with the vermilion print. The other Magpie edit beat the browser edit 3–0 overall and for restraint. The browser edit beat it 3–0 for craft.

This is the most useful example of what to ask before changing a site. What does the visitor want to take away, and where can they see it? The editor changed how the gift was presented without redrawing the product or adding a tour of its features. The result supports trying the shorter guide. With only one editor per condition it cannot tell us how much of the difference came from the instructions.

### Was the unanimous recommendation worth taking?

The three reviewers had all suggested a paler area near the plate. We tried that advice before applying it. We also tried leaving the red alone and removing the stars. Only the preview background changed. The versions shared one opening and the exact same prints.

Three fresh reviewers saw the opening, the empty press and two filled orders at both widths. They saw black, vermilion and cobalt on the three different illustrations. They knew the print files were identical. They saw neither the recommendation nor the names of the treatments. Each treatment appeared once in each position.

**Every reviewer put the original first for craft and overall, the plain red first for restraint and the lighter treatment last on all three measures.** The original stars recalled the book in the opening. My attempt to make the centre paler created a glow around the print. The reviewers thought it weakened the paper edge. All three still had suggestions for the treatment of stars near that edge. We kept the original.

This was a separate comparison of three backgrounds, with three more valid duplicate checks. It tells us about one implementation of the advice. A different version of the fade could have worked. A reviewer can point out a real cost and still propose a change that makes the design worse. Keep the original in the comparison.

## What the extra work cost

A faster command can still invite more experiments. Across the four frozen clients, builders using the revised workflow left 32 review directories and 117.0 MB of review and analysis files. Those using earlier Magpie left 24 and 95.4 MB. The revised folders were smaller for Veld and Nib and larger for Common Kiln and First Set. These figures count retained files, including interrupted attempts, and exclude the two source studies, browser profile, project and the builders’ own screenshots. They measure neither total work nor reasoning tokens.

We shortened the guide, removed the requirement to try a subtraction in the final fresh assignment and combined a journey, its full pages and CSS trials in one review. Ask for the files you will actually inspect. Use a blind panel when a decision warrants it. Across 24 pairs of local review and journey calls, the median reductions were 35.8% in elapsed time and 35.5% in estimated CPU time. At the last timed revision the clean installation had grown by 176 KiB. See the [paired measurements](../../docs/PERF-ART.md) for the workloads, regressions and the earlier run.

## What a vote means

For each new client, three fresh agents each built an original working site from the same client brief, image kit, local fonts, automation hooks and Awwwards screenshots. The browser-only builder had Playwright. The two tool builders also had the same references saved in Magpie and followed the design guide for their version. They made their own design decisions. In the frozen comparison the revised assignment asked for type proofs, two competing runnable sketches, a side-by-side study and a real subtraction test. Every assignment asked for multiple visual passes and the complete journey. No builder could see a competing design or a previous score. Time and token use were open-ended. This measures a workflow with its instructions.

Each site had three routes. We checked them at 320, 390, 768, 1024 and 1440 CSS pixels in fresh Chromium contexts. We ran one end-to-end workflow at 390 and another at 1440. The phone context enabled mobile and touch emulation. The automation used Playwright clicks at both widths. We checked outcomes such as a calendar event, quantities in an order or a changed download. Each visit checked document overflow, viewport size, media and page errors. These checks do not catch every usability or accessibility issue.

For each complete-site comparison three fresh reviewers saw two reference boards, two comparison boards and the 24 full pages behind them. The screens included the opening, selection, direct entry and a populated state at 1440 and 390. The order was shuffled and rotated so each site appeared once in each position. The reviewers saw only lettered packets. They ranked visual craft, restraint and overall suitability separately, with ties allowed. They explained the evidence for every site, a cost of their choice and a concrete improvement. A separate duplicate-image check required a tie. Still images can hide working features, especially details behind a tap. Consider the functional evidence alongside them.

For the separate print rankings we removed identifying filenames and metadata, rotated the three studios and showed three fresh judges all nine PNGs and a reduced comparison board. The judges saw no websites or reference boards. The print ballots had a duplicate control and allowed ties.

Across seven fresh briefs and three editing exercises, 29 distinct sites passed all 493 checks on the first attempt. That count excludes the unchanged Nib replay and the separate example. The 30 whole-site reviewers, eight sketch reviewers and three print reviewers all passed the duplicate-image check.

All builders and reviewers were GPT-6.3 Astra at maximum reasoning effort. Repeated judgments on one set of three builds are correlated. There was one build per condition per client and no human panel. Differences can arise from model sampling, effort, illustration skill and interpretation of the brief. Treat the results as a small case study.

### Versions and scope

| Stage | Revised workflow | Use |
| --- | --- | --- |
| Hoist | `661c9fd` | Development on a flag customizer |
| Veld, Common Kiln, First Set, Nib | `f139a16` | Frozen four-brief comparison |
| Near Earth | `20a48ed` | New photography brief after adding crop comparisons |
| Common Kiln revision | `a237b3a` | New editors, each starting with the corresponding original site and its three critiques |
| Nib second editions | `1ad2be3` | One unchanged build and two new treatments of its original concepts |
| Two sketch comparisons | `99bfc1c` | Independent votes on the idea to develop and the current execution |
| Dog Ear | `ddf743b` | New illustration brief with the shorter guide |
| Dog Ear revision | `8c01c00` | Editing the same site with browser tools, Magpie or Magpie with the shorter guide |
| Phone replay | `c3eeb07` | Compared sketch sheets with blind panel frames, without new design votes |
| Review summaries | `6eec0ee` | Terminal copy and scope, tested by replaying saved reports |

The earlier tool was `1c5c037` for the seven new builds per workflow and the Common Kiln revision. Both Magpie conditions used `8c01c00` in the Dog Ear revision. The held-out goal was at least nine of twelve overall preferences and three of four client majorities over browser tools, a strict majority for craft and restraint over each alternative and clean workflows. The pilot, follow-ups, sketch comparisons and revisions are separate from that evaluation. A later improvement cannot retroactively change a frozen result.

## Recompute the comparisons

Run `node bench/design/craft-report.mjs` in a checkout. It needs no browser or npm install. [The data](craft.json) list the anonymised scores in original input order. For the three workflows that order is browser tools, earlier Magpie and revised Magpie. In 10 the two Magpie columns mean `8c01c00` with its original guide and the same code with the shorter guide. Ranks start at one and can tie. Each route entry records words and controls. The fourth entry is the populated task. Counts describe the study and have no effect on a vote.

For sketch pairs each row records execution validity, the execution choice, idea validity and the idea choice. Zero denotes the first sketch, one denotes the second and null denotes a tie. The separate sketch ratings use 0–4, higher being better. They describe the two sketches in input order for each reviewer. The Nib second editions use the original revised site, a fresh treatment of the selected sketch and a fresh treatment of the discarded one, in that order. No reference screenshots, user files or website assets are included.

The `mobile` rows record the sketch, viewport and differences from the blind reviewer PNGs. `pixels` counts RGB pixels with a difference and `max` is the largest channel difference. The initial sketch votes for Nib and Near Earth used touch emulation. The other four clients' opening packets for this replay were generated later for pixel comparison alone.

The `prints` rankings have a validity flag and one set of three ranks in the same input order as the websites. The `paper` entry uses the whole-site rank format with the original, paler and plain backgrounds in that order. Each `storage` row counts one builder's saved review and analysis files, with each hard-linked file counted once. Saved tours, comparisons, direction boards, ordinary reviews, sketch sheets and type proofs use keys `t`, `c`, `d`, `r`, `p` and `type` respectively.

The same script recomputes [local review costs](craft-runs.jsonl), [installed CLI timings](craft-cli.jsonl), [live panels](craft-panel.jsonl), [thumbnail preparation](craft-tiles.jsonl), [board encoding fidelity](craft-boards.jsonl) and [terminal output](craft-text.jsonl). Timings use milliseconds. Sizes use bytes. See [performance notes](../../docs/PERF-ART.md) for versions, workloads, pixel checks and limitations.

## References

The fourteen references were Awwwards Sites of the Day. Hoist was the development brief. Briefs 02–05 were held out. Near Earth and Dog Ear were separate follow-ups. The revisions reused the references of their original briefs. Each site contributed an opening view and two stops at both 1440 × 900 and 390 × 844 CSS pixels. Scroll percentages refer to available document travel. Wheel percentages refer to a cumulative 2,800 px of wheel input.

| Brief | Awwwards entry | Original site | Stops after opening | Capture notes |
| --- | --- | --- | --- | --- |
| 01 Hoist | [Aardvark Book Club](https://www.awwwards.com/sites/aardvark-book-club) | [aardvarkbookclub.com](https://aardvarkbookclub.com) | Scroll 35%, 76% | The phone frame was moving at 76%. |
| 01 Hoist | [Noho](https://www.awwwards.com/sites/noho) | [noho.ink](https://noho.ink) | Scroll 35%, 76% | An earlier attempt timed out. The retained run has all six frames. |
| 02 Veld | [SOIL](https://www.awwwards.com/sites/soil) | [soil-net.jp](https://soil-net.jp/) | Scroll 28%, 68% | Motion or loading at both widths. One script error at each stop. |
| 02 Veld | [Amrit Palace](https://www.awwwards.com/sites/amrit-palace) | [amritpalace.com](https://amritpalace.com) | Scroll 28%, 65% | No capture warning. |
| 03 Common Kiln | [Pedestal](https://www.awwwards.com/sites/pedestal) | [www.pedestal.com](https://www.pedestal.com/) | Scroll 24%, 66% | 12–13 script errors per stop. The phone view at 66% shows missing media. |
| 03 Common Kiln | [Yucca Packaging](https://www.awwwards.com/sites/yucca-packaging) | [yucca.co.za](https://yucca.co.za/) | Scroll 25%, 59% | Two script errors at each stop. |
| 04 First Set | [Casa Momo](https://www.awwwards.com/sites/casa-momo) | [www.casamomo.at](https://www.casamomo.at/) | Scroll 35%, 76% | One script error at each stop. The right half is empty at 35% on desktop. |
| 04 First Set | [Baseline Studio](https://www.awwwards.com/sites/baseline-studio) | [www.baseline.agency](https://www.baseline.agency/) | Scroll 32%, 68% | Motion or loading at both widths. Desktop measurements capped at 240 regions. |
| 05 Nib | [Agrumea Farm](https://www.awwwards.com/sites/agrumea-farm) | [www.agrumeafarm.it/en](https://www.agrumeafarm.it/en) | Wheel 35%, 100% | The jars change with wheel input. Document offset stayed at zero. |
| 05 Nib | [Maxima Therapy](https://www.awwwards.com/sites/maxima-therapy) | [maximatherapy.com](https://maximatherapy.com/) | Scroll 36%, 72% | The desktop frame at 36% falls between sections. |
| 06 Near Earth | [Pensatori Irrazionali](https://www.awwwards.com/sites/pensatori-irrazionali) | [pensatori-irrazionali.com](https://pensatori-irrazionali.com/) | Scroll 24%, 67% | Desktop background and canvas colours excluded. A page script failed on phone. |
| 06 Near Earth | [Oimachi](https://www.awwwards.com/sites/oimachi) | [www.oimachi.co](https://www.oimachi.co) | Scroll 33%, 76% | Opening is a motion piece with no measured type. Text appears further down. |
| 09 Dog Ear | [Fine Acts](https://www.awwwards.com/sites/fine-acts) | [fineacts.co](https://fineacts.co/) | Scroll 28%, 66% | The phone frame settled away from 66%. |
| 09 Dog Ear | [Shed](https://www.awwwards.com/sites/shed) | [shed.design](https://shed.design/) | Scroll 32%, 66% | No capture warning. |

The images remain private. These are captures of the linked sites as they appeared during the trial. They may differ from the award versions. Script counts are the values recorded at each stop and can include the same failure at both stops.
