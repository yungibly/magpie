// Reads GLSL well enough to do two things: cut a shader down to what main() reaches, and say how each uniform is used.
// Shaders come from sites, so nothing here evaluates them; expressions are parsed and walked.

/** Comments become spaces, so every offset still points into the original text. */
const bare = src => src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, c => c.replace(/[^\n]/g, ' '))
function lex(text, at = 0) { const out = []; for (const m of text.matchAll(/0[xX][\da-fA-F]+[uU]?|[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:lf|LF|[uUfF])?|<<=|>>=|\+\+|--|<<|>>|<=|>=|==|!=|&&|\|\||\^\^|[-+*/%&|^]=|[-+*/%<>=!?:;,.(){}[\]&|^~]/g)) out.push({ v: m[0], t: /^[A-Za-z_]/.test(m[0]) ? 'id' : /^[.\d]/.test(m[0]) && m[0] !== '.' ? 'num' : 'op', s: at + m.index, e: at + m.index + m[0].length }); return out }

// ---------- expressions
const POWER = { ',': 1, '=': 2, '+=': 2, '-=': 2, '*=': 2, '/=': 2, '%=': 2, '&=': 2, '|=': 2, '^=': 2, '<<=': 2, '>>=': 2, '?': 3, '||': 4, '^^': 5, '&&': 6, '|': 7, '^': 8, '&': 9, '==': 10, '!=': 10, '<': 11, '>': 11, '<=': 11, '>=': 11, '<<': 12, '>>': 12, '+': 13, '-': 13, '*': 14, '/': 14, '%': 14 }
class Reader {
  constructor(tokens) { this.k = tokens; this.i = 0 }
  peek(n = 0) { return this.k[this.i + n]?.v } next() { return this.k[this.i++] } eat(v) { if (this.peek() === v) { this.i++; return true } return false }
  need(v) { if (!this.eat(v)) throw new Error(`expected ${v}, found ${this.peek()}`) }
  expr(min = 0) {
    let l = this.unary()
    for (;;) { const op = this.peek(), p = POWER[op]; if (!p || p < min || (min > 1 && op === ',')) return l; this.next()
      if (op === '?') { const a = this.expr(2); this.need(':'); l = { k: 'if', c: l, a, b: this.expr(2), s: l.s, e: this.k[this.i - 1].e }; continue }
      const r = this.expr(p === 2 ? 2 : p + 1); l = { k: p === 2 ? 'set' : 'bin', op, l, r, s: l.s, e: r.e } }
  }
  unary() { const t = this.k[this.i]; if (!t) throw new Error('unexpected end'); if (/^(\+|-|!|~|\+\+|--)$/.test(t.v)) { this.next(); const x = this.unary(); return { k: 'un', op: t.v, x, s: t.s, e: x.e } } return this.after(this.atom()) }
  atom() { const t = this.next(); if (t.v === '(') { const x = this.expr(); const c = this.k[this.i]; this.need(')'); return { ...x, s: t.s, e: c.e } } if (t.t === 'num') return { k: 'num', v: parseFloat(t.v), s: t.s, e: t.e }; if (t.t === 'id') return { k: 'id', v: t.v, s: t.s, e: t.e, made: t.made }; throw new Error(`unexpected ${t.v}`) }
  after(x) {
    for (;;) {
      if (this.eat('(')) { const args = []; while (this.peek() !== ')') { if (this.peek() === 'void') { this.next(); continue } args.push(this.expr(2)); if (!this.eat(',')) break } const c = this.k[this.i]; this.need(')'); x = { k: 'call', fn: x.v || '?', args, s: x.s, e: c.e, made: x.made } }
      else if (this.eat('[')) { const i = this.peek() === ']' ? null : this.expr(), c = this.k[this.i]; this.need(']'); x = { k: 'at', x, i, s: x.s, e: c.e } }
      else if (this.eat('.')) { const f = this.next(); if (this.peek() === '(') { this.next(); this.need(')'); x = { k: 'num', v: 4, s: x.s, e: f.e } } else x = { k: 'dot', x, f: f.v, s: x.s, e: f.e } }
      else if (this.peek() === '++' || this.peek() === '--') { const t = this.next(); x = { k: 'un', op: t.v, x, s: x.s, e: t.e } }
      else return x
    }
  }
}

// ---------- the preprocessor
/** Follows #if and #define. Returns which lines are live and the macros in force. */
function preprocess(clean, given) {
  const lines = clean.split('\n'), live = [], macros = new Map(Object.entries({ GL_ES: '1', GL_FRAGMENT_PRECISION_HIGH: '1', __VERSION__: '300', ...given }).map(([k, body]) => [k, { params: null, body: lex(String(body)), line: -1 }])), stack = []
  const truth = text => { try { const t = lex(text.replace(/\bdefined\s*\(?\s*(\w+)\s*\)?/g, (_, n) => (macros.has(n) ? '1' : '0'))), val = x => { if (x.k === 'num') return x.v; if (x.k === 'id') { const m = macros.get(x.v); if (!m || m.params) return 0; try { return val(new Reader(m.body.slice()).expr()) } catch { return 0 } } if (x.k === 'un') { const v = val(x.x); return x.op === '!' ? +!v : x.op === '-' ? -v : v } if (x.k === 'bin') { const a = val(x.l), b = val(x.r); return +({ '&&': a && b, '||': a || b, '==': a === b, '!=': a !== b, '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b, '+': a + b, '-': a - b, '*': a * b, '/': a / b, '%': a % b }[x.op] ?? 0) } return 0 }; return !!val(new Reader(t).expr()) } catch { return true } }
  for (let i = 0; i < lines.length; i++) {
    const on = stack.every(s => s.on), m = /^\s*#\s*(\w+)\s*(.*)$/.exec(lines[i]); if (!m) { live.push(on); continue }
    let [, d, rest] = m, n = i; while (/\\\s*$/.test(rest) && n + 1 < lines.length) rest = rest.replace(/\\\s*$/, ' ') + lines[++n]
    if (d === 'ifdef' || d === 'ifndef') { const v = macros.has(rest.trim().split(/\s/)[0]) === (d === 'ifdef'); stack.push({ on: v, was: v }) }
    else if (d === 'if') { const v = on ? truth(rest) : false; stack.push({ on: v, was: v }) } else if (d === 'elif') { const s = stack.at(-1); if (s) { s.on = !s.was && truth(rest); s.was ||= s.on } } else if (d === 'else') { const s = stack.at(-1); if (s) { s.on = !s.was; s.was = true } } else if (d === 'endif') stack.pop()
    else if (on && d === 'define') { const q = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(rest); if (q) macros.set(q[1], { params: q[2] ? q[3].split(',').map(s => s.trim()).filter(Boolean) : null, body: lex(q[4]), line: i, to: n }) } else if (on && d === 'undef') macros.delete(rest.trim())
    for (let j = i; j <= n; j++) live.push('#'); i = n
  }
  return { live, macros }
}
function expand(tokens, macros, busy = new Set(), made = false) {
  const out = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], m = t.t === 'id' && !busy.has(t.v) && macros.get(t.v); if (!m || (m.params && tokens[i + 1]?.v !== '(')) { out.push(made ? { ...t, made } : t); continue }
    const at = { s: t.s, e: t.e }, inner = new Set([...busy, t.v]); let body = m.body
    if (m.params) { const args = [[]]; let d = 0, j = i + 1; for (; j < tokens.length; j++) { const v = tokens[j].v; if (v === '(' || v === '[') { if (d++) args.at(-1).push(tokens[j]) } else if (v === ')' || v === ']') { if (!--d) break; args.at(-1).push(tokens[j]) } else if (v === ',' && d === 1) args.push([]); else args.at(-1).push(tokens[j]) } at.e = tokens[j]?.e ?? t.e; i = j; body = body.flatMap(b => { const k = m.params.indexOf(b.v); return k >= 0 ? expand(args[k] || [], macros, busy, true) : [b] }) }
    out.push(...expand(body.map(b => ({ ...b, ...at })), macros, inner, true)) // nothing made by a macro has a place of its own in the source
  }
  return out
}

// ---------- statements
const QUAL = /^(const|in|out|inout|uniform|varying|attribute|flat|smooth|centroid|noperspective|highp|mediump|lowp|precise|invariant|coherent|readonly|writeonly|restrict)$/
const TYPE = /^(void|bool|int|uint|float|double|[biu]?vec[234]|d?mat[234](x[234])?|[iu]?(sampler|image)\w+)$/
function body(r, types) {
  const list = []; while (r.i < r.k.length && r.peek() !== '}') list.push(statement(r, types)); return list.filter(Boolean)
}
function statement(r, types) {
  const isDecl = () => { let n = 0; while (QUAL.test(r.peek(n) || '')) n++; const t = r.k[r.i + n]; return t?.t === 'id' && (n > 0 || TYPE.test(t.v) || types.has(t.v)) && (r.k[r.i + n + 1]?.t === 'id' || (r.peek(n + 1) === '[' && r.k.slice(r.i + n, r.i + n + 6).some((q, i, a) => q.v === ']' && a[i + 1]?.t === 'id'))) }
  const decl = () => { while (QUAL.test(r.peek())) r.next(); const type = r.next().v; if (r.eat('[')) { while (!r.eat(']')) r.next() } const vars = []; do { const n = r.next(); while (r.eat('[')) { while (!r.eat(']')) r.next() } vars.push({ name: n.v, init: r.eat('=') ? r.expr(2) : null }) } while (r.eat(',')); return { k: 'decl', type, vars } }
  const v = r.peek()
  if (v === ';') { r.next(); return null }
  if (v === '{') { r.next(); const b = body(r, types); r.need('}'); return { k: 'block', b } }
  if (v === 'if') { r.next(); r.need('('); const c = r.expr(); r.need(')'); const a = statement(r, types), b = r.eat('else') ? statement(r, types) : null; return { k: 'when', c, a, b } }
  if (v === 'for') { r.next(); r.need('('); const i = r.peek() === ';' ? null : isDecl() ? decl() : { k: 'do', x: r.expr() }; r.need(';'); const c = r.peek() === ';' ? null : r.expr(); r.need(';'); const n = r.peek() === ')' ? null : r.expr(); r.need(')'); return { k: 'loop', i, c, n, b: statement(r, types) } }
  if (v === 'while') { r.next(); r.need('('); const c = r.expr(); r.need(')'); return { k: 'loop', c, b: statement(r, types) } }
  if (v === 'do') { r.next(); const b = statement(r, types); r.need('while'); r.need('('); const c = r.expr(); r.need(')'); r.eat(';'); return { k: 'loop', c, b } }
  if (v === 'return') { r.next(); const x = r.peek() === ';' ? null : r.expr(); r.eat(';'); return { k: 'return', x } }
  if (/^(break|continue|discard)$/.test(v)) { r.next(); r.eat(';'); return { k: v } }
  if (v === 'switch') { r.next(); r.need('('); const c = r.expr(); r.need(')'); r.need('{'); const b = body(r, types); r.need('}'); return { k: 'when', c, a: { k: 'block', b }, b: null } }
  if (v === 'case' || v === 'default') { r.next(); if (v === 'case') r.expr(4); r.need(':'); return null }
  const s = isDecl() ? decl() : { k: 'do', x: r.expr() }; r.eat(';'); return s
}
/** Calls f(node, parents) for every expression under a statement or expression, outermost first. */
export function walk(n, f, up = []) {
  if (!n || typeof n !== 'object') return; if (Array.isArray(n)) { for (const x of n) walk(x, f, up); return }
  f(n, up); const next = [n, ...up]
  switch (n.k) { case 'decl': for (const v of n.vars) if (v.init) walk(v.init, f, [{ k: 'init', name: v.name, type: n.type }, ...next]); break; case 'call': n.args.forEach(a => walk(a, f, next)); break; case 'bin': case 'set': walk(n.l, f, next); walk(n.r, f, next); break
    case 'if': case 'when': walk(n.c, f, next); walk(n.a, f, next); walk(n.b, f, next); break; case 'loop': walk(n.i, f, next); walk(n.c, f, next); walk(n.n, f, next); walk(n.b, f, next); break; case 'un': case 'dot': case 'do': case 'return': walk(n.x, f, next); break; case 'at': walk(n.x, f, next); walk(n.i, f, next); break; case 'block': walk(n.b, f, next) }
}

// ---------- a whole shader
/** {items, keep, fns, macros, …}. `items` are the top-level declarations, `keep` those main() reaches, and `fns` the functions among them. */
export function parse(src, { defines = {} } = {}) {
  const clean = bare(src), starts = [0]; for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1)
  const { live, macros } = preprocess(clean, defines), lines = clean.split('\n'), text = lines.map((l, i) => (live[i] === true ? l : ' '.repeat(l.length))).join('\n'), tokens = lex(text), items = [], types = new Set()
  for (let i = 0; i < tokens.length;) {
    let d = 0, j = i; for (; j < tokens.length; j++) { const v = tokens[j].v; if (v === '(' || v === '[') d++; else if (v === ')' || v === ']') d--; else if (!d && (v === ';' || v === '{')) break }
    if (j >= tokens.length) break; const head = tokens.slice(i, j); let end = j
    if (tokens[j].v === '{') { let q = 0; for (; end < tokens.length; end++) { if (tokens[end].v === '{') q++; else if (tokens[end].v === '}' && !--q) break } if (head.at(-1)?.v !== ')' && tokens[end + 1]) while (tokens[end] && tokens[end].v !== ';') end++ }
    const all = tokens.slice(i, end + 1), it = { s: tokens[i].s, e: (tokens[end] || tokens.at(-1)).e, ids: new Set(all.filter(t => t.t === 'id').map(t => t.v)), names: [] }; i = end + 1
    const h = head.map(t => t.v); if (!h.length) continue
    if (tokens[j].v === '{' && h.at(-1) === ')') { const p = h.indexOf('('); it.k = 'fn'; it.names = [h[p - 1]]; it.type = h[p - 2]; it.inner = tokens.slice(j + 1, end); it.params = []; let cur = [], q = 0; for (const t of head.slice(p + 1, -1)) { if (t.v === '[') q++; if (t.v === ']') q--; if (t.v === ',' && !q) { it.params.push(cur); cur = [] } else cur.push(t.v) } if (cur.length) it.params.push(cur); it.params = it.params.filter(q => q.join() !== 'void').map(q => { const w = q.filter(x => !QUAL.test(x)); return { type: w[0], name: w[1], out: q.includes('out') || q.includes('inout') } }) }
    else if (h[0] === 'precision') it.k = 'precision'
    else if (h.includes('struct')) { it.k = 'struct'; it.names = [h[h.indexOf('struct') + 1]]; types.add(it.names[0]) }
    else if (tokens[j].v === '{') { it.k = 'uniform'; it.names = [...all.filter((t, n) => t.t === 'id' && /^[;,[]$/.test(all[n + 1]?.v || '') && all[n - 1]?.v !== '[').map(t => t.v), h.at(-1)]; it.block = true }
    else if (h.at(-1) === ')' && !h.includes('=') && h.length > 3 && !h.includes('layout')) { it.k = 'proto'; it.names = [h[h.indexOf('(') - 1]] }
    else { it.k = h.find(x => /^(uniform|varying|attribute|in|out|const)$/.test(x)) || 'var'; const w = head.filter(t => !QUAL.test(t.v)), from = w.findIndex(t => TYPE.test(t.v) || types.has(t.v)); it.type = w[from]?.v; let q = 0; w.slice(from + 1).forEach((t, n, a) => { if ('([{'.includes(t.v)) q++; else if (')]}'.includes(t.v)) q--; else if (!q && t.t === 'id' && (n === 0 || a[n - 1].v === ',' || a[n - 1].v === ']')) it.names.push(t.v) }); if (!it.names.length) it.k = 'other' }
    items.push(it)
  }
  // What main() reaches, through functions, constants and macros.
  const byName = new Map(); for (const it of items) for (const n of it.names) (byName.get(n) || byName.set(n, []).get(n)).push(it)
  const keep = new Set(), used = new Set(), seen = new Set(), pull = n => { if (seen.has(n)) return; seen.add(n); const m = macros.get(n); if (m && m.line >= 0) { used.add(n); m.body.forEach(t => t.t === 'id' && pull(t.v)) } for (const it of byName.get(n) || []) { keep.add(it); it.ids.forEach(pull) } }
  pull('main')
  const fns = new Map(), trouble = []
  for (const it of keep) if (it.k === 'fn') { try { const r = new Reader(expand(it.inner, macros)); it.body = body(r, types); if (r.i < r.k.length) throw new Error('left over') } catch (e) { it.body ??= []; trouble.push(`${it.names[0]}: ${e.message}`) } (fns.get(it.names[0]) || fns.set(it.names[0], []).get(it.names[0])).push(it) }
  return { src, items, keep, fns, macros, used, live, starts, trouble, main: fns.get('main')?.[0], text }
}

/** The source with everything main() does not reach left out: whole functions, unused declarations and dead #if branches. */
export function trim(P) {
  const lines = P.src.split('\n'), want = new Set(), lineOf = o => { let a = 0, b = P.starts.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (P.starts[m] <= o) a = m; else b = m - 1 } return a }, comment = l => /^\s*(\/\/|\/\*|\*)/.test(l)
  for (const n of P.used) { const m = P.macros.get(n); for (let i = m.line; i <= m.to; i++) want.add(i) }
  for (const it of P.items) if (P.keep.has(it) || it.k === 'precision') { const a = lineOf(it.s), b = lineOf(it.e - 1); for (let i = a; i <= b; i++) if (P.live[i] === true) want.add(i); if (it.k === 'fn') for (let i = a - 1, n = 0; i >= 0 && n < 8 && comment(lines[i]); i--, n++) want.add(i) }
  const out = []; let last = -2; for (const i of [...want].sort((a, b) => a - b)) { if (i !== last + 1 && out.length && out.at(-1) !== '') { const gap = lines.slice(last + 1, i); if (gap.some(l => !l.trim()) || lines[last]?.startsWith('}')) out.push('') } if (lines[i].trim() || out.at(-1) !== '') out.push(lines[i].replace(/\s+$/, '')); last = i }
  const precise = out.filter((l, i) => !/^\s*precision\s/.test(l) || (/float/.test(l) && out.findIndex(q => /^\s*precision\s.*float/.test(q)) === i)).map(l => l.replace(/^\s+(?=(precision|uniform|varying|attribute|in|out)\s)/, ''))
  return pretty(precise.join('\n').replace(/\n{3,}/g, '\n\n').trim()) + '\n'
}
/** Built sites ship shaders as one long line. Give those a line for each statement. */
function pretty(text) {
  if (!text.split('\n').some(l => l.length > 220)) return text
  let out = '', d = 0, p = 0; const nl = () => { d = Math.max(0, d); out = out.replace(/[ \t]+$/, '') + '\n' + '  '.repeat(d) }
  for (const line of text.split('\n')) {
    if (line.length <= 220 || /^\s*#/.test(line)) { out += line + '\n'; continue } d = 0
    for (const c of line) { if (c === '(') p++; if (c === ')') p--; if (c === '{') { d++; out += ' {'; nl(); continue } if (c === '}') { d = Math.max(0, d - 1); out = out.replace(/\s+$/, '\n' + '  '.repeat(Math.max(0, d))) + '}'; nl(); continue } if (c === ';' && !p) { out += ';'; nl(); continue } if (c === ' ' && /\s$/.test(out)) continue; out += c }
    out += '\n'
  }
  return out.replace(/\n\s*\n(\s*\n)+/g, '\n\n').replace(/\}\n\s*;/g, '};').trim()
}

// ---------- how a uniform is used
const constant = n => { let ok = true; walk(n, x => { if (x.k === 'id' || x.k === 'at') ok = false; if (x.k === 'call' && !/^(vec|float|int|mat|[biu]vec)/.test(x.fn)) ok = false }); return ok }
/** The value of a constant expression, or null when it is not a plain number. */
const number = n => (n.k === 'num' ? n.v : n.k === 'un' && n.op === '-' ? (v => v === null ? null : -v)(number(n.x)) : n.k === 'call' && n.args.length === 1 && TYPE.test(n.fn) ? number(n.args[0]) : n.k === 'bin' ? ((a, b) => (a === null || b === null ? null : { '+': a + b, '-': a - b, '*': a * b, '/': a / b }[n.op] ?? null))(number(n.l), number(n.r)) : null)
const EDGE = { smoothstep: [0, 1], step: [0], clamp: [1, 2], min: [], max: [] }
const WAVE = /^(sin|cos|tan|fract|mod|floor|texture\w*|texelFetch|exp2?|pow)$/, NOISE = /noise|fbm|turbulence|perlin|simplex|worley|voronoi/i
/**
 * Every place where the value of `name` ends up, as roles: {role, with, stage, fn}. Follows it through plain copies, function
 * parameters and varyings, so a uniform that is only ever handed on is judged by what is finally done with it.
 *   amount     multiplies something: 0 takes the effect away        frequency  multiplies something inside a wave, noise or lookup
 *   gain       multiplies the distance from a middle: 1 is none      keep       fades from a changed version back to the original at 1
 *   exponent   pow(x, u): 1 is no bend                               mix        third argument of mix()
 *   offset     added                                                 divisor    x / u: 1 leaves x alone
 *   switch     only compared                                         count      bounds a loop
 *   edge       a limit or threshold: it has no neutral value         rate       multiplies the clock
 *   sample     a texture that is read                                direction  normalised or dotted
 * `at` is the value of the uniform itself that makes the role neutral, with constants on the way (as in 1.0 - u) undone.
 */
export function roles(stages, name, { clocks = new Set(), field = null } = {}) {
  const out = [], seen = new Set(), GOAL = { amount: 0, frequency: 0, mix: 0, offset: 0, exponent: 1, divisor: 1, gain: 1, keep: 1, count: 1 }
  const follow = (stage, id, scope, depth, k = 1, c = 0, field = null) => {
    const key = `${stage}:${scope?.s ?? ''}:${id}`; if (seen.has(key) || depth > 6) return; seen.add(key); const P = stages[stage]; if (!P) return
    for (const [fname, list] of P.fns) for (const f of list) {
      if (scope && f !== scope) continue; if (!scope && f.params.some(p => p.name === id)) continue
      walk(f.body, (n, up) => { if (n.k === 'id' && n.v === id) place(stage, f, fname, n, up, depth, k, c, field) })
    }
  }
  const place = (stage, f, fname, node, up, depth, k = 1, c = 0, field = null) => {
    let me = node, i = 0; const add = (role, w) => out.push({ role, stage, fn: fname, with: w ? sketch(w) : undefined, at: role in GOAL && k ? (GOAL[role] - c) / k : undefined, k, c })
    const isClock = n => { let hit = false; walk(n, x => { if (x.k === 'id' && clocks.has(x.v)) hit = true }); return hit }
    /** Does this value end up as the place where something is looked up? */
    const inWave = from => { for (let j = from; j < up.length; j++) { const p = up[j]; if (p.k === 'call') { if (WAVE.test(p.fn) || NOISE.test(p.fn)) return true; if (!/^(vec|mat|float)/.test(p.fn)) return false } else if (!/^(bin|un|dot|at)$/.test(p.k)) return false } return false }
    for (; i < up.length; i++) {
      const p = up[i]
      if (p.k === 'dot' || p.k === 'at') { if (p.k === 'at' && p.i === me) return add('index'); if (p.k === 'dot' && field) { if (p.f !== field) return; field = null } me = p; continue }
      if (p.k === 'un') { if (p.op === '!') return add('switch'); if (p.op === '-') { k = -k; c = -c } me = p; continue }
      if (p.k === 'bin') {
        const other = p.l === me ? p.r : p.l
        if (/^(<|>|<=|>=|==|!=|&&|\|\|)$/.test(p.op)) { const loop = up[i + 1]; return add(loop?.k === 'loop' ? 'count' : 'switch') }
        if (constant(other)) { const v = number(other) ?? 1, left = p.l === me; if (p.op === '*') { k *= v; c *= v } else if (p.op === '/' && left) { k /= v; c /= v } else if (p.op === '/') return add('divisor', other); else if (p.op === '+') c += v; else if (p.op === '-') { if (left) c -= v; else { k = -k; c = v - c } } me = p; continue }
        if (p.op === '*' && other.k === 'bin' && other.op === '-' && number(other.r) !== 1 && returns(other.r, up, i + 1, f)) return add('gain', other) // (x - 1) * u + 1 is a factor faded in, so an amount
        if (p.op === '*') return add(isClock(other) ? 'rate' : inWave(i + 1) ? 'frequency' : 'amount', other)
        if (p.op === '/') return p.r === me ? add('divisor', other) : add('amount', other)
        if (p.op === '+' || p.op === '-') return add('offset', other)
        return add('other')
      }
      if (p.k === 'call') {
        const n = p.args.indexOf(me), fn = p.fn
        if (/^(float|int|uint|bool|[biu]?vec[234]|mat[234])$/.test(fn)) { me = p; continue }
        if (fn === 'pow') return add(n === 1 ? 'exponent' : 'amount', p.args[1 - n]); if (fn === 'mix') return add(n === 2 ? (identity(p, f) ? 'keep' : 'mix') : 'value', p.args[n === 2 ? 1 : 2])
        if (fn in EDGE && (EDGE[fn].includes(n) || /^(min|max)$/.test(fn))) { if (/^(min|max)$/.test(fn) && constant(p.args[1 - n] || me)) { me = p; continue } return add('edge') }
        if (/^texture|^texel/.test(fn)) return add(n === 0 ? 'sample' : 'offset'); if (/^(normalize|dot|cross|reflect|refract)$/.test(fn)) return add('direction', p.args[1 - n])
        const own = stages[stage].fns.get(fn)?.filter(q => q.params.length === p.args.length); if (own?.length) { for (const q of own) if (q.params[n]) follow(stage, q.params[n].name, q, depth + 1, k, c, field); return }
        if (/^(clamp|abs|sqrt|exp|exp2|log|log2|sign|floor|ceil|saturate|radians|sin|cos|tan|fract|mod|smoothstep|step|length|inversesqrt|round|min|max)$/.test(fn)) { if (/^(sin|cos|tan|fract|mod|exp)/.test(fn)) return add('frequency'); me = p; continue }
        return add('other')
      }
      if (p.k === 'init') { follow(stage, p.name, f, depth + 1, k, c, field); return }
      if (p.k === 'set') { if (p.r !== me) return; if (p.op === '*=') return add(isClock(p.l) ? 'rate' : 'amount', p.l); if (p.op === '/=') return add('divisor', p.l); if (p.op === '+=' || p.op === '-=') return add('offset', p.l); let q = p.l; while (q.k === 'dot' || q.k === 'at') q = q.x; if (q.k !== 'id') return
        if (/^(gl_FragColor|gl_FragData|gl_Position)$/.test(q.v) || [...stages[stage].keep].some(it => it.k === 'out' && stage === 'fragment' && it.names.includes(q.v))) return add('value')
        if (stage === 'vertex' && stages.fragment && [...stages.vertex.keep].some(it => /varying|out/.test(it.k) && it.names.includes(q.v))) { follow('fragment', q.v, null, depth + 1, k, c); return follow('vertex', q.v, null, depth + 1, k, c) } return follow(stage, q.v, f, depth + 1, k, c) }
      if (p.k === 'when' && p.c === me) return add('switch'); if (p.k === 'loop') return add('count'); if (p.k === 'if') { if (p.c === me) return add('switch'); me = p; continue }
      if (p.k === 'return') { for (const [g, list] of stages[stage].fns) for (const q of list) walk(q.body, (n, u2) => { if (n.k === 'call' && n.fn === fname && depth < 6 && !seen.has(`${key2(n)}${id2(name)}`)) { seen.add(`${key2(n)}${id2(name)}`); place(stage, q, g, n, u2, depth + 1, k, c) } }); return }
      return add('other')
    }
  }
  const key2 = n => `ret${n.s}:`, id2 = n => n
  for (const stage of ['vertex', 'fragment']) if (stages[stage]) follow(stage, name, null, 0, 1, 0, field)
  return out
}
/** (x - middle) * u + middle is contrast; without the middle being put back it is only an amount. */
function returns(mid, up, from, f) {
  const want = sketch(mid, 99), same = n => { let hit = false; walk(n, q => { if (sketch(q, 99) === want) hit = true }); return hit }
  for (let j = from; j < up.length; j++) { const p = up[j]; if (p.k === 'bin' && p.op === '+' && same(p.l === up[j - 1] ? p.r : p.l)) return true; if (p.k === 'set' && p.op === '=') { const to = sketch(p.l, 99); let hit = false; walk(f.body, q => { if (q.k === 'set' && q.op === '+=' && sketch(q.l, 99) === to && same(q.r)) hit = true }); return hit } if (!/^(bin|call|dot)$/.test(p.k)) return false }
  return false
}
/** mix(changed, x, u) returns x itself at u = 1, the way saturation does, so 1 is the value that leaves things alone. */
function identity(p, f) { const [a, b] = p.args; if (b.k !== 'id' && b.k !== 'dot') return false; const root = n => { while (n.k === 'dot' || n.k === 'at') n = n.x; return n.v }, x = root(b), from = new Set(); const reach = (n, d) => walk(n, q => { if (q.k !== 'id' || from.has(q.v)) return; from.add(q.v); if (d < 3) walk(f.body, w => { if (w.k === 'decl') for (const v of w.vars) if (v.name === q.v && v.init) reach(v.init, d + 1) }) }); reach(a, 0); return from.has(x) && root(a) !== x }
/** An expression in a few words, for the report: only names and operators, never longer than a glance. */
export function sketch(n, max = 34) { const s = q => ({ num: () => String(q.v), id: () => q.v, call: () => `${q.fn}(${q.args.map(s).join(', ')})`, bin: () => `${s(q.l)} ${q.op} ${s(q.r)}`, un: () => q.op + s(q.x), dot: () => `${s(q.x)}.${q.f}`, at: () => `${s(q.x)}[]`, if: () => '…', set: () => s(q.r) }[q.k]?.() ?? '…'); const t = s(n); return t.length > max ? t.slice(0, max - 1) + '…' : t }

/** Calls whose result GLSL leaves open and that software drawing settles differently from most graphics cards, so the picture may differ here. */
export function unsettled(P) {
  const out = new Set(); for (const list of P.fns.values()) for (const f of list) walk(f.body, n => { if (n.k !== 'call' || n.fn !== 'clamp' || n.args.length !== 3) return; const [a, b, c] = n.args.map(number); if ((a === 0 && b === 1 && c === null) || (b !== null && c !== null && b > c)) out.add(sketch(n, 60)) })
  return [...out]
}
// ---------- the outline
// Recognised by their constants and shape, since names are often lost when a site is built.
const KNOWN = [[/0?\.36602|0?\.21132/, 'simplex noise 2D'], [/0?\.309016994|0?\.138196601/, 'simplex noise 4D'], [/289(\.0?)?/, (t) => (/34(\.0?)?/.test(t) && /1\.\s*\/\s*6|0?\.16666/.test(t) ? 'simplex noise 3D' : /34(\.0?)?/.test(t) ? 'gradient noise' : null)], [/fract\s*\(\s*sin\s*\(|43758\.5453|0x[\da-f]{8}|1597334673|1103515245/i, 'random hash'], [/pow\s*\(\s*(1\.0*|1\.)\s*-\s*[^,]*(dot|fres|ndv|facing)/i, 'fresnel rim'], [/dFd[xy]\s*\(|fwidth\s*\(/, 'screen derivatives'], [/2\.51[\s\S]*0?\.59/, 'filmic tone curve'], [/12\.92[\s\S]*1\.055|1\.055[\s\S]*12\.92/, 'sRGB conversion'], [/0?\.57735|0?\.299[\s\S]*0?\.587|0?\.2126/, 'colour grading'], [/reflect\s*\(|refract\s*\(/, 'reflection'], [/median|max\s*\(\s*min\s*\([^;]*min\s*\(\s*max/, 'signed distance glyphs']]
/** What the reachable functions do, by name: [{fn, does, calls, uniforms}], main first. */
export function outline(P, uniforms) {
  const own = new Set(P.fns.keys()), rows = []
  for (const [name, list] of P.fns) for (const f of list) {
    const t = P.text.slice(f.s, f.e), does = new Set(), calls = [], uni = new Set(), reads = new Set(); for (const [re, say] of KNOWN) if (re.test(t)) { const s = typeof say === 'string' ? say : say(t); if (s) does.add(s) }
    if (does.has('simplex noise 2D') || does.has('simplex noise 3D')) does.delete('random hash')
    let depth = 0; walk(f.body, (n, up) => { const looped = up.some(u => u.k === 'loop'); if (n.k === 'id' && uniforms.has(n.v)) uni.add(n.v); if (n.k !== 'call') return; if (own.has(n.fn)) calls.push(n.fn); if (/^texture|^texel/.test(n.fn)) { let q = n.args[0]; while (q && (q.k === 'dot' || q.k === 'at')) q = q.x; reads.add(q?.v); if (looped) does.add('blur or gather loop') } if (looped && NOISE.test(n.fn)) does.add('layered noise') }); depth = depth || 0
    walk(f.body, n => { if (n.k === 'loop') { let m = false, reads = false; walk(n.b, q => { if (q.k === 'call' && /^tex/.test(q.fn)) reads = true; if (q.k === 'call' && own.has(q.fn) && !NOISE.test(q.fn)) for (const g of P.fns.get(q.fn)) if (/^(float|vec2)$/.test(g.type) && g.params[0]?.type === 'vec3' && !/fract|floatBits/.test(P.text.slice(g.s, g.e))) m = true }); if (m && !reads) does.add('ray marching') } })
    rows.push({ fn: name, does: [...does], calls: [...new Set(calls)], count: calls.reduce((m, c) => ({ ...m, [c]: (m[c] || 0) + 1 }), {}), uniforms: [...uni], reads: [...reads].filter(Boolean), chars: f.e - f.s })
  }
  return rows.sort((a, b) => (b.fn === 'main') - (a.fn === 'main'))
}
