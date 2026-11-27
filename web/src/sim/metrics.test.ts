import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSim, DT, step } from './sim.ts'
import { DEFAULT_LAYOUT, withProfile } from './layout.ts'
import { DEFAULT_CONTROL } from './control.ts'
import { fleetStats, hotspots, quantile, recentRate } from './metrics.ts'

test('temps perdu par robot : somme égale au total du moteur, perdu + sans tâche ≤ durée, trois profils et RHCR', () => {
  const cases = [['skypod', DEFAULT_CONTROL], ['lifts', DEFAULT_CONTROL], ['autostore', DEFAULT_CONTROL], ['skypod', { ...DEFAULT_CONTROL, method: 'rhcr' }]] as const
  for (const [profile, control] of cases) {
    const s = createSim(3, 30, withProfile(DEFAULT_LAYOUT, profile), control)
    for (let i = 0; i < 3000; i++) {
      step(s)
      if (i % 500 === 0 || i === 2999) {
        assert.equal(s.robots.reduce((n, r) => n + r.lostSteps, 0), s.lostSteps, `${profile} ${control.method} pas ${i}`)
        for (const r of s.robots) assert.ok(r.lostSteps + r.idleSteps <= s.tick, `robot ${r.id} : ${r.lostSteps} + ${r.idleSteps} > ${s.tick}`)
      }
    }
    assert.ok(s.lostSteps > 0 && s.robots.some((r) => r.idleSteps > 0), `${profile} : compteurs jamais incrémentés`)
    // Déterminisme et reprise depuis l'état JSON, compteurs compris.
    const restored = JSON.parse(JSON.stringify(s)), twin = createSim(3, 30, withProfile(DEFAULT_LAYOUT, profile), control)
    for (let i = 0; i < s.tick; i++) step(twin)
    assert.deepEqual(twin, s)
    for (let i = 0; i < 300; i++) { step(s); step(restored) }
    assert.deepEqual(restored, s)
  }
})

test('sans tâche : un robot seul au départ compte ses pas en phase idle, rien n’est perdu', () => {
  const s = createSim(1, 1)
  step(s)
  assert.equal(s.robots[0].idleSteps, 1)
  assert.equal(s.robots[0].lostSteps, 0)
})

test('quantile : interpolation linéaire (type 7), bornes et liste vide', () => {
  assert.equal(quantile([3, 1, 2, 4], .5), 2.5)
  assert.equal(quantile([5], .9), 5)
  assert.equal(quantile([1, 2, 3, 4, 5], 0), 1)
  assert.equal(quantile([1, 2, 3, 4, 5], 1), 5)
  assert.ok(Math.abs(quantile([0, 10], .1) - 1) < 1e-12)
  assert.ok(Number.isNaN(quantile([], .5)))
})

test('lecture de la flotte : parts du temps-robot, robots sans cycle, robots les plus gênés', () => {
  const s = createSim(1, 40)
  for (let i = 0; i < 4000; i++) step(s)
  const f = fleetStats(s), total = 40 * s.tick
  assert.equal(f.robots, 40)
  assert.equal(f.seconds, s.tick * DT)
  assert.equal(f.withoutCycle, s.robots.filter((r) => r.returns === 0).length)
  assert.equal(f.cycles.min, Math.min(...s.robots.map((r) => r.returns)))
  assert.equal(f.cycles.max, Math.max(...s.robots.map((r) => r.returns)))
  assert.ok(Math.abs(f.lostShare - s.lostSteps / total) < 1e-12)
  assert.ok(Math.abs(f.lostShare + f.idleShare + f.workShare - 1) < 1e-12)
  assert.ok(f.workShare >= 0 && f.workShare <= 1)
  assert.ok(Math.abs(f.stationOccupancy - s.stationBusySteps / (s.stations.length * s.tick)) < 1e-12)
  assert.ok(f.stationOccupancy > 0 && f.stationOccupancy <= 1)
  assert.ok(f.mostLost.length <= 3 && f.mostLost.length > 0)
  const top = Math.max(...s.robots.map((r) => r.lostSteps))
  assert.equal(f.mostLost[0].lostSeconds, top * DT)
  for (let i = 1; i < f.mostLost.length; i++) assert.ok(f.mostLost[i].lostSeconds <= f.mostLost[i - 1].lostSeconds)
  // Au lancement : aucune durée écoulée, parts indéfinies (jamais 0 par défaut).
  const fresh = fleetStats(createSim(1, 5))
  assert.ok(Number.isNaN(fresh.lostShare) && Number.isNaN(fresh.workShare) && Number.isNaN(fresh.stationOccupancy))
  assert.equal(fresh.withoutCycle, 5)
  assert.deepEqual(fresh.mostLost, [])
})

test('points chauds : cases les plus coûteuses, coordonnées et niveau conformes au tableau du moteur', () => {
  const s = createSim(1, 60)
  for (let i = 0; i < 3000; i++) step(s)
  const top = hotspots(s, 5), cells = s.width * s.depth, total = s.lost.reduce((a, v) => a + v, 0)
  assert.equal(top.length, 5)
  for (let i = 0; i < top.length; i++) {
    const h = top[i], v = s.lost[h.level * cells + h.z * s.width + h.x]
    assert.equal(h.seconds, v * DT)
    assert.ok(Math.abs(h.share - v / total) < 1e-12)
    if (i) assert.ok(h.seconds <= top[i - 1].seconds)
  }
  assert.equal(top[0].seconds, Math.max(...s.lost) * DT)
  assert.deepEqual(hotspots(createSim(1, 5)), [])
})

test('débit glissant : fenêtre complète requise, calcul sur la fenêtre la plus courte couvrant l’horizon', () => {
  const samples = [{ time: 0, served: 0 }, { time: 30, served: 2 }, { time: 60, served: 5 }, { time: 90, served: 11 }]
  assert.equal(recentRate(samples, 60), (11 - 2) * 3600 / 60)
  assert.equal(recentRate(samples, 90), 11 * 3600 / 90)
  assert.equal(recentRate(samples, 120), null)
  assert.equal(recentRate([], 60), null)
  // Relevés non croissants (temps répété ou en arrière) : aucune valeur plutôt qu'un débit faux ou infini.
  assert.equal(recentRate([{ time: 0, served: 0 }, { time: 60, served: 3 }, { time: 60, served: 4 }], 60), null)
  assert.equal(recentRate([{ time: 0, served: 0 }, { time: 90, served: 6 }, { time: 70, served: 7 }], 60), null)
})

test('lecture de la flotte sans robot : ni Infinity ni NaN', () => {
  const f = fleetStats({ ...createSim(1, 1), robots: [], tick: 50 })
  for (const v of [f.cycles.min, f.cycles.median, f.cycles.max, f.lostShare, f.idleShare, f.workShare]) assert.equal(v, 0)
  assert.equal(f.withoutCycle, 0)
  assert.deepEqual(f.mostLost, [])
})
