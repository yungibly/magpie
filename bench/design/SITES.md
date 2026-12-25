# Blind comparisons of complete sites

Magpie-assisted sites won **9 of 12 votes and 3 of 4 held-out briefs** in a blind review by agents. That met both preference thresholds exactly. Every panel was unanimous. There were no ties or exclusions. All eight sites passed the final workflow checks without site repairs.

For each brief, both builders saw images of the same two Awwwards projects. The assisted builder also used Magpie's measurements and design workflow. The [earlier experiments](../../README.md#does-it-lead-to-better-pages) included building from a brief alone.

| Held-out client | Assisted votes | Control votes | What decided the comparison |
| --- | --- | --- | --- |
| Tidal Index | 0 | 3 | The assisted contents page dropped common names on phones. The control kept “Black-legged kittiwake” beside “The smallest balcony”, so a walker could recognise the story. |
| Rule of Three | 3 | 0 | The chosen poster reappeared on the assisted estimate page. Settings, itemised costs and “Download brief” fit together on a phone. The control explained overprinting more clearly. |
| White Mile | 3 | 0 | The assisted comparison put the last bus time just below aligned bars showing 120 m and 920 m of ascent. The control showed terrain earlier and made the two-walk limit clearer. |
| Orbit House | 3 | 0 | The assisted guide fit five named thumbnails, finding clues and “Log observation” on one phone screen. Its sky chart distinguished sightings from retries. The control had larger labels and a magnifier. |

The clearest lesson was to keep identifying details and the next action together as the visitor changes pages or screen sizes. Hierarchy and comprehension showed the largest difference on the 0–4 scale, averaging 3.75 assisted and 3.25 control. Responsive usability averaged 3.75 and 3.50. The groups scored equally on craft and specificity (4.00), coherence across routes (4.00) and original adaptation (3.83). These results give little evidence of an overall aesthetic advantage.

## Independent phone tasks

One fresh agent per site received a task and a 390 × 844 screenshot that updated after each move. Agents had no access to code, test selectors or the other site. Each tap, scroll, keyboard command, selection, wait or reload counted toward a 30-action limit. The tasks had no effect on the votes or the builds.

| Client | Verified outcome on both sites | Assisted actions | Control actions |
| --- | --- | --- | --- |
| Tidal Index | Used the Shore key to identify the kittiwake, opened the story and reported the safety tip | 6 | 6 |
| Rule of Three | Downloaded a £121.00 brief for 100 A3 copies in two inks on Oat | 6 | 7 |
| White Mile | Identified Glass Ridge as the longer walk with 920 m of ascent, then left only Mirror Water in Compare | 7 | 8 |
| Orbit House | Changed a Pleiades retry to Spotted and confirmed “Counted nine” and 1 of 5 after reload | 15 | 17 |

All eight tasks succeeded. A separate agent checked intermediate screenshots, final states and both downloads. Both Tidal Index agents went straight from the Shore key to the article, bypassing the contents page where the assisted design lost the common names. On the Orbit House control the agent tapped Sirius to bring the Pleiades into view. One attempt per site is too little to establish a speed advantage.

## Method

Each client needed three linked routes and a working activity. Two fresh GPT-6.3 Astra agents at maximum reasoning effort started independently from site folders containing only assets. They got identical copy, data, functional checks, fonts, photographs and reference images. The shared instructions asked for original graphic work and two visual revision passes. All pages had to run locally using HTML, CSS and JavaScript.

| Client | Brief | References |
| --- | --- | --- |
| Low Current | Schedule a festival across two rooms | [PP Neue Montreal](https://www.awwwards.com/sites/pp-neue-montreal) and [Creative Giants](https://www.awwwards.com/sites/creative-giants) |
| Morrow Crumb | Order from a bakery for collection | [Truekind](https://www.awwwards.com/sites/truekind-skincare) and [Fauna Robotics](https://www.awwwards.com/sites/fauna-robotics) |
| Tidal Index | Read a field journal and identify a sighting | [OH Architecture](https://www.awwwards.com/sites/oh-architecture) and [Monolog](https://www.awwwards.com/sites/monolog) |
| Rule of Three | Configure a print run and download a quote | [Creative Giants](https://www.awwwards.com/sites/creative-giants) and [PP Neue Montreal](https://www.awwwards.com/sites/pp-neue-montreal) |
| White Mile | Filter and compare walks | [Fauna Robotics](https://www.awwwards.com/sites/fauna-robotics) and [OH Architecture](https://www.awwwards.com/sites/oh-architecture) |
| Orbit House | Find astronomical targets and maintain a logbook | [21 Hrs On The Moon](https://www.awwwards.com/sites/21-hrs-on-the-moon) and [Anime.js](https://www.awwwards.com/sites/anime-js) |

The source set included 80 signed-out images and 16 contact sheets. Each project had two opening frames and eight later views. Seven projects used document scroll. The lunar site used wheel input and map drags. The 390 px references were narrow browser windows. Original reference pictures remain private.

Both groups could run Chromium, Playwright and their own development scripts. Assisted builders also received the CLI, the [guide](../../skill/design.md) and saved measurements of the same opening captures. They were asked to compose a direction, tour the routes and inspect the result in detail. The held-out assisted builders also tracked a task with motion and touch enabled.

### Development

The first two pairs informed changes to Magpie. All three reviewers preferred the assisted version in each pair. These six votes count only as development evidence.

- Low Current used the same two room symbols on the map and beside performances. Four complete rows fit in the assisted desktop view compared with two in the control. The phone counts were two and one. A texture made painted visibility uncertain. The current tracker distinguishes a geometric fit from that uncertainty. A rotating mark initially added 10 px of phone overflow. The designer repaired it. We also corrected a test selector to match the prescribed day names.
- Morrow Crumb carried an illustration specific to the bakery's former life as a bicycle shop into the pickup slip. Reviewers preferred that continuity and found the control's purchase actions and allergy information easier to see. The guide now asks the builder to check practical constraints and warnings where a visitor makes the decision.

### Held-out protocol

The release comparisons used commit `a09d633`. Before building, we set the threshold at three of four client majorities and nine of twelve assisted preferences, plus clean final workflows and no unresolved material responsive regressions. Each builder could make one functional repair without aesthetic feedback.

All four assisted builders encountered a timing bug in that version of `magpie tour` when following a link during live measurement. They opened the destination directly in the tour and tested the links separately in Playwright.

During development of the fix, the Tidal Index click failed four times in four attempts. Magpie now waits through navigation and can repeat a read without repeating the action. The four original journeys were then replayed with actual links, touch at 390 px and mouse at 1360 px, with motion enabled. All 40 recorded frames were on the expected routes. These replays tested Magpie after the builders finished.

The test runner loaded each route in a fresh context at 320, 390, 768, 1024 and 1360 px, with mobile and touch emulation below 768 px. It ran the customer workflows at 390 × 844 and 1360 × 900, including negative cases and a populated state. The 16 final runs passed. All 136 layout samples were free of horizontal document overflow.

- The first Orbit House test expected all five targets to show their details at once. That failed on the assisted site. We corrected the test for both sites to allow opening details with `open-KEY` as the brief specified.
- On the assisted White Mile site, the warning about a third pick can temporarily cover secondary footer links at 390 and 768 px. Visitors can dismiss it. Task controls stayed accessible.

Three fresh reviewers per client saw the brief, both references, A/B boards and eight full-page images per site covering the three routes and a populated state at both widths. They saw no assignments, implementation or author notes. Each panel saw both orderings, split 2–1. The assisted site appeared as A on eight of the twelve held-out ballots. Reviewers scored both sites on five axes from 0 to 4, picked a site or a tie and explained the cost of their choice. Each had to report a tie on a separate identical-image control. Direct choices determined the result.

Use `node bench/design/report.mjs` to recompute the counts and descriptive means from [the ballots and assignment keys](sites.json) and the [phone task records](phone.json).

## Following up on the Tidal Index loss

The loss is part of the primary result. We then made a separate copy of the site. A fresh agent got the brief, references and a request to identify and repair one significant weakness using a live tour. It saw neither the feedback nor the control. It chose to restore all four numbers, common names and scientific names in the phone contents. All four entries still fit at 390 × 844. The list grew by 72 px and pushed the credits below the fold.

Three fresh blind reviewers chose that revision over the original assisted site. A different panel still chose the control 3–0. Reviewers could identify the feature by name and image on the control cover. The assisted design put “Read the feature” under the issue title and left the essay title in an accessible label on a separate illustration.

The first label check flagged eight groups on five of the 36 original routes. Some were two lines of one identifier. Requiring separate elements and checking rendered text bounds brought that down to five groups on two routes. One was the field journal. The other was Orbit House, where removing some labels made room for other information. This signal calls for inspection. It cannot tell whether the change helped.

To check links, Magpie compares the titles of linked items across a tour without visiting extra URLs. Of the 72 original route views, only six had a comparable link with a heading on another route. Only the assisted Tidal Index cover triggered the check, at both widths. The sample is too small to estimate reliability.

A second agent worked on the first revision without seeing the feedback or control. It tried four layouts and put the essay title beside the action. All three reviewers chose it over the previous revision. One of three chose it over the control. Cropped wing tips in a bird photograph made it harder to identify the species.

For the third pass a new agent toured a populated result as well as the three routes. It had the same brief and references, crop sheets and no earlier votes. The guide asks what a reader can identify before following the next link. The agent added the story title and author beside “Read field note”. On desktop it shifted the crop from 11.1% to 16.5% along the photograph, keeping the same 82.1% of its width. That brought the kittiwake's black wing tips into the frame while retaining the yellow bill. On narrow tablets it gave priority to the bill and legs.

Three new reviewers chose the third pass over the second, and a separate panel chose it over the original control 3–0. The reviewers could connect the bird, the illustrated entry and the suggested essay. They also noted that the reading button had become narrower and that the control offered larger pictures in the index.

All three revisions passed 15 route checks, two workflows and 17 layout checks each. These [follow-up ballots](followups.json) describe successive revisions of a known failure with extra time, new prompts and updated tools. They stay separate from the primary result.

## Limits

The twelve votes cover only four controlled briefs. Reviewers and builders used the same model family, so agreement can reflect shared preferences. The trial measures the CLI, instructions and extra work together. Time and token budgets varied. These results cannot establish human preference, general design ability or which individual command helped.
