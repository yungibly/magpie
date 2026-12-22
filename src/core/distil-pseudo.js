// Where ::before and ::after are drawn. No script in the page can ask for that; the browser's own tools can.
import { PROPS } from './distil-page.js'

const AT = Object.fromEntries(PROPS.map((p, i) => [p, i])), clear = c => /^(transparent|rgba\([^)]*, 0\)|color\(.*\/ 0\))$/.test(c)
/** Above this many the rest are left as they are: a section is a few dozen elements, and each one is asked for alone. */
const MOST = 120

/** Adds `drawn` to the elements of a snapshot: { '::before': [x, y, width, height] }, seen from the section like every other box. Only those one could see are looked up. */
export async function placePseudos(page, snap, cdp) {
  const P = (cs, p) => snap.pool[cs[AT[p]]], sides = ['top', 'right', 'bottom', 'left']
  const shows = cs => P(cs, 'display') !== 'none' && (!clear(P(cs, 'background-color')) || P(cs, 'background-image') !== 'none' || P(cs, 'box-shadow') !== 'none' || sides.some(k => parseFloat(P(cs, `border-${k}-width`)) && !/none|hidden/.test(P(cs, `border-${k}-style`))))
  const up = new Set(snap.up), list = snap.nodes.filter(n => !up.has(n.id) && Object.values(n.pseudo || {}).some(shows)).slice(0, MOST); if (!list.length) return snap
  const own = cdp ? null : await page.context().newCDPSession(page), c = cdp || own, box = q => { const x = q.filter((_, i) => i % 2 === 0), y = q.filter((_, i) => i % 2), l = Math.min(...x), t = Math.min(...y); return [l, t, Math.max(...x) - l, Math.max(...y) - t] }
  const node = async id => { const { result } = await c.send('Runtime.evaluate', { expression: `window.__mpLib.els[${id}]` }); if (!result.objectId) return null; const { node } = await c.send('DOM.describeNode', { objectId: result.objectId }); await c.send('Runtime.releaseObject', { objectId: result.objectId }); return node }
  const quad = async backendNodeId => box((await c.send('DOM.getBoxModel', { backendNodeId })).model.border)
  try {
    const root = await quad((await node(snap.root)).backendNodeId)
    await Promise.all(list.map(async n => { try { for (const p of (await node(n.id))?.pseudoElements || []) { const k = `::${p.pseudoType}`; if (n.pseudo[k] && shows(n.pseudo[k])) { const [x, y, w, h] = await quad(p.backendNodeId); (n.drawn ??= {})[k] = [x - root[0], y - root[1], w, h].map(v => Math.round(v * 100) / 100) } } } catch {} })) // one that has just gone has no place
  } catch {} finally { await own?.detach().catch(() => {}) }
  return snap
}
