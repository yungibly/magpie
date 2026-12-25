// Run from this branch with the upstream checkout and the fixture in dispatch.md.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [original, fixture, rounds = '12'] = process.argv.slice(2)
const cycles = Number(rounds)
assert(original && fixture && Number.isInteger(cycles) && cycles >= 7,
  'Usage: node bench/dispatch.mjs <upstream> <fixture-home> [cycles >= 7]')
const home = resolve(fixture)
assert(!existsSync(resolve(home, 'sessions')) && !existsSync(resolve(home, 'browser.json')),
  'Use a test library without sessions or a browser')
const roots = { upstream: resolve(original), revised: fileURLToPath(new URL('../', import.meta.url)) }
const commands = ['open --json', 'find --facet type --json', 'why --help']
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const lock = root => hash(readFileSync(resolve(root, 'package-lock.json')))
assert.equal(lock(roots.upstream), lock(roots.revised), 'Dependency lockfiles differ')

// Report the CLI's peak RSS on a separate pipe, preserving both output streams.
const probe = 'data:text/javascript,' + encodeURIComponent(`
  import { writeSync } from 'node:fs'
  process.on('exit', () => writeSync(3, String(process.resourceUsage().maxRSS)))
`)
const options = {
  env: { ...process.env, MAGPIE_HOME: home, NODE_DISABLE_COMPILE_CACHE: '1', NODE_OPTIONS: '' },
  stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  timeout: 30000,
}
const expected = new Map()
function run(arm, command) {
  const args = ['--import', probe, resolve(roots[arm], 'bin/magpie.js'), ...command.split(' ')]
  const start = performance.now()
  const result = spawnSync(process.execPath, args, options)
  const wallMs = +(performance.now() - start).toFixed(2)
  if (result.error) throw result.error
  assert.equal(result.status, 0, result.stderr.toString() || result.signal || command)
  assert.equal(result.stderr.length, 0, result.stderr.toString())
  const peakKiB = Number(result.output[3])
  assert(Number.isInteger(peakKiB) && peakKiB > 0, 'No peak RSS from child')
  if (!expected.has(command)) {
    if (command.startsWith('open')) assert.deepEqual(JSON.parse(result.stdout), { sessions: [] })
    if (command.startsWith('find')) assert(JSON.parse(result.stdout).hits.length > 0)
    if (command.startsWith('why')) assert.match(result.stdout.toString(), /magpie why <handle>/)
    expected.set(command, result.stdout)
  }
  assert(result.stdout.equals(expected.get(command)), `Output changed for ${arm} ${command}`)
  return { wallMs, peakKiB }
}

const samples = []
for (let i = 0; i <= cycles; i++) {
  const order = i % 2 ? ['upstream', 'revised'] : ['revised', 'upstream']
  const sample = {}
  for (const arm of order) sample[arm] = commands.map(cmd => run(arm, cmd))
  if (i > 0) samples.push(sample) // discard one warm-up cycle per checkout
}

function median(values) {
  values.sort((a, b) => a - b)
  const mid = Math.floor(values.length / 2)
  return values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2
}
function summary(arm) {
  const rows = samples.map(sample => sample[arm])
  const summarize = runs => ({
    wallMs: +median(runs.map(r => r.wallMs)).toFixed(2),
    peakMiB: +(median(runs.map(r => r.peakKiB)) / 1024).toFixed(2),
  })
  return {
    commands: commands.map((_, i) => summarize(rows.map(row => row[i]))),
    loop: summarize(rows.map(row => ({
      wallMs: row.reduce((sum, r) => sum + r.wallMs, 0),
      peakKiB: Math.max(...row.map(r => r.peakKiB)),
    }))),
  }
}
console.log(JSON.stringify({
  node: process.version, platform: process.platform, arch: process.arch, cpus: availableParallelism(),
  lockSha256: lock(roots.upstream), cycles, warmups: 1,
  commands: commands.map(cmd => ({ cmd, stdoutBytes: expected.get(cmd).length, stdoutSha256: hash(expected.get(cmd)) })),
  medians: { upstream: summary('upstream'), revised: summary('revised') },
  samples,
}, null, 2))
