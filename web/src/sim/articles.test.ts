import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LAYOUT, parseConfiguration, regularLayout, withProfile, type Layout } from './layout.ts'
import { binPosition, createSim, elevation, robotPosition, serviceSteps, STATION_STEPS, stationStage, step, type State } from './sim.ts'
import { GEOMETRY } from './geometry.ts'

test('articles : catalogue monoarticle, rangement déterministe et stock identique entre méthodes', () => {
  const plans = ['random', 'by-article', 'abc', 'near-station'].map((storage) => createSim(7, 20, { ...DEFAULT_LAYOUT, storage: storage as Layout['storage'] }))
  const inventory = (s: State) => s.binsByReference.map((_, i) => s.bins.filter((b) => b.article === i).length)
  assert.equal(plans[0].binsByReference.length, 20, 'plan sans demande : 20 références')
  for (const s of plans) {
    assert.ok(inventory(s).every((n) => n > 0), 'chaque référence a un bac')
    assert.deepEqual(inventory(s), inventory(plans[0]))
    assert.deepEqual(s.robots, plans[0].robots, 'le placement ne change pas la flotte')
    assert.equal(s.rng, plans[0].rng, 'graine des missions inchangée')
    assert.deepEqual(s.bins.map((b) => b.article), createSim(7, 20, s.layout).bins.map((b) => b.article))
    assert.equal(parseConfiguration({ version: 1, seed: 7, count: 20, layout: s.layout }).layout.storage, s.layout.storage)
  }
  assert.notDeepEqual(plans[0].bins.map((b) => b.article), createSim(8).bins.map((b) => b.article))
  assert.ok(plans[1].bins.every((b, i, bins) => !i || b.article >= bins[i - 1].article))
  const abc = plans[2]
  const cost = (b: State['bins'][number]) => {
    const p = abc.layout.racks[b.column]
    return Math.min(...abc.layout.stations.filter((s) => s.kind !== 'inbound').map((s) => Math.abs(p.x - s.x) + Math.abs(p.z - s.z))) + b.level
  }
  assert.ok(Math.max(...abc.bins.filter((b) => b.article === 0).map(cost)) <= Math.min(...abc.bins.filter((b) => b.article === 19).map(cost)))
})

test('articles : stock rare et quatre architectures, référence conservée en mouvement et après reprise', () => {
  const base = regularLayout(16, 16, 2, 3, 2, 2)
  for (const layout of [base, { ...base, generation: 'classic' as const }, withProfile(base, 'lifts'), withProfile(base, 'autostore')]) {
    for (const storage of ['by-article', 'abc'] as const) {
      const s = createSim(0, 4, { ...layout, storage })
      const articles = s.bins.map((b) => b.article)
      for (let i = 0; i < 4000; i++) step(s)
      assert.deepEqual(s.bins.map((b) => b.article), articles)
      const copy = JSON.parse(JSON.stringify(s)) as State
      for (let i = 0; i < 30; i++) { step(s); step(copy) }
      assert.deepEqual(s, copy)
      assert.ok(s.robots.every((r) => r.returns > 0))
    }
  }
  const rare = createSim(0, 1, { ...base, fill: 1, storage: 'abc' })
  assert.equal(rare.bins.length, 1)
  assert.equal(rare.bins[0].article, 0)
  assert.equal(rare.binsByReference.length, 1)
})

test('transfert station : montée, plateau, retour, continuité et fin de service', () => {
  const s = createSim(1, 1, regularLayout(16, 16, 1, 2, 2, 1))
  for (let i = 0; i < 10000 && s.robots[0].phase !== 'service'; i++) step(s)
  const r = s.robots[0]
  assert.equal(r.phase, 'service')
  const bin = s.bins[r.bin], p = { x: 0, y: 0, z: 0 }, robot = { ...p }
  robotPosition(s, r, robot)
  const ys: number[] = []
  for (let progress = 0; progress <= STATION_STEPS; progress++) {
    r.progress = progress; binPosition(s, bin, p); ys.push(p.y)
    assert.equal(p.x, robot.x); assert.equal(p.z, robot.z)
  }
  assert.equal(ys[0], robot.y + GEOMETRY.carriedBinOffsetY)
  assert.equal(ys[STATION_STEPS], ys[0])
  assert.ok(Math.abs(ys[STATION_STEPS / 2] - elevation(s, r.level) - GEOMETRY.stationBinY) < 1e-9)
  assert.ok(ys.every((y, i) => !i || Math.abs(y - ys[i - 1]) <= .2))
  r.progress = STATION_STEPS - 1
  const visits = r.visits; step(s)
  assert.equal(r.visits, visits + 1)
  assert.equal(r.phase, 'bufferToReturn')
  assert.equal(s.bins[r.bin].article, bin.article)
})

test('transfert station en batch : trois lignes, transfert étalé sur 48 pas, étapes aux tiers', () => {
  const s = createSim(1, 1, regularLayout(16, 16, 1, 2, 2, 1))
  for (let i = 0; i < 10000 && s.robots[0].phase !== 'service'; i++) step(s)
  const r = s.robots[0], bin = s.bins[r.bin], p = { x: 0, y: 0, z: 0 }
  r.lines = [bin.article, bin.article, bin.article] // trois lignes portées, comme en batch
  const steps = serviceSteps(r), ys: number[] = [], stages: string[] = []
  assert.equal(steps, 3 * STATION_STEPS)
  for (let progress = 0; progress <= steps; progress++) {
    r.progress = progress; binPosition(s, bin, p); ys.push(p.y); stages.push(stationStage(r)!)
  }
  assert.equal(ys[steps], ys[0])
  assert.ok(Math.abs(ys[steps / 2] - elevation(s, r.level) - GEOMETRY.stationBinY) < 1e-9)
  assert.ok(ys.every((y, i) => !i || Math.abs(y - ys[i - 1]) <= .2 && y >= ys[0] - 1e-9))
  assert.deepEqual([stages[0], stages[STATION_STEPS], stages[2 * STATION_STEPS]], ['unload', 'station', 'load'])
  r.progress = steps - 1
  const visits = r.visits, served = s.demand.served; step(s)
  assert.equal(r.visits, visits + 1); assert.equal(s.demand.served, served + 3)
})
