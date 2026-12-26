export const typeOptions={
  usage:`magpie direction --type "Your name" --font assets/fonts [--theme dark] [--tracks=-.02]
See up to three real cuts of each face on one sheet. Use one directory with at most 16
local WOFF2, OTF or TTF files and one line up to 50 characters. No subfolders or links.
Compare weight, width and optical size where available. For --live or --svg pass a file
with the suffix from the sheet, e.g. --font assets/fonts/display.woff2#2. The number after #
is local to that face. Omit --weights and repeat any custom --tracks setting.

magpie direction [NAME] --type "Headline" [--type "Other copy" ...] --font [NAME=]file.woff2 [--font ...]
  [--weights 400,700] [--tracks=-0.035,0] [--widths 960,342] [--heights 260,180]
  [--lines 2,3] [--max 240] [--clamp] [--theme light|dark]
With a study, --widths selects captured viewports. Estimate the display block from the ink in
each picture. Without a study, --widths and --heights specify your own text boxes.
Compare 1–3 phrases in up to 6 local WOFF2, TTF or OTF files, up to 16 combinations.
Breaks are balanced at spaces. Insert a newline or \\n to keep a deliberate break.
Defaults are weight 400, 0 em tracking, 2 lines and 240 px maximum size. Set height and
line limits per text box or once for all widths. --clamp keeps the same breaks at two
widths and tests three between them. Use an inline-size container for cqi.
Open the private specimen sheet. --json includes ink bounds, exact breaks and CSS.`,
  flags:{multi:['type','font'],bool:['clamp']}
}
