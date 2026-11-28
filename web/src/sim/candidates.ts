// Candidats du Lab : 1 à 3 plans enregistrés sous la demande commune d'un cahier des charges.
import { binCount, footprint, storageSlots, technologyOf, validateDemand, validateLayout, withTechnology, type Layout, type Technology } from './layout.ts'
import { DEFAULT_CONTROL, type Control } from './control.ts'
import { DEFAULT_DEMAND, type DemandSettings } from './demand.ts'

type Method = Control['method']
// Pilotage par défaut de la technologie : trajet entier en Classique et Lifts (fenêtre, RHCR, cession s'y figent,
// campagne du 20 octobre), RHCR ailleurs.
export const defaultMethod = (layout: Layout): Method => layout.generation === 'classic' || layout.profile === 'lifts' ? 'whole' : 'rhcr'
export const controlFor = (layout: Layout, method: Method): Control =>
  ({ ...DEFAULT_CONTROL, method, horizon: Math.max(DEFAULT_CONTROL.horizon, (layout.liftSteps ?? 5) / 5) })

// Cahier minimal : demande commune (le regroupement et les plafonds restent au candidat),
// stock à loger (emplacements) et surface max (cases), facultatifs.
export type Brief = Omit<DemandSettings, 'grouping' | 'caps'> & { stock?: number; surface?: number }
// profile : profil des commandes propre au candidat, seulement quand il est le facteur étudié (sinon celui du cahier, commun).
export type Candidate = { name: string; layout: Layout; method: Method; profile?: DemandSettings['profile'] }
export type Prepared = { name: string; layout: Layout; control: Control } | { name: string; reason: string }

export function prepareCandidates(brief: Brief, candidates: Candidate[]): Prepared[] {
  if (!Array.isArray(candidates) || candidates.length < 1 || candidates.length > MAX_CANDIDATES) throw new RangeError(`Choisir 1 à ${MAX_CANDIDATES} candidats.`)
  const names = candidates.map((c) => String(c?.name ?? '').trim())
  if (names.some((n) => !n) || new Set(names).size !== names.length) throw new RangeError('Chaque candidat doit avoir un nom, différent des autres.')
  const { profile, references, hot, share, queue, stock, surface } = brief ?? {} as Brief
  const demand: DemandSettings = { profile, references, hot, share, queue }
  validateDemand(demand)
  for (const value of [stock, surface]) if (value !== undefined && (!Number.isInteger(value) || value < 1)) throw new RangeError('Stock à loger et surface max : entiers positifs.')
  return candidates.map(({ layout, method, profile: own }, i) => {
    const name = names[i]
    const slots = storageSlots(layout), area = footprint(layout), bins = binCount(layout)
    if (stock !== undefined && slots < stock) return { name, reason: `${slots} emplacements pour ${stock} à loger` }
    if (surface !== undefined && area > surface) return { name, reason: `emprise de ${area} cases pour ${surface} au plus` }
    if (bins < references) return { name, reason: `${bins} bacs pour ${references} références` }
    const { grouping, caps } = layout.demand ?? {}
    const plan: Layout = { ...layout, demand: { ...demand, ...(own ? { profile: own } : {}), ...(grouping ? { grouping } : {}), ...(caps ? { caps: [...caps] } : {}) } }
    validateLayout(plan)
    return { name, layout: plan, control: controlFor(plan, method) }
  })
}

// Réglages d'un candidat d'Analyser, en texte (pastilles et listes) : appliqués à une grille par configure.
// Libellés et options de rangement, regroupement et pilotage : VARY ; technologie : TECHNOLOGIES.
export type VaryKey = 'levels' | 'fill' | 'storage' | 'grouping' | 'method' | 'liftSteps'
export type Vary = { key: VaryKey; values: string[] }
export const VARY: Record<VaryKey, { label: string; options?: [string, string][]; name: (v: string) => string }> = {
  liftSteps: { label: 'Ascenseur', name: (v) => `${(Number(v) / 10).toLocaleString('fr-FR')} s par niveau` },
  levels: { label: 'Niveaux', name: (v) => `${v} niveau${Number(v) > 1 ? 'x' : ''}` },
  fill: { label: 'Remplissage', name: (v) => `${v} %` },
  storage: { label: 'Rangement', options: [['random', 'Aléatoire'], ['near-station', 'Près des stations'], ['by-article', 'Par référence'], ['abc', 'Par popularité']], name: (v) => VARY.storage.options!.find(([k]) => k === v)![1] },
  grouping: { label: 'Regroupement', options: [['line', 'Une ligne par visite'], ['batch', 'Batch par référence']], name: (v) => VARY.grouping.options!.find(([k]) => k === v)![1] },
  method: { label: 'Pilotage', options: [['whole', 'Trajet entier'], ['window', 'Fenêtre'], ['rhcr', 'RHCR'], ['yield', 'Cession']], name: (v) => VARY.method.options!.find(([k]) => k === v)![1] },
}
export const TECHNOLOGIES: [Technology, string][] = [['skypod', 'Skypod 2025+'], ['classic', 'Skypod classique'], ['lifts', 'Ascenseurs'], ['autostore', 'AutoStore']]
export type Settings = Record<VaryKey, string> & { technology: Technology; profile: DemandSettings['profile'] }
export const PROFILES: [DemandSettings['profile'], string][] = [['concentrated', '20 % des références = 80 %'], ['uniform', 'Uniformes']]
export type ParamKey = keyof Settings
export const MAX_CANDIDATES = 9 // base + 8 valeurs testées : temps de calcul ; graphe détaillé : 3 courbes au plus

// Réglages lus sur un plan (pilotage enregistré avec lui).
export const settingsOf = (layout: Layout, method: Method): Settings => ({ technology: technologyOf(layout), storage: layout.storage,
  grouping: layout.demand?.grouping ?? 'line', profile: layout.demand?.profile ?? 'concentrated', method, levels: String(layout.levels), fill: String(layout.fill), liftSteps: String(layout.liftSteps ?? 15) })

// Grille + réglages -> candidat. Pilotage autre que trajet entier refusé en Classique et Ascenseurs (ils s'y figent).
export function configure(name: string, grid: Layout, s: Settings): Candidate {
  for (const key of ['storage', 'grouping', 'method'] as const) if (!VARY[key].options!.some(([k]) => k === s[key])) throw new RangeError(`${VARY[key].label} : valeur « ${s[key]} » invalide.`)
  for (const key of ['levels', 'fill', 'liftSteps'] as const) if (!/^\d+$/.test(s[key])) throw new RangeError(`${VARY[key].label} : entier attendu.`)
  const layout = withTechnology(grid, s.technology)
  layout.storage = s.storage as Layout['storage']; layout.levels = Number(s.levels); layout.fill = Number(s.fill)
  if (layout.profile === 'lifts') layout.liftSteps = Number(s.liftSteps)
  layout.demand = { ...(layout.demand ?? DEFAULT_DEMAND), grouping: s.grouping as 'line' | 'batch' }
  if (s.method !== 'whole' && defaultMethod(layout) === 'whole') throw new RangeError('Classique et Ascenseurs : trajet entier seul (fenêtre, RHCR et cession s’y figent).')
  if (!PROFILES.some(([k]) => k === s.profile)) throw new RangeError(`Commandes : profil « ${s.profile} » invalide.`)
  validateLayout(layout)
  return { name, layout, method: s.method as Method, profile: s.profile }
}

export const paramLabel = (key: ParamKey) => key === 'technology' ? 'Technologie' : key === 'profile' ? 'Commandes' : VARY[key].label
export const valueLabel = (key: ParamKey, v: string) => key === 'technology' ? TECHNOLOGIES.find(([k]) => k === v)?.[1] ?? v
  : key === 'profile' ? PROFILES.find(([k]) => k === v)?.[1] ?? v : VARY[key].name(v)

// Exploration d'un seul paramètre : un candidat par valeur testée, tous les autres réglages fixés (même grille, mêmes graines).
// Passer en Classique ou Ascenseurs impose le trajet entier : le nom le dit (deux réglages changent).
export function exploration(grid: Layout, fixed: Settings, key: ParamKey, values: string[]): Candidate[] {
  if (!Array.isArray(values) || values.length < 2 || values.length > MAX_CANDIDATES || new Set(values).size !== values.length) throw new RangeError(`Choisir 2 à ${MAX_CANDIDATES} valeurs à tester.`)
  return values.map((v) => {
    const s = { ...fixed, [key]: v } as Settings
    const forced = key === 'technology' && s.method !== 'whole' && defaultMethod(withTechnology(grid, s.technology)) === 'whole'
    if (forced) s.method = 'whole'
    return configure(`${valueLabel(key, v)}${forced ? ' (trajet entier)' : ''}`, grid, s)
  })
}
