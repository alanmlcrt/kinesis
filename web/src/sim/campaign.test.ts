import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeCampaign, analyzeFleet, campaignJobs, interval, marginalGains, mser5, pareto, peak, replicationSeeds, resultsCsv, runCampaign, runReplication, validateCampaign, WINDOW_STEPS, type FleetResult, type Replication } from './campaign.ts'
import { createSim, step } from './sim.ts'
import { DEFAULT_LAYOUT, PRESETS, regularLayout } from './layout.ts'

test('graines de réplication : déterministes, distinctes, 32 bits, propres à la graine de campagne', () => {
  const a = replicationSeeds(1, 30)
  assert.deepEqual(a, replicationSeeds(1, 30))
  assert.equal(new Set(a).size, 30)
  assert.ok(a.every((s) => Number.isInteger(s) && s >= 0 && s <= 4294967295))
  assert.notDeepEqual(a, replicationSeeds(2, 30))
  assert.deepEqual(replicationSeeds(1, 5), a.slice(0, 5))
})

test('MSER-5 : transitoire écarté, série stationnaire intacte, dérive non détectée', () => {
  const steady = Array.from({ length: 200 }, (_, i) => 1 + i % 2)
  assert.deepEqual(mser5([...Array(20).fill(0), ...steady]), { windows: 20, detected: true })
  assert.deepEqual(mser5(steady), { windows: 0, detected: true })
  assert.equal(mser5(Array.from({ length: 200 }, (_, i) => i)).detected, false)
  // Régression : deux derniers lots égaux ne doivent pas faire écarter presque toute la série.
  const noisy = Array.from({ length: 200 }, (_, i) => (i * 7919 % 13) % 4)
  noisy.splice(190, 10, ...Array(10).fill(2))
  const cut = mser5(noisy)
  assert.ok(cut.windows <= 100, `troncature en fin de série : ${cut.windows}`)
})

test('intervalle de confiance à 95 % (Student)', () => {
  const { mean, half } = interval([1, 2, 3, 4, 5])
  assert.equal(mean, 3)
  assert.ok(Math.abs(half - 2.776 * Math.sqrt(2.5 / 5)) < 1e-12)
  assert.ok(Math.abs(interval([10, 12]).half - 12.706 * 1) < 1e-12)
})

test('réplication : déterministe et identique au moteur pas à pas', () => {
  const rep = runReplication(DEFAULT_LAYOUT, 50, 7, 600)
  assert.deepEqual(rep, runReplication(DEFAULT_LAYOUT, 50, 7, 600))
  assert.equal(rep.served.length, 600 / (WINDOW_STEPS * .1))
  const s = createSim(7, 50, DEFAULT_LAYOUT)
  for (let i = 0; i < 6000; i++) step(s)
  const total = (a: number[]) => a.reduce((x, v) => x + v, 0)
  assert.equal(total(rep.served), s.robots.reduce((x, r) => x + r.visits, 0))
  assert.equal(total(rep.lost), s.lostSteps)
  assert.equal(total(rep.free), s.freeSteps)
  assert.equal(total(rep.cycles), s.robots.reduce((x, r) => x + r.returns, 0))
  assert.equal(total(rep.cycleSteps), s.robots.reduce((x, r) => x + r.cycleSteps, 0))
  assert.equal(total(rep.idle), s.robots.reduce((x, r) => x + r.idleSteps, 0))
  assert.equal(total(rep.stationBusy!), s.stationBusySteps)
  assert.equal(rep.stations, s.stations.length)
})

test('analyse d’une flotte : chauffe commune la plus longue, débit et ratio après chauffe', () => {
  const steady = Array.from({ length: 100 }, (_, i) => 1 + i % 2)
  const reps = [
    { configuration: 0, fleet: 4, seed: 1, served: [...Array(10).fill(0), ...steady], lost: Array(110).fill(2), free: Array(110).fill(4),
      cycles: Array(110).fill(1), cycleSteps: Array(110).fill(600), idle: Array(110).fill(40) },
    { configuration: 0, fleet: 4, seed: 2, served: [...Array(20).fill(0), ...steady.slice(10)], lost: Array(110).fill(1), free: Array(110).fill(4),
      cycles: [...Array(100).fill(1), ...Array(10).fill(3)], cycleSteps: [...Array(100).fill(600), ...Array(10).fill(900)], idle: Array(110).fill(0) },
  ]
  const r = analyzeFleet(reps)
  assert.deepEqual(r.replicationWarmupSeconds, [100, 200])
  assert.equal(r.warmupSeconds, 200)
  assert.ok(r.detected)
  // 90 fenêtres après 20 : 45 de 1 et 45 de 2 = 135 bacs en 900 s.
  assert.deepEqual(r.throughput, [540, 540])
  assert.deepEqual(r.lostRatio, [.5, .25])
  assert.equal(r.meanThroughput.half, 0)
  // Mesures ajoutées, après les 20 fenêtres de chauffe communes.
  assert.deepEqual(r.perRobot, { mean: 135, half: 0 })
  // Réplication 1 : 90 cycles de 60 s ; réplication 2 : 80 de 60 s et 30 de 30 s (900 pas / 3) → 5 700 s / 110.
  assert.ok(Math.abs(r.cycleSeconds.mean - (60 + 5700 / 110) / 2) < 1e-9)
  // 4 robots × 100 pas par fenêtre : 2 / 400 et 1 / 400 de temps perdu ; 40 / 400 et 0 sans tâche.
  assert.ok(Math.abs(r.lostShare.mean - .00375) < 1e-12)
  assert.ok(Math.abs(r.idleShare.mean - .05) < 1e-12)
  assert.equal(r.cycleReplications, 2)
  assert.deepEqual(r.seeds, [1, 2])
  // Aucun cycle terminé après la chauffe : cycle indéfini, pas 0.
  const none = analyzeFleet(reps.map((v) => ({ ...v, cycles: Array(110).fill(0), cycleSteps: Array(110).fill(0) })))
  assert.ok(Number.isNaN(none.cycleSeconds.mean))
  assert.equal(none.cycleReplications, 0)
  // Une seule réplication sans cycle : moyenne sur l'autre (60 s), nombre de réplications valides rendu, IC indéfini.
  const one = analyzeFleet([reps[0], { ...reps[1], cycles: Array(110).fill(0), cycleSteps: Array(110).fill(0) }])
  assert.equal(one.cycleSeconds.mean, 60)
  assert.equal(one.cycleReplications, 1)
  assert.ok(Number.isNaN(one.cycleSeconds.half))
})

test('analyse d’une flotte : chauffe couvrant toute une série → chauffe non détectée, aucune valeur infinie', () => {
  const rep = (seed: number) => ({ configuration: 0, fleet: 2, seed, served: [0, 0, 0, 0, 5, 5, 5, 5, 5, 5], lost: Array(10).fill(1), free: Array(10).fill(2),
    cycles: Array(10).fill(1), cycleSteps: Array(10).fill(100), idle: Array(10).fill(0) })
  const short = analyzeFleet([rep(1), { ...rep(2), served: [0, 0, 0, 0, 0] }])
  assert.equal(short.detected, false)
  for (const v of [...short.throughput, short.meanThroughput.mean, short.lostShare.mean, short.idleShare.mean]) assert.ok(v !== Infinity && v !== -Infinity, String(v))
})

const fleetResult = (configuration: number, fleet: number, throughput: number[], detected = true, seeds = throughput.map((_, i) => i + 1)) =>
  ({ configuration, fleet, detected, warmupSeconds: 50, throughput, lostRatio: throughput.map(() => .1), meanThroughput: interval(throughput),
    meanLostRatio: interval(throughput.map(() => .1)), perRobot: interval(throughput.map((t) => t / fleet)), seeds,
    cycleSeconds: interval([30, 32]), cycleReplications: 2, lostShare: interval([.2, .3]), idleShare: interval([.1, .1]), replicationWarmupSeconds: [] }) as unknown as FleetResult

test('gain marginal : différences appariées par graine, IC de Student, flottes non détectées ignorées', () => {
  const results = [fleetResult(0, 20, [400, 420]), fleetResult(0, 10, [200, 240]), fleetResult(0, 40, [500, 500], false), fleetResult(1, 10, [100, 100]), fleetResult(1, 30, [140, 180])]
  const gains = marginalGains(results)
  assert.deepEqual(gains.map((g) => [g.configuration, g.from, g.to]), [[0, 10, 20], [1, 10, 30]])
  // (400 − 200) / 10 = 20 et (420 − 240) / 10 = 18 : moyenne 19, demi-largeur t(1) × écart-type / √2.
  assert.equal(gains[0].gain.mean, 19)
  assert.ok(Math.abs(gains[0].gain.half - 12.706 * Math.SQRT2 / Math.SQRT2) < 1e-9)
  assert.equal(gains[1].gain.mean, 3)
  // Mêmes graines, gains identiques : IC nul, contrairement à l'écart des IC non appariés.
  assert.equal(marginalGains([fleetResult(0, 10, [200, 300]), fleetResult(0, 20, [300, 400])])[0].gain.half, 0)
})

test('gain marginal : appariement par graine et non par position, graines différentes refusées', () => {
  // Graines 7 et 9 dans l'ordre inverse entre les deux flottes : graine 7 → (420 − 200) / 10, graine 9 → (400 − 240) / 10.
  const gain = marginalGains([fleetResult(0, 10, [200, 240], true, [7, 9]), fleetResult(0, 20, [400, 420], true, [9, 7])])[0].gain
  assert.equal(gain.mean, (22 + 16) / 2)
  assert.ok(Math.abs(gain.half - 12.706 * Math.sqrt(18) / Math.SQRT2) < 1e-9)
  assert.throws(() => marginalGains([fleetResult(0, 10, [200, 240], true, [7, 9]), fleetResult(0, 20, [400, 420], true, [7, 8])]), /Graines différentes entre 10 et 20 robots/)
  assert.throws(() => marginalGains([fleetResult(0, 10, [200, 240], true, [7, 7]), fleetResult(0, 20, [400, 420], true, [7, 9])]), RangeError)
  // Doublon côté b : même ensemble de graines que a en apparence (chaque graine de b existe dans a), refusé quand même.
  assert.throws(() => marginalGains([fleetResult(0, 10, [200, 240], true, [7, 9]), fleetResult(0, 20, [400, 420], true, [7, 7])]), /Graines différentes entre 10 et 20 robots/)
})

test('gain marginal : flotte intermédiaire non détectée, deux réplications identiques', () => {
  // 20 robots non détectée : ni 10 → 20 ni 20 → 40 ; aucun saut 10 → 40 inventé.
  assert.deepEqual(marginalGains([fleetResult(0, 10, [200, 240]), fleetResult(0, 20, [1, 1], false), fleetResult(0, 40, [500, 520])]), [])
  // Réplications identiques : différences égales, IC nul (pas NaN).
  assert.deepEqual(marginalGains([fleetResult(0, 10, [200, 200]), fleetResult(0, 20, [300, 300])])[0].gain, { mean: 10, half: 0 })
})

test('export CSV : tableur français, valeurs non détectées vides, texte échappé et formules neutralisées', () => {
  const csv = resultsCsv(['Plan; "A"', '=SOMME(A1)'], [fleetResult(0, 10, [200, 240.5]), fleetResult(0, 20, [400, 420]), fleetResult(1, 10, [1, 1], false)], 2)
  const lines = csv.trimEnd().split('\n')
  assert.equal(lines.length, 4)
  const header = lines[0].split(';')
  assert.equal(header.length, 20)
  assert.equal(header[5], 'debit_bacs_h')
  // Point-virgule séparateur, virgule décimale, guillemets doublés.
  const name = '"Plan; ""A"""'
  assert.ok(lines[1].startsWith(`${name};10;2;true;50;220,25;`), lines[1])
  const second = lines[2].slice(name.length + 1).split(';')
  assert.equal(second.length, 19)
  assert.equal(second[8], '18,975') // gain marginal de 10 à 20 robots : (20 + 17,95) / 2
  assert.equal(lines[1].slice(name.length + 1).split(';')[8], '') // première flotte : pas de gain
  assert.equal(second[18], '2') // réplications retenues pour le cycle
  // Formule neutralisée par une apostrophe ; aucune mesure pour une flotte non détectée.
  assert.equal(lines[3], "'=SOMME(A1);10;2;false;" + ';'.repeat(15))
  for (const [raw, out] of [['+1', "'+1"], ['-x', "'-x"], ['@a', "'@a"], ['a\rb', '"a\rb"'], ['a"b', '"a""b"'], ['a\nb', '"a\nb"'],
    // Tabulation ou retour chariot en tête : neutralisés comme une formule (le retour chariot impose aussi les guillemets).
    ['\t=1+1', "'\t=1+1"], ['\r=1+1', `"'\r=1+1"`]]) {
    assert.ok(resultsCsv([raw], [fleetResult(0, 10, [1, 1], false)], 2).split('\n').slice(1).join('\n').startsWith(`${out};`), raw)
  }
})

test('réplication réelle : nouvelles mesures finies et cohérentes après la chauffe', () => {
  const reps: Replication[] = [11, 12].map((seed) => runReplication(DEFAULT_LAYOUT, 20, seed, 800))
  const r = analyzeFleet(reps)
  assert.ok(Math.abs(r.perRobot.mean - r.meanThroughput.mean / 20) < 1e-9)
  for (const v of [r.cycleSeconds.mean, r.lostShare.mean, r.idleShare.mean]) assert.ok(Number.isFinite(v) && v >= 0, String(v))
  assert.ok(r.lostShare.mean + r.idleShare.mean <= 1)
})

const demo = { name: 'Démo', layout: DEFAULT_LAYOUT }, dense = { name: 'Compact', layout: PRESETS.dense }
const large = { name: 'Étendu', layout: PRESETS.large }

test('paramètres de campagne refusés', () => {
  const ok = { configurations: [demo], base: null, fleets: [20, 50], replications: 5, seconds: 3600, seed: 1 }
  validateCampaign(ok)
  for (const bad of [{ fleets: [] }, { fleets: [20, 20] }, { fleets: [0] }, { fleets: [100000] }, { replications: 1 },
    { replications: 31 }, { replications: 2.5 }, { seconds: 100 }, { seconds: 1e6 }, { seed: -1 },
    { configurations: [] }, { configurations: [demo, dense, large, { ...demo, name: 'D' }], base: 'pareto' },
    { base: 'pareto' }, { configurations: [demo, { ...demo }], base: 'pareto' }, { configurations: [demo, { ...dense, name: ' ' }], base: 'pareto' }]) {
    assert.throws(() => validateCampaign({ ...ok, ...bad } as never), RangeError, JSON.stringify(bad).slice(0, 80))
  }
})

test('base de normalisation : obligatoire pour comparer, vérifiée sur les plans', () => {
  const p = { fleets: [20], replications: 2, seconds: 3600, seed: 1 }
  assert.throws(() => validateCampaign({ ...p, configurations: [demo, dense], base: null }), /base de normalisation/)
  // Démo et Compact : même emprise 48 × 32, capacités 512 et 1 536 emplacements.
  validateCampaign({ ...p, configurations: [demo, dense], base: 'footprint' })
  assert.throws(() => validateCampaign({ ...p, configurations: [demo, dense], base: 'capacity' }), /Démo 2688, Compact 3240/)
  assert.throws(() => validateCampaign({ ...p, configurations: [demo, large], base: 'footprint' }), /Emprises différentes/)
  validateCampaign({ ...p, configurations: [demo, dense, large], base: 'pareto' })
  validateCampaign({ ...p, configurations: [demo, { name: 'Démo bis', layout: { ...DEFAULT_LAYOUT, fill: 50 } }], base: 'capacity' })
  const small = { name: 'Petit', layout: regularLayout(16, 16, 1, 2, 1, 1) }
  assert.throws(() => validateCampaign({ ...p, fleets: [100], configurations: [demo, small], base: 'pareto' }), /^RangeError: Petit :/)
})

test('front de Pareto et débit maximal mesuré', () => {
  assert.deepEqual(pareto([
    { slots: 128, area: 1536, throughput: 400 }, { slots: 320, area: 1536, throughput: 380 },
    { slots: 128, area: 1536, throughput: 300 }, { slots: 720, area: 2560, throughput: NaN }, { slots: 320, area: 2560, throughput: 380 },
  ]), [true, true, false, false, false])
  const r = (fleet: number, mean: number, detected = true) => ({ fleet, detected, meanThroughput: { mean, half: 1 } }) as FleetResult
  assert.equal(peak([r(10, 100), r(50, 300), r(100, 500, false), r(150, 280)])!.fleet, 50)
  assert.equal(peak([r(10, 100, false)]), undefined)
})

test('workShare, stationOccupancy, CSV détaillé et recomposition parallèle (analyzeCampaign)', () => {
  const params = { configurations: [demo, { name: 'Démo 2', layout: { ...DEFAULT_LAYOUT, levels: 2 } }], base: 'footprint' as const, fleets: [4, 8], replications: 2, seconds: 400, seed: 3 }
  const out = runCampaign(params)
  const jobs = campaignJobs(params)
  assert.equal(jobs.length, 8)
  const recomposed = analyzeCampaign(params, [...out.replications].reverse())
  assert.deepEqual(recomposed, out)
  assert.throws(() => analyzeCampaign(params, out.replications.slice(1)), /incomplète/)
  assert.throws(() => analyzeCampaign(params, [out.replications[0], ...out.replications.slice(0, -1)]), /manquante ou en double/)
  for (const res of out.results) {
    assert.ok(Math.abs(res.workShare.mean + res.lostShare.mean + res.idleShare.mean - 1) < 1e-12)
    assert.ok(res.stationOccupancy && res.stationOccupancy.mean >= 0 && res.stationOccupancy.mean <= 1)
  }
  const csv = resultsCsv(['Démo', 'Démo 2'], out.results, 2, { includeDetails: true, parameter: 'Niveaux', values: ['4 niv.', '2 niv.'] })
  const lines = csv.trimEnd().split('\n')
  assert.equal(lines[0].split(';').length, 26)
  assert.ok(lines[0].endsWith(';part_temps_robot_travail;part_temps_robot_travail_ic95;occupation_stations;occupation_stations_ic95;parametre;valeur'))
  assert.ok(lines[1].endsWith(';Niveaux;4 niv.'))
})
