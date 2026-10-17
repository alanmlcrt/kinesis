// Diagnostic en lecture seule du benchmark CAP-2 ; depuis la racine :
// rtk proxy node docs/bmad/diagnostic-progression-mapf.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { importGraph, runRoundTrip, independentSafety } from '../../web/check/mapf3d.mjs'
import { distances, rollingWindow } from '../../web/src/sim/rhcr.ts'

const root = new URL('../../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root))
const hash = (data) => createHash('sha256').update(data).digest('hex')
const baseline = JSON.parse(read('web/check/mapf3d/results.json'))
const maps = JSON.parse(execFileSync('python', ['-c', `import zipfile,json,sys
z=zipfile.ZipFile(sys.argv[1]); names=['25_5_2_5_2_1','50_10_5_10_5_2']
print(json.dumps({m:{s:z.read(next(n for n in z.namelist() if not n.startswith('__MACOSX/') and n.endswith(m+'_'+s+'.csv'))).decode() for s in ['Nodes','Edges']} for m in names}))`, fileURLToPath(new URL('web/check/mapf3d/maps.zip', root))], { maxBuffer: 20_000_000 }).toString())
const code = Object.fromEntries(['web/check/mapf3d.mjs', 'web/src/sim/rhcr.ts'].map((p) => [p, hash(read(p))]))
assert.equal(code['web/check/mapf3d.mjs'], baseline.code.benchmarkSha256)
assert.equal(code['web/src/sim/rhcr.ts'], baseline.code.rhcrSha256)
assert.equal(hash(read('web/check/mapf3d/maps.zip')), baseline.source.mapsSha256)
assert.equal(hash(read('web/check/mapf3d/scens.zip')), baseline.source.scenariosSha256)
const graphs = new Map(Object.entries(maps).map(([name, csv]) => {
  const { graph, ids } = importGraph(csv.Nodes, csv.Edges)
  const cache = new Map()
  const d = (goal) => { if (!cache.has(goal)) cache.set(goal, distances(graph, goal)); return cache.get(goal) }
  return [name, { graph, ids, d }]
}))
const lowerBounds = baseline.roundTrips.map((row) => {
  const { ids, d } = graphs.get(row.map)
  const bounds = row.tasks.map((t) => {
    const s = ids.get(t.startNodeId), g = ids.get(t.goalNodeId)
    return d(g)[s] + d(s)[g]
  })
  assert.ok(bounds.every(Number.isFinite))
  return { map: row.map, seed: row.seed, fleet: row.fleet, groupSize: row.groupSize,
    min: Math.min(...bounds), max: Math.max(...bounds), over160: bounds.filter((v) => v > 160).length,
    unfinishedWithin160: bounds.filter((v, i) => v <= 160 && row.firstReturn[i] === null).length,
    exhausted: row.exhausted }
})
console.log('Bornes libres', JSON.stringify({ cases: lowerBounds.length, over160: lowerBounds.reduce((n, r) => n + r.over160, 0), unfinishedWithin160: lowerBounds.reduce((n, r) => n + r.unfinishedWithin160, 0), max: Math.max(...lowerBounds.map((r) => r.max)), exhausted: lowerBounds.reduce((n, r) => n + r.exhausted, 0) }))
const selected = baseline.roundTrips.filter((r) => r.seed === 0 && [20, 300].includes(r.fleet) && [1, 8].includes(r.groupSize))
const probes = []
for (const row of selected) {
  const { graph, ids, d } = graphs.get(row.map)
  const starts = row.tasks.map((t) => ids.get(t.startNodeId)), goals = row.tasks.map((t) => ids.get(t.goalNodeId))
  const run = runRoundTrip(graph, starts, goals, baseline.protocol)
  assert.equal(hash(JSON.stringify(run.paths)), row.traceSha256)
  assert.deepEqual(run.firstReturn, row.firstReturn)
  const movements = Array.from({ length: run.ticks }, (_, t) => run.paths.reduce((n, p) => n + Number(p[t] !== p[t + 1]), 0))
  const lastMove = movements.findLastIndex((n) => n > 0) + 1
  const agents = run.finalNodes.map((node, i) => ({ node, goal: run.firstArrival[i] === null ? goals[i] : starts[i] }))
  const heuristics = agents.map((a) => d(a.goal))
  // Un état immobile pendant toutes les rotations de priorité se répète indéfiniment.
  let frozenAllPriorities = true, rotationExhausted = 0
  for (let epoch = 0; epoch < row.fleet; epoch++) {
    const r = rollingWindow(graph, agents, 8, 1, 100000, epoch, heuristics)
    independentSafety(graph, r.paths)
    rotationExhausted += r.exhausted
    if (r.paths.some((p) => p[0] !== p[1])) { frozenAllPriorities = false; break }
  }
  const done = new Set(run.finalNodes.filter((_, i) => run.firstReturn[i] !== null))
  const graphWithoutDone = graph.map((edges, node) => done.has(node) ? [] : edges.filter((to) => !done.has(to)))
  const blockedCache = new Map()
  let cutByDone = 0
  agents.forEach((a, i) => {
    if (run.firstReturn[i] !== null) return
    if (!blockedCache.has(a.goal)) blockedCache.set(a.goal, distances(graphWithoutDone, a.goal))
    if (!Number.isFinite(blockedCache.get(a.goal)[a.node])) cutByDone++
  })
  // Contrôle sans trafic pour la tâche de borne libre maximale du cas.
  const bounds = starts.map((s, i) => d(goals[i])[s] + d(s)[goals[i]])
  const longest = bounds.indexOf(Math.max(...bounds))
  const solo = runRoundTrip(graph, [starts[longest]], [goals[longest]], { limit: bounds[longest] })
  assert.equal(solo.firstReturn[0], bounds[longest])
  let ablations = null, extended = null
  if (frozenAllPriorities) {
    const active = agents.filter((_, i) => run.firstReturn[i] === null)
    const moves = (list, horizon) => {
      const r = rollingWindow(graph, list, horizon, horizon, 100000, 0, list.map((a) => d(a.goal)))
      independentSafety(graph, r.paths)
      return { firstStepMoves: r.paths.filter((p) => p[0] !== p[1]).length,
        plannedMovesLater: r.paths.filter((p) => p.some((n) => n !== p[0])).length, exhausted: r.exhausted }
    }
    ablations = { epoch: 0, original: moves(agents, 8), horizon32: moves(agents, 32),
      removeCompleted: moves(active, 8) }
  } else {
    const longer = runRoundTrip(graph, starts, goals, { ...baseline.protocol, limit: 640 })
    assert.equal(hash(JSON.stringify(longer.paths.map((p) => p.slice(0, 161)))), row.traceSha256)
    let last = 0
    for (let t = 1; t <= longer.ticks; t++) if (longer.paths.some((p) => p[t] !== p[t - 1])) last = t
    extended = { limit: 640, ticks: longer.ticks, reached: longer.reached, returned: longer.returned,
      complete: longer.complete, lastMove: last, idleTail: longer.ticks - last,
      frozenFullPriorityCycle: !longer.complete && longer.ticks - last >= row.fleet, exhausted: longer.exhausted,
      traceSha256: hash(JSON.stringify(longer.paths)) }
  }
  const probe = { map: row.map, seed: row.seed, fleet: row.fleet, groupSize: row.groupSize,
    reached: run.reached, returned: run.returned, lastMove, movementsLast20: movements.slice(-20),
    frozenAllPriorities, rotationExhausted, cutByDone, ablations, extended, solo: { agentId: row.tasks[longest].agentId, lowerBound: bounds[longest], returnedAt: solo.firstReturn[0] }, traceSha256: row.traceSha256 }
  probes.push(probe)
  console.log('Rejeu', JSON.stringify(probe))
}
// Contre-exemple minuscule : une voie de dégagement permet un échange sûr,
// mais personne n'accepte de s'y écarter sans progrès individuel dans la fenêtre.
const witnessGraph = Array.from({ length: 15 }, () => [])
const bypass = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 2]
for (const [a, b] of [[0, 1], [1, 2], [1, 3], [0, 4], ...bypass.slice(1).map((n, i) => [bypass[i], n])]) {
  witnessGraph[a].push(b); witnessGraph[b].push(a)
}
const witnessRun = runRoundTrip(witnessGraph, [0, 1], [2, 4], { limit: 20 })
assert.equal(witnessRun.moved, 0)
const feasiblePaths = [[0, 0, 1, 2, 2, 2, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 0], [1, 3, 3, 1, 0, 4, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]]
independentSafety(witnessGraph, feasiblePaths)
assert.equal(feasiblePaths[0].indexOf(2), 3)
assert.equal(feasiblePaths[1].indexOf(4), 5)
assert.ok(feasiblePaths.every((p, i) => p.at(-1) === [0, 1][i]))
assert.ok(feasiblePaths[1].slice(7).every((n) => n === 1))
const witness = { graph: witnessGraph, starts: [0, 1], goals: [2, 4], limit: 20,
  solverMoves: witnessRun.moved, feasiblePaths, note: 'Le second robot reste chez lui après t=7 ; le premier termine à t=16 par le détour.' }
const report = { date: new Date().toISOString(), revision: execFileSync('git', ['rev-parse', 'HEAD']).toString().trim(),
  source: baseline.source, baselineSha256: hash(read('web/check/mapf3d/results.json')), code,
  diagnosticSha256: hash(read('docs/bmad/diagnostic-progression-mapf.mjs')), protocol: { horizon: 8, period: 1, budget: 100000, limit: 160,
    lowerBound: 'd(start,goal) + d(goal,start), directed graph without robots',
    selection: 'seed 0, both maps, fleet 20/300, groups 1/8',
    frozen: 'No first-step move for every fleet-sized priority rotation from the same final state; phases fixed',
    cutByDone: 'Current target unreachable after removing completed robots, which remain stationary under this policy',
    ablations: 'Une seule décision depuis le même état à epoch=0 ; retirer les terminés modifie le modèle, sans valeur de correction',
    extension: 'Grande carte : même configuration jusqu’à 640 pas, préfixe 160 vérifié identique',
    status: 'diagnostic déterministe, scénarios dérivés ; solveur non validé' }, lowerBounds, probes, witness }
writeFileSync(new URL('docs/bmad/diagnostic-progression-mapf.json', root), JSON.stringify(report, null, 2) + '\n')
