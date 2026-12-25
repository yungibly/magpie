import {design} from '../design/command.js'

export default design('decide', "Reveal a comparison, including lost text or actions, and optionally save the judgment.", `magpie decide RUN [--votes ballot.json] [--remember TOPIC]
For a whole-site match, omit --votes to collect ballot.json from each reviewer's folder.
Follow the JSON example inside the blind task. For multiple reviewers use an array in reviewer order.
Reuse a project decision with review --recall TOPIC.`, {})
