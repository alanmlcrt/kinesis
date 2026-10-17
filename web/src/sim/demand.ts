import { binCount, type Layout } from './layout.ts'

// Demande client : commandes monolignes (une référence) tirées d'un profil, file toujours pleine.
// Profil concentré par défaut, 20 % des références pour 80 % de la demande : hypothèse illustrative.
// grouping : une ligne par visite (défaut) ou batch par référence ; caps[i] : plafond de lignes par visite de la référence i.
export type DemandSettings = { profile: 'uniform' | 'concentrated'; references: number; hot: number; share: number; queue: number; grouping?: 'line' | 'batch'; caps?: number[] }
export const DEFAULT_DEMAND: DemandSettings = { profile: 'concentrated', references: 20, hot: 20, share: 80, queue: 50 }
// rng : état du générateur propre à la demande ; lines : références en attente, ordre d'arrivée ;
// served : lignes servies (fin du service en station, flux et cycle fermé).
export type Demand = { rng: number; generated: number; served: number; lines: number[] }

// Plan sans demande : au plus une référence par bac.
export const demandSettings = (layout: Layout): DemandSettings => layout.demand ?? { ...DEFAULT_DEMAND, references: Math.min(DEFAULT_DEMAND.references, binCount(layout)) }

// Plafond par défaut d'une référence en batch : 3 lignes par visite (décision d'Alan, spec Demande).
export const DEFAULT_CAP = 3
export const capOf = (settings: DemandSettings, reference: number): number => settings.caps?.[reference] ?? DEFAULT_CAP

function random(d: Demand): number {
  let t = (d.rng = (d.rng + 0x6d2b79f5) | 0)
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// Référence 0 = la plus demandée.
function drawLine(d: Demand, { profile, references, hot, share }: DemandSettings): number {
  d.generated++
  const top = Math.max(1, Math.round(hot * references / 100))
  if (profile === 'uniform' || top >= references) return Math.floor(random(d) * references)
  return random(d) < share / 100 ? Math.floor(random(d) * top) : top + Math.floor(random(d) * (references - top))
}

// Mélange constant : la suite ne dépend que de la graine du run, jamais de s.rng (placement, pilotage).
export function createDemand(seed: number, layout: Layout): Demand {
  const settings = demandSettings(layout), d: Demand = { rng: (seed ^ 0x2545f491) | 0, generated: 0, served: 0, lines: [] }
  while (d.lines.length < settings.queue) d.lines.push(drawLine(d, settings))
  return d
}

// Prend la ligne en position index (elle voyage avec le robot) et tire aussitôt sa remplaçante : la file reste pleine.
export function takeLine(d: Demand, layout: Layout, index: number): number {
  if (!Number.isInteger(index) || index < 0 || index >= d.lines.length) throw new RangeError('Ligne de commande inexistante.')
  const [reference] = d.lines.splice(index, 1)
  d.lines.push(drawLine(d, demandSettings(layout)))
  return reference
}
