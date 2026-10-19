// Lancement du Lab : ordonnancement des réplications et verdict (protocole : experiment-protocol, section Lab).
// Pur : budget épuisé et vitesse arrivent en paramètres, aucune horloge ici.
import { interval, replicationSeeds, type Replication } from './campaign.ts'
import { converge, linesPerHour, MIN_REPLICATIONS, type Decision } from './convergence.ts'

export type Job = { configuration: number; fleet: number; seed: number }
// configuration = rang du candidat ; objective (lignes/h) ou fleet (robots fixés), jamais les deux.
// large : grand plan par candidat (largePlan), plage bornée par l'objectif ; secondsPerRobot : sonde du lancement, pour le partage.
export type Launch = {
  capacities: number[]; large: boolean[]; secondsPerRobot: number[]; objective?: number; fleet?: number; seed: number
  results: Replication[]; pending: Job[]; exhausted: boolean
}
export type Point = { fleet: number; decision: Decision }
// reason : pourquoi aucune flotte retenue (budget épuisé, capacité atteinte, plateau sous l'objectif) ; null sinon ou en cours.
export type CandidateVerdict = { retained: number | null; reason: 'budget' | 'capacity' | 'plateau' | null; done: boolean; saturation: number | null; points: Point[] }
export type Verdict = { candidates: CandidateVerdict[]; order: number[]; equivalent: [number, number][] }

export function validateLaunch(l: Launch): void {
  const n = l.capacities.length
  if (n < 1 || n > 3 || l.large.length !== n || l.secondsPerRobot.length !== n) throw new RangeError('Choisir 1 à 3 candidats.')
  if (!l.secondsPerRobot.every((s) => Number.isFinite(s) && s > 0)) throw new RangeError('Vitesse de sonde positive.')
  if (!l.capacities.every((c) => Number.isInteger(c) && c >= 1)) throw new RangeError('Capacité : entier ≥ 1.')
  if ((l.objective === undefined) === (l.fleet === undefined)) throw new RangeError('Un objectif ou un nombre de robots, pas les deux.')
  if (l.objective !== undefined && !(Number.isFinite(l.objective) && l.objective > 0)) throw new RangeError('Objectif en lignes/h positif.')
  if (l.fleet !== undefined && !(Number.isInteger(l.fleet) && l.fleet >= 1 && l.capacities.every((c) => l.fleet! <= c))) throw new RangeError('Robots fixés : entier de 1 à la capacité de chaque candidat.')
}

// Plage complète au minimum de réplications, coût supposé proportionnel à la flotte (mesure de cadrage du 19 octobre).
export function largePlan(capacity: number, secondsPerRobot: number, workers: number, budgetSeconds: number, candidates: number): boolean {
  if (![capacity, secondsPerRobot, workers, budgetSeconds, candidates].every((v) => Number.isFinite(v) && v > 0)) throw new RangeError('Paramètres du grand plan positifs.')
  return MIN_REPLICATIONS * secondsPerRobot * capacity * (capacity + 1) / 2 / workers > budgetSeconds / candidates
}

// Critère 7d : plus petite flotte à 95 % du maximum, au moins `follow` flottes plus grandes toutes à 95 %, sur des
// flottes consécutives (une flotte manquante ne compte pas comme tenue). Au pas d'un robot, 2 flottes suivantes ne
// suffisent pas (courbe lente : faux plateau, contrôle réel du 19 octobre) : le lancement en exige 10 % de la capacité.
export function saturation(points: { fleet: number; mean: number }[], follow = 2): number | null {
  const sorted = [...points].sort((a, b) => a.fleet - b.fleet), max = Math.max(...sorted.map((p) => p.mean))
  if (!(max > 0)) return null
  const i = sorted.findIndex((p, k) => sorted.slice(k).every((q, j) => q.mean >= 0.95 * max && q.fleet === p.fleet + j))
  return i >= 0 && sorted.length - i >= follow + 1 ? sorted[i].fleet : null
}

const at = (l: Launch, c: number, f: number) => l.results.filter((r) => r.configuration === c && r.fleet === f)
const pendingAt = (l: Launch, c: number, f: number) => l.pending.filter((j) => j.configuration === c && j.fleet === f).length
const decide = (l: Launch, c: number, f: number): Decision => {
  const reps = at(l, c, f)
  return reps.length ? converge(reps, l.exhausted) : { state: l.exhausted ? 'uncertain' : 'continue', n: 0, frozen: 0 }
}
const holds = (l: Launch, d: Decision) => d.state === 'converged' && l.objective !== undefined && d.mean - d.half > l.objective
function closed(l: Launch, c: number, f: number): boolean {
  if (decide(l, c, f).state === 'converged') return true
  // Flotte qui ne peut pas tenir l'objectif (borne haute sous l'objectif) : close sans converger, dans tous les modes.
  if (l.objective === undefined) return false
  const live = at(l, c, f).filter((r) => r.frozenSince === undefined).sort((a, b) => a.seed - b.seed)
  if (live.length < MIN_REPLICATIONS) return false
  const { mean, half } = interval(live.map(linesPerHour))
  return mean + half < l.objective
}
const opened = (l: Launch, c: number) => Math.max(0, ...[...l.results, ...l.pending].filter((r) => r.configuration === c).map((r) => r.fleet))
const follow = (l: Launch, c: number) => Math.max(2, Math.ceil(0.1 * l.capacities[c]))
const fleets = (l: Launch, c: number) => l.fleet !== undefined ? [l.fleet] : Array.from({ length: opened(l, c) }, (_, i) => i + 1)
// Points pour la saturation : convergés, ou clos sous l'objectif avec leur moyenne au minimum de réplications
// (sinon un plateau sous l'objectif, clos sans converger, ne serait jamais vu). Repère descriptif, comme en 7d.
const plateauPoints = (l: Launch, c: number) => fleets(l, c).flatMap((f) => {
  const d = decide(l, c, f)
  if (d.state === 'converged') return [{ fleet: f, mean: d.mean }]
  if (!closed(l, c, f)) return []
  return [{ fleet: f, mean: interval(at(l, c, f).filter((r) => r.frozenSince === undefined).sort((a, b) => a.seed - b.seed).map(linesPerHour)).mean }]
})
// Plus petite flotte qui tient l'objectif, toutes les plus petites closes.
function retained(l: Launch, c: number): number | null {
  for (const f of fleets(l, c)) { if (holds(l, decide(l, c, f))) return f; if (!closed(l, c, f)) return null }
  return null
}

function candidateJob(l: Launch, c: number): Job | null {
  // Première graine de la suite pas encore utilisée à cette flotte (une réplication retirée ne crée pas de doublon).
  const job = (f: number): Job => {
    const used = new Set([...at(l, c, f), ...l.pending.filter((j) => j.configuration === c && j.fleet === f)].map((r) => r.seed))
    const seeds = replicationSeeds(l.seed, used.size + 1)
    return { configuration: c, fleet: f, seed: seeds.find((s) => !used.has(s))! }
  }
  // Grand plan : rien au-dessus de la plus petite flotte qui tient l'objectif (anticipation devenue inutile).
  const top = l.large[c] ? fleets(l, c).find((f) => holds(l, decide(l, c, f))) : undefined
  for (const f of fleets(l, c)) {
    if (top !== undefined && f > top) break
    if (closed(l, c, f)) continue
    const launched = at(l, c, f).length + pendingAt(l, c, f)
    if (launched < MIN_REPLICATIONS || pendingAt(l, c, f) === 0) return job(f)
  }
  if (l.fleet !== undefined) return null
  const next = opened(l, c) + 1
  if (next > l.capacities[c]) return null
  if (top !== undefined) return null
  if (!l.large[c] && saturation(plateauPoints(l, c), follow(l, c)) !== null) return null
  return job(next)
}

// Prochaine réplication : candidat au plus faible coût lancé estimé (flotte × secondsPerRobot, rang le plus bas à égalité) ;
// le compte de réplications défavoriserait les candidats rapides. null si plus rien à lancer.
export function nextJob(l: Launch): Job | null {
  validateLaunch(l)
  if (l.exhausted) return null
  const cost = (c: number) => [...l.results, ...l.pending].reduce((a, r) => a + (r.configuration === c ? r.fleet : 0), 0) * l.secondsPerRobot[c]
  const order = l.capacities.map((_, c) => c).sort((a, b) => cost(a) - cost(b) || a - b)
  for (const c of order) { const j = candidateJob(l, c); if (j) return j }
  return null
}

export function verdict(l: Launch): Verdict {
  validateLaunch(l)
  const candidates = l.capacities.map((_, c): CandidateVerdict => {
    const r = l.fleet !== undefined ? null : retained(l, c), done = r !== null || (l.pending.every((j) => j.configuration !== c) && candidateJob(l, c) === null)
    const sat = l.large[c] ? null : saturation(plateauPoints(l, c), follow(l, c))
    const reason = r !== null || (l.fleet !== undefined && done) ? null : done ? (sat !== null ? 'plateau' : 'capacity') : l.exhausted ? 'budget' : null
    return { retained: r, reason, done,
      saturation: sat, points: fleets(l, c).map((f) => ({ fleet: f, decision: decide(l, c, f) })) }
  })
  const equivalent: [number, number][] = []
  let order: number[]
  if (l.fleet !== undefined) {
    const mean = (c: number) => { const d = candidates[c].points[0].decision; return d.state === 'converged' ? d : null }
    order = candidates.map((_, c) => c).filter((c) => mean(c)).sort((a, b) => mean(b)!.mean - mean(a)!.mean || a - b)
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const a = mean(order[i])!, b = mean(order[j])!
      if (a.mean - a.half <= b.mean + b.half && b.mean - b.half <= a.mean + a.half) equivalent.push([Math.min(order[i], order[j]), Math.max(order[i], order[j])])
    }
  } else order = candidates.map((_, c) => c).filter((c) => candidates[c].retained !== null).sort((a, b) => candidates[a].retained! - candidates[b].retained! || a - b)
  return { candidates, order, equivalent }
}
