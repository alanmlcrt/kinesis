import { test } from 'node:test'
import assert from 'node:assert/strict'
import { benchParams, capacityFront, cardControl, cardFacts, variations, type BenchCard } from './bench.ts'
import { analyzeFleet, pareto, replicationSeeds, runCampaign, runReplication } from './campaign.ts'
import { DEFAULT_CONTROL } from './control.ts'
import { DEFAULT_LAYOUT, footprint, PRESETS, storageSlots, withProfile } from './layout.ts'

const protocol = { fleets: [2, 4], replications: 2, seconds: 400, seed: 3 }

test('banc : pilotage d’une carte, trajet entier sans objet (campagnes antérieures inchangées), horizon de gaine', () => {
  assert.equal(cardControl({ name: 'a', layout: DEFAULT_LAYOUT }), undefined)
  assert.equal(cardControl({ name: 'a', layout: DEFAULT_LAYOUT, method: 'whole' }), undefined)
  assert.deepEqual(cardControl({ name: 'a', layout: DEFAULT_LAYOUT, method: 'rhcr' }), { ...DEFAULT_CONTROL, method: 'rhcr' })
  const lifts = withProfile(DEFAULT_LAYOUT, 'lifts', undefined, 60)
  assert.equal(cardControl({ name: 'a', layout: lifts, method: 'window' })!.horizon, 12)
  assert.deepEqual(cardFacts({ name: 'a', layout: PRESETS.dense, method: 'rhcr', count: 40 }),
    { slots: storageSlots(PRESETS.dense), area: footprint(PRESETS.dense), size: `${PRESETS.dense.width} × ${PRESETS.dense.depth}`,
      levels: PRESETS.dense.levels, profile: 'skypod', generation: '2025+', method: 'rhcr', count: 40 })
})

test('banc : ce qui varie (plan, pilotage) et refus des comparaisons vides ou invalides', () => {
  const demo: BenchCard = { name: 'Démo', layout: DEFAULT_LAYOUT }, dense: BenchCard = { name: 'Dense', layout: PRESETS.dense }
  const rhcr: BenchCard = { name: 'Démo RHCR', layout: structuredClone(DEFAULT_LAYOUT), method: 'rhcr' }
  assert.deepEqual(variations(benchParams([demo, dense], protocol, 'footprint').configurations), { plan: true, control: false })
  assert.deepEqual(variations(benchParams([demo, rhcr], protocol, 'capacity').configurations), { plan: false, control: true })
  assert.deepEqual(variations(benchParams([demo, dense, rhcr], protocol, 'pareto').configurations), { plan: true, control: true })
  // Trajet entier explicite = pilotage par défaut : rien ne varie.
  assert.throws(() => benchParams([demo, { ...demo, name: 'Démo bis', method: 'whole' }], protocol, 'capacity'), /rien ne varie/)
  assert.throws(() => benchParams([demo], protocol, null), /2 ou 3/)
  assert.throws(() => benchParams([demo, dense, rhcr, { ...dense, name: 'x' }], protocol, 'pareto'), /2 ou 3/)
  assert.throws(() => benchParams([demo, dense], protocol, null), /base de normalisation/)
  assert.throws(() => benchParams([demo, { name: 'Étendu', layout: PRESETS.large }], protocol, 'footprint'), /Emprises différentes/)
  assert.throws(() => benchParams([demo, dense], { ...protocol, replications: 1 }, 'footprint'), /2 à 30/)
})

test('banc : même protocole pour chaque carte, valeurs identiques au moteur réplication par réplication', () => {
  const cards: BenchCard[] = [{ name: 'Démo', layout: DEFAULT_LAYOUT }, { name: 'Démo RHCR', layout: DEFAULT_LAYOUT, method: 'rhcr' }]
  const params = benchParams(cards, protocol, 'capacity')
  const seen: number[] = []
  const out = runCampaign(params, (_, done, total) => { seen.push(done); assert.equal(total, 2 * 2 * 2) })
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 8])
  const seeds = replicationSeeds(protocol.seed, protocol.replications)
  assert.deepEqual(out.seeds, seeds)
  assert.equal(out.replications.length, 8)
  for (const r of out.replications) {
    assert.ok(seeds.includes(r.seed))
    assert.equal(r.served.length, out.replications[0].served.length, 'même durée simulée pour toutes')
    assert.deepEqual(r, runReplication(params.configurations[r.configuration].layout, r.fleet, r.seed, protocol.seconds, r.configuration, params.configurations[r.configuration].control))
  }
  // Mêmes graines et mêmes flottes pour chaque configuration (nombres aléatoires communs).
  for (const c of [0, 1]) assert.deepEqual(out.replications.filter((r) => r.configuration === c).map((r) => [r.fleet, r.seed]),
    protocol.fleets.flatMap((f) => seeds.map((s) => [f, s])))
  assert.deepEqual(out.results, [0, 1].flatMap((c) => protocol.fleets.map((f) => analyzeFleet(out.replications.filter((r) => r.configuration === c && r.fleet === f)))))
  // Le pilotage diffère vraiment : RHCR porte ses compteurs de recherche, le trajet entier non.
  assert.equal(out.replications[0].controlStats, undefined)
  assert.ok(out.replications.at(-1)!.controlStats!.searches > 0)
})

test('front capacité/débit : Pareto emplacements/débit, emprise ignorée, débit absent hors front', () => {
  assert.deepEqual(capacityFront([{ slots: 100, throughput: 50 }, { slots: 200, throughput: 40 }, { slots: 150, throughput: 30 }]), [true, true, false])
  assert.deepEqual(capacityFront([{ slots: 100, throughput: 50 }, { slots: 100, throughput: 50 }]), [true, true]) // ex æquo : aucun ne domine l'autre
  assert.deepEqual(capacityFront([{ slots: 100, throughput: NaN }, { slots: 50, throughput: 10 }]), [false, true])
  // Même règle que pareto() à emprise égale.
  const points = [{ slots: 120, throughput: 30 }, { slots: 90, throughput: 45 }, { slots: 80, throughput: 40 }]
  assert.deepEqual(capacityFront(points), pareto(points.map((p) => ({ ...p, area: 1 }))))
})
