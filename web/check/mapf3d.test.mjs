import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importGraph, importScenario, auditCorpus, writeAudit, independentSafety, runRoundTrip, derivedRoundTrip } from './mapf3d.mjs'

const nodes = 'NodeId,X,Y,Z\n10,0,0,0\n20,1,0,0\n30,1,0,1\n'
const edges = 'nodeFrom,nodeTo,bidirectional\n10,20,false\n20,30,true\n'
const csv = (lines) => `agentId,startNodeId,goalNodeId\n${lines}\n`

test('MAPF : import orienté, IDs non contigus, BOM/CRLF et espaces normalisés', () => {
  const imported = importGraph('\ufeff' + nodes.replaceAll('\n', '\r\n'), edges)
  assert.deepEqual(imported.graph, [[1], [2], [1]])
  assert.equal(imported.ids.get(30), 2)
  assert.deepEqual(importScenario(csv(' 1 , 10 , 20 \n2,30,20'), imported.ids), [
    { id: 1, from: 10, goal: 20 }, { id: 2, from: 30, goal: 20 },
  ]) // Deux buts partagés sont valides, pas deux départs.
})

test('MAPF : champs absents, colonnes et entiers invalides refusés', () => {
  for (const bad of [
    nodes.replace('10,0', ',0'), nodes.replace('10,0', '10.5,0'),
    nodes.replace('10,0', '9007199254740992,0'), nodes.replace('10,0,0,0', '10,0,0'),
    nodes.replace('10,0,0,0', '10,0,0,0,4'), nodes.replace('20,1', '10,1'),
    'NodeId,X,Y,Z\n', nodes.replace('20,1,0,0', ''),
  ]) assert.throws(() => importGraph(bad, edges))
  for (const bad of [
    edges.replace('10,20', ',20'), edges.replace('10,20', '10,99'),
    edges.replace('10,20', '10,10'), edges.replace('10,20', '10,30'),
    edges.replace('false', 'maybe'), edges.replace('false', 'false,extra'),
  ]) assert.throws(() => importGraph(nodes, bad))
  assert.throws(() => importGraph(nodes, undefined), /CSV manquant/)
})

test('MAPF : scénarios invalides refusés avant calcul', () => {
  const { ids } = importGraph(nodes, edges)
  for (const bad of ['', '1,,20', '1,10,', '1,10,99', '1,10,20,0',
    '1,10.5,20', '1,10,20\n1,30,10', '1,10,20\n2,10,30']) {
    assert.throws(() => importScenario(csv(bad), ids))
  }
})

function corpus(mobile = false) {
  const maps = new Map(), scenarios = new Map()
  for (let map = 0; map < 15; map++) {
    maps.set(`maps/map${map}_Nodes.csv`, nodes)
    maps.set(`maps/map${map}_Edges.csv`, edges)
    for (let seed = 0; seed < 10; seed++) {
      scenarios.set(`scens/map${map}/Seed${seed}.csv`, csv(mobile ? '1,10,20\n2,30,20' : '1,10,010\n2,30,30'))
    }
  }
  return [maps, scenarios]
}

test('MAPF : audit officiel stationnaire/mobile séparé, comparaison numérique des sommets', () => {
  const stationary = auditCorpus(...corpus())
  assert.deepEqual(stationary.audit, { officialPairs: 300, officialStationaryPairs: 300, officialMobilePairs: 0, mobileCorpusAvailable: false })
  assert.equal(stationary.imports[0].files[0].mobile, 0)
  const mobile = auditCorpus(...corpus(true))
  assert.deepEqual(mobile.audit, { officialPairs: 300, officialStationaryPairs: 0, officialMobilePairs: 300, mobileCorpusAvailable: true })
  assert.equal(mobile.imports.length, 15)
  assert.equal(mobile.imports[0].files.length, 10)
  assert.deepEqual(mobile, auditCorpus(...corpus(true)))
})

test('MAPF : corpus vide, incomplet et scénario sans carte refusés', () => {
  assert.throws(() => auditCorpus(new Map(), new Map()), /Quinze cartes/)
  const [maps, scenarios] = corpus()
  scenarios.delete('scens/map0/Seed0.csv')
  assert.throws(() => auditCorpus(maps, scenarios), /Dix scénarios/)
  scenarios.set('scens/map0/Seed0.csv', csv('1,10,20'))
  scenarios.set('scens/inconnue/Seed0.csv', csv('1,10,20'))
  assert.throws(() => auditCorpus(maps, scenarios), /sans carte/)
})

test('MAPF : cartes dupliquées, graines manquantes et CSV orphelins refusés', () => {
  const [maps, scenarios] = corpus()
  maps.delete('maps/map14_Nodes.csv'); maps.delete('maps/map14_Edges.csv')
  maps.set('duplicate/map0_Nodes.csv', nodes); maps.set('duplicate/map0_Edges.csv', edges)
  assert.throws(() => auditCorpus(maps, scenarios), /carte dupliqué/)
  const [normal, seeds] = corpus()
  seeds.delete('scens/map0/Seed0.csv')
  seeds.set('scens/map0/Unexpected.csv', csv('1,10,20'))
  assert.throws(() => auditCorpus(normal, seeds), /Graines/)
  seeds.delete('scens/map0/Unexpected.csv')
  seeds.set('scens/map0/other_Seed1.csv', csv('1,10,20'))
  assert.throws(() => auditCorpus(normal, seeds), /dupliquées/)
  const [orphans, valid] = corpus()
  orphans.set('maps/stray_Edges.csv', 'garbage')
  assert.throws(() => auditCorpus(orphans, valid), /sans association/)
  const [sharedMaps, sharedScenarios] = corpus()
  for (let seed = 0; seed < 10; seed++) {
    sharedScenarios.delete(`scens/map0/Seed${seed}.csv`)
    sharedScenarios.delete(`scens/map1/Seed${seed}.csv`)
    sharedScenarios.set(`scens/map0/map1/Seed${seed}.csv`, csv('1,10,20'))
  }
  assert.throws(() => auditCorpus(sharedMaps, sharedScenarios), /plusieurs cartes/)
})

// ZIP stocké minimal : les fixtures CLI restent indépendantes des archives officielles.
function zip(files) {
  const local = [], central = []
  let offset = 0, centralSize = 0
  for (const [path, text] of files) {
    const name = Buffer.from(path), data = Buffer.from(text)
    const header = Buffer.alloc(30), entry = Buffer.alloc(46)
    header.writeUInt32LE(0x04034b50); header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26)
    entry.writeUInt32LE(0x02014b50); entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24); entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    local.push(header, name, data); central.push(entry, name)
    offset += header.length + name.length + data.length
    centralSize += entry.length + name.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(files.size, 8); end.writeUInt16LE(files.size, 10)
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, ...central, end])
}

test('MAPF CLI : audit sans solveur, refus mobile conservé, corpus mobile et option inconnue', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'kinesis-mapf-cli-'))
  try {
    await mkdir(join(folder, 'check', 'mapf3d'), { recursive: true })
    await mkdir(join(folder, 'src', 'sim'), { recursive: true })
    const script = join(folder, 'check', 'mapf3d.mjs')
    await copyFile(new URL('./mapf3d.mjs', import.meta.url), script)
    await copyFile(new URL('../src/sim/rhcr.ts', import.meta.url), join(folder, 'src', 'sim', 'rhcr.ts'))
    const target = join(folder, 'check', 'mapf3d', 'audit.json')
    const results = join(folder, 'check', 'mapf3d', 'results.json')
    const run = (...flags) => spawnSync(process.execPath, [script, ...flags], { encoding: 'utf8' })
    for (const mobile of [false, true]) {
      const [maps, scenarios] = corpus(mobile)
      await writeFile(join(folder, 'check', 'mapf3d', 'maps.zip'), zip(maps))
      await writeFile(join(folder, 'check', 'mapf3d', 'scens.zip'), zip(scenarios))
      await writeFile(results, 'sentinel')
      const plain = run('--audit-only')
      assert.equal(plain.status, 0, plain.stderr)
      assert.equal((await readFile(results, 'utf8')), 'sentinel')
      assert.ok(!plain.stdout.includes('seed='))
      await rm(target)
      const strict = run('--audit-only', '--require-mobile')
      assert.equal(strict.status, mobile ? 0 : 1, strict.stderr)
      if (!mobile) assert.match(strict.stderr, /sans paire mobile/)
      const report = JSON.parse(await readFile(target, 'utf8'))
      assert.equal(report.audit.mobileCorpusAvailable, mobile)
      assert.equal(report.source.downloaded, null)
      assert.equal(report.source.matchesRecordedDownload, false)
      assert.equal(report.code.revision, null)
      assert.match(report.code.benchmarkSha256, /^[a-f0-9]{64}$/)
      assert.match(report.code.rhcrSha256, /^[a-f0-9]{64}$/)
      assert.equal((await readFile(results, 'utf8')), 'sentinel')
    }
    const before = await readFile(target, 'utf8')
    const unknown = run('--unknown')
    assert.equal(unknown.status, 1)
    assert.match(unknown.stderr, /Option benchmark inconnue/)
    assert.equal(await readFile(target, 'utf8'), before)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

test('MAPF aller-retour : visite puis retour complet, borne exacte et entrées inchangées', () => {
  const graph = [[1], [0, 2], [1]], starts = [0], goals = [2]
  const copy = structuredClone({ graph, starts, goals })
  const probe = runRoundTrip(graph, starts, goals, { limit: 4 })
  assert.deepEqual(probe.paths, [[0, 1, 2, 1, 0]])
  assert.deepEqual(probe.firstArrival, [2]); assert.deepEqual(probe.firstReturn, [4])
  assert.deepEqual(probe.phases, ['done'])
  assert.equal(probe.complete, true); assert.equal(probe.limitReached, false)
  assert.equal(probe.reached, 1); assert.equal(probe.returned, 1); assert.equal(probe.moved, 4)
  assert.deepEqual({ graph, starts, goals }, copy)
  assert.deepEqual(runRoundTrip(graph, starts, goals, { limit: 4 }), probe)
  const short = runRoundTrip(graph, starts, goals, { limit: 3 })
  assert.deepEqual(short.firstReturn, [null]); assert.deepEqual(short.phases, ['returning'])
  assert.equal(short.limitReached, true); assert.equal(short.complete, false)
})

test('MAPF aller-retour : but partagé libéré individuellement, robots terminés présents', () => {
  const graph = [[1], [0, 2, 3], [1], [1]]
  const p = runRoundTrip(graph, [0, 2], [1, 1])
  assert.equal(p.returned, 2); assert.equal(p.complete, true)
  assert.notEqual(p.firstArrival[0], p.firstArrival[1])
  assert.ok(p.firstReturn[0] < p.firstArrival[1] || p.firstReturn[0] === p.firstArrival[1])
  assert.deepEqual(p.finalNodes, [0, 2])
  assert.ok(p.paths[0].slice(p.firstReturn[0]).every((node) => node === 0))
  assert.deepEqual(p, runRoundTrip(graph, [0, 2], [1, 1]))
})

test('MAPF aller-retour : tâches dégénérées à t=0 et limite nulle explicites', () => {
  const p = runRoundTrip([[1], [0]], [0, 1], [0, 1])
  assert.equal(p.stationaryTasks, 2); assert.equal(p.ticks, 0)
  assert.deepEqual(p.firstArrival, [0, 0]); assert.deepEqual(p.firstReturn, [0, 0])
  assert.equal(p.complete, true); assert.equal(p.operations, 0)
  const zero = runRoundTrip([[1], [0]], [0], [1], { limit: 0 })
  assert.deepEqual(zero.firstArrival, [null]); assert.deepEqual(zero.firstReturn, [null])
  assert.deepEqual(zero.paths, [[0]]); assert.equal(zero.limitReached, true)
})

test('MAPF aller-retour : orientation, retour impossible et aller inaccessible restent inachevés', () => {
  const p = runRoundTrip([[1], []], [0], [1], { limit: 6 })
  assert.deepEqual(p.firstArrival, [1]); assert.deepEqual(p.firstReturn, [null])
  assert.deepEqual(p.phases, ['returning']); assert.equal(p.returned, 0)
  assert.equal(p.limitReached, true); assert.equal(p.ticks, 6)
  const unreachable = runRoundTrip([[1], [], []], [0], [2], { limit: 3 })
  assert.equal(unreachable.reached, 0); assert.deepEqual(unreachable.phases, ['outbound'])
  assert.deepEqual(unreachable.firstReturn, [null])
})

test('MAPF aller-retour : budget épuisé sûr, comptages bornés et déterministes', () => {
  const graph = Array.from({ length: 100 }, (_, n) => [n % 10 ? n - 1 : -1, n % 10 < 9 ? n + 1 : -1, n >= 10 ? n - 10 : -1, n < 90 ? n + 10 : -1].filter((m) => m >= 0))
  const p = runRoundTrip(graph, [0, 2, 4], [99, 99, 99], { horizon: 32, budget: 100, limit: 5 })
  independentSafety(graph, p.paths)
  assert.ok(p.exhausted > 0); assert.ok(p.operations <= 3 * p.ticks * 100)
  assert.deepEqual(p, runRoundTrip(graph, [0, 2, 4], [99, 99, 99], { horizon: 32, budget: 100, limit: 5 }))
})

test('MAPF aller-retour : entrées et paramètres invalides refusés, même sans pas', () => {
  for (const [graph, starts, goals] of [[[], [0], [0]], [[[2]], [0], [0]], [[[0]], [], []], [[[0]], [0], []], [[[0]], [0, 0], [0, 0]], [[[0]], [0], [1]]]) {
    assert.throws(() => runRoundTrip(graph, starts, goals, { limit: 0 }))
  }
  for (const options of [{ limit: -1 }, { limit: 1.5 }, { limit: Infinity }, { limit: 2 ** 53 + 2 }, { horizon: 1 }, { horizon: 33 }, { budget: 99 }, { budget: 1000001 }]) {
    assert.throws(() => runRoundTrip([[1], [0]], [0], [1], options), /Paramètres/)
  }
})

test('MAPF : contrôle indépendant rejette sommet commun, échange, saut et traces invalides', () => {
  const graph = [[1], [0, 2], [1]]
  for (const paths of [[[0, 1], [2, 1]], [[0, 1], [1, 0]], [[0, 2]], [[0, 9]], [[0], [2, 1]], [], [[]], [Array(1)]]) {
    assert.throws(() => independentSafety(graph, paths))
  }
  independentSafety(graph, [[0, 1, 2]])
})

test('MAPF aller-retour : rapport dérivé rejouable avec IDs non contigus et ordre non numérique', () => {
  const { graph, ids } = importGraph('NodeId,X,Y,Z\n90,0,0,0\n50,2,0,0\n10,1,0,0\n30,1,0,1', 'nodeFrom,nodeTo,bidirectional\n90,10,true\n50,10,true\n10,30,true')
  const scenario = importScenario(csv('99,90,90\n4,50,50\n7,10,10\n101,30,30'), ids)
  const params = { horizon: 8, budget: 100000, limit: 20 }
  for (const groupSize of [1, 2, 8]) {
    const report = JSON.parse(JSON.stringify(derivedRoundTrip(graph, ids, scenario, 2, groupSize, params)))
    assert.deepEqual(report.groups, groupSize === 1 ? [1, 1] : [2])
    assert.equal(report.groups.reduce((a, b) => a + b), report.fleet)
    assert.deepEqual(report.tasks.map((t) => t.agentId), [99, 4])
    assert.deepEqual(report.tasks.map((t) => t.startNodeId), [90, 50])
    assert.deepEqual(report.tasks.map((t) => t.goalNodeId), groupSize === 1 ? [10, 30] : [10, 10])
    assert.deepEqual(report.finalNodes, [90, 50]); assert.equal(report.returned, 2)
    const replay = runRoundTrip(graph, report.tasks.map((t) => ids.get(t.startNodeId)), report.tasks.map((t) => ids.get(t.goalNodeId)), params)
    assert.equal(report.traceSha256, createHash('sha256').update(JSON.stringify(replay.paths)).digest('hex'))
    assert.deepEqual(report.firstArrival, replay.firstArrival); assert.deepEqual(report.firstReturn, replay.firstReturn)
  }
  for (const [fleet, group] of [[0, 1], [2, 3], [4, 1]]) assert.throws(() => derivedRoundTrip(graph, ids, scenario, fleet, group))
})

test('MAPF : rapport conservé avant le refus mobile, contrôle mobile positif et erreur écriture', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'kinesis-mapf-test-'))
  try {
    const target = join(folder, 'audit.json')
    const report = { source: { mapsSha256: 'fixture' }, audit: auditCorpus(...corpus()).audit }
    await assert.rejects(writeAudit(report, target, true), /sans paire mobile/)
    assert.deepEqual(JSON.parse(await readFile(target, 'utf8')), report)
    await writeAudit(report, target, false)
    report.audit = auditCorpus(...corpus(true)).audit
    await writeAudit(report, target, true)
    assert.deepEqual(JSON.parse(await readFile(target, 'utf8')), report)
    await assert.rejects(writeAudit(report, join(folder, 'missing', 'audit.json'), true), { code: 'ENOENT' })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})
