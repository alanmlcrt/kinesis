// Candidats du Lab : 1 à 3 plans enregistrés sous la demande commune d'un cahier des charges.
import { binCount, footprint, storageSlots, validateDemand, validateLayout, type Layout } from './layout.ts'
import { DEFAULT_CONTROL, type Control } from './control.ts'
import type { DemandSettings } from './demand.ts'

type Method = Control['method']
// Pilotage par défaut de la technologie : trajet entier en Classique et Lifts (fenêtre, RHCR, cession s'y figent,
// campagne du 20 octobre), RHCR ailleurs.
export const defaultMethod = (layout: Layout): Method => layout.generation === 'classic' || layout.profile === 'lifts' ? 'whole' : 'rhcr'
export const controlFor = (layout: Layout, method: Method): Control =>
  ({ ...DEFAULT_CONTROL, method, horizon: Math.max(DEFAULT_CONTROL.horizon, (layout.liftSteps ?? 5) / 5) })

// Cahier minimal : demande commune (le regroupement et les plafonds restent au candidat),
// stock à loger (emplacements) et surface max (cases), facultatifs.
export type Brief = Omit<DemandSettings, 'grouping' | 'caps'> & { stock?: number; surface?: number }
export type Candidate = { name: string; layout: Layout; method: Method }
export type Prepared = { name: string; layout: Layout; control: Control } | { name: string; reason: string }

export function prepareCandidates(brief: Brief, candidates: Candidate[]): Prepared[] {
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > 3) throw new RangeError('Choisir 1 à 3 candidats.')
  const names = candidates.map((c) => String(c?.name ?? '').trim())
  if (names.some((n) => !n) || new Set(names).size !== names.length) throw new RangeError('Chaque candidat doit avoir un nom, différent des autres.')
  const { profile, references, hot, share, queue, stock, surface } = brief ?? {} as Brief
  const demand: DemandSettings = { profile, references, hot, share, queue }
  validateDemand(demand)
  for (const value of [stock, surface]) if (value !== undefined && (!Number.isInteger(value) || value < 1)) throw new RangeError('Stock à loger et surface max : entiers positifs.')
  return candidates.map(({ layout, method }, i) => {
    const name = names[i]
    const slots = storageSlots(layout), area = footprint(layout), bins = binCount(layout)
    if (stock !== undefined && slots < stock) return { name, reason: `${slots} emplacements pour ${stock} à loger` }
    if (surface !== undefined && area > surface) return { name, reason: `emprise de ${area} cases pour ${surface} au plus` }
    if (bins < references) return { name, reason: `${bins} bacs pour ${references} références` }
    const { grouping, caps } = layout.demand ?? {}
    const plan: Layout = { ...layout, demand: { ...demand, ...(grouping ? { grouping } : {}), ...(caps ? { caps: [...caps] } : {}) } }
    validateLayout(plan)
    return { name, layout: plan, control: controlFor(plan, method) }
  })
}

// Variantes dans le Lab : un plan enregistré décliné sur un paramètre, 2 ou 3 valeurs, sans rien enregistrer dans Concevoir.
// Valeurs en texte (saisie et cahier) ; bornes de niveaux et de remplissage vérifiées par validateLayout dans prepareCandidates.
export type VaryKey = 'levels' | 'fill' | 'storage' | 'grouping' | 'method' | 'liftSteps'
export type Vary = { key: VaryKey; values: string[] }
export const VARY: Record<VaryKey, { label: string; options?: [string, string][]; name: (v: string) => string }> = {
  liftSteps: { label: 'Durée d’ascenseur par niveau (pas de 0,1 s)', name: (v) => `${Number(v) / 10} s par niveau` },
  levels: { label: 'Niveaux', name: (v) => `${v} niveau${Number(v) > 1 ? 'x' : ''}` },
  fill: { label: 'Remplissage (%)', name: (v) => `${v} %` },
  storage: { label: 'Rangement', options: [['random', 'Aléatoire'], ['near-station', 'Près des stations'], ['by-article', 'Par référence'], ['abc', 'Par popularité']], name: (v) => VARY.storage.options!.find(([k]) => k === v)![1] },
  grouping: { label: 'Regroupement', options: [['line', 'Une ligne par visite'], ['batch', 'Batch par référence']], name: (v) => VARY.grouping.options!.find(([k]) => k === v)![1] },
  method: { label: 'Pilotage', options: [['whole', 'Trajet entier'], ['window', 'Fenêtre'], ['rhcr', 'RHCR'], ['yield', 'Cession']], name: (v) => VARY.method.options!.find(([k]) => k === v)![1] },
}

export function variationKeys(base: Candidate): VaryKey[] {
  return (Object.keys(VARY) as VaryKey[]).filter(key => (key !== 'method' || defaultMethod(base.layout) !== 'whole')
    && (key !== 'liftSteps' || base.layout.profile === 'lifts'))
}

export function baseVariationValue(base: Candidate, key: VaryKey): string {
  const value = key === 'method' ? base.method : key === 'grouping' ? base.layout.demand?.grouping ?? 'line' : base.layout[key]
  return VARY[key].name(String(value))
}

export function variants(base: Candidate, vary: Vary): Candidate[] {
  const spec = VARY[vary?.key], values = vary?.values
  if (!spec) throw new RangeError('Paramètre à faire varier inconnu.')
  if (!Array.isArray(values) || values.length < 2 || values.length > 3 || new Set(values).size !== values.length) throw new RangeError('Faire varier : 2 ou 3 valeurs différentes.')
  return values.map((v) => {
    if (spec.options ? !spec.options.some(([k]) => k === v) : !/^\d+$/.test(v)) throw new RangeError(`${spec.label} : valeur « ${v} » invalide.`)
    const layout = structuredClone(base.layout)
    let method = base.method
    if (vary.key === 'levels' || vary.key === 'fill' || vary.key === 'liftSteps') layout[vary.key] = Number(v)
    if (vary.key === 'storage') layout.storage = v as Layout['storage']
    if (vary.key === 'grouping') layout.demand = { ...layout.demand!, grouping: v as 'line' | 'batch' }
    if (vary.key === 'method') {
      if (v !== 'whole' && defaultMethod(layout) === 'whole') throw new RangeError('Classique et Lifts : trajet entier seul (fenêtre, RHCR et cession s’y figent).')
      method = v as Method
    }
    return { name: `${base.name} · ${spec.name(v)}`, layout, method }
  })
}
