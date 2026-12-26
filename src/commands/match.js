import {design} from '../design/command.js'

export default design('match', "Prepare private review folders for one to three sites across widths and states.", `magpie match TOUR_A [TOUR_B] [TOUR_C] --goal "client's task" [--panel 3] [--ref NAME ...]
Use tour IDs or directories of matching WIDTH-STEP.png screenshots, e.g. 390-1.png.
One input asks each reviewer what to protect and where one experiment is worth the risk.
Three inputs request rankings of craft, restraint and overall quality with ties and pairwise counts.
--ref deliberately includes pictures from a private reference in each review folder.
Each reviewer gets their own anonymous folder with consistent letters across routes. Only share
the individual folder. Ask for ballot.json in each one and use decide RUN. Alternatively give
decide a JSON array in reviewer order. The private record holds the key and source paths.`, {multi:['ref']})
