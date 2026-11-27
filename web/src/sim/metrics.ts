// Mesures descriptives d'un run en cours (un seul run) : répartition de la flotte, points chauds,
// débit glissant. Lecture seule du State ; définitions dans experiment-protocol (« Lecture de la flotte »).
import { createSim, DT, step, type State } from './sim.ts'
import type { Control } from './control.ts'
import type { Layout } from './layout.ts'

// Quantile par interpolation linéaire entre rangs (type 7 de Hyndman et Fan, celui de R et NumPy).
export function quantile(values: number[], p: number): number {
  if (!values.length) return NaN
  const sorted = [...values].sort((a, b) => a - b), rank = (sorted.length - 1) * p, low = Math.floor(rank)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (rank - low)
}

export type FleetStats = {
  robots: number; seconds: number; withoutCycle: number
  cycles: { min: number; median: number; max: number }
  // Parts du temps-robot (robots × durée) : perdu, sans tâche, le reste en travail (trajet libre, manutention, service).
  lostShare: number; idleShare: number; workShare: number
  // Part du temps-station passé en service (0..1) ; indéfinie avant le premier pas.
  stationOccupancy: number
  // Robots les plus gênés : identifiant, secondes perdues, cycles terminés (trois au plus).
  mostLost: { id: number; lostSeconds: number; cycles: number }[]
}

export function fleetStats(s: State): FleetStats {
  const robots = s.robots.length, total = robots * s.tick, cycles = s.robots.map((r) => r.returns)
  const lost = s.robots.reduce((n, r) => n + r.lostSteps, 0), idle = s.robots.reduce((n, r) => n + r.idleSteps, 0)
  const undefinedShare = robots ? NaN : 0
  const lostShare = total ? lost / total : undefinedShare, idleShare = total ? idle / total : undefinedShare
  const stationTotal = s.stations.length * s.tick
  return {
    robots, seconds: s.tick * DT, withoutCycle: cycles.filter((c) => c === 0).length,
    // Aucun robot : zéro cycle plutôt que ±Infinity/NaN ; parts indéfinies seulement avant le premier pas d'une flotte.
    cycles: robots ? { min: Math.min(...cycles), median: quantile(cycles, .5), max: Math.max(...cycles) } : { min: 0, median: 0, max: 0 },
    lostShare, idleShare, workShare: total ? 1 - lostShare - idleShare : undefinedShare,
    stationOccupancy: stationTotal ? s.stationBusySteps / stationTotal : (s.stations.length ? NaN : 0),
    mostLost: [...s.robots].filter((r) => r.lostSteps > 0).sort((a, b) => b.lostSteps - a.lostSteps || a.id - b.id).slice(0, 3)
      .map((r) => ({ id: r.id, lostSeconds: r.lostSteps * DT, cycles: r.returns })),
  }
}

// Cases où le plus de temps a été perdu, tous niveaux confondus (niveau 0 = sol), part du total.
export function hotspots(s: State, count = 5): { x: number; z: number; level: number; seconds: number; share: number }[] {
  const cells = s.width * s.depth, total = s.lost.reduce((a, v) => a + v, 0)
  return s.lost.map((v, i) => ({ v, i })).filter((c) => c.v > 0).sort((a, b) => b.v - a.v || a.i - b.i).slice(0, count)
    .map(({ v, i }) => ({ x: i % cells % s.width, z: Math.floor(i % cells / s.width), level: Math.floor(i / cells), seconds: v * DT, share: v / total }))
}

// Débit sur les `horizon` dernières secondes simulées, à partir de relevés (temps, bacs servis cumulés) croissants.
// Null tant que l'historique ne couvre pas tout l'horizon : pas de valeur sur une fenêtre tronquée.
// Null aussi si les temps ne sont pas strictement croissants (historique incohérent) : pas de débit inventé.
export function recentRate(samples: { time: number; served: number }[], horizon: number): number | null {
  const last = samples.at(-1)
  if (!last) return null
  for (let i = 1; i < samples.length; i++) if (!(samples[i].time > samples[i - 1].time)) return null
  let first: { time: number; served: number } | undefined
  for (let i = samples.length - 1; i >= 0; i--) if (last.time - samples[i].time >= horizon) { first = samples[i]; break }
  return first ? (last.served - first.served) * 3600 / (last.time - first.time) : null
}

// Alerte « robots sans cycle » : pas avant qu'un cycle ait pu se terminer. Référence = premier cycle d'un robot
// seul sur le même plan, même pilotage et même graine (cycle à vide, sans aucune gêne) ; alerte au-delà de
// CYCLE_ALERT_FACTOR fois cette durée (files de station et attentes au départ). Repère non calibré.
export const CYCLE_ALERT_FACTOR = 3
export const SOLO_LIMIT_STEPS = 20000 // 2 000 s simulées : au-delà, le robot seul ne boucle pas de cycle
export function soloCycleSeconds(seed: number, layout: Layout, control?: Control): number | null {
  const s = createSim(seed, 1, layout, control)
  while (s.robots[0].returns === 0 && s.tick < SOLO_LIMIT_STEPS) step(s)
  return s.robots[0].returns ? s.tick * DT : null
}
// Secondes simulées à partir desquelles l'alerte peut se déclencher (robot seul sans cycle : après la limite).
export const cycleAlertAfter = (solo: number | null) => CYCLE_ALERT_FACTOR * (solo ?? SOLO_LIMIT_STEPS * DT)
export const cycleAlert = (stats: FleetStats, solo: number | null) => stats.withoutCycle > 0 && stats.seconds >= cycleAlertAfter(solo)
