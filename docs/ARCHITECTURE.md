# magpie: architecture and contracts

A CLI a coding agent uses to visit sites, understand *why* a design works, and keep the **decisions**
(called *moves*) rather than the page.

## The idea
A page has hundreds of declarations; about ten carry the design. Screenshots show the effect without the cause,
captured code shows the cause without the effect. magpie joins them three ways:
1. **Handles.** The same id (`s3`, `e41`) names a box in a screenshot, a line in an outline, and a node whose authored CSS we can read.
2. **Ablation.** Reset one decision to what a generic page would do, re-render, look at the pair. That is causal evidence for which lines matter.
3. **Moves.** What is kept is a small, content-free, runnable snippet with a with/without pair, not a copy of the site.

## Principles
- **One command surface.** The design commands use the same parser, project store, batch protocol and browser process as the rest of Magpie. Their small descriptors import `src/design/run.js` only when invoked. Public reference visits use a fresh signed-out context per width. A local tour gives all actions at one width the same fresh tab. Every visit closes its context even on failure.
- **Keep studies and trials separate.** `src/design/library.js` stores immutable reference frames. `direction.js` derives a content-keyed summary from the boxes and the pixels. A named scroll stop is a distinct sample. Trial images, CSS experiments, tour data and blind packets live below the private reviews folder. The reviewer sees a separate folder without the assignment key. `decide` checks the supplied packet contents against the recorded hashes before revealing a comparison.
- **The CLI has no model and no API key.** It gives perception and measurement. The agent running it supplies judgement. Never claim quality from pixels: pixel metrics measure *reach* (how much changed), not whether it got better.
- **Context is the scarce resource.** Default output is terse aligned text, typically under 60 lines, plus absolute paths to images. Truncate with an explicit count of what was left out. `--json` for everything.
- **Images are at most 1600px wide**, text in them legible at that size. Prefer one informative sheet to many files.
- **Authored over computed.** `font-size: max(min(6lvh,3rem),2.125rem)` teaches; `48px` does not. Show both.
- **Relationships over values.** "3x body", "0.02em", "half the section padding".
- **Errors say what to do next.** Throw `UserError` for anything expected.
- **Honest.** If something can't be captured (parts of a canvas, cross-origin iframe, closed shadow root), say so in the output. No silent caps.
- **Respectful.** One visit at a time, no bot-detection evasion, no logging in. If a site refuses, report it. Captures under sessions/ and refs/ are private study material and git-ignored; moves contain no copy, logos, images, fonts or class names from the source.
- Plain ESM JavaScript, Node 20+, no build step. Dependencies: sharp, css-tree, Playwright (resolved, not bundled). Don't add others without a strong reason. Small files, comments only for the non-obvious.

## Flow
    explore   open -> look -> why / act / sweep / motion
    artwork   canvas (its own fresh page with a recorder: read, redraw one frame, undo one control at a time)
    study     take -> (agent rewrites draft.html into clean.html) <-> check -> ablate -> judge
    library   move add -> find -> mix -> similar

## Core (src/core, shared; ask before changing a signature)
- `browser.js`  `connect(store)` -> {context, newPage(), page(session), hold(name), free(name), disconnect()}. One detached Chromium per home; pages persist between commands. `privateBrowser()` for rendering local files.
  **Rule: one command at a time per open page.** `page(session)` waits until no other command holds that page, reads the session again, and keeps the page until the command ends. Agents run commands side by side, and two that scroll the same page would photograph the wrong place without noticing. Call `free(session.name)` early if the rest of a command works elsewhere and takes long.
  Viewport changes made by a command revert when it exits (emulation is per-connection), so set the width you need inside the command. Default is 1440x900 @1x.
- `page.js`     settle, warm (scroll once for lazy content), freeze/thaw (CSS animations, rAF, timers, video, scroll and intersection callbacks), frames, resize, shootElement(page, selector).
  **Rule: never pass `fullPage`, or a clip that reaches past the viewport, on a live page.** Chromium resizes the page to 1x1 and back for it, so the picture shows a different layout from the one you measured.
  Use `shootElement` for an element, or `shootBox(page, await scrollerOf(page), {x,y,w,h})` from `scroll.js` for any page box: both scroll one viewport at a time and join the pieces.
  **Rule: wrap every direct screenshot in `steady(() => …)` from `util.js`.** On a busy machine Chromium now and then answers "Unable to capture screenshot" although nothing is wrong.
  **Rule: emulated sizes end with the connection.** `setViewportSize` alone is undone when a command disconnects, and a frozen page then lays itself out again. `resize(page, size)` makes a size last; for another width during one command use `visit` and its `leave()`.
- `visit.js`     visit(ctx, {width}) -> {session, page, width, height, changed, leave}: the session's page at the right size, frozen. Corrects a window that a killed command left at another size. Call `leave()` in a finally.
- `arrive.js`    arrive(page, target, {session, store, limit, fresh}) -> {ms, late, moves, empty, faint, timedOut, cached, text} or null. Brings a section into view, waits until nothing new turns up, and leaves the page frozen on it. Its header lists the fields.
  **Rule: call it after `visit()` and before photographing or measuring a section**, and pass on what it reports. A picture that mounts late is easily missed, and a score against an incomplete photo is worth nothing.
- `handles.js`  resolve(page, handleOrSelector) -> handle; sel(handle); tagAll(page, rootSel).
- `selector.js`  a selector for an element that matches once, both on the live page and in the HTML the server sends (`open` keeps that), or null.
- `css.js`      openCss(page) -> {nodeId, nodeIds, authored, authoredAll, force, close, cdp}; cascade(); resolveVars(); substitute().
- `image.js`    compare(a,b,{heat}) -> {changed, distance, structure, box, heat}; sheet(items); crop; fit; size; labelSvg.
- `behaviour.js` what `sweep`, `act` and `motion` share: enter(ctx, usage, {live, settled}) (`visit` plus a page that is put back when the command is interrupted), putBack, beat, filmstrips, saving into a reference.
  `behaviour-record.js` runs in the page and notes every style write, class change, transition and animation, frame by frame; `-recipe.js` turns that into moves with a duration, curve, stagger and trigger; `-easing.js` fits curves to scripted motion; `-diff.js` compares two states and keeps clicks from leaving the page; `-responsive.js` finds breakpoints and the rule between them.
  **Rule: a timing read from CSS is a fact, one fitted to frames is an estimate.** Say which it is, and give a range or nothing when there were too few frames.
- `store.js`    Store: dir/file/read/write/list, session(), saveSession(), ref(), saveRef().
- A command is one file in src/commands default-exporting {name, group, summary, usage, flags:{bool,alias}, run(ctx)}; ctx = {args, flags, store, browser(), print(text, data), note(text)}. It is picked up automatically.

## Data
session.json  {name, url, title, targetId, viewport:{width,height}, openedAt, sections:[{handle, label, y, height, note}]}
ref.json      {name, url, title, handle, takenAt, widths:[1440,1024,768,390], shots:{"1440":"shots/1440.png",…}, palette:[…], type:[…],
               omitted:[{what, why}], draft:"draft.html", clean:"clean.html"|null, check:{…}|null, decisions:[Decision], behaviour:{…},
               ablation:{at, width, judged, unshown, …},   the run at the width measured first; `ablations` has the others, by width
               dropped:[…]}                what an earlier run found and the last one at that width did not; its ids stay taken
Widths        ids are plain at the width measured first (d3). Elsewhere the same decision is d3@390, with pictures and verdicts of its own.
              No run touches the results of another width. See src/core/widths.js.
Decision      {id:"d3", width, facet, title, selector, count, props:[{prop, from, to}], code:{file, line, text}|null,
               reach:{changed, distance, structure}, lift:{…}|null, pair:{with, without, heat}, verdict:null|{pick:"with"|"without"|"rival"|"same", strength:1-3, why, at, earlier}, earlier?,
               origin:"agent"?, source?,   an idea tried with --try, and the text it came from
               rival?,                     another good choice, judged beside the generic one
               shares?, fault?}            ids it collides with when everything is generic; what the agent's version breaks
Move          {id, name, facet, claim, effect, fails, knobs:[{name, default, note}], source:{url, ref, decision}, note, createdAt}
               beside it: moves/<id>/demo.html, with.png, without.png
facet         one of: type, colour, space, composition, surface, motion, detail

**demo.html** is self-contained with neutral content. The move is exactly one `<style data-move>` block; deleting that block must give a
plausible generic version. So the with/without pair can always be re-rendered and is free of source material.

**draft.html / clean.html** are self-contained documents. Root element of the section carries `data-ref-root`. draft is machine-made from authored CSS;
clean is the agent's rewrite. `check` renders either at every width in ref.widths and compares with shots/.
