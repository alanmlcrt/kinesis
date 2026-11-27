import { effectiveControl, validateControl, type Control } from './sim/control.ts'
import { DEFAULT_LAYOUT, parseConfiguration, parseLayout, type Configuration, type Layout } from './sim/layout.ts'

type SavedConfiguration = Configuration & { control?: Control }
function parsePilotage(layout: Layout, control?: Control) {
  if (control === undefined) return undefined
  validateControl(control)
  if (layout.profile === 'lifts' && control.method !== 'whole' && control.horizon * 5 < layout.liftSteps!) {
    throw new RangeError('Horizon trop court pour une transition d’ascenseur.')
  }
  return effectiveControl(control)
}

function parseSavedConfiguration(value: unknown): SavedConfiguration {
  const checked = parseConfiguration(value)
  const control = parsePilotage(checked.layout, (value as SavedConfiguration).control)
  return control ? { ...checked, method: control.method, control } : checked
}

export const CONFIGURATION_KEY = 'kinesis.configuration.v1'
export function loadConfiguration(): { configuration: SavedConfiguration; warning: string } {
  const fallback: Configuration = { version: 1, seed: 1, count: 20, layout: DEFAULT_LAYOUT }
  try {
    const saved = localStorage.getItem(CONFIGURATION_KEY)
    return { configuration: saved ? parseSavedConfiguration(JSON.parse(saved)) : fallback, warning: '' }
  } catch {
    return { configuration: fallback, warning: 'La configuration locale est illisible ou inaccessible. Le plan de démonstration a été chargé ; la sauvegarde existante est conservée.' }
  }
}

export function saveConfiguration(configuration: SavedConfiguration): string {
  try {
    const checked = parseSavedConfiguration(configuration)
    localStorage.setItem(CONFIGURATION_KEY, JSON.stringify(checked))
    return ''
  } catch {
    return 'Le plan est appliqué, mais sa sauvegarde locale a échoué. Garder cette page ouverte pour le conserver.'
  }
}

// Plans nommés pour les comparaisons. Une entrée illisible est écartée sans effacer la sauvegarde.
export const PLANS_KEY = 'kinesis.plans.v1'
// method / count : pilotage et flotte du run d'origine (facultatifs, absents des sauvegardes antérieures).
export type NamedPlan = { name: string; layout: Layout; method?: Configuration['method']; count?: number; control?: Control }
const METHODS = ['whole', 'window', 'rhcr']
function parsePlan(item: NamedPlan): NamedPlan {
  const name = String(item.name).trim(), layout = parseLayout(item.layout)
  if (item.method !== undefined && !METHODS.includes(item.method as string)) throw new RangeError('Méthode de pilotage inconnue.')
  if (item.count !== undefined && !(Number.isInteger(item.count) && item.count >= 1)) throw new RangeError('Flotte invalide.')
  const control = parsePilotage(layout, item.control)
  const method = control?.method ?? item.method
  return { name, layout, ...(method ? { method } : {}), ...(control ? { control } : {}), ...(item.count !== undefined ? { count: item.count } : {}) }
}

export function loadPlans(): { plans: NamedPlan[]; warning: string } {
  try {
    const saved = localStorage.getItem(PLANS_KEY)
    const list: unknown = saved ? JSON.parse(saved) : []
    if (!Array.isArray(list)) throw new RangeError()
    const plans: NamedPlan[] = []
    for (const item of list) {
      try {
        const plan = parsePlan(item as NamedPlan)
        if (plan.name && plan.name.length <= 40 && !plans.some((p) => p.name === plan.name)) plans.push(plan)
      } catch { /* entrée invalide ignorée, signalée ci-dessous */ }
    }
    return { plans, warning: plans.length === list.length ? '' : 'Des plans enregistrés sont illisibles et ont été ignorés.' }
  } catch {
    return { plans: [], warning: 'Les plans enregistrés sont illisibles ou inaccessibles.' }
  }
}

export function savePlans(plans: NamedPlan[]): string {
  try {
    localStorage.setItem(PLANS_KEY, JSON.stringify(plans.map(parsePlan)))
    return ''
  } catch {
    return 'L’enregistrement local des plans a échoué : ils restent disponibles tant que la page est ouverte.'
  }
}
