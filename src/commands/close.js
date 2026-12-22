export default {
  name: 'close', group: 'setup', summary: 'Shut the shared browser down (pages stay listed and can be reopened).',
  usage: 'magpie close',
  async run({ store, print }) {
    const b = store.read('browser.json')
    if (!b) return print('No browser is running.')
    try { process.kill(b.pid, 'SIGTERM') } catch {}
    print('Closed.')
  },
}
