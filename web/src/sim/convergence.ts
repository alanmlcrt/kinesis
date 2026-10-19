// Convergence d'un point du Lab (candidat × flotte), protocole : experiment-protocol, section Lab.
// Le budget de temps appartient au lancement : il arrive ici en booléen, sans horloge dans sim/.
import { interval, WINDOW_STEPS, type Replication } from './campaign.ts'
import { DT } from './sim.ts'

export const TOLERANCE = 0.05 // demi-largeur de l'IC 95 % rapportée à la moyenne
// Mesurés le 19 octobre (experiment-protocol, section Lab ; journaux docs/bmad/lab-*.jsonl).
export const LAB_SECONDS = 1800 // horizon déclaré : « lignes/h sur la première demi-heure »
export const MIN_REPLICATIONS = 2 // minimum de réplications non figées

export type Decision =
  | { state: 'continue'; n: number; frozen: number }
  | { state: 'converged'; mean: number; half: number; n: number; frozen: number }
  | { state: 'uncertain'; n: number; frozen: number }

// Lignes/h en durée complète : lignes servies sur [0, T] / T.
export function linesPerHour(r: Replication): number {
  return r.lines.reduce((a, v) => a + v, 0) / (r.lines.length * WINDOW_STEPS * DT) * 3600
}

// Bacs/h en durée complète (bacs servis sur [0, T] / T) : secondaire, montré seulement dans Détails.
export function binsPerHour(r: Pick<Replication, 'served'>): number {
  return r.served.reduce((a, v) => a + v, 0) / (r.served.length * WINDOW_STEPS * DT) * 3600
}

// n = réplications non figées ; les figées consomment le budget mais restent hors minimum et hors IC.
export function converge(reps: Replication[], exhausted: boolean, minimum = MIN_REPLICATIONS): Decision {
  if (reps.length === 0) throw new RangeError('Aucune réplication.')
  if (reps.some((r) => r.fleet !== reps[0].fleet || r.configuration !== reps[0].configuration)) throw new RangeError('Réplications de plusieurs points.')
  // Une même durée et une graine par réplication : sinon l'IC mêlerait deux horizons ou compterait un doublon.
  if (reps.some((r) => r.lines.length === 0 || r.lines.length !== reps[0].lines.length)) throw new RangeError('Réplications sans série ou de durées différentes.')
  if (new Set(reps.map((r) => r.seed)).size !== reps.length) throw new RangeError('Graine répétée.')
  if (!Number.isInteger(minimum) || minimum < 2) throw new RangeError('Minimum de réplications : entier ≥ 2.')
  // Rangées par graine : l'ordre de fin des Workers ne change pas la somme flottante.
  const live = reps.filter((r) => r.frozenSince === undefined).sort((a, b) => a.seed - b.seed)
  const n = live.length, frozen = reps.length - n
  if (n >= minimum) {
    const { mean, half } = interval(live.map(linesPerHour))
    if (mean > 0 && half <= TOLERANCE * mean) return { state: 'converged', mean, half, n, frozen }
  }
  return exhausted ? { state: 'uncertain', n, frozen } : { state: 'continue', n, frozen }
}
