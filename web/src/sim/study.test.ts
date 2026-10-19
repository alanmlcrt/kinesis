import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeFleet, runReplication, type FleetResult } from './campaign.ts'
import { DEFAULT_CONTROL } from './control.ts'
import { templateLayout } from './layout.ts'
import { analyzeStudy, effectOf, pointOf, studyJobs, studyPlan, technologyOf, type StudyParams } from './study.ts'

const layout = templateLayout('skypod-balanced', 24, 20, 2, 2)
const p: StudyParams = { reference: { layout, fleet: 4, control: DEFAULT_CONTROL }, plans: {},
  factors: [{ factor: 'fleet', values: [2, 4] }, { factor: 'method', values: ['whole', 'window'] }], replications: 2, seconds: 400, seed: 3 }

test('Un seul paramètre change ; valeur égale à la référence calculée une fois', () => {
  const { points, runs, runOf } = studyPlan(p)
  assert.equal(points.length, 5)
  assert.equal(runs.length, 3) // flotte 4 et pilotage entier = référence
  assert.deepEqual(runOf, [0, 1, 0, 0, 2])
  for (const point of points) assert.equal(point.layout.width * point.layout.depth, 24 * 20) // emprise égale
  assert.equal(points[4].control.method, 'window'); assert.equal(points[4].fleet, 4)
})

test('Plans générés : technologie, allées, stations ; refus explicites', () => {
  for (const tech of ['skypod', 'classic', 'lifts', 'autostore'] as const) {
    const point = pointOf(p.reference, 'technology', tech)
    assert.equal(technologyOf(point.layout), tech)
    assert.equal(point.layout.depth, 20)
  }
  const narrow = pointOf(p.reference, 'aisle', 1).layout, wide = pointOf(p.reference, 'aisle', 5).layout
  assert.ok(narrow.racks.length > wide.racks.length)
  assert.equal(pointOf(p.reference, 'stations', 4).layout.stations.length, 4)
  const flowing = { ...p.reference, layout: { ...templateLayout('skypod-balanced', 24, 20, 2, 4), flow: 'through' as const } }
  assert.deepEqual(pointOf(flowing, 'inlets', 2).layout.stations.map((s) => s.kind), ['inbound', 'outbound', 'inbound', 'outbound'])
  assert.deepEqual(pointOf(flowing, 'inlets', 2).layout.stations.map((s) => [s.x, s.z]), flowing.layout.stations.map((s) => [s.x, s.z]))
  assert.throws(() => pointOf(flowing, 'inlets', 4), /1 à 3/)
  assert.throws(() => pointOf(p.reference, 'inlets', 1), /flux/)
  const store = { ...p.reference, layout: pointOf(p.reference, 'technology', 'autostore').layout }
  assert.throws(() => pointOf(store, 'aisle', 3), /AutoStore/)
  assert.throws(() => pointOf(p.reference, 'plan', 'x', { x: templateLayout('skypod-balanced', 26, 20, 2, 2) }), /Sol différent/)
  assert.throws(() => studyPlan({ ...p, factors: [{ factor: 'fleet', values: [4, 999] }] }), /robots|baies/)
  assert.throws(() => studyPlan({ ...p, factors: [{ factor: 'fleet', values: [4] }] }), /deux valeurs/)
  assert.throws(() => studyPlan({ ...p, replications: 30, factors: [{ factor: 'fill', values: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] }, { factor: 'fleet', values: [1, 2, 3, 5, 6, 7, 8, 9, 10, 11] }, { factor: 'method', values: ['whole', 'window', 'rhcr', 'yield'] }] }), /au plus/)
})

const fake = (mean: number, half: number, detected = true) => ({ detected, meanThroughput: { mean, half } }) as FleetResult

test('Effet : écart des moyennes, net seulement si les intervalles extrêmes sont disjoints', () => {
  const e = effectOf('fleet', [{ value: 1, result: fake(100, 10) }, { value: 2, result: fake(150, 10) }, { value: 3, result: fake(900, 1, false) }])
  assert.equal(e.range, null); assert.equal(e.clear, false)
  assert.equal(effectOf('fleet', [{ value: 1, result: fake(100, 30) }, { value: 2, result: fake(150, 30) }]).clear, false)
  assert.equal(effectOf('fleet', [{ value: 1, result: fake(100, 1) }, { value: 2, result: fake(150, 1, false) }]).range, null)
})

test('Durée complète : conserve les sorties transitoires, zéros et diagnostic de fin, sans mélange avec après chauffe', () => {
  const params = { ...p, measurement: 'horizon' as const, factors: [{ factor: 'fleet' as const, values: [2, 4] }] }
  const reps = studyJobs(params).map((j) => ({ configuration: j.run, fleet: j.fleet, seed: j.seed,
    served: [...Array(20).fill(j.run === 0 ? 10 : 0), ...Array(20).fill(0)], lines: [], lost: Array(40).fill(10), free: Array(40).fill(0) }))
  const a = analyzeStudy(params, reps)
  assert.equal(a.reference.meanThroughput.mean, 1800)
  assert.equal(a.reference.warmupSeconds, 0)
  assert.ok(a.results.every((r) => r.detected))
  assert.equal(a.results[1].meanThroughput.mean, 0)
  assert.equal(a.diagnostics[0].first.mean, 3600)
  assert.equal(a.diagnostics[0].last.mean, 0)
  assert.equal(a.diagnostics[0].noOutput, 2)
  assert.ok(Number.isNaN(a.reference.meanLostRatio.mean))
  assert.deepEqual(a, analyzeStudy(params, reps.toReversed()))
  assert.deepEqual(analyzeStudy({ ...params, measurement: 'steady' }, reps).reference, analyzeFleet(reps.filter((r) => r.configuration === 0)))
  assert.throws(() => studyPlan({ ...p, measurement: 'invalid' as 'steady' }), /Mesure inconnue/)
  assert.throws(() => studyPlan({ ...p, seconds: 401 }), /multiple de 10/)
  assert.throws(() => analyzeStudy(params, reps.map((r, i) => i ? r : { ...r, served: r.served.slice(1) })), /incompatible/)
  assert.throws(() => analyzeStudy(params, reps.map((r, i) => i ? r : { ...r, free: Array(40).fill(NaN) })), /incompatible/)
})

test('Analyse recalculable depuis les réplications, effets triés', () => {
  const reps = studyJobs(p).map((j) => runReplication(j.layout, j.fleet, j.seed, j.seconds, j.run, j.control))
  const a = analyzeStudy(p, [...reps].reverse()) // l'ordre de fin des Workers ne change rien
  assert.deepEqual(a.reference, analyzeFleet(reps.filter((r) => r.configuration === 0)))
  assert.ok(a.effects.every((e, i) => i === 0 || (a.effects[i - 1].range ?? -1) >= (e.range ?? -1)))
  assert.throws(() => analyzeStudy(p, reps.slice(1)), /manquante/)
})
