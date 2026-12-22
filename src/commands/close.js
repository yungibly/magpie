import { alive, sleep } from '../core/util.js'

export default {
  name: 'close', group: 'setup', summary: 'Shut the shared browser down (pages stay listed and can be reopened).',
  usage: 'magpie close',
  async run({ store, print }) {
    let b; try { b = store.read('browser.json') } catch {}
    if (!b || !alive(b.pid)) return print('No browser is running.')
    try { process.kill(b.pid, 'SIGTERM') } catch {}
    // It goes on writing to its profile until the end, so "closed" has to mean gone: the folder may be deleted right after.
    for (let i = 0; i < 200 && alive(b.pid); i++) await sleep(50)
    print(alive(b.pid) ? `The browser was told to close but is still running after 10 seconds (process ${b.pid}).` : 'Closed.')
  },
}
