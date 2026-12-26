import {design} from '../design/command.js'

export default design('guide', "Get the agent workflow for designing a complete site from references.", `magpie guide [NAME ...] [--board]
Use the local studies in this project. Name up to four to pick a subset.
Add --board for offline sheets with all saved widths and scroll stops.`, {bool:['board']})
