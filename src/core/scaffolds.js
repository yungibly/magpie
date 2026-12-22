// Starting points for a move's demo, one per facet, each a fair pair as it stands. The content is filler to be replaced.

const BASE = `  * { box-sizing: border-box; margin: 0 }
  body { font: 17px/1.5 Inter, "Helvetica Neue", Arial, sans-serif; color: #1d1f1e; background: #fff }
  main { max-width: 1120px; margin: 0 auto; padding: 72px 32px }
  h1 { font-size: 40px; line-height: 1.2; font-weight: 700 }
  h2 { font-size: 19px; line-height: 1.35; font-weight: 600 }
  p { color: #555 }`
const ITEMS = ['First thing', 'Second thing', 'Third thing'], intro = (h = 'A heading long enough to wrap on to a second line at this size') => `  <section class="intro">
    <h1>${h}</h1>
    <p>One or two sentences of ordinary explanation, about as long as real ones are.</p>
  </section>`
const list = (tag = 'li', extra = '') => `  <ul class="items">\n${ITEMS.map(t => `    <${tag}><h2>${t}</h2><p>A short line about it.</p>${extra}</${tag}>`).join('\n')}\n  </ul>`
const GRID = `  .intro p { margin-top: 16px; max-width: 34em }
  .items { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin: 48px 0 0; padding: 0; list-style: none }`
const PHONE = 'main { padding: 40px 20px } h1 { font-size: 30px }', STACK = ' .items { grid-template-columns: 1fr }'
const ART = `<svg viewBox="0 0 600 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="600" height="420" fill="#e4e9e2"/><path d="M0 300q150-90 300-40t300-60v220H0z" fill="#b9c8b4"/><circle cx="440" cy="120" r="52" fill="#d98e5b"/></svg>`

const KINDS = {
  type: { css: `${GRID}`, phone: PHONE + STACK, body: `${intro()}\n${list()}`,
    move: `  :root { --lead: 1.02; --track: -0.03em }
  h1 { line-height: var(--lead); letter-spacing: var(--track) }`,
    knobs: { lead: 'line height, in heading sizes', track: 'letter spacing' } },
  colour: { css: `  :root { --ground: #fff; --panel: #f3f4f6; --line: #e5e7eb; --soft: #5b616b; --ink: #17191c; --accent: #2563eb }
  body { background: var(--ground); color: var(--ink) } p { color: var(--soft) }
${GRID}
  .items li { padding: 24px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel) }
  .go { display: inline-block; margin-top: 28px; padding: 11px 20px; border-radius: 8px; background: var(--accent); color: #fff; font-weight: 600 }`, phone: PHONE + STACK, body: `${intro().replace('</p>', '</p>\n    <a class="go">One action</a>')}\n${list()}`,
    move: `  /* Colours are set by role, so the move only says what each role becomes. */
  :root {
    --hue: 95; --tint: 0.02;
    --panel: oklch(0.95 var(--tint) var(--hue)); --line: oklch(0.89 var(--tint) var(--hue));
    --soft: oklch(0.47 var(--tint) var(--hue)); --ink: oklch(0.24 var(--tint) var(--hue)); --accent: oklch(0.45 0.09 150)
  }`,
    knobs: { hue: 'the hue every quiet colour leans to', tint: 'how far they lean' } },
  space: { css: `  .group + .group { margin-top: 24px } .group p { margin-top: 24px } .intro { margin-bottom: 24px } .intro p { margin-top: 24px; max-width: 34em }`, phone: PHONE,
    body: `${intro('A short heading')}\n${ITEMS.map(t => `  <section class="group"><h2>${t}</h2><p>A line that belongs to this heading and to no other.</p><p>A second line of the same group.</p></section>`).join('\n')}`,
    move: `  :root { --inside: 6px; --between: 52px }
  .group p, .intro p { margin-top: var(--inside) }
  .group + .group { margin-top: var(--between) }
  .intro { margin-bottom: var(--between) }`,
    knobs: { inside: 'space between things that belong together', between: 'space between groups' } },
  composition: { css: `${GRID}\n  .intro { text-align: center } .intro p { margin-inline: auto }`, phone: PHONE + STACK, body: `${intro()}\n${list()}`,
    move: `  :root { --start: 33% }
  .intro { margin-left: var(--start); text-align: left }
  .intro p { margin-inline: 0 }
  .items { grid-template-columns: 1fr }
  .items li { display: grid; grid-template-columns: var(--start) 1fr; padding-top: 14px; border-top: 1px solid #ddd }
  @media (max-width: 640px) { .intro { margin-left: 0 } }`,
    knobs: { start: 'where the shared left edge stands' } },
  artwork: { css: `  .stage { display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center; min-height: 460px }
  .intro { position: relative } .intro p { margin-top: 16px; max-width: 26em }
  .art { height: 360px; border-radius: 12px; overflow: hidden } .art svg { display: block; width: 100%; height: 100% }`, phone: `${PHONE} .stage { grid-template-columns: 1fr } .art { height: 240px }`,
    body: `  <div class="stage">\n${intro('A heading next to a picture').replace(/^/gm, '  ')}\n    <!-- Draw your own, simply. Mind the contrast wherever words cross it: move add measures the worst spot. -->\n    <div class="art">${ART}</div>\n  </div>`,
    move: `  :root { --reach: 62vw; --fade: 45% }
  .stage { position: relative }
  .art { position: absolute; top: -72px; bottom: -72px; right: calc(50% - 50vw); width: var(--reach); height: auto; border-radius: 0; mask-image: linear-gradient(to right, transparent, #000 var(--fade)) }
  .intro { z-index: 1 }
  @media (max-width: 640px) { .stage { padding-bottom: 260px } .art { top: auto; height: 300px; width: 100vw; mask-image: linear-gradient(to bottom, transparent, #000 var(--fade)) } }`,
    knobs: { reach: 'how far the picture comes in from the edge', fade: 'how long it takes to appear beside the words' } },
  surface: { css: `  body { background: #f4f5f7 }\n${GRID}\n  .items li { padding: 24px; border: 1px solid #d9dce1; border-radius: 8px; background: #fff }`, phone: PHONE + STACK, body: `${intro()}\n${list()}`,
    move: `  :root { --lift: 6px; --shade: 220 30% 20%; --corner: 16px }
  .items li { border-color: transparent; border-radius: var(--corner); box-shadow: 0 1px 2px hsl(var(--shade) / .16), 0 var(--lift) calc(var(--lift) * 4) hsl(var(--shade) / .14) }`,
    knobs: { lift: 'height above the ground', shade: 'hue, saturation and lightness of the shadow', corner: 'corner radius' } },
  motion: { css: GRID, phone: PHONE + STACK, body: `${intro()}\n${list()}`,
    move: `  /* Without the block the page is simply there. For a hover, put data-move-hover on the element and use a transition. */
  :root { --step: 70ms; --rise: 14px; --time: 450ms }
  @keyframes arrive { from { opacity: 0; transform: translateY(var(--rise)) } }
  .intro, .items li { animation: arrive var(--time) cubic-bezier(.2, .9, .3, 1) both }
  .items li:nth-child(1) { animation-delay: calc(var(--step) * 1) }
  .items li:nth-child(2) { animation-delay: calc(var(--step) * 2) }
  .items li:nth-child(3) { animation-delay: calc(var(--step) * 3) }
  @media (prefers-reduced-motion: reduce) { .intro, .items li { animation: none } }`,
    knobs: { step: 'wait between one item and the next', rise: 'distance travelled', time: 'how long each takes' } },
  scroll: { css: `  .part { display: grid; grid-template-columns: 1fr 2fr; align-items: start; gap: 32px; margin-top: 40px; padding-top: 24px; border-top: 1px solid #d5d8dc }
  .part h2 { font-size: 30px; line-height: 1.2 } .name p { margin-top: 12px }
  .plate { height: 220px; background: #e4e9e2 } .plate + .plate { margin-top: 20px; background: #b9c8b4 }`, phone: 'main { padding: 40px 20px } h1 { font-size: 30px } .part { grid-template-columns: 1fr 1fr; gap: 20px } .part h2 { font-size: 22px }',
    body: `  <h1>A heading for the page</h1>\n${ITEMS.map(t => `  <section class="part">\n    <div class="name"><h2>${t}</h2><p>A short line about it, which stays in view as well.</p></div>\n    <div><div class="plate"></div><div class="plate"></div><div class="plate"></div></div>\n  </section>`).join('\n')}`,
    move: `  /* Without the block everything simply scrolls past. The pair is photographed on the way down. */
  :root { --hold: 32px }
  .name { position: sticky; top: var(--hold) }`,
    knobs: { hold: 'how far below the top of the window it stays' } },
  detail: { css: `${GRID}\n  table { width: 100%; margin-top: 40px; border-collapse: collapse }\n  td { padding: 12px 0; border-top: 1px solid #d5d8dc } td + td { text-align: right }`, phone: PHONE,
    body: `${intro()}\n  <table>\n${[['First line', '1,118.40'], ['Second line', '974.15'], ['Third line', '21,031.00'], ['Fourth line', '88.70']].map(r => `    <tr><td>${r[0]}</td><td>${r[1]}</td></tr>`).join('\n')}\n  </table>`,
    move: `  :root { --rule: 2px; --quiet: #e9ebee }
  td { border-top-color: var(--quiet); font-variant-numeric: tabular-nums }
  tr:first-child td { border-top: var(--rule) solid #1d1f1e }`,
    knobs: { rule: 'weight of the line that opens the table', quiet: 'tone of the lines inside it' } },
}

/** Picks a starting page for a facet; a decision about pictures gets one with a picture in it, one that shows only while scrolling something to scroll past. Returns {html, knobs, kind}. */
export function scaffold(facet, about = '', { scrolls = false } = {}) {
  const kind = scrolls ? 'scroll' : facet === 'composition' && /art|picture|image|illustration|photo|drawing|behind/i.test(about) ? 'artwork' : KINDS[facet] ? facet : 'type', k = KINDS[kind], esc = s => s.replace(/-->/g, '')
  return { kind, knobs: Object.entries(k.knobs).map(([name, note]) => ({ name, default: '', note: `${note}. Say what turning it too far does` })), html: `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Name of the move</title>
<!-- Invent the content: a neutral subject, no brand, nothing from the source. ${scrolls ? 'Keep it long enough to scroll.' : 'Keep the page under about 900px tall.'}${about ? `\n     To show: ${esc(about)}` : ''} -->
<style>
  /* The ordinary version: what a competent page does by default. It has to stand on its own. */
${BASE}
${k.css}
  @media (max-width: 640px) { ${k.phone} }
</style>
<style data-move>
  /* The whole move, and nothing else. Values that carry the decision are knobs on :root. */
${k.move}
</style>
<body>
<main>
${k.body}
</main>
</body>
</html>
` }
}
export const SCAFFOLDS = Object.keys(KINDS)
