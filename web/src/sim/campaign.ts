// Campagne de mesure (protocole : .agents/skills/experiment-protocol). TypeScript pur, exécuté dans un Worker.
import { createSim, DT, step } from './sim.ts'
import { validateControl, type Control, type ControlStats } from './control.ts'
import { footprint, storageSlots, validateFleet, validateLayout, validateSeed, type Layout } from './layout.ts'

export const WINDOW_STEPS = 100 // fenêtre d'observation : 10 s simulées
export const BATCH = 5 // MSER-5 : moyennes de lots de 5 fenêtres
export const MAX_CONFIGURATIONS = 3 // comparaisons 7a (palette validée)
export const MAX_SWEEP_CONFIGS = 6 // balayage paramétrique d'un seul paramètre

export type Base = 'capacity' | 'footprint' | 'pareto'
export type Configuration = { name: string; layout: Layout; control?: Control }
export type SweepMeta = {
  param: string; label: string; unit?: string
  values: (number | string)[]; baseName: string; uncalibrated?: boolean
}
// base : choisie par l'utilisateur dès deux configurations, jamais par défaut ; null pour une seule.
export type CampaignParams = { configurations: Configuration[]; base: Base | null; fleets: number[]; replications: number; seconds: number; seed: number; sweep?: SweepMeta }
// Séries par fenêtre (incréments) : assez pour refaire tout le calcul depuis l'export.
// cycles / cycleSteps : cycles terminés et leur durée cumulée (pas) ; idle : pas sans tâche, tous robots confondus.
// stationBusy / stations : pas-station en phase service par fenêtre et nombre de stations (occupation des stations).
export type Replication = { configuration: number; fleet: number; seed: number; served: number[]; lost: number[]; free: number[]
  cycles: number[]; cycleSteps: number[]; idle: number[]; stationBusy?: number[]; stations?: number; controlStats?: ControlStats }
export type Interval = { mean: number; half: number }
export type FleetResult = {
  configuration: number; fleet: number; warmupSeconds: number; detected: boolean
  replicationWarmupSeconds: number[]; throughput: number[]; lostRatio: number[]
  meanThroughput: Interval; meanLostRatio: Interval
  // Après la chauffe : débit par robot, cycle moyen terminé, parts du temps-robot (travail, perdu, sans tâche) et occupation des stations.
  // cycleReplications : réplications ayant terminé au moins un cycle après la chauffe (base du cycle moyen).
  perRobot: Interval; cycleSeconds: Interval; cycleReplications: number; lostShare: Interval; idleShare: Interval; workShare: Interval
  stationOccupancy?: Interval
  seeds: number[] // graine de chaque réplication, dans l'ordre des tableaux ci-dessus (appariement)
}

export function validateCampaign(p: CampaignParams): void {
  const configs = p.configurations
  const maxConfigs = p.sweep ? MAX_SWEEP_CONFIGS : MAX_CONFIGURATIONS
  if (!Array.isArray(configs) || configs.length < 1 || configs.length > maxConfigs) throw new RangeError(`Choisir 1 à ${maxConfigs} configurations.`)
  const names = configs.map((c) => typeof c.name === 'string' ? c.name.trim() : '')
  if (names.some((n) => !n || n.length > 40) || new Set(names).size !== names.length) throw new RangeError('Noms de configuration vides, trop longs ou en double.')
  const capacities = configs.map((c) => validateLayout(c.layout))
  configs.forEach((c) => { if (c.control !== undefined) { validateControl(c.control); if (c.layout.profile === 'lifts' && c.control.method !== 'whole' && c.control.horizon * 5 < c.layout.liftSteps!) throw new RangeError('Horizon trop court pour une transition d’ascenseur.') } })
  validateSeed(p.seed)
  if (configs.length === 1 && p.base !== null) throw new RangeError('Une seule configuration : aucune base de normalisation.')
  if (configs.length > 1) {
    if (!['capacity', 'footprint', 'pareto'].includes(p.base as string)) throw new RangeError('Choisir une base de normalisation pour comparer.')
    const list = (f: (l: Layout) => number) => configs.map((c, i) => `${names[i]} ${f(c.layout)}`).join(', ')
    if (p.base === 'capacity' && new Set(configs.map((c) => storageSlots(c.layout))).size > 1) {
      throw new RangeError(`Capacités différentes (${list(storageSlots)} emplacements) : choisir une autre base ou d’autres plans.`)
    }
    if (p.base === 'footprint' && new Set(configs.map((c) => footprint(c.layout))).size > 1) {
      throw new RangeError(`Emprises différentes (${list(footprint)} cases) : choisir une autre base ou d’autres plans.`)
    }
  }
  if (!Array.isArray(p.fleets) || p.fleets.length < 1 || p.fleets.length > 12) throw new RangeError('Choisir 1 à 12 tailles de flotte.')
  if (new Set(p.fleets).size !== p.fleets.length) throw new RangeError('Tailles de flotte en double.')
  for (const n of p.fleets) capacities.forEach((capacity, i) => {
    try { validateFleet(n, capacity) } catch (e) { throw new RangeError(`${names[i]} : ${(e as Error).message}`) }
  })
  if (!Number.isInteger(p.replications) || p.replications < 2 || p.replications > 30) throw new RangeError('Choisir 2 à 30 réplications.')
  // Au moins 4 lots MSER après une troncature maximale de la moitié de la série.
  const minimum = 8 * BATCH * WINDOW_STEPS * DT
  if (!Number.isInteger(p.seconds) || p.seconds < minimum || p.seconds > 86400) throw new RangeError(`Choisir une durée de ${minimum} à 86400 s simulées.`)
}

// Graines des réplications déduites de la graine de campagne (mulberry32), distinctes, communes à toutes les flottes.
export function replicationSeeds(seed: number, count: number): number[] {
  const seeds: number[] = []
  let state = seed | 0
  while (seeds.length < count) {
    let t = (state = (state + 0x6d2b79f5) | 0)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    const next = (t ^ (t >>> 14)) >>> 0
    if (!seeds.includes(next)) seeds.push(next)
  }
  return seeds
}

export function runReplication(layout: Layout, fleet: number, seed: number, seconds: number, configuration = 0, control?: Control): Replication {
  const s = createSim(seed, fleet, layout, control)
  const out: Replication = { configuration, fleet, seed, served: [], lost: [], free: [], cycles: [], cycleSteps: [], idle: [], stationBusy: [], stations: s.stations.length }
  const windows = Math.floor(seconds / (WINDOW_STEPS * DT))
  let served = 0, lost = 0, free = 0, cycles = 0, cycleSteps = 0, idle = 0, busy = 0
  for (let w = 0; w < windows; w++) {
    for (let i = 0; i < WINDOW_STEPS; i++) step(s)
    let total = 0, returns = 0, steps = 0, waiting = 0
    for (const r of s.robots) { total += r.visits; returns += r.returns; steps += r.cycleSteps; waiting += r.idleSteps }
    out.served.push(total - served); out.lost.push(s.lostSteps - lost); out.free.push(s.freeSteps - free)
    out.cycles.push(returns - cycles); out.cycleSteps.push(steps - cycleSteps); out.idle.push(waiting - idle)
    out.stationBusy!.push(s.stationBusySteps - busy)
    served = total; lost = s.lostSteps; free = s.freeSteps; cycles = returns; cycleSteps = steps; idle = waiting; busy = s.stationBusySteps
  }
  if (control) out.controlStats = { ...s.controlStats }
  return out
}

export type CampaignJob = { layout: Layout; control?: Control; configuration: number; fleet: number; seed: number; seconds: number }

export function campaignJobs(p: CampaignParams): CampaignJob[] {
  validateCampaign(p)
  const seeds = replicationSeeds(p.seed, p.replications)
  return p.configurations.flatMap((c, configuration) => p.fleets.flatMap((fleet) =>
    seeds.map((seed) => ({ layout: c.layout, ...(c.control ? { control: c.control } : {}), configuration, fleet, seed, seconds: p.seconds }))))
}

// Recompose une campagne exécutée en parallèle (ordre de fin indifférent) : résultat identique à runCampaign.
export function analyzeCampaign(p: CampaignParams, replications: Replication[]) {
  validateCampaign(p)
  const seeds = replicationSeeds(p.seed, p.replications), jobs = campaignJobs(p)
  if (replications.length !== jobs.length) throw new RangeError('Campagne incomplète.')
  const ordered = jobs.map((j) => {
    const matches = replications.filter((r) => r.configuration === j.configuration && r.fleet === j.fleet && r.seed === j.seed)
    if (matches.length !== 1) throw new RangeError('Réplication manquante ou en double.')
    return matches[0]
  })
  const results = p.configurations.flatMap((_, i) => p.fleets.map((fleet) =>
    analyzeFleet(ordered.filter((r) => r.configuration === i && r.fleet === fleet))))
  return { seeds, replications: ordered, results }
}

// Campagne complète : mêmes graines, flottes et durée pour chaque configuration (nombres aléatoires communs).
// Seule boucle de campagne, partagée par le Worker et les tests ; `onReplication` reçoit chaque réplication terminée.
export function runCampaign(p: CampaignParams, onReplication?: (r: Replication, done: number, total: number) => void) {
  validateCampaign(p)
  const seeds = replicationSeeds(p.seed, p.replications), replications: Replication[] = []
  const total = p.configurations.length * p.fleets.length * seeds.length
  p.configurations.forEach((c, i) => { for (const fleet of p.fleets) for (const seed of seeds) {
    const r = runReplication(c.layout, fleet, seed, p.seconds, i, c.control)
    replications.push(r); onReplication?.(r, replications.length, total)
  } })
  const results = p.configurations.flatMap((_, i) => p.fleets.map((fleet) =>
    analyzeFleet(replications.filter((r) => r.configuration === i && r.fleet === fleet))))
  return { seeds, replications, results }
}

// MSER-5 (White 1997 ; Franklin et White 2008) sur les bacs servis par fenêtre : troncature d (en lots)
// qui minimise la variance de la moyenne restante. Recherche limitée à la première moitié : en fin de série,
// deux lots égaux donnent une variance nulle (artefact connu). Minimum à la limite : chauffe non détectée.
export function mser5(series: number[]): { windows: number; detected: boolean } {
  const batches: number[] = []
  for (let i = 0; i + BATCH <= series.length; i += BATCH) {
    let sum = 0
    for (let j = i; j < i + BATCH; j++) sum += series[j]
    batches.push(sum / BATCH)
  }
  const n = batches.length
  let best = 0, bestValue = Infinity
  const limit = Math.floor(n / 2)
  for (let d = 0; d <= limit; d++) {
    let mean = 0
    for (let i = d; i < n; i++) mean += batches[i]
    mean /= n - d
    let sse = 0
    for (let i = d; i < n; i++) sse += (batches[i] - mean) ** 2
    const value = sse / (n - d) ** 2
    if (value < bestValue) { bestValue = value; best = d }
  }
  return { windows: best * BATCH, detected: best < limit }
}

// Quantile 0,975 de la loi de Student, 1 à 29 degrés de liberté (R de 2 à 30).
const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
  2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045]

export function interval(values: number[]): Interval {
  const n = values.length, mean = values.reduce((a, v) => a + v, 0) / n
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1)
  return { mean, half: T975[n - 2] * Math.sqrt(variance / n) }
}

const sum = (values: number[], from: number) => { let s = 0; for (let i = from; i < values.length; i++) s += values[i]; return s }

// Une flotte : chauffe retenue = la plus longue des réplications, appliquée à toutes ; mesures après cette chauffe.
export function analyzeFleet(reps: Replication[]): FleetResult {
  const cuts = reps.map((r) => mser5(r.served)), window = WINDOW_STEPS * DT
  const start = Math.max(...cuts.map((c) => c.windows))
  // Chauffe couvrant toute une série (série trop courte) : aucune fenêtre mesurée, mesures indéfinies, chauffe non détectée.
  const measured = Math.min(...reps.map((r) => r.served.length)) - start > 0
  const throughput = reps.map((r) => measured ? sum(r.served, start) / ((r.served.length - start) * window) * 3600 : NaN)
  const lostRatio = reps.map((r) => { const free = sum(r.free, start); return free ? sum(r.lost, start) / free : NaN }) // aucun trajet terminé : indéfini, pas 0
  const fleet = reps[0].fleet, robotSteps = (r: Replication) => (r.served.length - start) * WINDOW_STEPS * fleet
  // Cycle moyen : réplications sans cycle terminé après la chauffe écartées (leur nombre est rendu), pas toute la moyenne.
  const cycles = reps.flatMap((r) => { const n = sum(r.cycles, start); return n ? [sum(r.cycleSteps, start) * DT / n] : [] })
  const hasStations = reps.every((r) => Array.isArray(r.stationBusy) && r.stationBusy.length === r.served.length && typeof r.stations === 'number' && r.stations > 0)
  return { configuration: reps[0].configuration, fleet, warmupSeconds: start * window, detected: measured && cuts.every((c) => c.detected),
    replicationWarmupSeconds: cuts.map((c) => c.windows * window), throughput, lostRatio,
    meanThroughput: interval(throughput), meanLostRatio: interval(lostRatio),
    perRobot: interval(throughput.map((t) => t / fleet)),
    // Cycles terminés après la chauffe, durée entière comprise (un cycle commencé pendant la chauffe compte en entier).
    // Moins de deux réplications valides : demi-largeur indéfinie ; aucune : moyenne indéfinie.
    cycleSeconds: cycles.length ? interval(cycles) : { mean: NaN, half: NaN }, cycleReplications: cycles.length,
    lostShare: interval(reps.map((r) => measured ? sum(r.lost, start) / robotSteps(r) : NaN)),
    idleShare: interval(reps.map((r) => measured ? sum(r.idle, start) / robotSteps(r) : NaN)),
    workShare: interval(reps.map((r) => measured ? 1 - (sum(r.lost, start) + sum(r.idle, start)) / robotSteps(r) : NaN)),
    ...(hasStations ? { stationOccupancy: interval(reps.map((r) => measured ? sum(r.stationBusy!, start) / ((r.served.length - start) * WINDOW_STEPS * r.stations!) : NaN)) } : {}),
    seeds: reps.map((r) => r.seed) }
}

// Débit maximal mesuré d'une configuration : la plus haute moyenne parmi ses flottes à chauffe détectée.
// Le maximum de moyennes bruitées est biaisé vers le haut : l'intervalle de cette flotte l'accompagne.
export function peak(results: FleetResult[]): FleetResult | undefined {
  let best: FleetResult | undefined
  for (const r of results) if (r.detected && (!best || r.meanThroughput.mean > best.meanThroughput.mean)) best = r
  return best
}

// Front de Pareto : plus d'emplacements, moins d'emprise, plus de débit. Sans débit mesuré : hors front.
export function pareto(points: { slots: number; area: number; throughput: number }[]): boolean[] {
  return points.map((a, i) => Number.isFinite(a.throughput) && !points.some((b, j) => j !== i && Number.isFinite(b.throughput) &&
    b.slots >= a.slots && b.area <= a.area && b.throughput >= a.throughput &&
    (b.slots > a.slots || b.area < a.area || b.throughput > a.throughput)))
}

// Gain marginal entre deux flottes testées consécutives d'une configuration : (débit(b) − débit(a)) / (b − a),
// en bacs/h par robot ajouté. Différences appariées par graine (mêmes graines pour toutes les flottes, ordre
// quelconque) : IC 95 % de Student sur les R différences. Chauffe non détectée d'un côté : pas de gain calculé.
// Graines différentes ou répétées (d'un côté comme de l'autre) : erreur, jamais d'appariement par position.
export type Marginal = { configuration: number; from: number; to: number; gain: Interval }
export function marginalGains(results: FleetResult[]): Marginal[] {
  const out: Marginal[] = []
  for (const c of [...new Set(results.map((r) => r.configuration))]) {
    const sorted = results.filter((r) => r.configuration === c).sort((a, b) => a.fleet - b.fleet)
    for (let i = 1; i < sorted.length; i++) {
      const a = sorted[i - 1], b = sorted[i]
      if (!a.detected || !b.detected) continue
      const index = new Map(a.seeds.map((seed, k) => [seed, k]))
      if (a.seeds.length !== b.seeds.length || index.size !== a.seeds.length || new Set(b.seeds).size !== b.seeds.length || b.seeds.some((seed) => !index.has(seed))) {
        throw new RangeError(`Graines différentes entre ${a.fleet} et ${b.fleet} robots : gain marginal apparié impossible.`)
      }
      out.push({ configuration: c, from: a.fleet, to: b.fleet, gain: interval(b.seeds.map((seed, k) => (b.throughput[k] - a.throughput[index.get(seed)!]) / (b.fleet - a.fleet))) })
    }
  }
  return out
}

// Tableau à plat d'une campagne pour un tableur français : point-virgule séparateur, virgule décimale.
// Flotte à chauffe non détectée : mesures laissées vides (jamais 0). Texte entre guillemets s'il contient ; " \r ou \n,
// et préfixé d'une apostrophe s'il commence par = + - @ tabulation ou retour chariot (pas d'exécution de formule à l'ouverture).
export type CsvOptions = { includeDetails?: boolean; parameter?: string; values?: string[] }

export function resultsCsv(names: string[], results: FleetResult[], replications: number, options?: CsvOptions): string {
  const gains = marginalGains(results)
  const details = Boolean(options?.includeDetails || options?.parameter)
  const cols = ['configuration', 'robots', 'replications', 'chauffe_detectee', 'chauffe_s', 'debit_bacs_h', 'debit_ic95',
    'debit_par_robot', 'debit_par_robot_ic95', 'gain_marginal_par_robot', 'gain_marginal_ic95', 'cycle_moyen_s', 'cycle_moyen_ic95',
    'temps_perdu_sur_trajet_libre', 'temps_perdu_ic95', 'part_temps_robot_perdu', 'part_temps_robot_perdu_ic95',
    'part_temps_robot_sans_tache', 'part_temps_robot_sans_tache_ic95', 'cycle_replications',
    ...(details ? ['part_temps_robot_travail', 'part_temps_robot_travail_ic95', 'occupation_stations', 'occupation_stations_ic95'] : []),
    ...(options?.parameter ? ['parametre', 'valeur'] : [])]
  const cell = (v: number) => Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6).replace('.', ',') : ''
  const pair = (i?: Interval) => i ? [cell(i.mean), cell(i.half)] : ['', '']
  const text = (raw: string) => { const v = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw; return /[";\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v }
  const rows = results.map((r) => {
    const g = gains.find((m) => m.configuration === r.configuration && m.to === r.fleet)
    const extraMeasures = details ? (r.detected ? [...pair(r.workShare), ...pair(r.stationOccupancy)] : ['', '', '', '']) : []
    const sweepCols = options?.parameter ? [text(options.parameter), text(options.values?.[r.configuration] ?? '')] : []
    const measures = r.detected ? [...pair(r.meanThroughput), ...pair(r.perRobot), ...(g ? pair(g.gain) : ['', '']), ...pair(r.cycleSeconds),
      ...pair(r.meanLostRatio), ...pair(r.lostShare), ...pair(r.idleShare), r.cycleReplications] : Array(15).fill('')
    return [text(names[r.configuration]), r.fleet, replications, r.detected, r.detected ? cell(r.warmupSeconds) : '', ...measures, ...extraMeasures, ...sweepCols].join(';')
  })
  return [cols.join(';'), ...rows].join('\n') + '\n'
}
