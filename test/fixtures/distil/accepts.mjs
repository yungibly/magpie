// Every value a draft states, held against a real browser: { said, refused: ['property: value', …] }. Variables are tried with everything they are ever set to.
import { readFileSync } from 'node:fs'
import * as csstree from 'css-tree'

export async function refused(page, file) {
  const html = readFileSync(file, 'utf8'), css = [...html.matchAll(/<style(?![^>]*data-ref-fonts)[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n'), inline = [...html.matchAll(/ style="([^"]*)"/g)].map(m => `x { ${m[1].replace(/&quot;/g, '"')} }`).join('\n'), said = [], set = new Map(), broken = []
  csstree.walk(csstree.parse(css + '\n' + inline, { parseValue: false, parseCustomProperty: false, onParseError: e => broken.push(`cannot be read: ${e.message}`) }), { visit: 'Declaration', enter(d) {
    const v = csstree.generate(d.value).trim(); if (d.property.startsWith('--')) (set.get(d.property) ?? set.set(d.property, []).get(d.property)).push(v); else if (this.atrule?.name !== 'font-face') said.push([d.property, v]) } })
  // A variable takes one value at a time; all others stay at their first.
  const fill = (v, name, at) => { for (let i = 0; i < 9 && /var\(/.test(v); i++) v = v.replace(/var\((--[\w-]+)(?:,([^()]*))?\)/g, (_, n, or) => `/**/${set.get(n)?.[n === name ? at : 0] ?? or ?? 'unset-variable'}/**/`); return v }
  const all = said.flatMap(([p, v]) => { const names = [...v.matchAll(/var\((--[\w-]+)/g)].map(m => m[1]); return names.length ? names.flatMap(n => (set.get(n) || ['']).map((_, i) => [p, fill(v, n, i), v])) : [[p, v, v]] })
  const bad = await page.evaluate(l => l.filter(([p, v]) => !CSS.supports(p, v)).map(([p, , v]) => `${p}: ${v}`), all)
  const away = [...csstree.generate(csstree.parse(css + '\n' + inline, { onParseError() {} })).matchAll(/url\((?!\s*["']?(?:assets\/|data:|#))[^)]*\)/g)].map(m => `leads out of the folder: ${m[0]}`)
  return { said: said.length, refused: [...new Set([...broken, ...bad, ...away])] }
}
