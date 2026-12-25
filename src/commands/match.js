import {design} from '../design/command.js'

export default design('match', "Blind a pair of whole sites across widths and states for independent reviewers.", `magpie match TOUR_A TOUR_B --goal "client's task" [--panel 3]
Use two tour IDs or two directories of matching WIDTH-STEP.png screenshots, e.g. 390-1.png.
Each reviewer gets their own anonymous folder with consistent letters across routes. Only share
the individual folder. After the votes are fixed, use decide RUN --votes votes.json with one
JSON array of responses in reviewer order. The private record holds the key and source paths.`, {})
