import test from 'node:test'
import assert from 'node:assert/strict'
import { analyzeFleet, runReplication, type FleetResult } from './campaign.ts'
import { analyzeExploration, declineAfterPeak, explorationJobs, explorationPlans, saturation, type ExplorationParams } from './exploration.ts'

const p: ExplorationParams = { spec: { width: 24, depth: 20, levels: 2, fill: 100, storage: 'random', stations: 2, sides: 1, block: 1, aisle: 1, cross: 0, front: 2 },
  blocks: [1], aisles: [1, 5], base: 'footprint', fleets: [8, 2, 4], replications: 2, seconds: 400, seed: 3 }

test('Famille à emprise égale, géométrie et capacité variables, deux générations', () => {
  for (const generation of ['2025+', 'classic'] as const) {
    const plans = explorationPlans({ ...p, spec: { ...p.spec, generation } })
    assert.equal(plans.length, 2)
    assert.ok(plans.every((c) => c.layout.width === 24 && c.layout.depth === 20 && c.layout.generation === generation))
    assert.ok(plans[0].layout.racks.length > plans[1].layout.racks.length)
  }
  // En classique, un bloc de 12 à allée 1 (pas de 4) = blocs de 1 à allée 1 ; en 2025+ le bloc est jointif (pas de 3).
  const dedup = explorationPlans({ ...p, spec: { ...p.spec, generation: 'classic' }, blocks: [1, 12], aisles: [1, 5] })
  assert.equal(dedup.length, 2, 'combinaisons identiques dédoublonnées')
  assert.equal(explorationPlans({ ...p, blocks: [1, 12], aisles: [1, 5] }).length, 3, 'bloc jointif distinct en 2025+')
  assert.throws(() => explorationPlans({ ...p, blocks: [12] }), /deux plans distincts/)
})

test('Exploration refuse bases, listes, géométries et flottes invalides sans tronquer', () => {
  for (const change of [{ base: null }, { blocks: [] }, { blocks: [1, 1] }, { aisles: [2] }, { blocks: [13] },
    { blocks: [1, 2, 3, 4], aisles: [1, 3, 5, 7, 9] }, { fleets: [300] }, { fleets: [2, 2] }, { replications: 1 },
    { seconds: 399 }, { seed: -1 }]) assert.throws(() => explorationPlans({ ...p, ...change } as ExplorationParams))
  assert.throws(() => explorationPlans({ ...p, spec: { ...p.spec, width: 1e9 } }), /largeur/)
})

function fake(fleet: number, mean: number, detected = true): FleetResult {
  return { configuration: 0, fleet, detected, warmupSeconds: 0, replicationWarmupSeconds: [0, 0], throughput: [mean, mean],
    lostRatio: [0, 0], meanThroughput: { mean, half: 0 }, meanLostRatio: { mean: 0, half: 0 } }
}
test('Seuil descriptif : plateau, tri, deux points suivants et chauffe requise', () => {
  assert.equal(saturation([fake(60, 100), fake(10, 60), fake(20, 95), fake(40, 98)]), 20)
  assert.equal(saturation([fake(10, 90), fake(20, 95), fake(40, 100)]), null)
  assert.equal(saturation([fake(10, 100), fake(20, 94), fake(40, 100)]), null)
  assert.equal(saturation([fake(10, 100), fake(20, 100), fake(40, 100, false)]), null)
  assert.equal(saturation([fake(10, 0), fake(20, 0), fake(40, 0)]), null)
  assert.equal(saturation([]), null)
})

test('Seuil descriptif : effondrement après le pic, exactement deux flottes, plus petite flotte non détectée', () => {
  // Pic à 20 robots puis chute : aucun plateau, chute signalée à la plus grande flotte sous 95 % du pic.
  const collapse = [fake(10, 50), fake(20, 100), fake(40, 60), fake(80, 30)]
  assert.equal(saturation(collapse), null)
  assert.equal(declineAfterPeak(collapse), 80)
  // Deux flottes : jamais deux flottes après le seuil, donc non identifié, et aucune chute.
  assert.equal(saturation([fake(10, 96), fake(20, 100)]), null)
  assert.equal(declineAfterPeak([fake(10, 96), fake(20, 100)]), null)
  // Plus petite flotte non détectée : toute la série est refusée, même si le plateau suit.
  assert.equal(saturation([fake(10, 96, false), fake(20, 100), fake(40, 99), fake(80, 98)]), null)
  // Plateau franc : pas de chute ; maximum nul : rien.
  assert.equal(declineAfterPeak([fake(10, 60), fake(20, 95), fake(40, 98), fake(60, 100)]), null)
  assert.equal(declineAfterPeak([fake(10, 0), fake(20, 0)]), null)
})

test('Chute après le pic : flotte non détectée ignorée, seuil et chute qui coexistent', () => {
  // Seule la flotte non détectée après le pic est sous 95 % : pas de chute signalée (rien n'est mesuré pour elle).
  assert.equal(declineAfterPeak([fake(10, 50), fake(20, 100), fake(40, 30, false)]), null)
  // Une flotte détectée sous 95 % et une non détectée plus grande : la chute porte sur la flotte détectée.
  assert.equal(declineAfterPeak([fake(10, 50), fake(20, 100), fake(40, 60), fake(80, 10, false)]), 40)
  // Pic dès 10 robots, creux à 20, plateau à partir de 40 : seuil (40) et chute (20) coexistent.
  const dip = [fake(10, 100), fake(20, 90), fake(40, 96), fake(80, 97), fake(160, 98)]
  assert.equal(saturation(dip), 40)
  assert.equal(declineAfterPeak(dip), 20)
})

test('Résultats indépendants de l’ordre de fin, export analysable et réplications complètes', () => {
  const jobs = explorationJobs(p)
  assert.equal(jobs.length, 12)
  const reps = jobs.map((j) => runReplication(j.layout, j.fleet, j.seed, j.seconds, j.configuration))
  const a = analyzeExploration(p, reps), b = analyzeExploration(p, [...reps].reverse())
  assert.deepEqual(a, b)
  assert.deepEqual(a.results[0], analyzeFleet(reps.filter((r) => r.configuration === 0 && r.fleet === 2)))
  assert.deepEqual(runReplication(jobs[0].layout, jobs[0].fleet, jobs[0].seed, jobs[0].seconds), reps[0])
  assert.throws(() => analyzeExploration(p, reps.slice(1)), /incomplète/)
  assert.throws(() => analyzeExploration(p, [reps[0], ...reps.slice(0, -1)]), /double/)
  assert.ok(a.rows.some((r) => r.front))
})
