// Depuis la racine : rtk proxy node docs/bmad/comparer-detours-mapf.mjs
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const baselineCommit = 'b42f62ae9571c47ad9b5632fc6d2cdb7df459dbf'
const hash = (data) => createHash('sha256').update(data).digest('hex')
const beforeBytes = execFileSync('git', ['show', `${baselineCommit}:web/check/mapf3d/results.json`], { maxBuffer: 10_000_000 })
const afterBytes = readFileSync('web/check/mapf3d/results.json')
const before = JSON.parse(beforeBytes), after = JSON.parse(afterBytes)
assert.equal(before.roundTrips.length, 54); assert.equal(after.roundTrips.length, 54)
for (const field of ['horizon', 'period', 'budget', 'limit']) assert.equal(after.protocol[field], before.protocol[field])
assert.deepEqual(after.source, before.source)
assert.equal(hash(readFileSync('web/src/sim/rhcr.ts')), after.code.rhcrSha256)
assert.equal(hash(readFileSync('web/check/mapf3d.mjs')), after.code.benchmarkSha256)
const cases = after.roundTrips.map((row, i) => {
  const old = before.roundTrips[i]
  for (const field of ['map', 'seed', 'fleet', 'groupSize', 'groups', 'tasks']) assert.deepEqual(row[field], old[field])
  assert.ok(row.operations <= row.fleet * row.ticks * after.protocol.budget)
  assert.equal(row.firstArrival.filter((t) => t !== null).length, row.reached)
  assert.equal(row.firstReturn.filter((t) => t !== null).length, row.returned)
  return { map: row.map, seed: row.seed, fleet: row.fleet, groupSize: row.groupSize,
    before: { reached: old.reached, returned: old.returned, operations: old.operations, traceSha256: old.traceSha256 },
    after: { reached: row.reached, returned: row.returned, operations: row.operations, traceSha256: row.traceSha256 },
    returnDelta: row.returned - old.returned }
})
const totals = (rows) => ({ reached: rows.reduce((n, r) => n + r.reached, 0), returned: rows.reduce((n, r) => n + r.returned, 0),
  complete: rows.filter((r) => r.complete).length, exhausted: rows.reduce((n, r) => n + r.exhausted, 0) })
const report = { baselineCommit, code: after.code, beforeSha256: hash(beforeBytes), afterSha256: hash(afterBytes),
  protocol: { horizon: after.protocol.horizon, period: after.protocol.period, budget: after.protocol.budget, limit: after.protocol.limit,
    status: 'solveur non validé ; comptes déterministes de scénarios dérivés',
    timing: 'Durées exclues : suspensions de session et attentes anormales entre les 15 et 17 octobre 2026.' },
  totals: { before: totals(before.roundTrips), after: totals(after.roundTrips),
    improved: cases.filter((r) => r.returnDelta > 0).length, equal: cases.filter((r) => r.returnDelta === 0).length,
    worse: cases.filter((r) => r.returnDelta < 0).length }, cases }
writeFileSync('docs/bmad/comparaison-detours-mapf.json', JSON.stringify(report, null, 2) + '\n')
console.log(JSON.stringify(report.totals))
