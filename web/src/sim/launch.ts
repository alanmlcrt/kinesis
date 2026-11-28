// Lancement du Lab : ordonnancement des réplications et verdict (protocole : experiment-protocol, section Lab).
// Pur : budget épuisé et vitesse arrivent en paramètres, aucune horloge ici.
import { analyzeFleet, interval, replicationSeeds, type Interval, type Replication } from './campaign.ts'
import { converge, linesPerHour, MIN_REPLICATIONS, type Decision } from './convergence.ts'

export type Job = { configuration: number; fleet: number; seed: number }
// configuration = rang du candidat ; objective (lignes/h) ou fleet (robots fixés), jamais les deux ; aucun des deux :
// capacité maximale (flottes au pas de 10 % de la capacité jusqu'au plateau 7d, robots retenus = saturation, à un pas près ;
// au pas d'un robot, aucun plan 48 × 32 n'atteint son plateau en 10 min, docs/bmad/lab-max-10min.jsonl).
// large : grand plan par candidat (largePlan), plage bornée par l'objectif ; secondsPerRobot : sonde du lancement, pour le partage.
export type Launch = {
  capacities: number[]; large: boolean[]; secondsPerRobot: number[]; objective?: number; fleet?: number; fleetSizes?: number[]; seed: number
  results: Replication[]; pending: Job[]; exhausted: boolean
}
export type Point = { fleet: number; decision: Decision }
// reason : pourquoi aucune flotte retenue (budget épuisé, capacité atteinte, plateau sous l'objectif) ; null sinon ou en cours.
// peak : capacité maximale seulement, flotte convergée de plus forte moyenne (repère descriptif, comme la saturation).
export type CandidateVerdict = { retained: number | null; reason: 'budget' | 'capacity' | 'plateau' | null; done: boolean; saturation: number | null; points: Point[]; peak?: number }
export type Verdict = { candidates: CandidateVerdict[]; order: number[]; equivalent: [number, number][] }

export function validateFleetSizes(sizes: number[], capacity = Infinity): void {
  if (!Array.isArray(sizes) || sizes.length < 2 || sizes.length > 10 ||
      sizes.some((n, i) => !Number.isSafeInteger(n) || n < 1 || n > capacity || (i > 0 && n <= sizes[i - 1]))) {
    throw new RangeError('Saisir 2 à 10 nombres de robots distincts, dans la capacité de chaque plan.')
  }
}

export function validateLaunch(l: Launch): void {
  const n = l.capacities.length
  if (n < 1 || n > 9 || l.large.length !== n || l.secondsPerRobot.length !== n) throw new RangeError('Choisir 1 à 9 candidats.')
  if (!l.secondsPerRobot.every((s) => Number.isFinite(s) && s > 0)) throw new RangeError('Vitesse de sonde positive.')
  if (!l.capacities.every((c) => Number.isInteger(c) && c >= 1)) throw new RangeError('Capacité : entier ≥ 1.')
  if (l.fleetSizes !== undefined) {
    validateFleetSizes(l.fleetSizes, Math.min(...l.capacities))
    if (l.objective !== undefined || l.fleet !== undefined) throw new RangeError('Choisir une seule question.')
  }
  if (l.objective !== undefined && l.fleet !== undefined) throw new RangeError('Un objectif ou un nombre de robots, pas les deux.')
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
// grid : flottes possibles dans l'ordre (capacité maximale) ; consécutives = voisines dans la grille. Sans grid : pas d'un robot.
export function saturation(points: { fleet: number; mean: number }[], follow = 2, grid?: number[]): number | null {
  const sorted = [...points].sort((a, b) => a.fleet - b.fleet), max = Math.max(...sorted.map((p) => p.mean))
  if (!(max > 0)) return null
  const next = (f: number) => grid ? grid[grid.indexOf(f) + 1] : f + 1
  const i = sorted.findIndex((_, k) => sorted.slice(k).every((q, j) => q.mean >= 0.95 * max && (j === 0 || q.fleet === next(sorted[k + j - 1].fleet))))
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
  // Capacité maximale : close si sa borne haute est sous 95 % de la borne basse d'une autre flotte (hors plateau).
  const live = (g: number) => at(l, c, g).filter((r) => r.frozenSince === undefined).sort((a, b) => a.seed - b.seed)
  const ic = (g: number) => live(g).length < MIN_REPLICATIONS ? null : interval(live(g).map(linesPerHour))
  const own = ic(f)
  if (!own) return false
  if (l.objective !== undefined) return own.mean + own.half < l.objective
  if (!maximum(l)) return false
  return fleets(l, c).some((g) => { const o = g !== f ? ic(g) : null; return o !== null && own.mean + own.half < 0.95 * (o.mean - o.half) })
}
const maximum = (l: Launch) => l.objective === undefined && l.fleet === undefined && l.fleetSizes === undefined
// Grille de la capacité maximale : pas de 10 % de la capacité (au moins 1 robot), capacité comprise.
const grid = (l: Launch, c: number) => { const cap = l.capacities[c], s = Math.max(1, Math.ceil(cap / 10))
  return [...Array.from({ length: Math.floor(cap / s) }, (_, i) => (i + 1) * s).filter((f) => f < cap), cap] }
const opened = (l: Launch, c: number) => Math.max(0, ...[...l.results, ...l.pending].filter((r) => r.configuration === c).map((r) => r.fleet))
// Grand plan : seulement sous un objectif (plage bornée par lui) ; en capacité maximale, la plage va au plateau.
const large = (l: Launch, c: number) => l.large[c] && l.objective !== undefined
const follow = (l: Launch, c: number) => maximum(l) ? 2 : Math.max(2, Math.ceil(0.1 * l.capacities[c]))
const fleets = (l: Launch, c: number) => l.fleetSizes ?? (l.fleet !== undefined ? [l.fleet] : maximum(l) ? grid(l, c).filter((f) => f <= opened(l, c))
  : Array.from({ length: opened(l, c) }, (_, i) => i + 1))
const plateau = (l: Launch, c: number) => saturation(plateauPoints(l, c), follow(l, c), maximum(l) ? grid(l, c) : undefined)
// Points pour la saturation : convergés, ou clos sous l'objectif ou hors plateau avec leur moyenne au minimum de réplications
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
  if (l.fleetSizes) {
    const attempts = (f: number) => at(l, c, f).length + pendingAt(l, c, f)
    const remaining = l.fleetSizes.filter(f => !closed(l, c, f) &&
      (attempts(f) < MIN_REPLICATIONS || pendingAt(l, c, f) === 0))
    remaining.sort((a, b) => attempts(a) - attempts(b))
    return remaining.length ? job(remaining[0]) : null
  }
  // Grand plan : rien au-dessus de la plus petite flotte qui tient l'objectif (anticipation devenue inutile).
  const top = large(l, c) ? fleets(l, c).find((f) => holds(l, decide(l, c, f))) : undefined
  for (const f of fleets(l, c)) {
    if (top !== undefined && f > top) break
    if (closed(l, c, f)) continue
    const launched = at(l, c, f).length + pendingAt(l, c, f)
    if (launched < MIN_REPLICATIONS || pendingAt(l, c, f) === 0) return job(f)
  }
  if (l.fleet !== undefined) return null
  const next = maximum(l) ? grid(l, c).find((f) => f > opened(l, c)) ?? Infinity : opened(l, c) + 1
  if (next > l.capacities[c]) return null
  if (top !== undefined) return null
  if (!large(l, c) && plateau(l, c) !== null) return null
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
    const sat = l.fleetSizes || large(l, c) ? null : plateau(l, c), max = maximum(l)
    const r = l.fleetSizes || l.fleet !== undefined ? null : max ? sat : retained(l, c), done = r !== null || (l.pending.every((j) => j.configuration !== c) && candidateJob(l, c) === null)
    const reason = r !== null || ((l.fleetSizes || l.fleet !== undefined) && done) ? null : done ? (sat !== null ? 'plateau' : 'capacity') : l.exhausted ? 'budget' : null
    const points = fleets(l, c).map((f) => ({ fleet: f, decision: decide(l, c, f) }))
    const best = points.reduce<Point | null>((b, p) => p.decision.state === 'converged' && (!b || p.decision.mean > (b.decision as { mean: number }).mean) ? p : b, null)
    return { retained: r, reason, done, saturation: sat, points, ...(max && best ? { peak: best.fleet } : {}) }
  })
  const equivalent: [number, number][] = []
  let order: number[]
  if (l.objective === undefined) {
    // Robots fixés : le point unique ; capacité maximale : le pic, rangé seulement plage close (plateau ou capacité du plan).
    const mean = (c: number) => { const v = candidates[c], p = l.fleet !== undefined ? v.points[0] : v.done ? v.points.find((q) => q.fleet === v.peak) : undefined
      return p?.decision.state === 'converged' ? p.decision : null }
    order = candidates.map((_, c) => c).filter((c) => mean(c)).sort((a, b) => mean(b)!.mean - mean(a)!.mean || a - b)
    for (let i = 0; i < order.length; i++) for (let j = i + 1; j < order.length; j++) {
      const a = mean(order[i])!, b = mean(order[j])!
      if (a.mean - a.half <= b.mean + b.half && b.mean - b.half <= a.mean + a.half) equivalent.push([Math.min(order[i], order[j]), Math.max(order[i], order[j])])
    }
  } else order = candidates.map((_, c) => c).filter((c) => candidates[c].retained !== null).sort((a, b) => candidates[a].retained! - candidates[b].retained! || a - b)
  return { candidates, order, equivalent }
}

// Influence (Analyser, exploration) : écart relatif de lignes/h de chaque candidat au candidat 0 (base) à une flotte,
// (m - m0) / m0 ; null si l'un des deux points n'a pas convergé. distinct : IC 95 % disjoints (un chevauchement
// n'établit pas l'équivalence, il dit seulement que l'écart n'est pas distingué).
export type Influence = { delta: number; distinct: boolean } | null
export function influence(v: Verdict, fleet: number): Influence[] {
  const at = (c: number) => { const d = v.candidates[c].points.find((p) => p.fleet === fleet)?.decision; return d?.state === 'converged' ? d : null }
  const base = at(0)
  return v.candidates.map((_, c) => {
    const d = at(c)
    if (c === 0 || !base || !d || !(base.mean > 0)) return null
    return { delta: (d.mean - base.mean) / base.mean, distinct: d.mean - d.half > base.mean + base.half || d.mean + d.half < base.mean - base.half }
  })
}

// Mesures d'un point convergé affichées par Analyser (experiment-protocol, section Lab) : lignes/h (critère de convergence),
// lignes/h par robot (même IC divisé par la flotte, exact) et temps perdu en durée complète sur les mêmes réplications
// non figées (descriptif, sans critère de convergence propre). null sans convergence ; lost null sans séries lost/free.
export type Measures = { lines: Interval; perRobot: Interval; lost: Interval | null }
export function measures(l: Launch, c: number, p: Point): Measures | null {
  if (p.decision.state !== 'converged') return null
  const { mean, half } = p.decision, reps = at(l, c, p.fleet).sort((a, b) => a.seed - b.seed)
  const lost = reps.every((r) => r.lost?.length && r.free?.length) ? analyzeFleet(reps, true).meanLostRatio : null
  return { lines: { mean, half }, perRobot: { mean: mean / p.fleet, half: half / p.fleet }, lost: lost && Number.isFinite(lost.mean) ? lost : null }
}
