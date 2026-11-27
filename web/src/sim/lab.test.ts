import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSim, DT, step } from './sim.ts'
import { CYCLE_ALERT_FACTOR, cycleAlert, cycleAlertAfter, fleetStats, SOLO_LIMIT_STEPS, soloCycleSeconds } from './metrics.ts'
import { withProfile, DEFAULT_LAYOUT } from './layout.ts'
import { DEFAULT_CONTROL } from './control.ts'

test('durée cumulée des cycles : frontières exactes, trois profils, reprise et déterminisme', () => {
  for (const profile of ['skypod', 'lifts', 'autostore'] as const) {
    const s = createSim(1, 1, withProfile(DEFAULT_LAYOUT, profile))
    let completed = 0, last = 0
    for (let i = 0; i < 20000 && completed < 2; i++) {
      step(s)
      const r = s.robots[0]
      if (r.returns > completed) {
        assert.equal(r.returns, completed + 1)
        assert.equal(r.cycleSteps, s.tick)
        assert.equal(r.cycleStart, s.tick)
        assert.ok(r.cycleSteps > last)
        last = r.cycleSteps; completed++
      }
    }
    assert.equal(completed, 2, profile)
    const restored = JSON.parse(JSON.stringify(s)), twin = createSim(1, 1, withProfile(DEFAULT_LAYOUT, profile))
    for (let i = 0; i < s.tick; i++) step(twin)
    assert.deepEqual(twin, s)
    for (let i = 0; i < 500; i++) { step(s); step(restored) }
    assert.deepEqual(restored, s)
  }
})

// Régression « robots sans cycle » (journal du 12 octobre) : les bacs d'une colonne ont des numéros consécutifs ;
// des candidats choisis par identifiants consécutifs envoyaient des robots voisins vers la même colonne (ou pile).
test('robots sans cycle : premiers bacs visés dans des colonnes distinctes ; AutoStore RHCR sans robot sans cycle à 300 s', () => {
  const s = createSim(1, 20, DEFAULT_LAYOUT), first: number[] = []
  for (let i = 0; i < 1000; i++) {
    step(s)
    for (const r of s.robots) if (first[r.id] === undefined && r.column !== -1) first[r.id] = r.column
  }
  assert.equal(new Set(first).size, 20, `colonnes visées : ${first.join(' ')}`)
  const auto = createSim(1, 20, withProfile(DEFAULT_LAYOUT, 'autostore'), { ...DEFAULT_CONTROL, method: 'rhcr' })
  for (let i = 0; i < 3000; i++) step(auto)
  assert.deepEqual(auto.robots.filter((r) => r.returns === 0).map((r) => r.id), [], 'robots AutoStore sans cycle à 300 s')
})

// Régression « alerte rouge avant 57 s » (journal du 27 novembre) : l'alerte « robots sans cycle » se déclenchait dès le
// premier pas. Elle attend maintenant CYCLE_ALERT_FACTOR × le cycle à vide d'un robot seul (même plan, pilotage, graine).
test('alerte « robots sans cycle » : jamais avant le premier cycle possible d’un robot seul', () => {
  for (const method of ['whole', 'rhcr'] as const) {
    const control = { ...DEFAULT_CONTROL, method }, solo = soloCycleSeconds(1, DEFAULT_LAYOUT, control)
    assert.ok(solo !== null && solo > 0, `${method} : robot seul sans cycle`)
    const twin = createSim(1, 1, DEFAULT_LAYOUT, control)
    for (let i = 0; i < Math.round(solo / DT) - 1; i++) step(twin)
    assert.equal(twin.robots[0].returns, 0, `${method} : cycle du robot seul terminé avant ${solo} s`)
    step(twin); assert.equal(twin.robots[0].returns, 1)
    const s = createSim(1, 20, DEFAULT_LAYOUT, control), limit = cycleAlertAfter(solo)
    assert.equal(limit, CYCLE_ALERT_FACTOR * solo)
    let beforeSolo = -1
    for (;;) {
      step(s)
      const stats = fleetStats(s)
      if (stats.seconds >= limit) break
      if (beforeSolo < 0 && s.tick * DT >= solo - DT) beforeSolo = stats.withoutCycle
      assert.equal(cycleAlert(stats, solo), false, `${method} : alerte à t = ${stats.seconds} s (seuil ${limit} s)`)
    }
    assert.ok(beforeSolo > 0, `${method} : des robots sans cycle au temps du cycle seul (ancienne alerte rouge)`)
    const stats = fleetStats(s)
    assert.equal(cycleAlert(stats, solo), stats.withoutCycle > 0)
    assert.equal(cycleAlert({ ...stats, withoutCycle: 1 }, solo), true)
    assert.equal(cycleAlert({ ...stats, withoutCycle: 0 }, solo), false)
  }
  assert.equal(cycleAlertAfter(null), CYCLE_ALERT_FACTOR * SOLO_LIMIT_STEPS * DT)
})
