// Banc d'essai (étape A) : 2 ou 3 plans enregistrés comparés selon un même protocole.
// Règles seules ; la campagne elle-même reste celle de campaign.ts (runCampaign, Worker).
import { DEFAULT_CONTROL, type Control } from './control.ts'
import { footprint, storageSlots, type Layout } from './layout.ts'
import { pareto, validateCampaign, type Base, type CampaignParams, type Configuration } from './campaign.ts'

type Method = Control['method']
// Carte de plan : plan, méthode de pilotage retenue à l'enregistrement, flotte du run d'origine (indicative).
export type BenchCard = { name: string; layout: Layout; method?: Method; count?: number }
export type Protocol = { fleets: number[]; replications: number; seconds: number; seed: number }

export const METHODS: Record<Method, string> = { whole: 'Trajet entier', window: 'Fenêtre glissante', rhcr: 'RHCR priorisé' }

// Pilotage d'une carte dans la campagne : trajet entier = pilotage par défaut des campagnes (aucun objet,
// résultats identiques aux campagnes antérieures) ; sinon horizon allongé pour couvrir une traversée de gaine.
export function cardControl(card: BenchCard): Control | undefined {
  const method = card.method ?? 'whole'
  if (method === 'whole') return undefined
  return { ...DEFAULT_CONTROL, method, horizon: Math.max(DEFAULT_CONTROL.horizon, Math.ceil((card.layout.liftSteps ?? 5) / 5)) }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const controlKey = (c: Control | undefined) => c ?? DEFAULT_CONTROL

// Ce qui varie entre les configurations comparées : plan, pilotage ; la flotte est l'axe commun de la campagne.
export function variations(configurations: Configuration[]) {
  const first = configurations[0]
  return {
    plan: configurations.some((c) => !same(c.layout, first.layout)),
    control: configurations.some((c) => !same(controlKey(c.control), controlKey(first.control))),
  }
}

// Configurations d'une campagne de banc : une par carte, même protocole pour toutes ; refuse ce qui ne compare rien.
export function benchParams(cards: BenchCard[], protocol: Protocol, base: Base | null): CampaignParams {
  if (cards.length < 2 || cards.length > 3) throw new RangeError('Choisir 2 ou 3 plans à comparer.')
  const configurations: Configuration[] = cards.map((c) => {
    const control = cardControl(c)
    return control ? { name: c.name, layout: c.layout, control } : { name: c.name, layout: c.layout }
  })
  const v = variations(configurations)
  if (!v.plan && !v.control) throw new RangeError('Plans et pilotages identiques : rien ne varie entre ces cartes.')
  const params: CampaignParams = { configurations, base, ...protocol }
  validateCampaign(params)
  return params
}

// Front capacité/débit : Pareto sur les emplacements (plus) et le débit maximal mesuré (plus), emprise ignorée
// (donnée à côté) ; même règle que pareto(), sans débit mesuré : hors front.
export function capacityFront(points: { slots: number; throughput: number }[]): boolean[] {
  return pareto(points.map((p) => ({ slots: p.slots, area: 0, throughput: p.throughput })))
}

// Description courte d'une carte : ce qui la distingue des autres se lit en comparant ces lignes.
export function cardFacts(card: BenchCard) {
  return { slots: storageSlots(card.layout), area: footprint(card.layout), size: `${card.layout.width} × ${card.layout.depth}`,
    levels: card.layout.levels, profile: card.layout.profile ?? 'skypod', generation: card.layout.generation ?? '2025+',
    method: card.method ?? 'whole', count: card.count }
}
