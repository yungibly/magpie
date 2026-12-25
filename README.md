# magpie

A command line tool that lets a coding agent visit a website, work out why its design works, and keep the decisions. Not the page.

A screenshot shows an agent the effect without the cause. Copied code shows the cause without the effect, and brings someone else's work along with it. A typical section has hundreds of style declarations, and perhaps ten of them carry the design. magpie helps an agent find those ten, prove that they matter, and write each one down as something it can use elsewhere.

What it keeps is called a **move**: one design decision, with

- a claim about what the decision causes, and where it stops working
- a small runnable example with invented content, and settings you can turn
- a picture of the same page with and without it

![The same page with and without one decision: heading and explanation set at one size, separated only by tone](examples/one-size-two-tones.png)

*A move about type. Top left with it, below without it, and both again on a phone. The heading and its explanation share one size and differ only in tone, so the explanation gets read.*

## Fast exploration in this branch

Use `peek` for a quick first impression, `open` for a full study and `batch` to share the Node process across an agent session. This branch includes the original library and study commands. Dependencies are unchanged.

```sh
magpie peek https://stripe.com --width 390 --height 844
magpie open https://stripe.com --as stripe
magpie peek --session stripe --at 236,285 --at 710,300 --no-shot --json
```

A URL preview uses a temporary browser context. It takes a PNG and samples headings, controls and media after DOMContentLoaded. Allow extra time with `--wait 800`. Animations, fonts, loaders and app data may still change. A point can hit an overlay. Inspect the image before trusting a selector. Without a URL, `peek` measures the open tab at its current scroll position. `--no-shot` keeps the response small and skips writing another image. Coordinates are viewport CSS pixels.

```sh
magpie batch <<'JSON'
{"id":1,"args":["peek","https://www.awwwards.com"],"select":["title","file","hits.*.selector"]}
{"id":2,"args":["open","https://stripe.com","--as","stripe"],"select":["sections.*.handle","sections.*.y","overview.file"]}
{"id":3,"args":["peek","--at","236,285","--no-shot"],"select":["hits.0.selector","hits.0.style"]}
["close"]
JSON
```

Write one trusted argument array or request object per line and read one reply per line. An agent can keep stdin open, read the first result, then choose the next command. `select` projects paths from the command's JSON result. Wildcards map arrays in order and absent fields become `null`. Errors have `ok:false`. Later requests still run and the process exits 1 at EOF after any failure. Choose `--home` once on the outer command. Requests have the same authority as the CLI, including commands that can change pages or the library. Never pass untrusted page content as a command.

[Benchmarks and limits](bench/README.md) include original and revised full opens, live measurements, and fresh URL previews. These commands are available in this branch.

## Install

Use Node 20.9 or newer. Start in the extracted Magpie Next directory or the checkout where you applied the patch.

```sh
npm install
npm install --no-save playwright
npx playwright install chromium
node bin/magpie.js
```

The last line prints the list of commands. magpie brings no browser of its own: the two lines before it fetch Playwright and the Chromium it drives. Run `npm link` if you would rather type `magpie` from any folder.

To let Claude Code use it, link the skill, which tells the agent how to work with the tool:

```sh
mkdir -p ~/.claude/skills
ln -s "$PWD/skill" ~/.claude/skills/magpie
```

Any other agent that can run commands can read [skill/SKILL.md](skill/SKILL.md) directly.

## An example

You will mostly ask your agent, in your own words:

> Look at https://example.com and tell me why the pricing section feels so calm. Keep what is worth keeping, then use it on my booking page.

Behind that, the agent does something like this:

```sh
magpie open https://example.com --as calm      # opens the page, finds its sections, makes one overview picture
magpie look s4                                 # marks the parts of a section and says what each one is
magpie why e12                                 # the styles behind one element, as they were written
magpie take s4 --as calm-pricing               # saves the section as study material
magpie ablate calm-pricing                     # undoes one decision at a time, to see which ones matter
magpie ablate calm-pricing --try 'loud borders: .plan { border: 2px solid #111 }'   # tests the agent's own theory
magpie judge calm-pricing                      # compares the versions without knowing which is the original
magpie act e12 hover                           # what changes on hover, focus or click, and with which timing
magpie motion s4                               # what moves while the page loads and scrolls, as a recipe to rebuild
magpie sweep s4                                # the widths where a section changes, and the rule in between
magpie canvas s1                               # animated artwork: reads its shader and undoes one control at a time
magpie move new moves/quiet-price --from calm-pricing:d3   # d3 is one of the decisions ablate found
magpie move add moves/quiet-price.json         # checks the example, takes the two pictures, stores it
```

The `--try` step is the one that teaches most. The agent writes down why it thinks a section works, removes exactly that, and looks at what is left. Good-sounding reasons often turn out to be wrong: on one page the headline seemed to blend into the artwork because of its blend mode, but undoing that changed almost nothing. What did it was the layering, with one copy of the words under the artwork and one over it.

Later, for something new:

```sh
magpie find "make the main action obvious"
magpie mix "a booking page for a small workshop"           # lists the moves there are, to choose from
magpie mix --colour spend-the-accent-once --composition one-off-centre-line "a booking page for a small workshop"
magpie similar booking.html
```

`find` searches your moves. `mix` combines the ones your agent picks into one brief for whoever builds the page. It points out where they pull against each other, warns when more than two come from the same website, and puts them on one page together to see whether anything breaks: a picture that ends up over the headline, text that can no longer be read, or words that disappear too soon while the page scrolls. `similar` compares the finished page with everything you studied and says whether it is inspired, leaning, or too close, and what to change. One drawing, photo or icon set taken from a source is too close by itself, even recoloured or resized.

A few moves come with the project, so you can try this part straight away:

```sh
magpie move add examples/moves/*.json
magpie find "a menu gets lost on the panel" --sheet
```

**Your taste matters most.** When you save something, say why you liked it (`--note "it feels like a printed ticket"`). Your reason stays with the move, helps it come up first when an agent searches, and is meant to outrank anything the tool measures.

## Does it lead to better pages?

Not in our tests so far.

- **Twenty pages** from four briefs, ranked by six agents who did not know which was which. Pages made without any reference came out best. Moves did no better than clean code.
- **Three homepages** from one brief, shown unlabelled to one person: from the brief alone, with screenshots of an admired site, and with those plus its type scale, spacing and colours as magpie measured them. The one from the brief alone was picked.
- **Three animated ribbons**, compared the same way: all three looked good, and only the one from the brief alone had a convincing end to its cloth.

These tests are small, and one model built everything. But they point the same way: an agent that can already design does not get better by being handed references. Use magpie to find out how a page does something, which of its styles matter and what happens without them. That is worth knowing, for you and for your agent. It is not a shortcut to a better design.

## What it will not do

- **Judge beauty.** magpie measures how much a decision changes, never whether the result is better. That takes eyes, yours or your agent's.
- **Copy for you.** A move is refused if it carries over phrases, distinctive class names, pictures, drawings or fonts from the section it came from. Pages you capture are private study material and stay out of git.
- **Promise you are in the clear.** `similar` catches copied words, pictures, icons and code, and a look taken from one source. It only knows the references you saved with `take`, and it says which ones it left out and what it could not measure. A section of only a few parts, such as a list of three short rows, is too little to recognise a layout by. It compares what a page loads, so it cannot judge canvas, video or the overall idea, and a picture that was cropped hard or redrawn by hand can slip past it. So can a layout that was mirrored or given other column widths. It is a second opinion, not legal advice.
- **Get past closed doors.** It does not log in, and it does not disguise itself. Some sites turn it away, and it says so.
- **See everything.** It waits for pictures that arrive late and names the sections that still look unfinished, but it can miss some. Some embedded frames can be photographed but not read. `magpie canvas` reads most WebGL and 2D canvases, but not how their 3D models and pictures were made, and it lists what it could not try. Timings written in CSS are exact. Motion driven by a script is estimated from the frames it saw, and on heavy pages `magpie motion` gives a range or says that it cannot tell.

It is young. Expect rough edges, and expect the commands to change.

## Where things are kept

Everything lives in a `.magpie` folder in the directory you run it from (or wherever `MAGPIE_HOME` points). `moves/` is meant to be shared. Open pages and captured sections are ignored by git automatically.

Run `magpie close` when you are done, to shut the browser it keeps open. It also closes by itself after half an hour of quiet.

## Working on magpie

`npm test` runs the tests. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the pieces fit together.
