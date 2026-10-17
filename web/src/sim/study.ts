// Banc d'essai : un paramètre à la fois autour d'un plan de référence (protocole : experiment-protocol).
// Sol identique pour tous les points (emprise égale) ; mêmes graines partout (nombres aléatoires communs).
import { analyzeFleet, interval, replicationSeeds, validateCampaign, WINDOW_STEPS, type FleetResult, type Replication } from './campaign.ts'
import { DT } from './sim.ts'
import type { Control } from './control.ts'
import { templateLayout, type Architecture, type Layout } from './layout.ts'

export type Factor = 'fleet' | 'method' | 'fill' | 'levels' | 'inlets' | 'technology' | 'aisle' | 'block' | 'stations' | 'plan'
export type Value = number | string
export type Reference = { layout: Layout; fleet: number; control: Control }
export type StudyParams = {
  reference: Reference; factors: { factor: Factor; values: Value[] }[]
  plans: Record<string, Layout>; replications: number; seconds: number; seed: number
  measurement?: 'steady' | 'horizon'
}
export type Point = { factor: Factor | null; value: Value | null; layout: Layout; fleet: number; control: Control }
export const MAX_SIMULATIONS = 600

export const technologyOf = (l: Layout): Architecture => l.profile === 'lifts' || l.profile === 'autostore' ? l.profile : l.generation === 'classic' ? 'classic' : 'skypod'
// Plan généré par technologie : modèle équilibré de Concevoir, à la taille du plan de référence.
const TEMPLATE: Record<Architecture, string> = { skypod: 'skypod-balanced', classic: 'classic-back', lifts: 'lifts-balanced', autostore: 'autostore-grid' }

function generated(ref: Layout, tech: Architecture, tune: { block?: number; aisle?: number } = {}, stations = ref.stations.length): Layout {
  const l = templateLayout(TEMPLATE[tech], ref.width, ref.depth, ref.levels, stations, tune)
  return { ...l, fill: ref.fill, storage: ref.storage, ...(ref.flow ? { flow: ref.flow } : {}), ...(tech === 'lifts' && ref.liftSteps ? { liftSteps: ref.liftSteps } : {}) }
}

// Ce que devient la référence quand un seul paramètre prend une autre valeur.
export function pointOf(ref: Reference, factor: Factor, value: Value, plans: Record<string, Layout> = {}): Point {
  const l = ref.layout, base = { factor, value, layout: l, fleet: ref.fleet, control: ref.control }
  switch (factor) {
    case 'fleet': return { ...base, fleet: value as number }
    case 'method': return { ...base, control: { ...ref.control, method: value as Control['method'] } }
    case 'fill': return { ...base, layout: { ...l, fill: value as number } }
    case 'levels': return { ...base, layout: { ...l, levels: value as number } }
    case 'inlets': {
      // Mêmes stations, k d'entre elles en entrée, réparties régulièrement ; le reste en sortie.
      const n = l.stations.length, k = value as number
      if (!l.flow) throw new RangeError('Entrées : flux entrée/sortie requis.')
      if (!Number.isInteger(k) || k < 1 || k >= n) throw new RangeError(`1 à ${n - 1} entrées sur ${n} stations.`)
      return { ...base, layout: { ...l, stations: l.stations.map((p, i) => ({ ...p, kind: (i * k) % n < k ? 'inbound' : 'outbound' })) } }
    }
    case 'technology': return { ...base, layout: generated(l, value as Architecture) }
    case 'stations': return { ...base, layout: generated(l, technologyOf(l), {}, value as number) }
    case 'aisle': case 'block':
      if (technologyOf(l) === 'autostore') throw new RangeError('Sans allées en AutoStore.')
      return { ...base, layout: generated(l, technologyOf(l), { [factor]: value as number }) }
    case 'plan': {
      const plan = plans[value as string]
      if (!plan) throw new RangeError('Plan introuvable.')
      if (plan.width !== l.width || plan.depth !== l.depth) throw new RangeError('Sol différent de la référence.')
      return { ...base, layout: plan }
    }
  }
}

// Vérifie un point seul (plan, flotte, pilotage) ; message court, affiché sur la valeur refusée.
export function checkPoint(p: Point, protocol = { replications: 2, seconds: 400, seed: 1 }): void {
  validateCampaign({ configurations: [{ name: 'point', layout: p.layout, control: p.control }], base: null, fleets: [p.fleet], ...protocol })
}

const signature = (p: Point) => JSON.stringify([p.layout, p.fleet, p.control])

// Points (référence en premier) et simulations distinctes : une valeur égale à la référence n'est pas recalculée.
export function studyPlan(p: StudyParams) {
  if (p.measurement !== undefined && !['steady', 'horizon'].includes(p.measurement)) throw new RangeError('Mesure inconnue.')
  if (p.seconds % (WINDOW_STEPS * DT) !== 0) throw new RangeError('Durée : choisir un multiple de 10 s (fenêtre de mesure).')
  if (!Array.isArray(p.factors) || p.factors.length < 1) throw new RangeError('Choisir au moins un paramètre.')
  if (new Set(p.factors.map((f) => f.factor)).size !== p.factors.length) throw new RangeError('Paramètre en double.')
  const points: Point[] = [{ factor: null, value: null, ...p.reference }]
  for (const f of p.factors) {
    if (!Array.isArray(f.values) || f.values.length < 2 || new Set(f.values).size !== f.values.length) throw new RangeError('Choisir au moins deux valeurs différentes par paramètre.')
    for (const v of f.values) points.push(pointOf(p.reference, f.factor, v, p.plans))
  }
  const keys: string[] = [], runOf = points.map((point) => {
    const k = signature(point), i = keys.indexOf(k)
    if (i >= 0) return i
    checkPoint(point, p)
    return keys.push(k) - 1
  })
  const runs = keys.map((_, i) => points[runOf.indexOf(i)])
  if (runs.length * p.replications > MAX_SIMULATIONS) throw new RangeError(`${runs.length * p.replications} simulations : ${MAX_SIMULATIONS} au plus.`)
  return { points, runOf, runs, seeds: replicationSeeds(p.seed, p.replications) }
}

export function studyJobs(p: StudyParams) {
  const { runs, seeds } = studyPlan(p)
  return runs.flatMap((r, run) => seeds.map((seed) => ({ run, layout: r.layout, fleet: r.fleet, control: r.control, seed, seconds: p.seconds })))
}

export type Level = { value: Value; result: FleetResult }
export type Effect = { factor: Factor; levels: Level[]; range: number | null; clear: boolean }

// Effet d'un paramètre : écart entre la meilleure et la pire moyenne de ses valeurs (chauffe détectée).
// Net : intervalles à 95 % de ces deux valeurs disjoints. Repère descriptif, sans correction des comparaisons multiples.
export function effectOf(factor: Factor, levels: Level[]): Effect {
  const ok = levels.filter((l) => l.result.detected).map((l) => l.result.meanThroughput)
  if (ok.length < 2 || ok.length !== levels.length) return { factor, levels, range: null, clear: false }
  const best = ok.reduce((a, b) => b.mean > a.mean ? b : a), worst = ok.reduce((a, b) => b.mean < a.mean ? b : a)
  return { factor, levels, range: best.mean - worst.mean, clear: best.mean - best.half > worst.mean + worst.half }
}

export function analyzeStudy(p: StudyParams, replications: Replication[]) {
  const { points, runOf, runs, seeds } = studyPlan(p)
  const results = runs.map((_, run) => {
    const reps = seeds.map((seed) => {
      const found = replications.filter((r) => r.configuration === run && r.seed === seed)
      if (found.length !== 1) throw new RangeError('Réplication manquante ou en double.')
      const r = found[0], windows = p.seconds / (WINDOW_STEPS * DT)
      if (r.fleet !== runs[run].fleet || [r.served, r.lost, r.free].some((series) => series.length !== windows || series.some((v) => !Number.isFinite(v) || v < 0))) {
        throw new RangeError('Série de réplication incompatible avec le protocole.')
      }
      return found[0]
    })
    return analyzeFleet(reps, p.measurement === 'horizon')
  })
  const diagnostics = runs.map((_, run) => {
    const reps = seeds.map((seed) => replications.find((r) => r.configuration === run && r.seed === seed)!)
    const rate = (values: number[]) => values.reduce((a, v) => a + v, 0) / (values.length * WINDOW_STEPS * DT) * 3600
    const first = reps.map((r) => rate(r.served.slice(0, Math.floor(r.served.length / 2))))
    const last = reps.map((r) => rate(r.served.slice(Math.floor(r.served.length / 2))))
    return { first: interval(first), last: interval(last), noOutput: last.filter((v) => v === 0).length }
  })
  let i = 1
  const effects = p.factors.map((f) => effectOf(f.factor, f.values.map((value) => ({ value, result: results[runOf[i++]] }))))
    .sort((a, b) => (b.range ?? -1) - (a.range ?? -1))
  return { points, runOf, runs, seeds, results, diagnostics, reference: results[0], effects }
}
