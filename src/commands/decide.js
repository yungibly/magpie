import {design} from '../design/command.js'

export default design('decide', "Reveal a comparison, including lost text or actions, and optionally save the judgment.", `magpie decide RUN [--votes ballot.json] [--remember TOPIC]
For one entry, read independent ratings and suggested experiments grouped by frame.
For a whole-site match, omit --votes to collect ballot.json from each reviewer's folder.
For three entries, conflicts points to reviewers who preferred different entries on craft or restraint and overall.
For sketches, develop gives the idea votes and results.*.develop gives each keep and test.
Follow the JSON example inside the blind task. For multiple reviewers use an array in reviewer order.
Reuse a project decision with review --recall TOPIC.`, {})
