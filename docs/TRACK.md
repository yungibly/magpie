# Can someone see what they changed?

Try two plausible choices that differ in one detail. For a gift, keep the
contents of the box fixed and change the greeting. Track just the card so
the text in the input cannot answer the question for you.

Save the actions in `note.json`. Substitute your local route and selectors.

```json
[
  {"route":"/gift","capture":false},
  {"fill":"#note","value":"For Kit"},
  {"fill":"#note","value":"For Mae"}
]
```

```sh
magpie review :5173 --flow note.json --mobile --track gift=.postcard \
  --fields 'details,sources.*.views.*.tracks.gift.pixels'
```

Open `details`. Can you tell which card goes to whom? If the card looks
unchanged, try changing a different part of the gift. Look at the actual
download too.

The later stop may have a `pixels` result such as
`{"fromStep":2,"identical":true}`. Every RGB value in that box matched
step 2 at the same device width. Step numbers count every action in the
file. The comparison uses the original viewport pixels, including fractional
edges rounded outwards. Neighbouring content on the detail sheet stays
outside the comparison.

Magpie compares consecutive actions when both samples fit on the detail
sheet and each selector matches one fully exposed box in the same place.
Missing results mean no comparison. Examples include skipped actions,
navigation, scroll, changed geometry, uncertain visibility, known loading
or animation, and `--live` runs. For several matches, choose a more specific
selector. For rotated artwork try its stationary frame and check what else
falls inside. For late updates try `--wait 500`.

One pixel can make `identical` false. A reflection, focus ring or unrelated
animation may change between frames. Matching pixels can also be exactly
right, for example when editing delivery leaves a print alone.
