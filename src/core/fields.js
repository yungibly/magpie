import { UserError } from './util.js'

// A path can walk only returned JSON. Wildcards preserve array positions,
// including nulls, so two columns can be joined without guessing.
function select(data, path) {
  const keys = path.split('.')
  function read(value, i) {
    if (i === keys.length) return value ?? null
    const k = keys[i]
    if (k === '*') return Array.isArray(value) ? value.map(v => read(v, i + 1)) : null
    if (value == null || !Object.hasOwn(value, k)) return null
    return read(value[k], i + 1)
  }
  return read(data, 0)
}

export function fields(paths) {
  if (paths != null && (!Array.isArray(paths) || !paths.length || paths.length > 32 ||
      paths.some(k => typeof k !== 'string' || k.length > 200 || !/^[\w*-]+(?:\.[\w*-]+){0,15}$/.test(k))))
    throw new UserError('Use 1–32 dot paths in select or --fields.')
  return value => paths ? Object.fromEntries(paths.map(k => [k, select(value, k)])) : value ?? null
}
