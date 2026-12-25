// From a Magpie checkout, run "node bench/http-tests.mjs" or pass suite names,
// e.g. "node bench/http-tests.mjs explore look why". For browsers that can't
// load file: pages. Only HTML from the bundled fixtures is served on loopback.
// Use MAGPIE_TEST_PATTERN to narrow a run to matching test names.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const exploration = ['explore', 'open-late', 'look', 'why', 'arrive', 'fade', 'pile', 'seen', 'stage', 'rest', 'naming', 'handles']
const suites = [...exploration, 'act', 'sweep', 'motion', 'recorder']
const names = process.argv.length > 2 ? process.argv.slice(2) : exploration
for (const name of names) if (!suites.includes(name)) throw new Error('Expected one or more of ' + suites.join(', '))

const dir = mkdtempSync(join(tmpdir(), 'mp-http-'))
const pages = new Map()
const server = createServer((req, res) => {
  const html = pages.get(req.url)
  if (!html) return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html)
})

// Change fixture references in a private copy. Never edit the checkout.
function adapt(path, before, after) {
  const file = join(dir, 'test', path)
  const original = readFileSync(file, 'utf8')
  if (original.split(before).length !== 2) throw new Error('Unexpected fixture source in ' + path)
  writeFileSync(file, original.replace(before, after))
}

try {
  for (const path of ['src', 'node_modules', 'package.json']) symlinkSync(realpathSync(path), join(dir, path))
  cpSync(realpathSync('test'), join(dir, 'test'), { recursive: true, dereference: true })
  for (const set of ['explore', 'behaviour']) {
    const root = join(dir, 'test/fixtures', set)
    for (const name of readdirSync(root)) if (name.endsWith('.html')) pages.set('/' + set + '/' + name, readFileSync(join(root, name)))
  }
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const workbench = 'fixtures/explore/workbench.js'
  adapt(workbench, 'new URL(`./${n}.html`, import.meta.url).href', `'${origin}/explore/' + n + '.html'`)
  // Preserve the default local session name over HTTP, e.g. site.html -> site.
  adapt(workbench, 'let link, out = {}', `if (name === 'open' && argv[0]?.startsWith('${origin}/explore/') && !argv.includes('--as')) argv.push('--as', path.basename(argv[0], '.html'))
    let link, out = {}`)
  // The selector test compares served markup to the source on disk.
  adapt('naming.test.js', "fileURLToPath(fixture('naming'))", "fileURLToPath(new URL('./fixtures/explore/naming.html', import.meta.url))")
  adapt('fixtures/behaviour/harness.js', "'file://' + fileURLToPath(new URL(`./${n}.html`, import.meta.url))", `'${origin}/behaviour/' + n + '.html'`)

  const args = ['--test', '--test-concurrency=1']
  const pattern = process.env.MAGPIE_TEST_PATTERN
  if (names.includes('handles')) {
    // The refusal must recommend opening this exact fixture at 390px.
    // Its address is the only expectation that depends on the transport.
    const expected = (origin + '/explore/swap.html').replace(/[./]/g, '\\$&')
    adapt('handles.test.js', 'file:.*swap\\.html', expected)
    console.error('Checking the exact loopback swap.html address in place of its file: URL.')
  }
  if (pattern) args.push('--test-name-pattern=' + pattern)
  const child = spawn(process.execPath, [...args, ...names.map(name => 'test/' + name + '.test.js')], { cwd: dir, stdio: 'inherit' })
  const [code] = await once(child, 'exit')
  process.exitCode = code ?? 1
} finally {
  server.close()
  rmSync(dir, { recursive: true, force: true })
}
