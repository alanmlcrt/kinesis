import { test } from 'node:test'
import assert from 'node:assert/strict'
import { influence, largePlan, measures, nextJob, saturation, verdict, type Job, type Launch } from './launch.ts'
import type { Replication } from './campaign.ts'

// Réplication synthétique de 36 fenêtres : lignes/h = valeur demandée.
const rep = (j: Job, lph: number): Replication => ({
  configuration: j.configuration, fleet: j.fleet, seed: j.seed, served: Array(36).fill(0), lines: [lph / 10, ...Array(35).fill(0)], lost: Array(36).fill(0), free: Array(36).fill(0),
})
// Bruit déterministe de ±0,6 % au plus, selon la graine.
const noisy = (model: (c: number, f: number) => number) => (j: Job) => model(j.configuration, j.fleet) * (1 + (j.seed % 7 - 3) * 0.002)
const launch = (over: Partial<Launch>): Launch => ({ capacities: [20], large: [true], secondsPerRobot: [1], objective: 450, seed: 1, results: [], pending: [], exhausted: false, ...over })

// Exécute le lancement avec `workers` réplications en cours au plus ; la plus ancienne revient d'abord.
// Sans limite : jusqu'au bout (échec au-delà de 2 000 réplications) ; avec limite : arrêt après `limit` résultats.
function play(l: Launch, value: (j: Job) => number, workers = 1, limit?: number): Launch {
  for (let i = 0; i < (limit ?? 2000); i++) {
    let j: Job | null
    while (l.pending.length < workers && (j = nextJob(l))) l.pending.push(j)
    if (!l.pending.length) return l
    const done = l.pending.shift()!
    l.results.push(rep(done, value(done)))
  }
  if (limit !== undefined) return l
  throw new Error('lancement sans fin')
}

test('flottes choisies : même graine pour chaque taille au premier tour, aucun arrêt au plateau', () => {
  const l = launch({ objective: undefined, fleetSizes: [3, 8, 14] })
  play(l, () => 500, 2)
  assert.deepEqual(l.results.slice(0, 3).map(r => r.fleet), [3, 8, 14])
  assert.equal(new Set(l.results.slice(0, 3).map(r => r.seed)).size, 1)
  const candidate = verdict(l).candidates[0]
  assert.equal(candidate.done, true)
  assert.equal(candidate.saturation, null)
  assert.deepEqual(candidate.points.map(p => [p.fleet, p.decision.state]), [[3, 'converged'], [8, 'converged'], [14, 'converged']])
  assert.throws(() => nextJob({ ...l, fleetSizes: [3, 21] }), /capacité/)
  assert.throws(() => nextJob({ ...l, fleetSizes: [3, 3] }), /distincts/)
  assert.equal(verdict({ ...l, results: [], exhausted: true }).candidates[0].points[2].decision.state, 'uncertain')
})

test('objectif tenu sur un grand plan : flottes 1 à 5 simulées sans saut, rien au-delà', () => {
  const l = play(launch({}), noisy((_, f) => 100 * f))
  const v = verdict(l)
  assert.equal(v.candidates[0].retained, 5)
  assert.equal(v.candidates[0].done, true)
  const simulated = new Set(l.results.map((r) => r.fleet))
  assert.deepEqual([...simulated].sort((a, b) => a - b), [1, 2, 3, 4, 5])
  assert.deepEqual(v.order, [0])
  assert.equal(nextJob(l), null)
})

test('anticipation à 4 réplications en cours : même flotte retenue, aucune flotte sautée', () => {
  const l = play(launch({}), noisy((_, f) => 100 * f), 4)
  assert.equal(verdict(l).candidates[0].retained, 5)
  const max = Math.max(...l.results.map((r) => r.fleet))
  for (let f = 1; f <= max; f++) assert.ok(l.results.some((r) => r.fleet === f), `flotte ${f}`)
})

test('flotte plus petite encore ouverte : elle passe d’abord, la plus grande n’est pas retenue', () => {
  const base = play(launch({}), noisy((_, f) => 100 * f))
  // On retire une réplication de la flotte 4 : elle redevient ouverte.
  const i = base.results.findIndex((r) => r.fleet === 4)
  const l = { ...base, results: base.results.filter((_, k) => k !== i) }
  assert.equal(nextJob(l)?.fleet, 4)
  assert.equal(verdict(l).candidates[0].retained, null)
})

test('grand plan : une flotte ouverte au-dessus d’une flotte qui tient ne reçoit plus rien', () => {
  const l = launch({ objective: 450 })
  for (const f of [1, 2, 3, 4, 5]) for (const seed of [1, 2, 3]) l.results.push(rep({ configuration: 0, fleet: f, seed }, 100 * f))
  l.results.push(rep({ configuration: 0, fleet: 6, seed: 1 }, 600))
  assert.equal(nextJob(l), null)
  assert.equal(verdict(l).candidates[0].retained, 5)
})

test('sous l’objectif : close à 2 réplications sans converger, « incertain »', () => {
  const l = launch({ objective: 1000, capacities: [1] })
  l.results.push(rep({ configuration: 0, fleet: 1, seed: 1 }, 100), rep({ configuration: 0, fleet: 1, seed: 2 }, 110))
  assert.equal(nextJob(l), null) // demi-largeur 63,5 > 5 % : non convergée, mais borne haute 168,5 < 1 000
  const v = verdict(l).candidates[0]
  assert.equal(v.points[0].decision.state, 'continue')
  assert.deepEqual([v.retained, v.reason, v.done], [null, 'capacity', true])
})

test('budget épuisé : plus rien n’est lancé, motif budget, points sans chiffre', () => {
  const l = play(launch({}), noisy((_, f) => 100 * f), 1, 3)
  l.exhausted = true
  assert.equal(nextJob(l), null)
  const v = verdict(l).candidates[0]
  assert.deepEqual([v.retained, v.reason, v.done], [null, 'budget', false])
  assert.ok(v.points.every((p) => p.decision.state !== 'continue'))
})

test('capacité atteinte sans tenir l’objectif : motif capacité', () => {
  const v = verdict(play(launch({ capacities: [3] }), noisy((_, f) => 100 * f))).candidates[0]
  assert.deepEqual([v.retained, v.reason, v.done], [null, 'capacity', true])
})

test('plage complète : au-delà de la flotte retenue jusqu’à la saturation (critère 7d)', () => {
  const l = play(launch({ large: [false], objective: 250 }), noisy((_, f) => Math.min(100 * f, 500)))
  const v = verdict(l).candidates[0]
  assert.equal(v.saturation, 5)
  assert.equal(Math.max(...l.results.map((r) => r.fleet)), 7)
  assert.ok(v.points.filter((p) => p.fleet >= 3).every((p) => p.decision.state === 'converged'))
  assert.deepEqual([v.retained, v.reason], [3, null])
  // Plateau sous l'objectif : les points du plateau convergent, saturation vue, motif plateau.
  const flat = verdict(play(launch({ large: [false], objective: 450, capacities: [20] }), noisy((_, f) => Math.min(100 * f, 400)))).candidates[0]
  assert.deepEqual([flat.retained, flat.reason], [null, 'plateau'])
  assert.equal(saturation([{ fleet: 1, mean: 100 }, { fleet: 2, mean: 98 }]), null) // deux flottes plus grandes exigées
  assert.equal(saturation([{ fleet: 1, mean: 0 }, { fleet: 2, mean: 0 }, { fleet: 3, mean: 0 }]), null)
})

test('robots fixés : seule la flotte demandée, rang par moyenne, équivalence si IC chevauchants', () => {
  const l = play(launch({ capacities: [20, 20, 20], large: [true, true, true], secondsPerRobot: [1, 1, 1], objective: undefined, fleet: 3 }), noisy((c) => [500, 1000, 1001][c]))
  assert.ok(l.results.every((r) => r.fleet === 3))
  const v = verdict(l)
  assert.deepEqual(v.order, [2, 1, 0])
  assert.deepEqual(v.equivalent, [[1, 2]])
})

test('graines communes : même rang, même graine pour tous les candidats', () => {
  const l = play(launch({ capacities: [20, 20], large: [true, true], secondsPerRobot: [1, 1] }), noisy((c, f) => (c + 1) * 100 * f))
  const seeds = (c: number) => l.results.filter((r) => r.configuration === c && r.fleet === 1).map((r) => r.seed)
  assert.deepEqual(seeds(0), seeds(1))
  assert.deepEqual(verdict(l).order, [1, 0]) // 3 robots contre 5
})

test('ordre d’arrivée sans effet sur la prochaine réplication ni sur le verdict', () => {
  const l = play(launch({ capacities: [20, 20], large: [true, true], secondsPerRobot: [1, 1], objective: 900 }), noisy((c, f) => (c + 1) * 100 * f), 1, 25)
  const shuffled = { ...l, results: [...l.results].reverse() }
  assert.deepEqual(nextJob(shuffled), nextJob(l))
  assert.deepEqual(verdict(shuffled), verdict(l))
})

test('partage au coût estimé : un candidat 100 fois plus rapide reçoit bien plus de réplications', () => {
  const l = play(launch({ capacities: [200, 200], large: [true, true], secondsPerRobot: [1, 0.01], objective: 1e6 }), (j) => 100 * j.fleet * (1 + (j.seed % 7 - 3) * 0.05), 1, 100)
  const count = (c: number) => l.results.filter((r) => r.configuration === c).length
  assert.ok(count(1) > 5 * count(0), `${count(0)} contre ${count(1)}`)
})

test('réplication retirée : la graine suivante n’est jamais un doublon', () => {
  const base = play(launch({}), noisy((_, f) => 100 * f))
  const four = base.results.filter((r) => r.fleet === 4)
  const l = { ...base, results: base.results.filter((r) => r !== four[0]) }
  const j = nextJob(l)!
  assert.equal(j.fleet, 4)
  assert.ok(!four.slice(1).some((r) => r.seed === j.seed))
})

test('plateau sous l’objectif avec forte dispersion : vu sur les points clos, motif plateau', () => {
  // ±15 % de dispersion : les points sous l'objectif se closent à 2 réplications sans converger.
  const l = play(launch({ large: [false], objective: 2000, capacities: [60] }), (j) => Math.min(100 * j.fleet, 500) * (1 + (j.seed % 7 - 3) * 0.05))
  const v = verdict(l).candidates[0]
  assert.equal(v.reason, 'plateau')
  assert.ok(Math.max(...l.results.map((r) => r.fleet)) < 60)
  assert.equal(saturation([{ fleet: 5, mean: 500 }, { fleet: 6, mean: 500 }, { fleet: 9, mean: 500 }]), null) // flottes non consécutives
  // Courbe lente au pas d'un robot (+1 % par robot) : faux plateau à 2 flottes suivantes, aucun sur 21.
  const slow = Array.from({ length: 40 }, (_, k) => ({ fleet: k + 1, mean: 200 * (1 + 0.01 * k) }))
  assert.notEqual(saturation(slow.slice(0, 14)), null)
  assert.equal(saturation(slow.slice(0, 14), 21), null)
})

test('robots fixés, budget épuisé sans convergence : motif budget, absent du classement', () => {
  const l = launch({ objective: undefined, fleet: 3 })
  l.results.push(rep({ configuration: 0, fleet: 3, seed: 1 }, 100), rep({ configuration: 0, fleet: 3, seed: 2 }, 300))
  l.exhausted = true
  const v = verdict(l)
  assert.deepEqual([v.candidates[0].reason, v.candidates[0].done, v.order], ['budget', false, []])
})

test('échéance avec des réplications en cours : verdict sur les résultats reçus seulement', () => {
  const l = play(launch({}), noisy((_, f) => 100 * f), 4, 6)
  assert.ok(l.pending.length > 0)
  l.exhausted = true
  assert.equal(nextJob(l), null)
  assert.deepEqual([verdict(l).candidates[0].reason, verdict(l).candidates[0].retained], ['budget', null])
})

test('grand plan : coût de la plage complète au minimum comparé au budget par candidat', () => {
  assert.equal(largePlan(146, 0.27, 4, 600, 3), true) // 2 × 0,27 × 146 × 147 / 2 / 4 ≈ 1 449 s > 200 s
  assert.equal(largePlan(10, 0.27, 4, 600, 3), false) // ≈ 7 s
})

test('entrées invalides refusées', () => {
  assert.throws(() => nextJob(launch({ objective: 0 })), RangeError)
  assert.throws(() => nextJob(launch({ objective: undefined, fleet: 21 })), RangeError)
  assert.throws(() => nextJob(launch({ fleet: 3 })), RangeError)
  assert.throws(() => nextJob(launch({ capacities: [], large: [] })), RangeError)
  const ten = Array(10).fill(5)
  assert.throws(() => nextJob(launch({ capacities: ten, large: ten.map(() => true), secondsPerRobot: ten.map(() => 1) })), RangeError) // 9 candidats au plus
  assert.throws(() => nextJob(launch({ secondsPerRobot: [0] })), RangeError)
  assert.throws(() => nextJob(launch({ capacities: [0] })), RangeError)
  assert.throws(() => largePlan(10, 0.2, 0, 600, 3), RangeError)
})

test('capacité maximale : grille au pas de 10 % jusqu’au plateau même en grand plan, retenue = saturation, rang par pic', () => {
  const l = play(launch({ capacities: [20, 20, 6], large: [true, true, true], secondsPerRobot: [1, 1, 1], objective: undefined }),
    noisy((c, f) => [Math.min(100 * f, 500), Math.min(100 * f, 800), 100 * f][c]), 2)
  const v = verdict(l)
  assert.deepEqual(v.candidates.map((c) => [c.retained, c.reason, c.done]), [[6, null, true], [8, null, true], [null, 'capacity', true]])
  // Pas de 2 robots (10 % de 20) : plateau à 6 suivi de 2 flottes de la grille puis arrêt ; pas de 1 robot pour la capacité 6.
  assert.deepEqual([...new Set(l.results.filter((r) => r.configuration === 0).map((r) => r.fleet))].sort((a, b) => a - b), [2, 4, 6, 8, 10])
  assert.equal(Math.max(...l.results.filter((r) => r.configuration === 2).map((r) => r.fleet)), 6)
  const peak = (c: number) => v.candidates[c].points.find((p) => p.fleet === v.candidates[c].peak)!.decision
  assert.ok(v.candidates.every((c, i) => c.peak !== undefined && peak(i).state === 'converged'))
  assert.deepEqual(v.order, [1, 2, 0]) // 800, 600 (capacité, plage close), 500
  assert.deepEqual(v.equivalent, [])
  // Budget épuisé avant le plateau : rien de retenu ni de rangé, pic mesuré quand même.
  const cut = verdict({ ...play(launch({ objective: undefined }), noisy((_, f) => 100 * f), 1, 6), exhausted: true })
  assert.deepEqual([cut.candidates[0].retained, cut.candidates[0].reason, cut.candidates[0].peak, cut.order], [null, 'budget', 6, []])
})

test('saturation sur une grille : voisines dans la grille, trou refusé', () => {
  const grid = [15, 30, 45, 60, 75, 90, 105, 120, 135, 146]
  assert.equal(saturation([{ fleet: 15, mean: 100 }, { fleet: 30, mean: 480 }, { fleet: 45, mean: 500 }, { fleet: 60, mean: 495 }], 2, grid), 30)
  assert.equal(saturation([{ fleet: 30, mean: 480 }, { fleet: 60, mean: 500 }, { fleet: 75, mean: 495 }, { fleet: 90, mean: 490 }], 2, grid), 60) // 30 isolé par le trou à 45
  assert.equal(saturation([{ fleet: 135, mean: 490 }, { fleet: 146, mean: 500 }], 2, grid), null)
})

test('capacité maximale, petites flottes dispersées : closes hors plateau sans converger', () => {
  // ±15 % de dispersion : 2 robots (200 lignes/h) se clôt au minimum de réplications face au plateau à 500.
  const l = play(launch({ objective: undefined }), (j) => Math.min(100 * j.fleet, 500) * (1 + (j.seed % 7 - 3) * 0.05), 2)
  const v = verdict(l).candidates[0]
  assert.equal(v.retained, 6)
  assert.equal(v.points[0].decision.state, 'continue')
  // Sans la clôture, 2 robots demanderait autant de réplications que les points convergés (20).
  assert.ok(l.results.filter((r) => r.fleet === 2).length < 10, 'flotte hors plateau répliquée jusqu’à convergence')
})

test('mesures affichées : par robot = lignes/h ÷ flotte, temps perdu sur les mêmes réplications, rien sans convergence', () => {
  const l = play(launch({ objective: undefined, fleetSizes: [4, 8] }), noisy((_, f) => 100 * f))
  for (const r of l.results) { r.lost = Array(36).fill(1); r.free = Array(36).fill(4) }
  const v = verdict(l).candidates[0].points
  const m = measures(l, 0, v[1])!
  assert.ok(Math.abs(m.perRobot.mean * 8 - m.lines.mean) < 1e-9 && Math.abs(m.perRobot.half * 8 - m.lines.half) < 1e-9)
  assert.ok(Math.abs(m.lost!.mean - 0.25) < 1e-12)
  assert.equal(measures(l, 0, { fleet: 4, decision: { state: 'uncertain', n: 0, frozen: 0 } }), null)
  for (const r of l.results) r.lost = undefined as unknown as number[]
  assert.equal(measures(l, 0, v[1])!.lost, null, 'essai enregistré sans séries de temps perdu')
})

test('influence : écart relatif à la base, distinct seulement si IC disjoints, rien sans convergence', () => {
  const l = play(launch({ capacities: [20, 20, 20], large: [true, true, true], secondsPerRobot: [1, 1, 1], objective: undefined, fleetSizes: [4, 8] }),
    noisy((c, f) => [100, 130, 101][c] * f))
  const v = verdict(l), inf = influence(v, 8)
  assert.equal(inf[0], null)
  assert.ok(Math.abs(inf[1]!.delta - 0.3) < 0.02 && inf[1]!.distinct)
  assert.ok(Math.abs(inf[2]!.delta - 0.01) < 0.02 && !inf[2]!.distinct)
  assert.deepEqual(influence(v, 99), [null, null, null])
})
