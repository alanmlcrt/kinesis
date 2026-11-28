import { DEFAULT_LAYOUT, parseConfiguration, parseLayout, validateDemand, type Configuration, type Layout } from './sim/layout.ts'
import { defaultMethod, VARY, type Brief, type Prepared, type Vary } from './sim/candidates.ts'
import type { Control } from './sim/control.ts'
import { validateFleetSizes, validateLaunch, verdict, type Launch, type Verdict } from './sim/launch.ts'

export const CONFIGURATION_KEY = 'kinesis.configuration.v1'
export function loadConfiguration(): { configuration: Configuration; warning: string } {
  const fallback: Configuration = { version: 1, seed: 1, count: 20, layout: DEFAULT_LAYOUT }
  try {
    const saved = localStorage.getItem(CONFIGURATION_KEY)
    return { configuration: saved ? parseConfiguration(JSON.parse(saved)) : fallback, warning: '' }
  } catch {
    return { configuration: fallback, warning: 'La configuration locale est illisible ou inaccessible. Le plan de démonstration a été chargé ; la sauvegarde existante est conservée.' }
  }
}

export function saveConfiguration(configuration: Configuration): string {
  try {
    const checked = parseConfiguration(configuration)
    localStorage.setItem(CONFIGURATION_KEY, JSON.stringify(checked))
    return ''
  } catch {
    return 'Le plan est appliqué, mais sa sauvegarde locale a échoué. Garder cette page ouverte pour le conserver.'
  }
}

// Plans nommés pour les comparaisons. Une entrée illisible est écartée sans effacer la sauvegarde.
export const PLANS_KEY = 'kinesis.plans.v1'
// method : pilotage enregistré avec le plan ; plan ancien sans pilotage → défaut de sa technologie.
export type NamedPlan = { name: string; layout: Layout; method: Control['method'] }
const METHODS: Control['method'][] = ['whole', 'window', 'rhcr', 'yield']

export function loadPlans(): { plans: NamedPlan[]; warning: string } {
  try {
    const saved = localStorage.getItem(PLANS_KEY)
    const list: unknown = saved ? JSON.parse(saved) : []
    if (!Array.isArray(list)) throw new RangeError()
    const plans: NamedPlan[] = []
    for (const item of list) {
      try {
        const name = String((item as NamedPlan).name).trim()
        const layout = parseLayout((item as NamedPlan).layout), method = (item as NamedPlan).method ?? defaultMethod(layout)
        if (!METHODS.includes(method)) throw new RangeError()
        if (name && name.length <= 40 && !plans.some((p) => p.name === name)) plans.push({ name, layout, method })
      } catch { /* entrée invalide ignorée, signalée ci-dessous */ }
    }
    return { plans, warning: plans.length === list.length ? '' : 'Des plans enregistrés sont illisibles et ont été ignorés.' }
  } catch {
    return { plans: [], warning: 'Les plans enregistrés sont illisibles ou inaccessibles.' }
  }
}

export function savePlans(plans: NamedPlan[]): string {
  try {
    localStorage.setItem(PLANS_KEY, JSON.stringify(plans.map((p) => ({ name: p.name, layout: parseLayout(p.layout), method: p.method }))))
    return ''
  } catch {
    return 'L’enregistrement local des plans a échoué : ils restent disponibles tant que la page est ouverte.'
  }
}

// Lecture d'une liste versionnée : chaque entrée passe par `parse`, une entrée illisible est écartée et signalée,
// la sauvegarde n'est jamais effacée.
function loadList<T>(key: string, parse: (item: unknown) => T, what: string): { items: T[]; warning: string } {
  try {
    const saved = localStorage.getItem(key)
    const list: unknown = saved ? JSON.parse(saved) : []
    if (!Array.isArray(list)) throw new RangeError()
    const items: T[] = []
    for (const item of list) { try { items.push(parse(item)) } catch { /* signalé ci-dessous */ } }
    return { items, warning: items.length === list.length ? '' : `Des ${what} enregistrés sont illisibles et ont été ignorés.` }
  } catch {
    return { items: [], warning: `Les ${what} enregistrés sont illisibles ou inaccessibles.` }
  }
}

// Cahier des charges du Lab : demande commune, objectif en lignes/h OU robots fixés OU aucun des deux (capacité
// maximale), contraintes facultatives, noms des 1 à 3 plans enregistrés choisis comme candidats, ou un seul plan
// décliné en variantes (vary).
export const BRIEFS_KEY = 'kinesis.briefs.v1'
export type SavedBrief = Brief & { name: string; objective?: number; fleet?: number; fleetSizes?: number[]; plans: string[]; vary?: Vary }
const positive = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) >= 1)

export function parseBrief(value: unknown): SavedBrief {
  const b = value as SavedBrief, name = String(b?.name ?? '').trim()
  if (!name || name.length > 40) throw new RangeError('Nom de cahier : 1 à 40 caractères.')
  const { profile, references, hot, share, queue, stock, surface, objective, fleet, fleetSizes, plans, vary } = b
  validateDemand({ profile, references, hot, share, queue })
  if (!positive(stock) || !positive(surface)) throw new RangeError('Stock à loger et surface max : entiers positifs.')
  if (objective !== undefined && fleet !== undefined) throw new RangeError('Un objectif ou un nombre de robots, pas les deux.')
  if (objective !== undefined && !(Number.isFinite(objective) && objective > 0)) throw new RangeError('Objectif en lignes/h positif.')
  if (fleetSizes !== undefined) {
    validateFleetSizes(fleetSizes)
    if (objective !== undefined || fleet !== undefined) throw new RangeError('Choisir une seule question.')
  }
  if (!positive(fleet)) throw new RangeError('Robots fixés : entier positif.')
  if (!Array.isArray(plans) || plans.length < 1 || plans.length > 3 || plans.some((p) => typeof p !== 'string') || new Set(plans).size !== plans.length) throw new RangeError('Choisir 1 à 3 candidats.')
  if (vary !== undefined && (plans.length !== 1 || !VARY[vary?.key] || !Array.isArray(vary.values) || vary.values.length < 2 || vary.values.length > 3 || vary.values.some((v) => typeof v !== 'string'))) throw new RangeError('Variantes : un seul plan, 2 ou 3 valeurs.')
  return { name, profile, references, hot, share, queue, ...(stock !== undefined ? { stock } : {}), ...(surface !== undefined ? { surface } : {}),
    ...(objective !== undefined ? { objective } : fleet !== undefined ? { fleet } : {}), plans: [...plans], ...(fleetSizes ? { fleetSizes: [...fleetSizes] } : {}), ...(vary ? { vary: { key: vary.key, values: [...vary.values] } } : {}) }
}

export function loadBriefs(): { briefs: SavedBrief[]; warning: string } {
  const { items, warning } = loadList(BRIEFS_KEY, parseBrief, 'cahiers')
  return { briefs: items, warning }
}

export function saveBriefs(briefs: SavedBrief[]): string {
  try { localStorage.setItem(BRIEFS_KEY, JSON.stringify(briefs.map(parseBrief))); return '' }
  catch { return 'L’enregistrement local des cahiers a échoué : ils restent disponibles tant que la page est ouverte.' }
}

// Essai du Lab : cahier, candidats (préparés ou éliminés avec motif), lancement (réplications réduites aux champs
// du verdict et des bacs/h), verdict, date, version du code, protocole. Recalculable : verdict(launch) = verdict.
export const TRIALS_KEY = 'kinesis.trials.v1'
export type Trial = {
  brief: SavedBrief; candidates: Prepared[]; launch: Launch; verdict: Verdict; date: string; code: string
  protocol: { seconds: number; budget: number; workers: number }
}

export function parseTrial(value: unknown): Trial {
  const t = value as Trial
  const brief = parseBrief(t?.brief)
  if (!Array.isArray(t.candidates) || t.candidates.length < 1 || t.candidates.length > 9) throw new RangeError()
  const candidates = t.candidates.map((c): Prepared => {
    if ('reason' in c) return { name: String(c.name), reason: String(c.reason) }
    if (!METHODS.includes(c.control?.method)) throw new RangeError()
    return { name: String(c.name), layout: parseLayout(c.layout), control: c.control }
  })
  // Parties concordantes : un rang par candidat simulé, réplications rangées sur ces rangs.
  validateLaunch(t.launch)
  const n = candidates.filter((c) => 'layout' in c).length
  if (t.launch.capacities.length !== n || !Array.isArray(t.launch.results) || !Array.isArray(t.launch.pending)) throw new RangeError()
  if (t.launch.results.some((r) => !Number.isInteger(r?.configuration) || r.configuration < 0 || r.configuration >= n || !Array.isArray(r.lines) || !Array.isArray(r.served))) throw new RangeError()
  if (typeof t.date !== 'string' || typeof t.code !== 'string' || !(t.protocol?.seconds > 0)) throw new RangeError()
  // Verdict recalculé depuis le lancement : le verdict enregistré n'est jamais cru (entrée rejetée si le calcul échoue).
  return { ...t, brief, candidates, verdict: verdict(t.launch) }
}

export function loadTrials(): { trials: Trial[]; warning: string } {
  const { items, warning } = loadList(TRIALS_KEY, parseTrial, 'essais')
  return { trials: items, warning }
}

export function saveTrials(trials: Trial[]): string {
  try { localStorage.setItem(TRIALS_KEY, JSON.stringify(trials)); return '' }
  catch { return 'Stockage du navigateur plein ou refusé : l’essai reste dans le tableau tant que la page est ouverte, et exportable.' }
}
