// On-disk layout, under .magpie/ in the working directory (or --home / $MAGPIE_HOME):
//   browser.json           how to reach the shared browser
//   sessions/<name>/       one open page: session.json (url, targetId, handles) + shots/
//   refs/<name>/           one studied section: ref.json + shots/ + draft.html + clean.html + ablate/ + behaviour/
//   moves/<id>.json        one design decision, with its evidence images beside it in moves/<id>/
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, renameSync } from 'node:fs'
import path from 'node:path'
import { UserError } from './util.js'

export class Store {
  constructor(home) { this.home = path.resolve(home || process.env.MAGPIE_HOME || '.magpie') }
  /** Captures are private study material; only moves are meant to be shared. */
  init() { const g = path.join(this.home, '.gitignore'); if (!existsSync(g)) { mkdirSync(this.home, { recursive: true }); writeFileSync(g, 'profile/\nsessions/\nrefs/\nbrowser.*\ncurrent.json\n') } }
  dir(...p) { this.init(); const d = path.join(this.home, ...p); mkdirSync(d, { recursive: true }); return d }
  file(...p) { const f = path.join(this.home, ...p); mkdirSync(path.dirname(f), { recursive: true }); return f }
  read(...p) { const f = path.join(this.home, ...p); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null }
  write(data, ...p) { const f = this.file(...p), t = `${f}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(data, null, 2)); renameSync(t, f); return f }
  list(kind) { const d = path.join(this.home, kind); return existsSync(d) ? readdirSync(d).filter(x => !x.startsWith('.')) : [] }

  session(name) {
    name ||= this.read('current.json')?.session
    const s = name && this.read('sessions', name, 'session.json')
    if (!s) throw new UserError(name ? `No open session "${name}". Open one with: magpie open <url>` : 'Nothing is open. Start with: magpie open <url>')
    return s
  }
  saveSession(s) { this.write(s, 'sessions', s.name, 'session.json'); this.write({ session: s.name }, 'current.json'); return s }

  ref(name) {
    const r = this.read('refs', name, 'ref.json')
    if (!r) throw new UserError(`No reference "${name}". Known: ${this.list('refs').join(', ') || 'none yet'}. Make one with: magpie take <handle> --as ${name || '<name>'}`)
    return r
  }
  saveRef(r) { this.write(r, 'refs', r.name, 'ref.json'); return r }
}
