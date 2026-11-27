import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyLabParam, benchParams, capacityFront, cardControl, cardFacts, compatibleBases, fleetRange, LAB_CATEGORIES, LAB_PARAMETERS, labParam, MAX_SWEEP_CONFIGS, previewSweep, sweepParams, variationDetails, variations, withArchitecture, withStations, type BenchCard } from './bench.ts'
import { analyzeCampaign, analyzeFleet, campaignJobs, pareto, replicationSeeds, runCampaign, runReplication } from './campaign.ts'
import { DEFAULT_CONTROL } from './control.ts'
import { DEFAULT_LAYOUT, footprint, PRESETS, storageSlots, templateLayout, withProfile } from './layout.ts'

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

test('catalogue Lab : 15 paramètres réels, catégories complètes, helpers de stations et d’architecture', () => {
  assert.equal(LAB_PARAMETERS.length, 15)
  assert.equal(new Set(LAB_PARAMETERS.map((p) => p.id)).size, 15)
  assert.deepEqual(new Set(LAB_PARAMETERS.map((p) => p.category)), new Set(Object.keys(LAB_CATEGORIES)))
  assert.throws(() => labParam('unknown' as never), RangeError)

  // withStations : 1 côté, 2 côtés, évitement des gaines d'ascenseur et refus hors bornes.
  for (const n of [1, 2, 6, 12]) {
    const l = withStations(DEFAULT_LAYOUT, n)
    assert.equal(l.stations.length, n)
    assert.equal(storageSlots(l), storageSlots(DEFAULT_LAYOUT))
  }
  const twoSided = templateLayout('skypod-flow', 48, 32, 4, 4)
  const six = withStations(twoSided, 6)
  assert.equal(six.stations.length, 6)
  assert.ok(six.stations.some((s) => s.z === 0) && six.stations.some((s) => s.z === 30))
  const lifts = withProfile(DEFAULT_LAYOUT, 'lifts')
  assert.equal(withStations(lifts, 3).stations.length, 3)
  assert.throws(() => withStations(DEFAULT_LAYOUT, 0), RangeError)
  assert.throws(() => withStations(DEFAULT_LAYOUT, 13), RangeError)

  // withArchitecture : toutes les architectures, y compris adaptation depuis un plan 2025+ dense à pas de 3.
  const dense25 = templateLayout('skypod-dense', 48, 32, 4, 4)
  const classicAdapted = withArchitecture(dense25, 'classic')
  assert.equal(classicAdapted.layout.generation, 'classic')
  assert.equal(classicAdapted.adapted, true)
  assert.equal(footprint(classicAdapted.layout), footprint(dense25))
  assert.equal(withArchitecture(dense25, 'lifts').layout.profile, 'lifts')
  assert.equal(withArchitecture(dense25, 'autostore').layout.profile, 'autostore')
  assert.equal(withArchitecture(classicAdapted.layout, 'skypod').layout.generation, undefined)
})

test('applyLabParam : tous les paramètres valides et refus des combinaisons incompatibles', () => {
  const rhcr = { ...DEFAULT_CONTROL, method: 'rhcr' as const }
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'levels', 6).layout.levels, 6)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'stations', 2).layout.stations.length, 2)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'fill', 50).layout.fill, 50)
  const storageFull = applyLabParam({ layout: DEFAULT_LAYOUT }, 'storage', 'near-station')
  assert.equal(storageFull.layout.storage, 'near-station')
  assert.ok(storageFull.warning?.includes('100 %'))
  assert.equal(applyLabParam({ layout: { ...DEFAULT_LAYOUT, fill: 50 } }, 'storage', 'near-station').warning, undefined)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT, control: rhcr }, 'architecture', 'classic').control, undefined)
  assert.equal(applyLabParam({ layout: withProfile(DEFAULT_LAYOUT, 'lifts') }, 'liftSteps', 40).layout.liftSteps, 40)
  assert.equal(applyLabParam({ layout: withProfile(DEFAULT_LAYOUT, 'lifts'), control: rhcr }, 'liftSteps', 60).control!.horizon, 12)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'method', 'rhcr').control!.method, 'rhcr')
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT, control: rhcr }, 'horizon', 16).control!.horizon, 16)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT, control: rhcr }, 'replan', 4).control!.replan, 4)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'stationQueue', 5).control!.stationQueue, 5)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'lead', 0).control!.lead, 0)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'budget', 5000).control!.budget, 5000)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'serviceSteps', 40).control!.serviceSteps, 40)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'handlingSteps', 20).control!.handlingSteps, 20)
  assert.equal(applyLabParam({ layout: DEFAULT_LAYOUT }, 'climbSteps', 25).control!.climbSteps, 25)

  // Refus explicites sur incompatibilités.
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT }, 'liftSteps', 20), /Ascenseurs/)
  assert.throws(() => applyLabParam({ layout: withProfile(DEFAULT_LAYOUT, 'lifts') }, 'liftSteps', 12), /multiple de 5/)
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT }, 'horizon', 12), /Fenêtre glissante ou RHCR/)
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT, control: { ...DEFAULT_CONTROL, method: 'window' } }, 'replan', 2), /RHCR/)
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT, control: rhcr }, 'replan', 12), /horizon/)
  assert.throws(() => applyLabParam({ layout: withProfile(DEFAULT_LAYOUT, 'lifts') }, 'climbSteps', 15), /ascenseurs/)
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT }, 'levels', 9), RangeError)
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT }, 'serviceSteps', 0), RangeError)
  assert.throws(() => applyLabParam({ layout: DEFAULT_LAYOUT }, 'storage', 'bogus'), RangeError)
})

test('expérience paramétrique : prévisualisation, validation (jusqu’à 6 variantes), exécution réelle et workers parallèles', () => {
  // Prévisualisation mixte valide/invalide + détection de doublon + bases compatibles.
  const badPrev = previewSweep({ baseName: 'Démo', baseLayout: DEFAULT_LAYOUT, param: 'levels', values: [2, 2, 9] })
  assert.equal(badPrev.variants[0].valid, true)
  assert.equal(badPrev.variants[1].valid, false)
  assert.equal(badPrev.variants[2].valid, false)
  assert.ok(badPrev.error)

  // 6 variantes autorisées, 7 refusées.
  const sixParams = sweepParams({ baseName: 'Démo', baseLayout: DEFAULT_LAYOUT, param: 'levels', values: [1, 2, 3, 4, 5, 6] }, protocol, 'footprint')
  assert.equal(sixParams.configurations.length, MAX_SWEEP_CONFIGS)
  assert.equal(sixParams.sweep?.param, 'levels')
  assert.throws(() => sweepParams({ baseName: 'Démo', baseLayout: DEFAULT_LAYOUT, param: 'levels', values: [1, 2, 3, 4, 5, 6, 7] }, protocol, 'footprint'), RangeError)
  assert.throws(() => sweepParams({ baseName: 'Démo', baseLayout: DEFAULT_LAYOUT, param: 'levels', values: [2, 4] }, protocol, null), /base de normalisation/)
  assert.throws(() => sweepParams({ baseName: 'Démo', baseLayout: DEFAULT_LAYOUT, param: 'levels', values: [2, 4] }, protocol, 'capacity'), /Capacités différentes/)

  // Balayage réel du temps de service : 8 pas (0,8 s) vs 60 pas (6 s) → impact réel sur débit et occupation des stations.
  const svcSpec = { baseName: 'Démo', baseLayout: DEFAULT_LAYOUT, param: 'serviceSteps' as const, values: [8, 60] }
  const svcPrev = previewSweep(svcSpec)
  assert.equal(svcPrev.error, undefined)
  assert.deepEqual(svcPrev.compatibleBases, ['capacity', 'footprint', 'pareto'])
  assert.ok(svcPrev.warnings.some((w) => w.includes('non calibré')))
  const svcParams = sweepParams(svcSpec, { fleets: [20], replications: 2, seconds: 1200, seed: 5 }, 'capacity')
  const seq = runCampaign(svcParams)
  const jobs = campaignJobs(svcParams)
  const parallel = analyzeCampaign(svcParams, jobs.map((j) => runReplication(j.layout, j.fleet, j.seed, j.seconds, j.configuration, j.control)).reverse())
  assert.deepEqual(parallel, seq)
  assert.ok(seq.results[0].stationOccupancy && seq.results[1].stationOccupancy)
  assert.ok(seq.results[1].stationOccupancy!.mean > seq.results[0].stationOccupancy!.mean, 'service plus long → occupation station plus forte')
  assert.ok(seq.results.every((r) => r.detected), 'chauffe détectée')
  assert.ok(seq.results[0].meanThroughput.mean > seq.results[1].meanThroughput.mean, 'service plus court → débit plus élevé')
})

test('banc : réglages inline (BenchCard.control), variationDetails, compatibleBases et fleetRange', () => {
  const a: BenchCard = { name: 'Service 0,8 s', layout: DEFAULT_LAYOUT }
  const b: BenchCard = { name: 'Service 4 s', layout: DEFAULT_LAYOUT, control: { serviceSteps: 40, stationQueue: 4 } }
  const params = benchParams([a, b], protocol, 'capacity')
  assert.deepEqual(variations(params.configurations), { plan: false, control: true })
  const details = variationDetails(params.configurations)
  assert.deepEqual(details.map((d) => d.param), ['stationQueue', 'serviceSteps'])
  assert.deepEqual(compatibleBases(params.configurations), ['capacity', 'footprint', 'pareto'])
  assert.deepEqual(compatibleBases([{ name: 'A', layout: DEFAULT_LAYOUT }, { name: 'B', layout: PRESETS.dense }]), ['footprint', 'pareto'])
  assert.deepEqual(compatibleBases([{ name: 'A', layout: DEFAULT_LAYOUT }, { name: 'B', layout: PRESETS.large }]), ['pareto'])

  assert.deepEqual(fleetRange(10, 50, 10), [10, 20, 30, 40, 50])
  assert.deepEqual(fleetRange(5, 5, 5), [5])
  assert.throws(() => fleetRange(1, 20, 1), /12 tailles/)
  assert.throws(() => fleetRange(20, 10, 5), RangeError)
  assert.throws(() => fleetRange(10, 20, 0), RangeError)
})

test('le balayage refuse un rangement sans effet et adapte un plan AutoStore aux travées Skypod', () => {
  const plan = templateLayout('autostore-grid', 48, 32, 4, 4)
  const overlap = withArchitecture(plan, 'skypod')
  assert.equal(overlap.adapted, true)
  assert.equal(footprint(overlap.layout), footprint(plan))
  assert.equal(overlap.layout.levels, plan.levels)
  assert.match(previewSweep({ baseName: 'Plan plein', baseLayout: plan, param: 'storage', values: ['random', 'near-station'] }).error ?? '', /sous 100 %/)
})
