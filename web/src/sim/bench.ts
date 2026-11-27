// Banc d'essai et moteur d'expériences paramétriques (Analyser). TypeScript pur, déterministe.
// Règles et construction de variantes seules ; la campagne elle-même reste celle de campaign.ts (runCampaign, Workers).
import { DEFAULT_CONTROL, effectiveControl, validateControl, type Control } from './control.ts'
import { DT, HANDLING_STEPS, LEAD, STATION_QUEUE, STEPS_PER_LEVEL } from './sim.ts'
import { aisleLayout, footprint, layoutMetrics, parseLayout, profileLabel, storageSlots, templateLayout, validateLayout, withProfile, type Architecture, type Layout } from './layout.ts'
import { MAX_SWEEP_CONFIGS, pareto, validateCampaign, type Base, type CampaignParams, type Configuration } from './campaign.ts'
export { MAX_SWEEP_CONFIGS } from './campaign.ts'

type Method = Control['method']
// Carte de plan : plan, méthode ou réglages de pilotage/cadence, flotte du run d'origine (indicative).
export type BenchCard = { name: string; layout: Layout; method?: Method; control?: Partial<Control>; count?: number }
export type Protocol = { fleets: number[]; replications: number; seconds: number; seed: number }

export const METHODS: Record<Method, string> = { whole: 'Trajet entier', window: 'Fenêtre glissante', rhcr: 'RHCR priorisé' }

export type LabCategory = 'structure' | 'control' | 'kinematics'
export type LabParamId =
  | 'levels' | 'stations' | 'fill' | 'storage' | 'architecture' | 'liftSteps'
  | 'method' | 'horizon' | 'replan' | 'stationQueue' | 'lead' | 'budget'
  | 'serviceSteps' | 'handlingSteps' | 'climbSteps'
export type LabValue = number | string

export type LabParamDef = {
  id: LabParamId
  category: LabCategory
  label: string
  unit?: string
  kind: 'int' | 'choice'
  min?: number
  max?: number
  step?: number
  choices?: { value: string; label: string }[]
  defaultValues: LabValue[]
  uncalibrated?: boolean
  note: string
  formatValue: (v: LabValue) => string
}

export const LAB_CATEGORIES: Record<LabCategory, string> = {
  structure: 'Structure & stock',
  control: 'Pilotage & files',
  kinematics: 'Cadence & cinématique',
}

const fmtSec = (steps: LabValue) => `${(Number(steps) * DT).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`
const ARCH_LABELS: Record<Architecture, string> = { skypod: 'Skypod 2025+', classic: 'Skypod classique', lifts: 'Ascenseurs', autostore: 'AutoStore' }
const STORAGE_LABELS: Record<Layout['storage'], string> = { random: 'Aléatoire', 'near-station': 'Près des stations' }

export const LAB_PARAMETERS: readonly LabParamDef[] = [
  { id: 'levels', category: 'structure', label: 'Niveaux de stockage', unit: 'niv.', kind: 'int', min: 1, max: 8, step: 1,
    defaultValues: [2, 4, 6, 8], note: 'Hauteur des rayonnages ou piles : modifie la capacité à emprise égale et le temps vertical.',
    formatValue: (v) => `${v} niv.` },
  { id: 'stations', category: 'structure', label: 'Nombre de stations', unit: 'stat.', kind: 'int', min: 1, max: 12, step: 1,
    defaultValues: [1, 2, 4, 6], note: 'Stations réparties le long des bords de service : déplace le goulot de service et les files.',
    formatValue: (v) => `${v} stat.` },
  { id: 'fill', category: 'structure', label: 'Taux de remplissage', unit: '%', kind: 'int', min: 1, max: 100, step: 5,
    defaultValues: [25, 50, 75, 100], note: 'Part des emplacements occupés au lancement (combiné au mode de rangement).',
    formatValue: (v) => `${v} %` },
  { id: 'storage', category: 'structure', label: 'Rangement initial', kind: 'choice',
    choices: [{ value: 'random', label: 'Aléatoire' }, { value: 'near-station', label: 'Près des stations' }],
    defaultValues: ['random', 'near-station'], note: 'Répartition des bacs lorsque le remplissage est inférieur à 100 %.',
    formatValue: (v) => STORAGE_LABELS[v as Layout['storage']] ?? String(v) },
  { id: 'architecture', category: 'structure', label: 'Architecture / Profil', kind: 'choice',
    choices: (Object.keys(ARCH_LABELS) as Architecture[]).map((value) => ({ value, label: ARCH_LABELS[value] })),
    defaultValues: ['skypod', 'lifts', 'autostore'], note: 'Compare les profils du même moteur à emprise égale (modèles illustratifs non calibrés).',
    formatValue: (v) => ARCH_LABELS[v as Architecture] ?? String(v) },
  { id: 'liftSteps', category: 'structure', label: 'Durée d’ascenseur / niveau', unit: 'pas (0,1 s)', kind: 'int', min: 5, max: 100, step: 5,
    defaultValues: [10, 15, 30, 50], uncalibrated: true, note: 'Profil Ascenseurs uniquement : durée verticale par niveau (multiple de 5 pas = 0,5 s).',
    formatValue: (v) => `${fmtSec(v)}/niv.` },

  { id: 'method', category: 'control', label: 'Méthode de pilotage', kind: 'choice',
    choices: (Object.keys(METHODS) as Method[]).map((value) => ({ value, label: METHODS[value] })),
    defaultValues: ['whole', 'window', 'rhcr'], note: 'Stratégie de réservation au sol : trajet entier, fenêtre glissante ou RHCR priorisé.',
    formatValue: (v) => METHODS[v as Method] ?? String(v) },
  { id: 'horizon', category: 'control', label: 'Horizon de planification (w)', unit: 'créneaux', kind: 'int', min: 2, max: 32, step: 1,
    defaultValues: [4, 8, 16, 24], note: 'Fenêtre ou RHCR : nombre de créneaux de 0,5 s anticipés lors de chaque recherche.',
    formatValue: (v) => `w = ${v}` },
  { id: 'replan', category: 'control', label: 'Pas de replanification RHCR (h)', unit: 'créneaux', kind: 'int', min: 1, max: 32, step: 1,
    defaultValues: [1, 2, 4, 8], uncalibrated: true, note: 'RHCR uniquement : nombre minimal de créneaux (0,5 s) exécutés avant de replanifier (1 ≤ h ≤ w).',
    formatValue: (v) => `h = ${v}` },
  { id: 'stationQueue', category: 'control', label: 'File max par station', unit: 'robots', kind: 'int', min: 1, max: 20, step: 1,
    defaultValues: [1, 2, 4, 8], note: 'Nombre maximal de robots servis ou en route vers une même station (défaut 2).',
    formatValue: (v) => `file ${v}` },
  { id: 'lead', category: 'control', label: 'Avance max entre robots', unit: 'cycles', kind: 'int', min: 0, max: 10, step: 1,
    defaultValues: [0, 1, 3, 6], note: 'Anti-famine : cycles d’avance permis sur le robot le plus lent (0 = barrière stricte, défaut 3).',
    formatValue: (v) => `avance ${v}` },
  { id: 'budget', category: 'control', label: 'Budget par recherche', unit: 'op.', kind: 'int', min: 100, max: 1000000, step: 100,
    defaultValues: [1000, 10000, 100000], note: 'Plafond reproductible d’opérations par appel du solveur (défaut 100 000).',
    formatValue: (v) => `${Number(v).toLocaleString('fr-FR')} op.` },

  { id: 'serviceSteps', category: 'kinematics', label: 'Temps de service en station', unit: 'pas (0,1 s)', kind: 'int', min: 1, max: 300, step: 1,
    defaultValues: [8, 20, 40, 80], uncalibrated: true, note: 'Hypothèse non calibrée : durée d’opération en station (défaut 8 pas = 0,8 s).',
    formatValue: (v) => fmtSec(v) },
  { id: 'handlingSteps', category: 'kinematics', label: 'Temps prise / dépose en rack', unit: 'pas (0,1 s)', kind: 'int', min: 5, max: 60, step: 1,
    defaultValues: [5, 8, 16, 30], uncalibrated: true, note: 'Hypothèse non calibrée : durée d’extraction ou d’insertion d’un bac (défaut 8 pas = 0,8 s).',
    formatValue: (v) => fmtSec(v) },
  { id: 'climbSteps', category: 'kinematics', label: 'Durée verticale (par niveau)', unit: 'pas (0,1 s)', kind: 'int', min: 7, max: 40, step: 1,
    defaultValues: [7, 10, 20, 30], uncalibrated: true, note: 'Hypothèse non calibrée (Skypod / AutoStore) : durée de montée/descente par niveau (défaut 10 pas = 1 s).',
    formatValue: (v) => `${fmtSec(v)}/niv.` },
]

export function labParam(id: LabParamId): LabParamDef {
  const def = LAB_PARAMETERS.find((p) => p.id === id)
  if (!def) throw new RangeError(`Paramètre de laboratoire inconnu : ${String(id)}.`)
  return def
}

// Réduit un Control à sa forme minimale : omet les champs égaux aux défauts du moteur,
// et retourne undefined si tout correspond au trajet entier par défaut (compatibilité campagnes antérieures).
export function compactControl(c?: Partial<Control>): Control | undefined {
  const e = effectiveControl(c)
  const out: Control = { method: e.method, horizon: e.horizon, budget: e.budget }
  if (e.lead !== LEAD) out.lead = e.lead
  if (e.stationQueue !== STATION_QUEUE) out.stationQueue = e.stationQueue
  if (e.method === 'rhcr' && e.replan !== 1) out.replan = e.replan
  if (e.serviceSteps !== HANDLING_STEPS) out.serviceSteps = e.serviceSteps
  if (e.handlingSteps !== HANDLING_STEPS) out.handlingSteps = e.handlingSteps
  if (e.climbSteps !== STEPS_PER_LEVEL) out.climbSteps = e.climbSteps
  if (out.method === DEFAULT_CONTROL.method && out.horizon === DEFAULT_CONTROL.horizon && out.budget === DEFAULT_CONTROL.budget &&
      out.lead === undefined && out.stationQueue === undefined && out.replan === undefined &&
      out.serviceSteps === undefined && out.handlingSteps === undefined && out.climbSteps === undefined) {
    return undefined
  }
  return out
}

// Pilotage d'une carte dans la campagne : trajet entier par défaut = sans objet (résultats identiques aux
// campagnes antérieures) ; sinon horizon allongé au besoin pour couvrir une traversée de gaine d'ascenseur.
export function cardControl(card: BenchCard): Control | undefined {
  const merged: Partial<Control> = { ...(card.method ? { method: card.method } : {}), ...(card.control ?? {}) }
  const compacted = compactControl(merged)
  if (!compacted) return undefined
  if (card.layout.profile === 'lifts' && compacted.method !== 'whole') {
    const minH = Math.ceil((card.layout.liftSteps ?? 5) / 5)
    if (compacted.horizon < minH) compacted.horizon = minH
  }
  return compacted
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const controlKey = (c: Control | undefined) => effectiveControl(c)

// Ce qui varie entre les configurations comparées : plan, pilotage ; la flotte est l'axe commun de la campagne.
export function variations(configurations: Configuration[]) {
  const first = configurations[0]
  return {
    plan: configurations.some((c) => !same(c.layout, first.layout)),
    control: configurations.some((c) => !same(controlKey(c.control), controlKey(first.control))),
  }
}

export function layoutArchitecture(layout: Layout): Architecture {
  if (layout.profile === 'lifts') return 'lifts'
  if (layout.profile === 'autostore') return 'autostore'
  return layout.generation === 'classic' ? 'classic' : 'skypod'
}

// Détail précis des paramètres qui varient entre configurations (pour « Ce qui varie » dans le Lab).
export function variationDetails(configurations: Configuration[]): { param: LabParamId; label: string; values: string[] }[] {
  if (configurations.length < 2) return []
  const out: { param: LabParamId; label: string; values: string[] }[] = []
  const read = (c: Configuration, id: LabParamId): LabValue => {
    const ctrl = effectiveControl(c.control)
    switch (id) {
      case 'levels': return c.layout.levels
      case 'stations': return c.layout.stations.length
      case 'fill': return c.layout.fill
      case 'storage': return c.layout.storage
      case 'architecture': return layoutArchitecture(c.layout)
      case 'liftSteps': return c.layout.liftSteps ?? 0
      case 'method': return ctrl.method
      case 'horizon': return ctrl.horizon
      case 'replan': return ctrl.replan
      case 'stationQueue': return ctrl.stationQueue
      case 'lead': return ctrl.lead
      case 'budget': return ctrl.budget
      case 'serviceSteps': return ctrl.serviceSteps
      case 'handlingSteps': return ctrl.handlingSteps
      case 'climbSteps': return ctrl.climbSteps
    }
  }
  for (const def of LAB_PARAMETERS) {
    if (def.id === 'liftSteps' && configurations.every((c) => c.layout.profile !== 'lifts')) continue
    if (def.id === 'horizon' && configurations.every((c) => effectiveControl(c.control).method === 'whole')) continue
    if (def.id === 'replan' && configurations.every((c) => effectiveControl(c.control).method !== 'rhcr')) continue
    const raw = configurations.map((c) => read(c, def.id))
    if (new Set(raw).size > 1) out.push({ param: def.id, label: def.label, values: raw.map((v) => def.formatValue(v)) })
  }
  return out
}

// Répartit `count` stations sur les bords de service libres (en évitant racks et gaines), puis valide le plan.
export function withStations(layout: Layout, count: number): Layout {
  if (!Number.isInteger(count) || count < 1 || count > 12) throw new RangeError('Choisir 1 à 12 stations.')
  const next = parseLayout(layout)
  const used = new Set<number>()
  for (const p of next.racks) {
    if (next.profile === 'autostore') used.add(p.z * next.width + p.x)
    else for (const dx of [-1, 0, 1]) used.add(p.z * next.width + p.x + dx)
  }
  for (const p of next.lifts ?? []) used.add(p.z * next.width + p.x)
  const freeRow = (z: number) => {
    const xs: number[] = []
    for (let x = 0; x <= next.width - 2; x += 2) if (!used.has(z * next.width + x)) xs.push(x)
    return xs
  }
  const spread = (xs: number[], n: number, z: number) => {
    if (n === 0) return []
    if (xs.length < n) throw new RangeError(`Pas assez d’emplacements libres pour ${count} stations sur ce plan.`)
    if (n === 1) return [{ x: xs[Math.floor((xs.length - 1) / 2)], z }]
    return Array.from({ length: n }, (_, i) => ({ x: xs[Math.round(i * (xs.length - 1) / (n - 1))], z }))
  }
  const bottom = freeRow(next.depth - 2), top = freeRow(0)
  const twoSides = next.stations.some((s) => s.z === 0) && next.stations.some((s) => s.z === next.depth - 2)
  const topCount = Math.max(count - bottom.length, twoSides ? Math.min(top.length, Math.floor(count / 2)) : 0, 0)
  next.stations = [...spread(top, topCount, 0), ...spread(bottom, count - topCount, next.depth - 2)]
  validateLayout(next)
  return next
}

// Convertit un plan vers une autre architecture à emprise égale.
// Pour Skypod classique : conserve les travées si compatibles (x pair, pas ≥ 4), sinon régénère un plan classique
// de même emprise/niveaux/stations/remplissage/rangement et marque `adapted = true`.
export function withArchitecture(layout: Layout, arch: Architecture): { layout: Layout; adapted: boolean } {
  const current = layoutArchitecture(layout)
  if (current === arch) return { layout: parseLayout(layout), adapted: false }
  if (arch !== 'classic') {
    try {
      const next = withProfile(layout, arch)
      delete next.generation
      validateLayout(next)
      return { layout: next, adapted: false }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      const template = { skypod: 'skypod-balanced', lifts: 'lifts-balanced', autostore: 'autostore-grid' }[arch]
      const next = templateLayout(template, layout.width, layout.depth, layout.levels, layout.stations.length)
      return { layout: { ...next, fill: layout.fill, storage: layout.storage }, adapted: true }
    }
  }
  // arch === 'classic'
  try {
    const direct: Layout = { ...withProfile(layout, 'skypod'), generation: 'classic' }
    validateLayout(direct)
    return { layout: direct, adapted: false }
  } catch {
    const twoSides = layout.stations.some((s) => s.z === 0) && layout.stations.some((s) => s.z === layout.depth - 2)
    const sides: 1 | 2 = twoSides && layout.stations.length >= 2 ? 2 : 1
    const rebuilt = aisleLayout({
      width: layout.width, depth: layout.depth, levels: layout.levels,
      block: 2, aisle: 3, cross: 0, front: 2,
      stations: Math.max(sides, layout.stations.length), sides,
      fill: layout.fill, storage: layout.storage, generation: 'classic',
    })
    return { layout: rebuilt, adapted: true }
  }
}

export function applyLabParam(
  base: { layout: Layout; control?: Control },
  param: LabParamId,
  value: LabValue,
): { layout: Layout; control?: Control; label: string; warning?: string } {
  const def = labParam(param)
  let layout = parseLayout(base.layout)
  const ctrl = effectiveControl(base.control)
  let warning: string | undefined

  if (def.kind === 'int') {
    const n = typeof value === 'number' ? value : Number(value)
    if (!Number.isInteger(n) || (def.min !== undefined && n < def.min) || (def.max !== undefined && n > def.max)) {
      throw new RangeError(`${def.label} : valeur entière entre ${def.min} et ${def.max} attendue.`)
    }
    switch (param) {
      case 'levels':
        layout = { ...layout, levels: n }; validateLayout(layout); break
      case 'stations':
        layout = withStations(layout, n); break
      case 'fill':
        layout = { ...layout, fill: n }; validateLayout(layout); break
      case 'liftSteps':
        if (layout.profile !== 'lifts') throw new RangeError('La durée d’ascenseur ne s’applique qu’au profil Ascenseurs.')
        if (n % 5 !== 0) throw new RangeError('Durée d’ascenseur : multiple de 5 pas (0,5 s) requis.')
        layout = { ...layout, liftSteps: n }; validateLayout(layout)
        if (ctrl.method !== 'whole' && ctrl.horizon * 5 < n) {
          ctrl.horizon = Math.ceil(n / 5)
          warning = `Horizon relevé à ${ctrl.horizon} créneaux pour couvrir une transition d’ascenseur de ${fmtSec(n)}.`
        }
        break
      case 'horizon':
        if (ctrl.method === 'whole') throw new RangeError('L’horizon de planification ne s’applique qu’au pilotage Fenêtre glissante ou RHCR priorisé.')
        ctrl.horizon = n
        if (ctrl.method === 'rhcr' && ctrl.replan > n) {
          ctrl.replan = n
          warning = `Pas de replanification réduit à ${n} pour rester ≤ horizon.`
        }
        break
      case 'replan':
        if (ctrl.method !== 'rhcr') throw new RangeError('Le pas de replanification (h) ne s’applique qu’au pilotage RHCR priorisé.')
        if (n > ctrl.horizon) throw new RangeError(`Pas de replanification (${n}) supérieur à l’horizon courant (${ctrl.horizon}).`)
        ctrl.replan = n
        break
      case 'stationQueue': ctrl.stationQueue = n; break
      case 'lead': ctrl.lead = n; break
      case 'budget': ctrl.budget = n; break
      case 'serviceSteps': ctrl.serviceSteps = n; break
      case 'handlingSteps': ctrl.handlingSteps = n; break
      case 'climbSteps':
        if (layout.profile === 'lifts') throw new RangeError('La durée verticale de grimpe ne s’applique pas aux ascenseurs (utiliser la durée d’ascenseur).')
        ctrl.climbSteps = n
        break
    }
  } else {
    const s = String(value)
    if (!def.choices?.some((c) => c.value === s)) throw new RangeError(`${def.label} : valeur « ${s} » inconnue.`)
    switch (param) {
      case 'storage':
        layout = { ...layout, storage: s as Layout['storage'] }; validateLayout(layout)
        if (layout.fill === 100) warning = 'Remplissage à 100 % : le rangement initial n’a d’effet qu’en dessous de 100 % (par ex. 50 %).'
        break
      case 'architecture': {
        const res = withArchitecture(layout, s as Architecture)
        layout = res.layout
        if (res.adapted) warning = `${ARCH_LABELS[s as Architecture]} : implantation régénérée sur la même emprise.`
        if (s === 'classic' && ctrl.method !== 'whole') {
          ctrl.method = 'whole'; ctrl.replan = 1
          warning = (warning ? `${warning} ` : '') + 'Skypod classique : pilotage passé en trajet entier.'
        } else if (s === 'lifts' && ctrl.method !== 'whole' && ctrl.horizon * 5 < (layout.liftSteps ?? 15)) {
          ctrl.horizon = Math.ceil((layout.liftSteps ?? 15) / 5)
        }
        break
      }
      case 'method':
        ctrl.method = s as Method
        if (ctrl.method !== 'rhcr') ctrl.replan = 1
        if (layout.profile === 'lifts' && ctrl.method !== 'whole' && ctrl.horizon * 5 < (layout.liftSteps ?? 15)) {
          ctrl.horizon = Math.ceil((layout.liftSteps ?? 15) / 5)
          warning = `Horizon ajusté à ${ctrl.horizon} créneaux pour les gaines d’ascenseur.`
        }
        break
    }
  }

  const compacted = compactControl(ctrl)
  if (compacted) {
    validateControl(compacted)
    if (layout.profile === 'lifts' && compacted.method !== 'whole' && compacted.horizon * 5 < layout.liftSteps!) {
      throw new RangeError('Horizon trop court pour une transition d’ascenseur.')
    }
  }
  return { layout, ...(compacted ? { control: compacted } : {}), label: def.formatValue(value), ...(warning ? { warning } : {}) }
}

export function compatibleBases(configurations: Configuration[]): Base[] {
  if (configurations.length < 2) return []
  const bases: Base[] = []
  if (new Set(configurations.map((c) => storageSlots(c.layout))).size === 1) bases.push('capacity')
  if (new Set(configurations.map((c) => footprint(c.layout))).size === 1) bases.push('footprint')
  bases.push('pareto')
  return bases
}

export function fleetRange(min: number, max: number, step: number): number[] {
  if (![min, max, step].every(Number.isInteger) || min < 1 || max < min || max > 300 || step < 1) {
    throw new RangeError('Plage de flotte invalide : entiers positifs requis (1–300, pas ≥ 1, min ≤ max).')
  }
  const fleets: number[] = []
  for (let f = min; f <= max; f += step) {
    fleets.push(f)
    if (fleets.length > 12) throw new RangeError('La plage dépasse 12 tailles de flotte : élargir le pas ou réduire l’intervalle.')
  }
  return fleets
}

export type SweepSpec = {
  baseName: string
  baseLayout: Layout
  baseControl?: Control
  param: LabParamId
  values: LabValue[]
}

export type SweepVariantPreview = {
  value: LabValue
  name: string
  valid: boolean
  error?: string
  warning?: string
  layout?: Layout
  control?: Control
  slots?: number
  area?: number
  freeShare?: number
  bays?: number
}

export type SweepPreview = {
  param: LabParamDef
  variants: SweepVariantPreview[]
  compatibleBases: Base[]
  maxFleet: number
  warnings: string[]
  error?: string
}

export function previewSweep(spec: SweepSpec): SweepPreview {
  const param = labParam(spec.param)
  const warnings: string[] = []
  const variants: SweepVariantPreview[] = []
  const seenKeys = new Set<string>()
  let error: string | undefined

  if (!Array.isArray(spec.values) || spec.values.length < 2 || spec.values.length > MAX_SWEEP_CONFIGS) {
    error = `Choisir 2 à ${MAX_SWEEP_CONFIGS} valeurs distinctes pour ${param.label}.`
  }

  for (const value of spec.values ?? []) {
    const key = String(value)
    if (seenKeys.has(key)) {
      variants.push({ value, name: param.formatValue(value), valid: false, error: `Valeur « ${param.formatValue(value)} » en double.` })
      continue
    }
    seenKeys.add(key)
    try {
      const built = applyLabParam({ layout: spec.baseLayout, control: spec.baseControl }, spec.param, value)
      const m = layoutMetrics(built.layout)
      if (built.warning && !warnings.includes(built.warning)) warnings.push(built.warning)
      variants.push({
        value, name: built.label, valid: true, layout: built.layout, ...(built.control ? { control: built.control } : {}),
        slots: m.slots, area: m.area, freeShare: m.freeShare, bays: m.fleet, ...(built.warning ? { warning: built.warning } : {}),
      })
    } catch (e) {
      variants.push({ value, name: param.formatValue(value), valid: false, error: (e as Error).message })
    }
  }

  if (param.uncalibrated) {
    warnings.push('Paramètre de simulation non calibré : résultats illustratifs, sans prétention de calibration industrielle.')
  }

  const validConfigs: Configuration[] = variants.filter((v) => v.valid && v.layout).map((v) => ({
    name: v.name, layout: v.layout!, ...(v.control ? { control: v.control } : {}),
  }))
  const maxFleet = validConfigs.length ? Math.min(...variants.filter((v) => v.valid).map((v) => v.bays!)) : 0
  if (!error) {
    const firstInvalid = variants.find((v) => !v.valid)
    if (firstInvalid) error = `${firstInvalid.name} : ${firstInvalid.error}`
    else if (spec.param === 'storage' && spec.baseLayout.fill === 100) {
      error = 'Régler le remplissage sous 100 % avant de balayer le rangement initial.'
    } else if (validConfigs.length >= 2) {
      const v = variations(validConfigs)
      if (!v.plan && !v.control) error = 'Toutes les variantes produisent la même configuration.'
    }
  }
  return { param, variants, compatibleBases: compatibleBases(validConfigs), maxFleet, warnings, ...(error ? { error } : {}) }
}

export function sweepParams(spec: SweepSpec, protocol: Protocol, base: Base | null): CampaignParams {
  const preview = previewSweep(spec)
  if (preview.error) throw new RangeError(preview.error)
  const configurations: Configuration[] = preview.variants.map((v) => ({
    name: v.name, layout: v.layout!, ...(v.control ? { control: v.control } : {}),
  }))
  const params: CampaignParams = {
    configurations, base, ...protocol,
    sweep: {
      param: spec.param, label: preview.param.label,
      ...(preview.param.unit ? { unit: preview.param.unit } : {}),
      values: preview.variants.map((v) => v.value),
      baseName: spec.baseName.trim() || 'Plan de base',
      ...(preview.param.uncalibrated ? { uncalibrated: true } : {}),
    },
  }
  validateCampaign(params)
  return params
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
  const ctrl = effectiveControl({ ...(card.method ? { method: card.method } : {}), ...(card.control ?? {}) })
  return { slots: storageSlots(card.layout), area: footprint(card.layout), size: `${card.layout.width} × ${card.layout.depth}`,
    levels: card.layout.levels, profile: card.layout.profile ?? 'skypod', generation: card.layout.generation ?? '2025+',
    method: ctrl.method, count: card.count }
}

export { profileLabel }
