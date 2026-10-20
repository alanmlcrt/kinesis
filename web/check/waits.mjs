// Diagnostic d'un figement : graphe « qui attend qui » (premier robot sur le trajet libre de chaque robot bloqué), cycles,
// et robots non bloqués en bout de chaîne. Usage (depuis web/) : node check/waits.mjs [modèle] [pilotage] [part] [graine] [pas] [largeur] [profondeur]
const W = new URL('../src/sim/', import.meta.url).href
const { createSim, step } = await import(W + 'sim.ts')
const { templateLayout, validateLayout } = await import(W + 'layout.ts')
const { search, nodeOf } = await import(W + 'control.ts')
const [,, tpl = 'classic-back', method = 'window', share = .25, seed = 1, T = 4000, w = 48, d = 32] = process.argv
const layout = templateLayout(tpl, +w, +d, 4, 4)
const n = Math.max(1, Math.round(validateLayout(layout) * +share))
const s = createSim(+seed, n, layout, { method, horizon: 8, budget: 100000 })
let last = 0
for (let t = 1; t <= +T; t++) { const b = s.demand.served; step(s); if (s.demand.served !== b) last = t }
console.log('robots', n, 'served', s.demand.served, 'last', last / 10, 's')
const cells = s.width * s.depth, p = (c) => `(${c % s.width},${Math.floor(c % cells / s.width)}${layout.profile === 'lifts' ? ',L' + Math.floor(c / cells) : ''})`
const waits = new Map()
for (const r of s.robots) {
  const from = nodeOf(s, r)
  if (from === r.goal || r.pathIndex < r.pathLength) continue
  if (!search(s, from, r.goal, false)) { console.log(r.id, 'aucun chemin libre', p(from), '->', p(r.goal)); continue }
  const way = []; for (let c = r.goal; c !== from; c = s.parent[c]) way.push(c); way.reverse()
  const c = way.find((x) => s.occupied[x] !== -1)
  waits.set(r.id, { b: c === undefined ? null : s.occupied[c], at: c, from, goal: r.goal, phase: r.phase, floor: s.floor[from % (layout.profile === 'lifts' ? s.floor.length : cells)], returns: r.returns })
}
console.log('bloqués', waits.size)
// cycles
const seen = new Set()
for (const [id] of waits) {
  const chain = []; let x = id
  while (x !== null && waits.has(x) && !chain.includes(x)) { chain.push(x); x = waits.get(x).b }
  if (x !== null && chain.includes(x)) { const cyc = chain.slice(chain.indexOf(x)); const k = [...cyc].sort((a, b) => a - b).join(','); if (seen.has(k)) continue; seen.add(k)
    console.log('CYCLE', cyc.map((i) => { const q = waits.get(i), r = s.robots[i]; return `${i}[${q.phase} ${q.floor} ${p(q.from)}→${p(q.goal)} ret${q.returns} col${r.column}]` }).join(' -> ')) }
}
// chaînes vers robots non bloqués (travaillant ou à leur but)
const ends = {}
for (const [id, q] of waits) if (q.b !== null && !waits.has(q.b)) { const b = s.robots[q.b]; const k = `${b.phase} at goal=${nodeOf(s, b) === b.goal} path=${b.pathIndex < b.pathLength}`; ends[k] = (ends[k] ?? 0) + 1 }
console.log('attentes sur robots non bloqués', ends)
for (const [id, q] of waits) if (q.b !== null && !waits.has(q.b)) { const b = s.robots[q.b]
  console.log(`waiter ${id} ${q.phase} ${p(q.from)}→${p(q.goal)} blocked at ${p(q.at)} by ${b.id} ${b.phase} at ${p(nodeOf(s, b))} floor ${s.floor[nodeOf(s, b)]} goal ${p(b.goal)} home ${p(b.home)} bin ${b.bin} col ${b.column} job ${b.job} ret ${b.returns}`) }
