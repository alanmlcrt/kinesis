// Official archives, downloaded 2026-10-11. No synthetic map replaces the benchmark.
import { readFile, writeFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { cpus, platform } from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { rollingWindow, distances } from '../src/sim/rhcr.ts'

function unzip(buffer) {
  let end = buffer.length - 22
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--
  assert.ok(end >= 0, 'ZIP directory missing')
  let offset = buffer.readUInt32LE(end + 16)
  const files = new Map()
  for (let i = 0; i < buffer.readUInt16LE(end + 10); i++) {
    assert.equal(buffer.readUInt32LE(offset), 0x02014b50)
    const method = buffer.readUInt16LE(offset + 10), size = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28), name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString()
    const local = buffer.readUInt32LE(offset + 42)
    assert.equal(buffer.readUInt32LE(local), 0x04034b50)
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
    const compressed = buffer.subarray(start, start + size)
    assert.ok(method === 0 || method === 8, 'Unsupported ZIP compression')
    const data = method === 8 ? inflateRawSync(compressed) : compressed
    assert.equal(data.length, buffer.readUInt32LE(offset + 24))
    if (name.endsWith('.csv') && !name.startsWith('__MACOSX/')) files.set(name, data.toString())
    offset += 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32)
  }
  return files
}
function rows(text, header) {
  assert.equal(typeof text, 'string', 'CSV manquant')
  const lines = text.trim().split(/\r?\n/)
  assert.equal(lines.shift(), header)
  assert.ok(lines.length > 0, 'CSV vide')
  return lines.map((line) => {
    const fields = line.split(',').map((field) => field.trim())
    assert.equal(fields.length, header.split(',').length, 'Nombre de colonnes CSV invalide')
    assert.ok(fields.every((field) => field.length > 0), 'Champ CSV vide')
    return fields
  })
}
function integer(text) {
  const value = Number(text)
  assert.ok(Number.isSafeInteger(value), 'Entier CSV invalide')
  return value
}
export function importGraph(nodes, edges) {
  const coordinates = rows(nodes, 'NodeId,X,Y,Z').map((r) => r.map(integer))
  const ids = new Map(coordinates.map((r, i) => [r[0], i]))
  assert.equal(ids.size, coordinates.length)
  const graph = coordinates.map(() => [])
  for (const [a, b, both] of rows(edges, 'nodeFrom,nodeTo,bidirectional')) {
    const from = ids.get(integer(a)), to = ids.get(integer(b))
    assert.ok(from !== undefined && to !== undefined && ['true', 'false'].includes(both))
    const x = coordinates[from], y = coordinates[to]
    assert.equal(Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) + Math.abs(x[3] - y[3]), 1, 'Official edge must have unit length')
    graph[from].push(to); if (both === 'true') graph[to].push(from)
  }
  return { graph, ids }
}
export function importScenario(text, ids) {
  const agents = new Set(), starts = new Set()
  return rows(text, 'agentId,startNodeId,goalNodeId').map((r) => {
    const [id, from, goal] = r.map(integer)
    assert.ok(!agents.has(id), 'Identifiant agent dupliqué')
    assert.ok(!starts.has(from), 'Départ agent dupliqué')
    assert.ok(ids.has(from) && ids.has(goal), 'Sommet de scénario absent du graphe')
    agents.add(id); starts.add(from)
    return { id, from, goal }
  })
}
export function auditCorpus(files, scens) {
  const imports = [], loaded = [], used = new Set(), mapNames = new Set(), mapFiles = new Set()
  for (const [name, text] of [...files].filter(([n]) => n.endsWith('_Nodes.csv')).sort()) {
    const map = name.split('/').at(-1).replace('_Nodes.csv', '')
    assert.ok(!mapNames.has(map), 'Nom de carte dupliqué')
    mapNames.add(map)
    mapFiles.add(name); mapFiles.add(name.replace('_Nodes.csv', '_Edges.csv'))
    const { graph, ids } = importGraph(text, files.get(name.replace('_Nodes.csv', '_Edges.csv')))
    const seeds = [...scens].filter(([n]) => n.includes(`/${map}/`)).sort()
    assert.equal(seeds.length, 10, `Dix scénarios attendus pour ${map}`)
    const seedIds = seeds.map(([path]) => Number(path.match(/(?:^|[_/])Seed([0-9])\.csv$/)?.[1]))
    assert.equal(new Set(seedIds).size, 10, 'Graines de scénario dupliquées')
    assert.ok(seedIds.every((seed) => Number.isInteger(seed)), 'Graines 0 à 9 attendues')
    let stationary = 0, count = 0
    const scenarios = seeds.map(([path, csv]) => {
      assert.ok(!used.has(path), 'Scénario associé à plusieurs cartes')
      used.add(path)
      const pairs = importScenario(csv, ids)
      const fixed = pairs.filter((p) => p.from === p.goal).length
      stationary += fixed; count += pairs.length
      return { path, pairs: pairs.length, stationary: fixed, mobile: pairs.length - fixed }
    })
    imports.push({ map, nodes: graph.length, scenarios: seeds.length, pairs: count, stationary, mobile: count - stationary, files: scenarios })
    loaded.push({ map, nodes: text, edges: files.get(name.replace('_Nodes.csv', '_Edges.csv')), seeds })
  }
  assert.equal(imports.length, 15, 'Quinze cartes attendues')
  assert.equal(mapFiles.size, files.size, 'CSV de carte sans association Nodes/Edges')
  assert.equal(used.size, scens.size, 'Scénarios sans carte correspondante')
  const officialPairs = imports.reduce((sum, m) => sum + m.pairs, 0)
  const officialStationaryPairs = imports.reduce((sum, m) => sum + m.stationary, 0)
  const officialMobilePairs = officialPairs - officialStationaryPairs
  const audit = { officialPairs, officialStationaryPairs, officialMobilePairs, mobileCorpusAvailable: officialMobilePairs > 0 }
  return { imports, loaded, audit }
}
export async function writeAudit(report, target, requireMobile) {
  await writeFile(target, JSON.stringify(report, null, 2))
  assert.ok(!requireMobile || report.audit.mobileCorpusAvailable, 'Corpus officiel sans paire mobile ; audit écrit, validation scientifique bloquée')
}
export function independentSafety(graph, paths) {
  assert.ok(paths.length > 0 && paths[0].length > 0, 'Trajectoires vides')
  assert.ok(Array.from(paths).every((path) => Array.isArray(path) && path.length === paths[0].length && Array.from(path).every((node) => Number.isInteger(node) && node >= 0 && node < graph.length)), 'Trajectoire invalide')
  for (let t = 0; t < paths[0].length; t++) {
    const occupied = new Set()
    for (const path of paths) {
      assert.ok(!occupied.has(path[t]), 'Vertex collision'); occupied.add(path[t])
      if (t) assert.ok(path[t] === path[t - 1] || graph[path[t - 1]].includes(path[t]), 'Off-graph move')
    }
    if (t) for (let a = 0; a < paths.length; a++) for (let b = a + 1; b < paths.length; b++) assert.ok(!(paths[a][t] === paths[b][t - 1] && paths[b][t] === paths[a][t - 1]), 'Edge swap')
  }
}
export function runRoundTrip(graph, starts, goals, { horizon = 8, budget = 100000, limit = 160 } = {}) {
  const nodeValid = (node) => Number.isInteger(node) && node >= 0 && node < graph.length
  assert.ok(graph.length > 0 && Array.from(graph).every((edges) => Array.isArray(edges) && Array.from(edges).every(nodeValid)), 'Graphe de tâches invalide')
  assert.ok(starts.length > 0 && starts.length === goals.length && Array.from(starts).every(nodeValid) && Array.from(goals).every(nodeValid) && new Set(starts).size === starts.length, 'Tâches invalides')
  assert.ok(Number.isSafeInteger(limit) && limit >= 0 && Number.isInteger(horizon) && horizon >= 2 && horizon <= 32 && Number.isInteger(budget) && budget >= 100 && budget <= 1000000, 'Paramètres de tâches invalides')
  const agents = starts.map((node, i) => ({ node, goal: goals[i] }))
  const visited = starts.map((node, i) => node === goals[i]), paths = starts.map((node) => [node])
  const cache = new Map()
  const distanceTo = (goal) => {
    if (!cache.has(goal)) cache.set(goal, distances(graph, goal))
    return cache.get(goal)
  }
  let ticks = 0, operations = 0, exhausted = 0, moved = 0
  while (ticks < limit && agents.some((a, i) => !visited[i] || a.node !== starts[i])) {
    agents.forEach((a, i) => { a.goal = visited[i] ? starts[i] : goals[i] })
    const r = rollingWindow(graph, agents, horizon, 1, budget, ticks, agents.map((a) => distanceTo(a.goal)))
    agents.forEach((a, i) => {
      moved += Number(a.node !== r.paths[i][1]); a.node = r.paths[i][1]
      paths[i].push(a.node)
      if (a.node === goals[i]) visited[i] = true
    })
    operations += r.operations; exhausted += r.exhausted; ticks++
  }
  independentSafety(graph, paths)
  // Relire les visites sur la trajectoire exécutée, sans utiliser les phases RHCR.
  const firstArrival = paths.map((path, i) => {
    const time = path.indexOf(goals[i]); return time < 0 ? null : time
  })
  const firstReturn = paths.map((path, i) => {
    const time = firstArrival[i] === null ? -1 : path.findIndex((node, t) => t >= firstArrival[i] && node === starts[i])
    if (time >= 0) assert.ok(path.slice(time).every((node) => node === starts[i]), 'Robot terminé déplacé')
    return time < 0 ? null : time
  })
  const reached = firstArrival.filter((t) => t !== null).length, returned = firstReturn.filter((t) => t !== null).length
  const phases = firstReturn.map((t, i) => t !== null ? 'done' : firstArrival[i] !== null ? 'returning' : 'outbound')
  return { paths, firstArrival, firstReturn, phases, finalNodes: agents.map((a) => a.node), ticks, reached, returned, complete: returned === starts.length, limitReached: returned !== starts.length && ticks === limit, stationaryTasks: starts.filter((node, i) => node === goals[i]).length, moved, operations, exhausted }
}
export function derivedRoundTrip(graph, ids, scenario, fleet, groupSize, params = {}) {
  assert.ok(Number.isInteger(fleet) && fleet > 0 && [1, 2, 8].includes(groupSize), 'Flotte ou groupe dérivé invalide')
  const count = Math.ceil(fleet / groupSize)
  assert.ok(scenario.length >= fleet + count, 'Positions insuffisantes pour les buts dérivés')
  const tasks = scenario.slice(0, fleet).map((a, i) => ({ agentId: a.id, startNodeId: a.from, goalNodeId: scenario[fleet + Math.floor(i / groupSize)].from }))
  assert.ok(tasks.every((t) => !tasks.some((a) => a.startNodeId === t.goalNodeId)), 'Buts dérivés confondus avec les départs')
  const started = performance.now()
  const { paths, ...probe } = runRoundTrip(graph, tasks.map((t) => ids.get(t.startNodeId)), tasks.map((t) => ids.get(t.goalNodeId)), params)
  const seconds = (performance.now() - started) / 1000, rawNodes = [...ids.keys()]
  const groups = Array.from({ length: count }, (_, i) => Math.min(groupSize, fleet - i * groupSize))
  return { fleet, groupSize, groups, tasks, ...probe, finalNodes: probe.finalNodes.map((n) => rawNodes[n]), traceSha256: createHash('sha256').update(JSON.stringify(paths)).digest('hex'), seconds }
}
export async function checkMapf({ auditOnly = false, requireMobile = false } = {}) {
  const maps = await readFile(new URL('./mapf3d/maps.zip', import.meta.url))
  const scenarios = await readFile(new URL('./mapf3d/scens.zip', import.meta.url))
  const mapsSha256 = createHash('sha256').update(maps).digest('hex'), scenariosSha256 = createHash('sha256').update(scenarios).digest('hex')
  const matchesRecordedDownload = mapsSha256 === '337917b9c966f3b7e01b9716a286dc9d1a872131af456264821f5c39dc6b072e'
    && scenariosSha256 === '7a6aa76a6da58ebd03bd183d041e915afae11d5325715440eae423856826f8dd'
  const source = { url: 'https://mapf-16a81affbd82.herokuapp.com/', downloaded: matchesRecordedDownload ? '2026-10-11' : null, matchesRecordedDownload, mapsSha256, scenariosSha256 }
  const { imports, loaded, audit } = auditCorpus(unzip(maps), unzip(scenarios))
  let revision = null
  try { revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: fileURLToPath(new URL('../..', import.meta.url)), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch {}
  const code = { revision, benchmarkSha256: createHash('sha256').update(await readFile(new URL('./mapf3d.mjs', import.meta.url))).digest('hex'), rhcrSha256: createHash('sha256').update(await readFile(new URL('../src/sim/rhcr.ts', import.meta.url))).digest('hex') }
  const report = { schema: 'mapf3d-audit-1', auditedAt: new Date().toISOString(), source, code, audit, imports, status: 'solveur non validé' }
  await writeAudit(report, new URL('./mapf3d/audit.json', import.meta.url), requireMobile)
  console.log(`Audit MAPF : ${audit.officialMobilePairs}/${audit.officialPairs} paires officielles mobiles ; solveur non validé`)
  if (auditOnly) return report
  const results = [], roundTrips = []
  const horizon = 8, period = 1, budget = 100000, limit = 160
  for (const { map, nodes, edges, seeds } of loaded) {
    const { graph, ids } = importGraph(nodes, edges)
    // Actual nonzero path on every official graph; compare to independent BFS bound.
    const starts = importScenario(seeds[0][1], ids).slice(0, 20).map((r) => ids.get(r.from))
    const lone = [{ node: starts[0], goal: starts[1] }], lower = distances(graph, lone[0].goal)[lone[0].node]
    assert.ok(Number.isFinite(lower) && lower > 0)
    let ticks = 0
    const singleDistances = [distances(graph, lone[0].goal)]
    while (lone[0].node !== lone[0].goal && ticks <= lower * 2) {
      const r = rollingWindow(graph, lone, horizon, period, budget, ticks, singleDistances)
      independentSafety(graph, r.paths); lone[0].node = r.paths[0][1]; ticks++
    }
    assert.equal(ticks, lower, `Single-agent shortest route ${map}`)
    // Fleet probes: smallest and base map, 3 independent official start seeds.
    if (!['25_5_2_5_2_1', '50_10_5_10_5_2'].includes(map)) continue
    for (const seed of [0, 1, 2]) for (const fleet of [20, 100, 300]) {
      const csv = seeds.find(([n]) => n.endsWith(`Seed${seed}.csv`))[1]
      const scenario = importScenario(csv, ids)
      const positions = scenario.slice(0, fleet).map((r) => ids.get(r.from))
      assert.equal(new Set(positions).size, fleet)
      // Explicit derived scenario: cyclic permutation of official starting cells.
      const agents = positions.map((node, i) => ({ node, goal: positions[(i + 1) % fleet] }))
      let operations = 0, exhausted = 0, reached = 0, moved = 0, epoch = 0
      const firstArrival = agents.map(() => null), begin = performance.now()
      const heuristics = agents.map((a) => distances(graph, a.goal))
      for (; epoch < limit && reached < fleet; epoch++) {
        const r = rollingWindow(graph, agents, horizon, period, budget, epoch, heuristics)
        independentSafety(graph, r.paths); operations += r.operations; exhausted += r.exhausted
        agents.forEach((a, i) => {
          moved += Number(a.node !== r.paths[i][1]); a.node = r.paths[i][1]
          if (a.node === a.goal && firstArrival[i] === null) firstArrival[i] = epoch + 1
        })
        reached = agents.filter((a) => a.node === a.goal).length
      }
      const seconds = (performance.now() - begin) / 1000
      const result = { map, seed, fleet, ticks: epoch, reached, moved, firstArrival, operations, exhausted, seconds }
      results.push(result); console.log(`MAPF ${map} seed=${seed} robots=${fleet}: ${reached}/${fleet}, ${seconds.toFixed(3)} s, ${operations} operations`)
      for (const groupSize of [1, 2, 8]) {
        const probe = derivedRoundTrip(graph, ids, scenario, fleet, groupSize, { horizon, budget, limit })
        roundTrips.push({ map, seed, scenarioPath: seeds.find(([n]) => n.endsWith(`Seed${seed}.csv`))[0], ...probe })
        console.log(`MAPF aller-retour ${map} seed=${seed} robots=${fleet} groupe<=${groupSize}: visites=${probe.reached}/${fleet}, retours=${probe.returned}/${fleet}, ${probe.seconds.toFixed(3)} s (un seul run)`)
      }
    }
  }
  assert.equal(imports.length, 15)
  assert.equal(results.length, 18, 'Sondes aller simples manquantes')
  assert.equal(roundTrips.length, 54, 'Sondes aller-retour manquantes')
  const result = { ...report, derivedPairs: results.reduce((sum, r) => sum + r.fleet, 0), derivedRoundTripTasks: roundTrips.reduce((sum, r) => sum + r.fleet, 0), protocol: { horizon, period, budget, limit, scenario: 'DERIVED: goals are next agent start, cyclic permutation; official downloaded pairs retained in import audit', roundTripScenario: 'DERIVED: first fleet official starts; intermediate goals are subsequent official starts, disjoint from fleet starts, shared by groups of at most 1/2/8; last group may be shorter; return individually, stay at start after completion; no service delay', traceEncoding: 'SHA-256 of JSON.stringify(agent-major executed paths in imported node-index order), t=0 included', timing: 'Per-run wall seconds including distance preparation and independent safety; import and serialization excluded; no stationary-throughput inference', unit: 'One unit edge per tick, vertex and edge-swap conflicts', status: 'Partial validation, no completeness/optimality or reproduction of paper results' }, machine: { node: process.version, platform: platform(), cpu: cpus()[0].model }, results, roundTrips }
  await writeFile(new URL('./mapf3d/results.json', import.meta.url), JSON.stringify(result, null, 2))
  return result
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flags = process.argv.slice(2)
  assert.ok(flags.every((flag) => ['--audit-only', '--require-mobile'].includes(flag)), 'Option benchmark inconnue')
  await checkMapf({ auditOnly: flags.includes('--audit-only'), requireMobile: flags.includes('--require-mobile') })
}
