import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { footprint, PRESETS, storageSlots, TEMPLATES, templateLayout, validateLayout, type Layout } from './sim/layout.ts'
import { analyzeCampaign, BATCH, campaignJobs, marginalGains, pareto, type Marginal, peak, resultsCsv, validateCampaign, WINDOW_STEPS, type Base, type CampaignParams, type FleetResult, type Interval, type Replication } from './sim/campaign.ts'
import { declineAfterPeak, PLATEAU_FRACTION, saturation } from './sim/exploration.ts'
import { DT, HANDLING_STEPS, STEPS_PER_LEVEL } from './sim/sim.ts'
import { loadPlans, savePlans, type NamedPlan } from './preferences.ts'
import { Exploration, Front, niceAxis } from './Exploration.tsx'
import { applyLabParam, benchParams, capacityFront, cardControl, cardFacts, fleetRange, LAB_CATEGORIES, LAB_PARAMETERS, labParam, METHODS, previewSweep, sweepParams, variationDetails, variations, type BenchCard, type LabParamId, type SweepSpec } from './sim/bench.ts'
import { DEFAULT_CONTROL, effectiveControl, type Control } from './sim/control.ts'

declare const __COMMIT__: string
type Scenario = CampaignParams['configurations'][number]
type Timing = { configuration: number; fleet: number; seed: number; seconds: number }
type Done = { params: CampaignParams; seeds: number[]; replications: Replication[]; results: FleetResult[]; date: string; timings?: Timing[] }
type SortKey = 'default' | 'throughput' | 'perRobot' | 'cycle' | 'lostShare' | 'stationOccupancy'

const SOLVER = 'non validé scientifiquement ; contrôles MAPF 3D et limites dans docs/VALIDATION.md'
const APPLIED = 'Plan appliqué'
const BUILT_IN: NamedPlan[] = [
  { name: 'Équilibré · 48 × 32', layout: PRESETS.demo },
  { name: 'Densité maximale · 48 × 32', layout: PRESETS.dense },
  { name: 'Étendu · 64 × 40', layout: PRESETS.large },
]
const BASES: Record<Base, string> = {
  capacity: 'Capacité de stockage égale', footprint: 'Emprise au sol égale',
  pareto: 'Front de Pareto (emplacements, emprise, débit maximal mesuré)',
}
const TIME_METRICS = { workShare: 'Travail', lostShare: 'Temps perdu', idleShare: 'Sans tâche', stationOccupancy: 'Occupation stations' } as const
// 6 formes distinctes associées aux 6 couleurs (--series-0..5) : la couleur n'est jamais le seul repère.
const MARKERS = ['circle', 'square', 'triangle', 'diamond', 'cross', 'ring'] as const
const number = (v: number, digits = 0) => Number.isFinite(v) ? v.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—'
const baseText = (p: CampaignParams) => p.base ? BASES[p.base] : 'sans objet : une seule configuration, aucune comparaison'

const methodText = (c: { control?: Control }) => METHODS[c.control?.method ?? 'whole']
const PROFILES: Record<string, string> = { skypod: 'Skypod', lifts: 'Ascenseurs', autostore: 'AutoStore' }

function uncalibratedFields(c: Scenario): string[] {
  const e = effectiveControl(c.control), out: string[] = []
  if (e.serviceSteps !== HANDLING_STEPS) out.push(`serviceSteps=${e.serviceSteps}`)
  if (e.handlingSteps !== HANDLING_STEPS) out.push(`handlingSteps=${e.handlingSteps}`)
  if (e.climbSteps !== STEPS_PER_LEVEL) out.push(`climbSteps=${e.climbSteps}`)
  if (e.method === 'rhcr' && e.replan !== 1) out.push(`replan=${e.replan}`)
  if (c.layout.profile === 'lifts' && c.layout.liftSteps !== undefined) out.push(`liftSteps=${c.layout.liftSteps}`)
  return out
}

function summary(d: Done) {
  const peaks = d.params.configurations.map((_, i) => peak(d.results.filter((r) => r.configuration === i)))
  const front = pareto(d.params.configurations.map((c, i) => ({ slots: storageSlots(c.layout), area: footprint(c.layout), throughput: peaks[i]?.meanThroughput.mean ?? NaN })))
  const capacity = capacityFront(d.params.configurations.map((c, i) => ({ slots: storageSlots(c.layout), throughput: peaks[i]?.meanThroughput.mean ?? NaN })))
  return d.params.configurations.map((c, i) => ({
    name: c.name, config: c, slots: storageSlots(c.layout), area: footprint(c.layout), peak: peaks[i], front: front[i], capacityFront: capacity[i], method: methodText(c),
    saturation: saturation(d.results.filter((r) => r.configuration === i)), decline: declineAfterPeak(d.results.filter((r) => r.configuration === i)),
    undetected: d.results.filter((r) => r.configuration === i && !r.detected).map((r) => r.fleet).sort((a, b) => a - b),
  }))
}

// Gain marginal sans écran blanc : des graines non appariables (export modifié, campagne incohérente) donnent un message.
function gainsOf(results: FleetResult[]): { gains: Marginal[]; error: string } {
  try { return { gains: marginalGains(results), error: '' } } catch (e) { return { gains: [], error: (e as Error).message } }
}

export function manifest(d: Done) {
  return {
    format: 'kinesis-campagne-3', date: d.date, code: __COMMIT__, solveur: SOLVER,
    parametres: { ...d.params, dtSecondes: DT, fenetreObservationSecondes: WINDOW_STEPS * DT },
    grainesReplications: d.seeds,
    chauffe: {
      methode: `MSER-${BATCH} sur les bacs servis par fenêtre de ${WINDOW_STEPS * DT} s, recherche dans la première moitié ; chauffe d’une flotte = la plus longue de ses réplications, appliquée à toutes`,
      retenueSecondes: d.results.map((r) => ({ configuration: d.params.configurations[r.configuration].name, flotte: r.fleet, secondes: r.warmupSeconds, detectee: r.detected })),
    },
    confiance: 'intervalle à 95 %, loi de Student, R − 1 degrés de liberté',
    baseNormalisation: baseText(d.params),
    pilotage: d.params.configurations.some((c) => c.control) ? {
      comparaison: (({ plan, control }) => plan ? control ? 'Plans et pilotages différents selon les configurations.' : 'Plans différents, même pilotage.' : control ? 'Même plan ; paramètres de pilotage ou de cadence variables.' : 'Même plan et mêmes paramètres.')(variations(d.params.configurations)),
      operations: 'Totaux bruts, chauffe incluse : candidats voisins, insertions robot/pas et tests temporels de collision ; budget par recherche.',
      tempsReel: 'Durée totale simulation + pilotage + collecte dans le Worker, chauffe incluse ; observation de ce lot sur cette machine, sans IC.',
      dureesReplications: d.timings,
    } : null,
    facteurs: variationDetails(d.params.configurations),
    ceQuiVarie: d.params.configurations.length > 1 ? { ...variations(d.params.configurations), flotte: 'axe commun : mêmes tailles de flotte, graines, R et durée pour chaque configuration' } : null,
    configurations: summary(d).map((s) => {
      const nonCalibres = uncalibratedFields(s.config)
      return {
        nom: s.name, pilotage: s.method, pilotageEffectif: effectiveControl(s.config.control),
        ...(nonCalibres.length ? { parametresNonCalibres: nonCalibres } : {}),
        emplacements: s.slots, empriseCases: s.area,
        debitMaximalMesure: s.peak ? { flotte: s.peak.fleet, ...s.peak.meanThroughput } : null,
        seuilSaturationObserve: s.saturation, chuteApresPic: s.decline,
        ...(d.params.base === 'pareto' ? { surLeFront: s.front } : {}),
        ...(d.params.configurations.length > 1 ? { surLeFrontCapaciteDebit: s.capacityFront } : {}),
      }
    }),
    gainsMarginaux: (({ gains, error }) => error ? { erreur: error } : gains.map((g) => ({ configuration: d.params.configurations[g.configuration].name, de: g.from, a: g.to, ...g.gain })))(gainsOf(d.results)),
    definitions: {
      debit: 'bacs servis aux stations par heure simulée, après la chauffe',
      tempsPerdu: 'pas perdus / pas de trajet libre, après la chauffe (définition dans experiment-protocol)',
      debitMaximalMesure: 'plus haute moyenne parmi les flottes à chauffe détectée ; biaisée vers le haut, donnée avec l’intervalle de cette flotte',
      seuilSaturationObserve: `plus petite flotte testée dont la moyenne atteint ${PLATEAU_FRACTION * 100} % du débit maximal mesuré, suivie d’au moins deux flottes testées toutes au-dessus ; null = non identifié`,
      debitParRobot: 'débit / nombre de robots, par réplication, après la chauffe',
      gainMarginal: '(débit(b) − débit(a)) / (b − a) entre deux flottes testées consécutives, différences appariées par graine, IC 95 % de Student',
      cycleMoyen: 'durée moyenne des cycles terminés après la chauffe (attente, manutention, service et retour inclus), moyenne sur les réplications ayant terminé au moins un cycle (cycleReplications)',
      chuteApresPic: `plus grande flotte testée au-delà du pic dont la moyenne retombe sous ${PLATEAU_FRACTION * 100} % du débit maximal mesuré ; null = aucune`,
      csv: 'point-virgule séparateur, virgule décimale ; texte commençant par = + - @, tabulation ou retour chariot préfixé d’une apostrophe',
      occupationStations: 'pas-station en phase service / (stations × pas mesurés), après la chauffe',
      partTempsRobotTravail: '1 − part perdue − part sans tâche, après la chauffe',
      partTempsRobotPerdu: 'pas perdus (attentes après refus et détours) / (robots × pas mesurés), après la chauffe',
      partTempsRobotSansTache: 'pas en phase idle hors attente après refus / (robots × pas mesurés), après la chauffe',
      experienceParametrique: 'balayage d’un seul paramètre réel (2 à 6 valeurs) autour d’une configuration de base fixe, mêmes flottes, graines communes et protocole identique',
      frontCapaciteDebit: 'configurations qu’aucune autre ne bat ou n’égale à la fois en emplacements (plus) et débit maximal mesuré (plus) ; emprise ignorée (donnée à côté) ; classement descriptif des moyennes, sans test de significativité',
      emplacements: 'travées × niveaux × 2, ou piles × niveaux pour AutoStore ; puits temporaires exclus', emprise: 'largeur × profondeur du sol, en cases, baies et puits inclus',
      profils: 'Modèles illustratifs non calibrés (docs/PROFILES.md) : ascenseurs exclusifs réservés pendant le trajet, accès direct aux bacs ; AutoStore avec puits temporaire privé par robot, restitution de la pile initiale et ports abstraits au sommet.',
    },
  }
}

function save(content: string, type: string, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content], { type }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}
const download = (d: Done) => save(JSON.stringify({ manifeste: manifest(d), resultats: d.results, replications: d.replications }, null, 1), 'application/json', `kinesis-campagne-graine-${d.params.seed}.json`)
const downloadCsv = (d: Done) => save(resultsCsv(d.params.configurations.map((c) => c.name), d.results, d.params.replications, {
  includeDetails: true, parameter: d.params.sweep?.param, values: d.params.sweep?.values.map(String),
}), 'text/csv', `kinesis-campagne-graine-${d.params.seed}.csv`)

function Marker({ kind, x, y }: { kind: typeof MARKERS[number]; x: number; y: number }) {
  if (kind === 'square') return <rect x={x - 4} y={y - 4} width={8} height={8} />
  if (kind === 'triangle') return <polygon points={`${x},${y - 5} ${x + 5},${y + 4} ${x - 5},${y + 4}`} />
  if (kind === 'diamond') return <polygon points={`${x},${y - 5} ${x + 5},${y} ${x},${y + 5} ${x - 5},${y}`} />
  if (kind === 'cross') return <path d={`M${x - 4},${y - 4} L${x + 4},${y + 4} M${x + 4},${y - 4} L${x - 4},${y + 4}`} className="marker-stroke" />
  if (kind === 'ring') return <circle cx={x} cy={y} r={4} className="marker-ring" />
  return <circle cx={x} cy={y} r={4} />
}

const shortTick = (text: string, count: number) => {
  const max = count >= 5 ? 8 : 12
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`
}

// Mesure moyenne par taille de flotte ou par valeur de paramètre avec IC 95 % et lecture au survol/focus.
function Chart({ done, value, unit, label, kind, fleet, byFleet }: {
  done: Done; value: (r: FleetResult) => Interval | undefined; unit: string; label: string; kind: string; fleet?: number; byFleet?: boolean
}) {
  const [hovered, setHovered] = useState<string | null>(null)
  const names = done.params.configurations.map((c) => c.name)
  const factor = done.params.sweep && !byFleet ? done.params.sweep : undefined
  const series = factor
    ? [done.results.filter((r) => r.fleet === fleet && r.detected && value(r) && Number.isFinite(value(r)!.mean))]
    : names.map((_, i) => done.results.filter((r) => r.configuration === i && r.detected && value(r) && Number.isFinite(value(r)!.mean)))
  const shown = series.flat()
  if (!shown.length) return <p className="meta">Chauffe non détectée ou mesure indisponible pour ces points.</p>
  const many = series.length > 1
  const W = 400, H = 220, L = 48, B = 38, T = 20, R = 16
  const maxX = factor ? Math.max(1, names.length - 1) : Math.max(...shown.map((r) => r.fleet))
  const maxY = Math.max(...shown.map((r) => { const v = value(r)!; return v.mean + (Number.isFinite(v.half) ? v.half : 0) }))
  const marks = factor ? [] : names.map((_, i) => saturation(done.results.filter((r) => r.configuration === i)))
  const axisY = niceAxis(maxY, 4)
  const plotW = W - L - R
  const x = (r: FleetResult, i = 0) => factor
    ? L + (names.length > 1 ? (r.configuration / (names.length - 1)) * (plotW - 24) + 12 : plotW / 2)
    : L + r.fleet / maxX * plotW + (many ? (i - (names.length - 1) / 2) * 4.5 : 0)
  const xVal = (v: number, i = 0) => factor
    ? L + (names.length > 1 ? (v / (names.length - 1)) * (plotW - 24) + 12 : plotW / 2)
    : L + v / maxX * plotW + (many ? (i - (names.length - 1) / 2) * 4.5 : 0)
  const y = (v: number) => H - B - Math.max(0, v) / axisY.top * (H - B - T)
  const fleets = [...new Set(shown.map((r) => r.fleet))].sort((a, b) => a - b)

  return <div className="chart-wrap">
    <svg className={`chart ${kind}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} selon ${factor ? factor.label : 'la taille de flotte'}, avec intervalle de confiance à 95 %${marks.some((m) => m !== null) ? ' ; seuil de saturation observé en pointillé' : ''}`}>
      {axisY.ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
        <text x={L - 6} y={y(v) + 4} textAnchor="end">{number(v, axisY.step < 1 ? 1 : 0)}</text></g>)}
      {factor
        ? names.map((n, idx) => <text key={n} x={xVal(idx)} y={H - B + 16} textAnchor="middle">{shortTick(n, names.length)}</text>)
        : fleets.map((f) => <text key={f} x={xVal(f)} y={H - B + 16} textAnchor="middle">{f}</text>)}
      <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle">{factor ? `${factor.label} (${fleet} r.)` : 'robots'}</text>
      <text x={4} y={12}>{unit}</text>
      {marks.map((m, i) => m !== null && <g key={`mark-${i}`} className={`saturation s${i % MARKERS.length}`} data-saturation={m}>
        <line className="saturation-mark" x1={xVal(m, i)} x2={xVal(m, i)} y1={T} y2={H - B} />
        <text x={Math.min(W - R - 44, xVal(m, i) + 4)} y={T + 10 + (i % 4) * 12}>seuil {m}</text></g>)}
      {series.map((points, i) => {
        const cls = `s${i % MARKERS.length}`
        return <g key={factor ? 'sweep' : names[i]} className={cls}>
          {points.length > 1 && <polyline className="series" points={points.map((r) => `${x(r, i)},${y(value(r)!.mean)}`).join(' ')} />}
          {points.map((r) => {
            const m = value(r)!, cx = x(r, i), half = Number.isFinite(m.half) ? m.half : 0
            const low = Math.max(0, m.mean - half), high = m.mean + half
            const tip = `${names[r.configuration]} · ${r.fleet} r. : ${number(m.mean, 1)} ± ${number(half, 1)} ${unit}`
            const markerIndex = factor ? r.configuration % MARKERS.length : i % MARKERS.length
            return <g key={`${r.configuration}-${r.fleet}`} className={`point${factor ? ` s${r.configuration % MARKERS.length}` : ''}`} tabIndex={0}
              onMouseEnter={() => setHovered(tip)} onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(tip)} onBlur={() => setHovered(null)}>
              <title>{tip}</title>
              <line x1={cx} x2={cx} y1={y(low)} y2={y(high)} />
              <line x1={cx - 3} x2={cx + 3} y1={y(low)} y2={y(low)} />
              <line x1={cx - 3} x2={cx + 3} y1={y(high)} y2={y(high)} />
              <Marker kind={MARKERS[markerIndex]} x={cx} y={y(m.mean)} />
              <rect x={cx - 9} y={T} width={18} height={H - B - T} fill="transparent" />
            </g>
          })}
        </g>
      })}
    </svg>
    <p className="chart-readout" aria-live="polite">{hovered ?? 'Survoler ou focaliser un point pour lire la valeur exacte.'}</p>
  </div>
}

type Method = Control['method']

function FactorSelect({ value, onChange }: { value: LabParamId; onChange: (id: LabParamId) => void }) {
  return <label>Paramètre <select name="lab-factor" aria-label="Paramètre" value={value} onChange={(e) => onChange(e.target.value as LabParamId)}>
    {Object.entries(LAB_CATEGORIES).map(([category, label]) => <optgroup key={category} label={label}>
      {LAB_PARAMETERS.filter((p) => p.category === category).map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
    </optgroup>)}
  </select></label>
}

function currentParamValue(layout: Layout, control: Control | undefined, id: LabParamId): string {
  const c = effectiveControl(control)
  switch (id) {
    case 'levels': return String(layout.levels)
    case 'stations': return String(layout.stations.length)
    case 'fill': return String(layout.fill)
    case 'storage': return layout.storage
    case 'architecture': return layout.profile === 'lifts' ? 'lifts' : layout.profile === 'autostore' ? 'autostore' : layout.generation === 'classic' ? 'classic' : 'skypod'
    case 'liftSteps': return String(layout.liftSteps ?? 15)
    case 'method': return c.method
    case 'horizon': return String(c.horizon)
    case 'replan': return String(c.replan)
    case 'stationQueue': return String(c.stationQueue)
    case 'lead': return String(c.lead)
    case 'budget': return String(c.budget)
    case 'serviceSteps': return String(c.serviceSteps)
    case 'handlingSteps': return String(c.handlingSteps)
    case 'climbSteps': return String(c.climbSteps)
  }
}

export function Campaign({ layout, control, count, onClose, onSimulate }: { layout: Layout; control: Control; count: number; onClose: () => void; onSimulate: (scenario: Scenario, fleet: number, seed: number) => void }) {
  const [exploring, setExploring] = useState(false)
  useLayoutEffect(() => { if (!exploring) document.getElementById('campaign-title')?.focus() }, [exploring])
  const capacity = validateLayout(layout)
  const [saved, setSaved] = useState(loadPlans)
  const [clones, setClones] = useState<NamedPlan[]>([])
  const [notice, setNotice] = useState(saved.warning)
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<string[]>([APPLIED])
  // Réglages locaux de scénario (non enregistrés) pour ajuster les vrais paramètres directement dans le Lab.
  const [scenarios, setScenarios] = useState<Record<string, Scenario>>({})
  const [edit, setEdit] = useState<{ plan: string; factor: LabParamId; value: string } | null>(null)
  const [sweeping, setSweeping] = useState(false)
  const [source, setSource] = useState(APPLIED)
  const [factor, setFactor] = useState<LabParamId>('levels')
  const [values, setValues] = useState('2, 4, 6, 8')
  const [sweepBase, setSweepBase] = useState<Base | null>(null)
  const [sweepChartMode, setSweepChartMode] = useState<'param' | 'fleet'>('param')
  const [resultFleet, setResultFleet] = useState(0)
  const [timeMetric, setTimeMetric] = useState<keyof typeof TIME_METRICS>('workShare')
  const [sortBy, setSortBy] = useState<SortKey>('default')
  const [methods, setMethods] = useState<Record<string, Method>>({})
  const [base, setBase] = useState<Base | null>(null)
  const [compareControl, setCompareControl] = useState(false)
  const [controlFields, setControlFields] = useState({ horizon: '8', budget: '100000' })
  const [rolling, setRolling] = useState(false)
  const [rangeOpen, setRangeOpen] = useState(false)
  const [rangeFields, setRangeFields] = useState({ min: '10', max: String(Math.min(60, capacity)), step: '10' })
  const [fields, setFields] = useState({
    fleets: [1, 2, 4, 8].filter((n) => n <= capacity).join(', '), replications: '3', seconds: '600', seed: '1',
  })
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [error, setError] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const workers = useRef<Worker[]>([])
  const nameInput = useRef<HTMLInputElement>(null)
  const stop = () => { for (const w of workers.current) w.terminate(); workers.current = []; setProgress(null) }
  useEffect(() => () => { for (const w of workers.current) w.terminate(); workers.current = [] }, [])
  // Amener le lecteur (et le lecteur d'écran) sur les résultats dès qu'ils sont prêts.
  useEffect(() => { if (done) document.getElementById('campaign-results')?.focus() }, [done])

  const templateEntries: NamedPlan[] = useMemo(() => TEMPLATES.flatMap((t) => {
    try { return [{ name: `Modèle · ${t.name}`, layout: templateLayout(t.id, layout.width, layout.depth, layout.levels, layout.stations.length) }] }
    catch { return [] }
  }), [layout.width, layout.depth, layout.levels, layout.stations.length])

  const library: NamedPlan[] = [{ name: APPLIED, layout, method: control.method, count }, ...BUILT_IN, ...clones, ...saved.plans]
  const sweepSources: NamedPlan[] = [...library, ...templateEntries]

  const scenarioOf = (p: NamedPlan): BenchCard => {
    const adjusted = scenarios[p.name]
    const plan = adjusted?.layout ?? p.layout
    const pilotage = adjusted ? adjusted.control : p.name === APPLIED ? control : p.control
    const method = plan.generation === 'classic' ? 'whole' : (methods[p.name] ?? pilotage?.method ?? p.method ?? 'whole')
    const settings = pilotage?.method === method ? pilotage : pilotage ? { ...pilotage, method, replan: 1 } : undefined
    return { ...p, layout: plan, method, control: settings }
  }
  const picked = library.filter((p) => selected.includes(p.name)).map(scenarioOf)
  const configurationsOf = (cards: BenchCard[]): Scenario[] => cards.map((c) => {
    const ctrl = cardControl(c)
    return ctrl ? { name: c.name, layout: c.layout, control: ctrl } : { name: c.name, layout: c.layout }
  })
  const varying = picked.length > 1 && !compareControl ? variations(configurationsOf(picked)) : null
  const sweepPlan = sweepSources.find((p) => p.name === source) ?? library[0]
  const sweepCard = scenarioOf(sweepPlan)
  const definition = labParam(factor)
  const parsedValues = useMemo(() => values.split(/[\s,;]+/).filter(Boolean).map((v) => definition.kind === 'int' ? Number(v) : v), [values, definition])
  const sweepSpec: SweepSpec = useMemo(() => ({
    baseName: sweepPlan.name, baseLayout: sweepCard.layout, baseControl: cardControl(sweepCard), param: factor,
    values: parsedValues,
  }), [sweepPlan.name, sweepCard.layout, sweepCard.method, sweepCard.control, factor, parsedValues])
  const preview = useMemo(() => sweeping && !exploring ? previewSweep(sweepSpec) : null, [sweeping, exploring, sweepSpec])

  // Correction rapide en un clic lorsqu'un paramètre exige un prérequis sur le scénario de base.
  const quickFix = useMemo(() => {
    if (!sweeping) return null
    const eff = effectiveControl(sweepCard.control ?? (sweepCard.method ? { method: sweepCard.method } : undefined))
    if (factor === 'horizon' && eff.method === 'whole') return { label: 'Passer la base en RHCR priorisé', apply: () => applyBaseFix('method', 'rhcr') }
    if (factor === 'replan' && eff.method !== 'rhcr') return { label: 'Passer la base en RHCR priorisé', apply: () => applyBaseFix('method', 'rhcr') }
    if (factor === 'liftSteps' && sweepCard.layout.profile !== 'lifts') return { label: 'Passer la base en Ascenseurs', apply: () => applyBaseFix('architecture', 'lifts') }
    if (factor === 'storage' && sweepCard.layout.fill === 100) return { label: 'Passer le remplissage de base à 50 %', apply: () => applyBaseFix('fill', 50) }
    return null
  }, [sweeping, factor, sweepCard])

  const applyBaseFix = (paramId: LabParamId, value: number | string) => {
    try {
      const built = applyLabParam({ layout: sweepCard.layout, control: cardControl(sweepCard) }, paramId, value)
      setScenarios((prev) => ({ ...prev, [sweepPlan.name]: { name: sweepPlan.name, layout: built.layout, control: built.control } }))
      setMethods(({ [sweepPlan.name]: _, ...others }) => others)
      setError('')
    } catch (e) { setError((e as Error).message) }
  }

  const editScenario = (p: NamedPlan) => {
    if (!edit || !edit.value.trim()) { setError('Choisir une valeur pour ce paramètre.'); return }
    const c = scenarioOf(p)
    try {
      const { layout: nextLayout, control: nextControl, warning } = applyLabParam({ layout: c.layout, control: cardControl(c) }, edit.factor, edit.value)
      setScenarios({ ...scenarios, [p.name]: { name: p.name, layout: nextLayout, control: nextControl } })
      setMethods(({ [p.name]: _, ...others }) => others)
      setEdit(null); setError(''); setNotice(warning ?? '')
    } catch (e) { setError((e as Error).message) }
  }

  const cloneCard = (p: NamedPlan) => {
    const c = scenarioOf(p)
    let index = 2, cloneName = `${p.name.slice(0, 30)} (${index})`
    while (library.some((x) => x.name === cloneName)) cloneName = `${p.name.slice(0, 30)} (${++index})`
    const clone: NamedPlan = { name: cloneName, layout: structuredClone(c.layout), method: c.method, control: cardControl(c), count: c.count }
    setClones((prev) => [...prev, clone])
    if (selected.length < 3) setSelected((prev) => [...prev, cloneName])
    setEdit({ plan: cloneName, factor: 'levels', value: String(clone.layout.levels) })
    setNotice(`Variante « ${cloneName} » créée : ajustez ses paramètres pour comparer.`)
  }

  const store = (plans: NamedPlan[], message: string) => {
    const warning = savePlans(plans)
    setSaved({ plans, warning }); setNotice(warning || message)
  }
  const saveApplied = () => {
    const n = name.trim()
    if (!n || n.length > 40 || library.some((p) => p.name === n)) { setNotice('Choisir un nom de 1 à 40 caractères, différent des plans existants.'); return }
    store([...saved.plans, { name: n, layout: structuredClone(layout), method: control.method, control: cardControl({ name: APPLIED, layout, control }), count }], `Plan « ${n} » enregistré.`)
    setName('')
  }
  const remove = (n: string) => {
    setSelected((s) => s.filter((x) => x !== n))
    setScenarios(({ [n]: _, ...others }) => others)
    setMethods(({ [n]: _, ...others }) => others)
    if (source === n) setSource(APPLIED)
    if (edit?.plan === n) setEdit(null)
    if (clones.some((c) => c.name === n)) {
      setClones((prev) => prev.filter((c) => c.name !== n))
      setNotice(`Variante « ${n} » retirée.`)
    } else {
      store(saved.plans.filter((p) => p.name !== n), `Plan « ${n} » supprimé.`)
      nameInput.current?.focus()
    }
  }
  const toggle = (n: string) => setSelected((s) => s.includes(n) ? s.filter((x) => x !== n) : [...s, n])
  const applyPreset = (fleets: number[], replications: string, seconds: string) => {
    const maxCap = preview?.maxFleet || Math.min(...(picked.length ? picked : [library[0]]).map((c) => validateLayout(c.layout)))
    const valid = fleets.filter((f) => f <= maxCap)
    setFields((f) => ({ ...f, fleets: (valid.length ? valid : [Math.min(10, maxCap)]).join(', '), replications, seconds }))
    setError('')
  }
  const applyFleetRange = () => {
    try {
      const generated = fleetRange(Number(rangeFields.min), Number(rangeFields.max), Number(rangeFields.step))
      setFields((f) => ({ ...f, fleets: generated.join(', ') }))
      setRangeOpen(false); setError('')
    } catch (e) { setError((e as Error).message) }
  }

  const start = () => {
    if (Object.values(fields).some((v) => !v.trim()) || !sweeping && compareControl && Object.values(controlFields).some((v) => !v.trim())) {
      setError('Remplir tous les paramètres de la campagne et du pilotage.'); return
    }
    const protocol = {
      fleets: fields.fleets.split(/[\s,;]+/).filter(Boolean).map(Number),
      replications: Number(fields.replications), seconds: Number(fields.seconds), seed: Number(fields.seed),
    }
    let params: CampaignParams
    try {
      if (sweeping) params = sweepParams(sweepSpec, protocol, sweepBase && preview?.compatibleBases.includes(sweepBase) ? sweepBase : null)
      else if (compareControl) {
        if (picked.length !== 1) throw new RangeError('Choisir un seul plan pour comparer les deux méthodes de pilotage.')
        if (base !== 'capacity' && base !== 'footprint') throw new RangeError('Choisir capacité ou emprise égale pour ce même plan.')
        const plan = picked[0].layout
        const common = { ...cardControl(picked[0]), horizon: Number(controlFields.horizon), budget: Number(controlFields.budget), replan: 1 }
        params = {
          configurations: [
            { name: 'Trajet entier', layout: plan, control: { ...common, method: 'whole' } },
            { name: rolling ? 'RHCR priorisé' : 'Fenêtre glissante', layout: plan, control: { ...common, method: rolling ? 'rhcr' : 'window' } },
          ], base, ...protocol,
        }
      } else if (picked.length > 1) params = benchParams(picked, protocol, base)
      else params = { configurations: configurationsOf(picked), base: null, ...protocol }
      validateCampaign(params)
    } catch (e) { setError((e as Error).message); return }

    stop(); setError(''); setDone(null); setResultFleet(params.fleets[params.fleets.length - 1]); setSweepChartMode('param'); setSortBy('default')

    if (sweeping) {
      // Balayage paramétrique : jusqu'à 2 Workers parallèles (exploration.worker.ts) puis recomposition déterministe.
      const jobs = campaignJobs(params)
      setProgress({ done: 0, total: jobs.length })
      const replications: Replication[] = [], timings: Timing[] = []
      let next = 0
      const fail = (message: string) => { setError(`Calcul interrompu : ${message}`); stop() }
      try {
        const countWorkers = Math.min(2, jobs.length)
        for (let i = 0; i < countWorkers; i++) {
          const w = new Worker(new URL('./exploration.worker.ts', import.meta.url), { type: 'module' })
          workers.current.push(w)
          w.onerror = (e) => { if (workers.current.includes(w)) fail(e.message) }
          w.onmessageerror = () => { if (workers.current.includes(w)) fail('Réponse du calcul illisible.') }
          w.onmessage = (e) => {
            if (!workers.current.includes(w)) return
            if (e.data.type === 'error') { fail(e.data.message); return }
            const r = e.data.replication as Replication
            replications.push(r)
            timings.push({ configuration: r.configuration, fleet: r.fleet, seed: r.seed, seconds: e.data.seconds ?? 0 })
            setProgress({ done: replications.length, total: jobs.length })
            if (replications.length === jobs.length) {
              try {
                const analyzed = analyzeCampaign(params, replications)
                setDone({ params, ...analyzed, timings, date: new Date().toISOString() })
                stop()
              } catch (err) { fail((err as Error).message) }
            } else if (next < jobs.length) w.postMessage(jobs[next++])
          }
          w.postMessage(jobs[next++])
        }
      } catch (e) { fail((e as Error).message) }
      return
    }

    // Banc comparatif : Worker campagne unique (conserve la compatibilité des contrôles existants).
    setProgress({ done: 0, total: params.configurations.length * params.fleets.length * params.replications })
    let w: Worker
    try { w = new Worker(new URL('./campaign.worker.ts', import.meta.url), { type: 'module' }) } catch (e) { setError((e as Error).message); stop(); return }
    workers.current = [w]
    w.onmessage = (e) => {
      if (!workers.current.includes(w)) return
      if (e.data.type === 'progress') setProgress({ done: e.data.done, total: e.data.total })
      else {
        if (e.data.type === 'done') setDone({ params, seeds: e.data.seeds, replications: e.data.replications, results: e.data.results, timings: e.data.timings, date: new Date().toISOString() })
        else setError(e.data.message)
        stop()
      }
    }
    w.onerror = (e) => { setError(`Calcul interrompu : ${e.message}`); stop() }
    w.onmessageerror = () => { setError('Réponse du calcul illisible. Relancer la campagne.'); stop() }
    w.postMessage(params)
  }

  const field = (key: keyof typeof fields, label: string) => <label>{label}
    <input name={key} value={fields[key]} inputMode={key === 'fleets' ? 'text' : 'numeric'} disabled={!!progress}
      onChange={(e) => { setFields({ ...fields, [key]: e.target.value }); setError('') }} /></label>

  const R = done?.params.replications
  const rows = done ? summary(done) : []
  const { gains, error: gainsError } = done ? gainsOf(done.results) : { gains: [], error: '' }
  const exporting = (f: (d: Done) => void) => () => { try { f(done!) } catch (e) { setError(`Export impossible : ${(e as Error).message}`) } }

  // Synthèse exécutive pour comparer instantanément les variantes.
  const execSummary = useMemo(() => {
    if (!done || rows.length < 2) return null
    const detectedPeaks = rows.filter((r) => r.peak)
    if (!detectedPeaks.length) return null
    const best = detectedPeaks.reduce((a, b) => b.peak!.meanThroughput.mean > a.peak!.meanThroughput.mean ? b : a)
    const ref = rows[0]
    const gainPct = ref.peak && ref.peak.meanThroughput.mean > 0 && best.name !== ref.name
      ? (best.peak!.meanThroughput.mean - ref.peak.meanThroughput.mean) / ref.peak.meanThroughput.mean * 100
      : null
    const bestPerRobot = detectedPeaks.reduce((a, b) => b.peak!.perRobot.mean > a.peak!.perRobot.mean ? b : a)
    const saturations = rows.filter((r) => r.saturation !== null)
    const onFront = rows.filter((r) => r.capacityFront && r.peak)
    return { best, ref, gainPct, bestPerRobot, saturations, onFront }
  }, [done, rows])

  // Tableau détaillé triable (ordre d'origine par défaut).
  const sortedResults = useMemo(() => {
    if (!done) return []
    if (sortBy === 'default') return done.results
    const val = (r: FleetResult) => {
      if (!r.detected) return -Infinity
      if (sortBy === 'throughput') return r.meanThroughput.mean
      if (sortBy === 'perRobot') return r.perRobot.mean
      if (sortBy === 'cycle') return Number.isFinite(r.cycleSeconds.mean) ? -r.cycleSeconds.mean : -Infinity
      if (sortBy === 'lostShare') return -r.lostShare.mean
      return r.stationOccupancy ? r.stationOccupancy.mean : -Infinity
    }
    return [...done.results].sort((a, b) => val(b) - val(a))
  }, [done, sortBy])

  if (exploring) return <Exploration
    layout={layout}
    onClose={onClose}
    onBack={() => { setExploring(false); if (sweeping) { setSweeping(false); setDone(null); setError('') } }}
    onSweep={() => { setExploring(false); if (!sweeping) { setSweeping(true); setDone(null); setError('') } }}
    onSimulate={(nextLayout, nextFleet, nextSeed) => onSimulate({ name: 'Exploration', layout: nextLayout }, nextFleet, nextSeed)}
    campaignManifest={manifest}
  />

  const protocolText = `${fields.fleets || '—'} robots · R = ${fields.replications || '—'} · ${fields.seconds || '—'} s simulées · graine ${fields.seed || '—'}`
  const totalRuns = (sweeping ? preview?.variants.length ?? 0 : compareControl ? 2 : picked.length) * fields.fleets.split(/[\s,;]+/).filter(Boolean).length * Math.max(0, Number(fields.replications) || 0)
  const breakdownFleet = done ? (done.params.fleets.includes(resultFleet) ? resultFleet : done.params.fleets[done.params.fleets.length - 1]) : 0
  const breakdownRows = done ? done.params.configurations.map((c, i) => ({
    name: c.name, index: i, result: done.results.find((r) => r.configuration === i && r.fleet === breakdownFleet),
  })) : []

  return <section className="workbench" aria-labelledby="campaign-title" onKeyDown={(e) => { if (e.key === 'Escape') { stop(); onClose() } }}>
    <header className="workbench-bar">
      <div className="workbench-bar-left">
        <h1 id="campaign-title" tabIndex={-1}>{sweeping ? 'Expérience paramétrique' : 'Banc d’essai'}</h1>
        <div className="seg" role="group" aria-label="Mode d’analyse">
          <button type="button" aria-pressed={!sweeping} onClick={() => { if (sweeping) { stop(); setSweeping(false); setDone(null); setError('') } }}>Banc comparatif</button>
          <button type="button" aria-pressed={sweeping} onClick={() => { if (!sweeping) { stop(); setSweeping(true); setDone(null); setError('') } }}>Expérience paramétrique</button>
          <button type="button" aria-pressed="false" onClick={() => { stop(); setExploring(true) }}>Densité / débit</button>
        </div>
      </div>
      <div className="workbench-bar-right">
        {done && !progress && <>
          <button type="button" onClick={exporting(download)} aria-label="Exporter (JSON + manifeste)">Exporter</button>
          <button type="button" onClick={exporting(downloadCsv)} aria-label="Télécharger le tableau (CSV)">Tableau (CSV)</button>
        </>}
        <div className="protocol-wrap">
          <button type="button" className="protocol-btn" aria-expanded={helpOpen} aria-label="Définitions du protocole" onClick={() => setHelpOpen((v) => !v)}>? Protocole</button>
          {helpOpen && <div className="protocol-popover" role="region" aria-label="Définitions du banc d’essai">
            <h3>Protocole de mesure</h3>
            <p><strong>Réplications & IC</strong> : mêmes graines pour toutes les configurations (nombres aléatoires communs), moyenne et IC 95 % de Student (R − 1 ddl).</p>
            <p><strong>Chauffe</strong> : détectée par MSER-5 (fenêtres de 10 s, première moitié) puis écartée ; chauffe commune = max sur les réplications d’une flotte.</p>
            <p><strong>Temps-robot & stations</strong> : travail + perdu + sans tâche = 100 % du temps-robot mesuré ; occupation des stations = part du temps-station en service.</p>
            <p><strong>Seuil observé</strong> : plus petite flotte ≥ {PLATEAU_FRACTION * 100} % du max suivie d’au moins deux flottes toutes ≥ {PLATEAU_FRACTION * 100} % (critère descriptif, pas une preuve de congestion).</p>
            <p><strong>Front capacité/débit</strong> : carré = non dominé en emplacements et débit max ; rond = dominé (classement descriptif, sans test de significativité).</p>
            <p><strong>Gain marginal</strong> : (débit(b) − débit(a)) / (b − a) apparié par graine.</p>
          </div>}
        </div>
      </div>
    </header>

    <div className="wb-body campaign-body">
      <aside className="wb-sidebar">
        <div className="wb-sidebar-scroll">
          {sweeping ? <div className="wb-section">
            <div className="section-label">
              <span>1 · Paramètre à faire varier</span>
              {definition.uncalibrated && <span className="tag-uncal">Non calibré</span>}
            </div>
            <fieldset className="factor-fields" disabled={!!progress}>
              <label>Scénario de départ
                <select name="sweep-source" aria-label="Scénario de départ" value={sweepPlan.name} onChange={(e) => { setSource(e.target.value); setSweepBase(null); setError('') }}>
                  <optgroup label="Plans & variantes">
                    {library.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                  </optgroup>
                  {templateEntries.length > 0 && <optgroup label="Modèles d’entrepôt">
                    {templateEntries.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                  </optgroup>}
                </select>
              </label>
              <div className="base-summary mono">
                {sweepCard.layout.width}×{sweepCard.layout.depth}×{sweepCard.layout.levels} · {storageSlots(sweepCard.layout)} empl. · {METHODS[sweepCard.method ?? 'whole']} · {sweepCard.layout.fill} %
              </div>
              <FactorSelect value={factor} onChange={(id) => { setFactor(id); setValues(labParam(id).defaultValues.join(', ')); setSweepBase(null); setError('') }} />
              <p className="meta">{definition.note}</p>
              {quickFix && <div className="quick-fix">
                <button type="button" onClick={quickFix.apply}>{quickFix.label}</button>
              </div>}
              {definition.kind === 'choice' ? <div className="choice-list" role="group" aria-label="Valeurs testées">
                {definition.choices?.map(({ value, label }) => <label className="choice" key={value}>
                  <input type="checkbox" checked={sweepSpec.values.includes(value)} onChange={(e) => {
                    setValues((e.target.checked ? [...sweepSpec.values, value] : sweepSpec.values.filter((v) => v !== value)).join(', ')); setError('')
                  }} />{label}
                </label>)}
              </div> : <>
                <div className="inline-head">
                  <label htmlFor="sweep-values-input">Valeurs testées ({definition.unit})</label>
                  <button type="button" className="btn-link" onClick={() => { setValues(definition.defaultValues.join(', ')); setError('') }}>Défauts</button>
                </div>
                <input id="sweep-values-input" name="sweep-values" autoComplete="off" value={values} onChange={(e) => { setValues(e.target.value); setError('') }} />
                {parsedValues.length > 0 && <ul className="value-chips" aria-label="Valeurs actives">
                  {parsedValues.map((v, idx) => <li key={`${v}-${idx}`} className="value-chip">
                    <span className="mono">{Number.isFinite(Number(v)) ? definition.formatValue(v) : String(v)}</span>
                    {parsedValues.length > 1 && <button type="button" aria-label={`Retirer ${definition.formatValue(v)}`} onClick={() => {
                      const next = parsedValues.filter((_, k) => k !== idx)
                      setValues(next.join(', ')); setError('')
                    }}>×</button>}
                  </li>)}
                </ul>}
              </>}
            </fieldset>
          </div> : <>
          {/* Plans enregistrés */}
          <div className="wb-section">
            <div className="section-label">
              <span>Plans ({selected.length}/3)</span>
              <span>{compareControl ? '1 plan · 2 pilotages' : 'pilotage & réglages'}</span>
            </div>
            <ul className="plans cards">{library.map((p) => {
              const on = selected.includes(p.name), c = scenarioOf(p), f = cardFacts(c), classic = c.layout.generation === 'classic'
              const removable = saved.plans.includes(p) || clones.includes(p)
              return <li key={p.name} className={`plan-card${on ? ' selected' : ''}`} data-card={p.name}>
                <div className="plan-card-top">
                  <label className="card-pick">
                    <input type="checkbox" checked={on} disabled={!!progress || (!on && selected.length >= 3)} onChange={() => toggle(p.name)} />
                    <strong>{p.name}</strong>
                  </label>
                  <div className="card-top-actions">
                    {!compareControl && <button type="button" className="ghost icon-btn" disabled={!!progress} onClick={() => cloneCard(p)} aria-label={`Cloner ${p.name}`} title="Cloner pour créer une variante">⧉</button>}
                    {removable && <button type="button" className="danger delete-btn" disabled={!!progress} onClick={() => remove(p.name)} aria-label={`Supprimer ${p.name}`} title={`Supprimer ${p.name}`}>×</button>}
                  </div>
                </div>
                <div className="plan-card-meta">
                  {storageSlots(c.layout)} empl. · {c.layout.width}×{c.layout.depth}×{c.layout.levels} · {PROFILES[f.profile]}{f.profile === 'skypod' ? (classic ? ' cl.' : ' 25+') : ''}{f.count ? ` · ${f.count} r.` : ''}
                </div>
                {!compareControl && <label className="card-method">Pilotage
                  <select aria-label={`Pilotage · ${p.name}`} value={f.method} disabled={!!progress || classic}
                    onChange={(e) => { setMethods({ ...methods, [p.name]: e.target.value as Method }); setError('') }}>
                    {(Object.keys(METHODS) as Method[]).map((m) => <option key={m} value={m}>{METHODS[m]}</option>)}
                  </select>
                </label>}
                {on && !compareControl && <div className="scenario-settings">
                  {scenarios[p.name] && <div className="override-chips">{variationDetails([
                    { name: p.name, layout: p.layout, control: p.name === APPLIED ? control : cardControl(p) },
                    configurationsOf([c])[0],
                  ]).filter((v) => v.param !== 'method').map((v) => <span className="override-chip" key={v.param}>{v.label} : <strong>{v.values[1]}</strong></span>)}</div>}
                  {edit?.plan === p.name ? <fieldset className="factor-fields" disabled={!!progress}>
                    <FactorSelect value={edit.factor} onChange={(nextFactor) => setEdit({ ...edit, factor: nextFactor, value: currentParamValue(c.layout, cardControl(c), nextFactor) })} />
                    {labParam(edit.factor).kind === 'choice'
                      ? <label>Valeur <select name="scenario-value" aria-label="Valeur" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })}>
                        <option value="">Choisir</option>{labParam(edit.factor).choices?.map(({ value, label }) => <option value={value} key={value}>{label}</option>)}
                      </select></label>
                      : <label>Valeur ({labParam(edit.factor).unit}) <input name="scenario-value" type="number" min={labParam(edit.factor).min} max={labParam(edit.factor).max} step={labParam(edit.factor).step} value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></label>}
                    <p className="meta">{labParam(edit.factor).note}</p>
                    <div className="inline"><button type="button" onClick={() => editScenario(p)}>Appliquer le réglage</button><button type="button" onClick={() => { setEdit(null); setError('') }}>Fermer</button></div>
                  </fieldset> : <div className="card-actions">
                    <button type="button" className="btn-compact" disabled={!!progress} onClick={() => setEdit({ plan: p.name, factor: 'levels', value: String(c.layout.levels) })}>Régler {p.name}</button>
                    {scenarios[p.name] && <button type="button" className="btn-compact ghost" disabled={!!progress} onClick={() => {
                      setScenarios(({ [p.name]: _, ...others }) => others)
                      setMethods(({ [p.name]: _, ...others }) => others)
                      setEdit(null); setError('')
                    }}>Réinitialiser le scénario</button>}
                  </div>}
                </div>}
              </li>
            })}</ul>
            <div className="inline save-plan">
              <label className="sr-only" htmlFor="bench-plan-name">Nom du plan</label>
              <input id="bench-plan-name" ref={nameInput} name="plan-name" placeholder="Nommer le plan appliqué…" value={name} maxLength={40} disabled={!!progress} onChange={(e) => setName(e.target.value)} />
              <button type="button" disabled={!!progress} onClick={saveApplied}>Enregistrer le plan appliqué</button>
            </div>
            {notice && <p role="status" className="meta" style={{ fontSize: 11.5 }}>{notice}</p>}
          </div>

          {/* 2. Comparaison dédiée de solveurs (1 plan) */}
          <div className="wb-section">
            <div className="section-label"><span>Solveurs sur un même plan</span></div>
            <label className="choice">
              <input type="checkbox" name="compare-control" checked={compareControl} disabled={!!progress} onChange={(e) => { setCompareControl(e.target.checked); setError('') }} />
              Comparer trajet entier / fenêtre glissante
            </label>
            {compareControl && <>
              <label className="choice">
                <input type="checkbox" name="rhcr" checked={rolling} disabled={!!progress} onChange={(e) => { setRolling(e.target.checked); setError('') }} />
                RHCR priorisé : replanifier au premier arrêt sûr
              </label>
              <div className="campaign-fields">
                <label>Horizon (créneaux 0,5 s)
                  <input name="control-horizon" inputMode="numeric" autoComplete="off" disabled={!!progress} value={controlFields.horizon} onChange={(e) => { setControlFields({ ...controlFields, horizon: e.target.value }); setError('') }} />
                </label>
                <label>Budget (op. / recherche)
                  <input name="control-budget" inputMode="numeric" autoComplete="off" disabled={!!progress} value={controlFields.budget} onChange={(e) => { setControlFields({ ...controlFields, budget: e.target.value }); setError('') }} />
                </label>
              </div>
            </>}
          </div>
          </>}

          {/* 3. Base de normalisation (obligatoire dès 2 configs) */}
          {(sweeping || selected.length > 1 || compareControl) && <div className="wb-section">
            <div className="section-label"><span>Base de normalisation</span><span>obligatoire</span></div>
            <div className="choice-list" role="radiogroup" aria-label="Base de normalisation">
              {(Object.keys(BASES) as Base[]).filter((b) => sweeping || !compareControl || b !== 'pareto').map((b) => <label key={b} className="choice">
                <input type="radio" name="base" disabled={!!progress || (sweeping && !preview?.compatibleBases.includes(b))} checked={sweeping ? sweepBase === b && !!preview?.compatibleBases.includes(b) : base === b} onChange={() => { (sweeping ? setSweepBase : setBase)(b); setError('') }} />{BASES[b]}
              </label>)}
            </div>
          </div>}

          {/* 4. Protocole commun + Ce qui varie */}
          <div className="wb-section">
            <div className="section-label">
              <span>Protocole commun</span>
              {totalRuns > 0 && <span className="mono">{totalRuns} runs{sweeping ? ' · 2 Workers' : ''}</span>}
            </div>
            <div className="preset-chips" role="group" aria-label="Préréglages de protocole">
              <button type="button" disabled={!!progress} onClick={() => applyPreset([1, 2, 4, 8], '3', '600')}>Rapide</button>
              <button type="button" disabled={!!progress} onClick={() => applyPreset([10, 20, 40, 60], '5', '1800')}>Standard</button>
              <button type="button" disabled={!!progress} onClick={() => applyPreset([10, 20, 40, 60, 80, 100], '10', '3600')}>Complet</button>
              <button type="button" disabled={!!progress} aria-expanded={rangeOpen} onClick={() => setRangeOpen((v) => !v)}>Plage…</button>
            </div>
            {rangeOpen && <div className="fleet-range-box">
              <label>Min <input type="number" min={1} max={300} value={rangeFields.min} onChange={(e) => setRangeFields({ ...rangeFields, min: e.target.value })} /></label>
              <label>Max <input type="number" min={1} max={300} value={rangeFields.max} onChange={(e) => setRangeFields({ ...rangeFields, max: e.target.value })} /></label>
              <label>Pas <input type="number" min={1} max={100} value={rangeFields.step} onChange={(e) => setRangeFields({ ...rangeFields, step: e.target.value })} /></label>
              <button type="button" className="btn-compact" onClick={applyFleetRange}>OK</button>
            </div>}
            <div className="campaign-fields">
              {field('fleets', 'Tailles de flotte')}
              {field('replications', 'Réplications R (2–30)')}
              {field('seconds', 'Durée simulée (s)')}
              {field('seed', 'Graine de campagne')}
            </div>

            {!sweeping && varying && <div className="varies" aria-label="Ce qui varie entre les plans choisis" role="group" data-varies={`${varying.plan ? 'plan' : ''}${varying.control ? ' pilotage' : ''}`.trim()}>
              <div className="varies-row"><dt>Plan</dt><dd className={varying.plan ? 'differs' : ''}>{varying.plan ? 'varie' : 'identique'}</dd></div>
              <div className="varies-row"><dt>Pilotage</dt><dd className={varying.control ? 'differs' : ''}>{varying.control ? picked.map((c) => METHODS[c.method ?? 'whole']).join(' / ') : `identique (${METHODS[picked[0].method ?? 'whole']})`}</dd></div>
              <div className="varies-row"><dt>Protocole</dt><dd className="mono">{protocolText}</dd></div>
              {variationDetails(configurationsOf(picked)).filter((v) => v.param !== 'method').map((v) => <div className="varies-row" key={v.param}><dt>{v.label}</dt><dd className="differs">{v.values.join(' / ')}</dd></div>)}
              {!varying.plan && !varying.control && <p className="error">Plans et pilotages identiques : rien ne varie entre ces cartes.</p>}
            </div>}
          </div>
        </div>

        <div className="wb-sidebar-foot">
          {error && <p role="alert" className="error">{error}</p>}
          {gainsError && <p role="alert" className="error">Gain marginal non calculé : {gainsError}</p>}
          {progress && <div className="wb-progress" role="status"><progress value={progress.done} max={progress.total} /> <span>{progress.done} / {progress.total} réplications</span></div>}
          <button type="button" className={progress ? '' : 'primary'} onClick={progress ? stop : start}>
            {progress ? 'Annuler' : 'Lancer la campagne'}
          </button>
        </div>
      </aside>

      <main className="wb-main">
        {preview && !done && <div className="result-card sweep-preview">
          <div className="section-label">
            <h2>Variantes · {preview.param.label}</h2>
            <span className="mono">{preview.variants.filter((v) => v.valid).length}/{preview.variants.length} valides{preview.maxFleet > 0 ? ` · max ${Math.min(preview.maxFleet, 300)} r.` : ''}</span>
          </div>
          <div className="table-scroll"><table>
            <thead><tr><th scope="col">Valeur</th><th scope="col" aria-label="Emplacements">Empl.</th><th scope="col">Sol libre</th><th scope="col">Flotte maximale</th></tr></thead>
            <tbody>{preview.variants.map((v, i) => <tr key={i}>
              <th scope="row">
                <span className="swatch-inline">
                  <svg width="10" height="10" viewBox="-6 -6 12 12" className={`s${i % MARKERS.length}`} aria-hidden="true"><Marker kind={MARKERS[i % MARKERS.length]} x={0} y={0} /></svg>
                  {v.name}
                </span>
              </th>
              {v.valid ? <><td>{v.slots}</td><td>{number(v.freeShare! * 100)} %</td><td>{Math.min(v.bays!, 300)}</td></> : <td className="error" colSpan={3}>{v.error}</td>}
            </tr>)}</tbody>
          </table></div>
          {preview.error && <p className="error">{preview.error}</p>}
          {preview.warnings.map((warning) => <p className="meta" key={warning}>{warning}</p>)}
        </div>}

        {!done ? (!sweeping &&
          <div className="wb-empty">
            <h2>Banc d’essai comparatif</h2>
            <p>Mesurez 1 à 3 configurations sous un protocole commun, ajustez n’importe quel paramètre sur une carte, ou passez en « Expérience paramétrique » pour balayer un facteur réel.</p>
            <div className="wb-steps">
              <span>1. Choisir ou cloner des plans</span>
              <span>2. Régler les paramètres</span>
              <span>3. Mesurer avec IC 95 %</span>
            </div>
          </div>
        ) : <>
          <div className="protocol-banner">
            <span>
              <strong>R = {R} réplications</strong> · IC 95 % (Student) · MSER-5 · base : {baseText(done.params)} · graine {done.params.seed}
              {done.params.sweep && <> · <strong>{done.params.sweep.label}</strong> ({done.params.sweep.baseName}){done.params.sweep.uncalibrated ? ' · non calibré' : ''}</>}
            </span>
            <span>solveur non validé</span>
          </div>

          {/* Synthèse exécutive */}
          {execSummary && <div className="exec-kpis" aria-label="Synthèse de l’expérience">
            <div className="exec-kpi">
              <span className="exec-kpi-label">Meilleur débit mesuré</span>
              <strong className="mono">{number(execSummary.best.peak!.meanThroughput.mean)} ± {number(execSummary.best.peak!.meanThroughput.half)} <small>bacs/h</small></strong>
              <span className="exec-kpi-sub">{execSummary.best.name} ({execSummary.best.peak!.fleet} r.){execSummary.gainPct !== null && <> · <strong>{execSummary.gainPct >= 0 ? '+' : ''}{number(execSummary.gainPct, 1)} %</strong> vs {execSummary.ref.name}</>}</span>
            </div>
            <div className="exec-kpi">
              <span className="exec-kpi-label">Seuil de saturation observé</span>
              <strong className="mono">{execSummary.saturations.length ? execSummary.saturations.map((s) => `${s.saturation} r.`).join(' / ') : 'Non identifié'}</strong>
              <span className="exec-kpi-sub">{execSummary.saturations.length ? `${execSummary.saturations.length}/${rows.length} config. à plateau ≥ 95 %` : 'Élargir les flottes ou la durée'}</span>
            </div>
            <div className="exec-kpi">
              <span className="exec-kpi-label">Productivité / robot (au pic)</span>
              <strong className="mono">{number(execSummary.bestPerRobot.peak!.perRobot.mean, 1)} ± {number(execSummary.bestPerRobot.peak!.perRobot.half, 1)} <small>bacs/h/r.</small></strong>
              <span className="exec-kpi-sub">{execSummary.bestPerRobot.name} ({execSummary.bestPerRobot.peak!.fleet} r.)</span>
            </div>
            <div className="exec-kpi">
              <span className="exec-kpi-label">Occupation stations (au pic)</span>
              <strong className="mono">{execSummary.best.peak!.stationOccupancy ? `${number(execSummary.best.peak!.stationOccupancy.mean * 100)} ± ${number(execSummary.best.peak!.stationOccupancy.half * 100)} %` : '—'}</strong>
              <span className="exec-kpi-sub">{execSummary.onFront.length}/{rows.length} sur le front capacité / débit</span>
            </div>
          </div>}

          {/* Courbes principales */}
          <div className="result-card">
            <div className="section-label">
              <h2 id="campaign-results" tabIndex={-1}>{done.params.sweep ? 'Effet du paramètre sur le débit' : 'Débit selon la taille de flotte'}</h2>
              {rows.length > 1 && <ul className="legend-list" aria-label="Configurations">{rows.map((s, i) => <li key={s.name}>
                <svg width="12" height="12" viewBox="-7 -7 14 14" className={`s${i % MARKERS.length}`} aria-hidden="true"><Marker kind={MARKERS[i % MARKERS.length]} x={0} y={0} /></svg>
                {i + 1}. {s.name}{!done.params.sweep ? ` · ${s.method}` : ''}
              </li>)}</ul>}
            </div>
            {done.params.sweep && <div className="chart-toolbar">
              {sweepChartMode === 'param' && <label className="inline-select">Flotte affichée
                <select name="result-fleet" aria-label="Flotte affichée" value={breakdownFleet} onChange={(e) => setResultFleet(Number(e.target.value))}>
                  {done.params.fleets.map((fleet) => <option key={fleet} value={fleet}>{fleet} robots</option>)}
                </select>
              </label>}
              {done.params.fleets.length > 1 && <div className="seg" role="group" aria-label="Axe du graphique">
                <button type="button" aria-pressed={sweepChartMode === 'param'} onClick={() => setSweepChartMode('param')}>Par valeur</button>
                <button type="button" aria-pressed={sweepChartMode === 'fleet'} onClick={() => setSweepChartMode('fleet')}>Courbes vs flotte</button>
              </div>}
            </div>}
            <div className="chart-pair">
              <figure><figcaption>Débit total <span className="meta">bacs/h · IC 95 %</span></figcaption>
                <Chart done={done} fleet={breakdownFleet} byFleet={sweepChartMode === 'fleet'} kind="total" value={(r) => r.meanThroughput} unit="bacs/h" label="Débit moyen" /></figure>
              <figure><figcaption>Productivité par robot <span className="meta">bacs/h/robot · IC 95 %</span></figcaption>
                <Chart done={done} fleet={breakdownFleet} byFleet={sweepChartMode === 'fleet'} kind="per-robot" value={(r) => r.perRobot} unit="bacs/h/robot" label="Débit par robot" /></figure>
            </div>
          </div>

          {/* Cartes de synthèse par configuration */}
          <div className="kpi-cards">
            {rows.map((s, i) => <div className="kpi-card" key={s.name}>
              <div className="kpi-card-head">
                <span className="kpi-card-title">
                  <svg width="12" height="12" viewBox="-7 -7 14 14" className={`s${i % MARKERS.length}`} aria-hidden="true"><Marker kind={MARKERS[i % MARKERS.length]} x={0} y={0} /></svg>
                  {s.name}
                </span>
                {rows.length > 1 && <span className={`kpi-badge${s.capacityFront && s.peak ? ' front' : ''}`}>
                  {s.peak ? (s.capacityFront ? 'Sur le front' : 'Dominé') : 'Hors front'}
                </span>}
              </div>
              <div className="kpi-big">
                {s.peak ? <>{number(s.peak.meanThroughput.mean)} <small>± {number(s.peak.meanThroughput.half)} bacs/h ({s.peak.fleet} r.)</small></> : '—'}
              </div>
              <div className="kpi-card-foot">
                <span className="kpi-sat">{s.method} · {s.slots} empl. · emprise {s.area}{s.peak?.stationOccupancy ? ` · stat. ${number(s.peak.stationOccupancy.mean * 100)} %` : ''}</span>
                <button type="button" className="btn-compact" title="Charger cette variante en pause à t = 0 dans Simuler" onClick={() => {
                  try { onSimulate(s.config, s.peak?.fleet ?? done.params.fleets[0], done.seeds[0]) } catch (e) { setError((e as Error).message) }
                }}>Simuler →</button>
              </div>
            </div>)}
          </div>

          {/* Lecture du seuil de saturation observé */}
          <ul className="saturation-note" aria-label="Seuil de saturation observé">{rows.map((s) => <li key={s.name} data-saturation-row={s.name}>
            {rows.length > 1 && <strong>{s.name} : </strong>}
            {s.undetected.length ? <>saturation non identifiée : <strong>chauffe non détectée à {s.undetected.join(', ')} robots</strong>. Allonger la durée simulée.</>
              : s.saturation !== null ? <>débit ≥ {PLATEAU_FRACTION * 100} % du max dès <strong>{s.saturation} robots</strong> (max {number(s.peak!.meanThroughput.mean)} ± {number(s.peak!.meanThroughput.half)} bacs/h à {s.peak!.fleet} r.).{s.decline !== null && <> Creux sous {PLATEAU_FRACTION * 100} % à {s.decline} robots.</>}</>
              : s.decline !== null ? <>saturation non identifiée : <strong>le débit moyen baisse au-delà du pic</strong> ({number(s.peak!.meanThroughput.mean)} ± {number(s.peak!.meanThroughput.half)} bacs/h à {s.peak!.fleet} robots, sous {PLATEAU_FRACTION * 100} % à {s.decline} robots). Resserrer les flottes autour du pic.</>
              : <>saturation non identifiée : il faut au moins deux flottes testées au-delà du seuil. Ajouter de plus grandes flottes.</>}
          </li>)}</ul>

          {/* Décomposition du temps-robot et occupation des stations */}
          <div className="result-card breakdown-card">
            <div className="section-label">
              <h2>Décomposition du temps-robot & stations</h2>
              <div className="chart-toolbar">
                {done.params.fleets.length > 1 && !done.params.sweep && <label className="inline-select">Flotte
                  <select aria-label="Flotte décomposition" value={breakdownFleet} onChange={(e) => setResultFleet(Number(e.target.value))}>
                    {done.params.fleets.map((f) => <option key={f} value={f}>{f} robots</option>)}
                  </select>
                </label>}
                <label className="inline-select">Part affichée
                  <select name="time-metric" aria-label="Part affichée" value={timeMetric} onChange={(e) => setTimeMetric(e.target.value as keyof typeof TIME_METRICS)}>
                    {Object.entries(TIME_METRICS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </div>
            </div>
            <div className="breakdown-grid">
              <div className="breakdown-bars" aria-label={`Répartition du temps-robot à ${breakdownFleet} robots`}>
                <div className="breakdown-legend">
                  <span><i className="work" />Travail</span>
                  <span><i className="lost" />Temps perdu</span>
                  <span><i className="idle" />Sans tâche</span>
                  <span><i className="station" />Occ. stations</span>
                </div>
                {breakdownRows.map(({ name: cfgName, index, result }) => {
                  const work = result?.detected ? Math.max(0, result.workShare.mean * 100) : 0
                  const lost = result?.detected ? Math.max(0, result.lostShare.mean * 100) : 0
                  const idle = result?.detected ? Math.max(0, result.idleShare.mean * 100) : 0
                  const occ = result?.detected && result.stationOccupancy ? Math.max(0, result.stationOccupancy.mean * 100) : null
                  return <div className="breakdown-row" key={cfgName}>
                    <div className="breakdown-head">
                      <span className="swatch-inline">
                        <svg width="10" height="10" viewBox="-6 -6 12 12" className={`s${index % MARKERS.length}`} aria-hidden="true"><Marker kind={MARKERS[index % MARKERS.length]} x={0} y={0} /></svg>
                        <strong>{cfgName}</strong>
                      </span>
                      <span className="mono breakdown-nums">
                        {result?.detected ? `${number(work)} % · ${number(lost)} % · ${number(idle)} %${occ !== null ? ` · stat. ${number(occ)} %` : ''}` : 'Chauffe non détectée'}
                      </span>
                    </div>
                    {result?.detected && <>
                      <div className="share-bar" role="img" aria-label={`${cfgName} : travail ${number(work)} %, temps perdu ${number(lost)} %, sans tâche ${number(idle)} %`}>
                        <span className="work" style={{ width: `${work}%` }} />
                        <span className="lost" style={{ width: `${lost}%` }} />
                        <span className="idle" style={{ width: `${idle}%` }} />
                      </div>
                      {occ !== null && <div className="station-meter" role="img" aria-label={`Occupation stations ${cfgName} : ${number(occ)} %`}>
                        <span style={{ width: `${Math.min(100, occ)}%` }} />
                      </div>}
                    </>}
                  </div>
                })}
              </div>
              <figure className="time-chart">
                <figcaption>{TIME_METRICS[timeMetric]} <span className="meta">% · IC 95 %</span></figcaption>
                <Chart done={done} fleet={breakdownFleet} byFleet={sweepChartMode === 'fleet'} kind="robot-time" label={TIME_METRICS[timeMetric]} unit="%" value={(r) => {
                  const iv = r[timeMetric]
                  return iv ? { mean: iv.mean * 100, half: iv.half * 100 } : undefined
                }} />
              </figure>
            </div>
          </div>

          {/* Front capacité/débit */}
          {rows.length > 1 && <div className="result-card">
            <figure className="bench-front">
              <figcaption>Front capacité / débit <span className="meta">■ sur le front · ● dominé</span></figcaption>
              <Front rows={rows.map((s) => ({ name: s.name, slots: s.slots, peak: s.peak, front: s.capacityFront }))} />
            </figure>
          </div>}

          {/* Tableau comparatif des configurations */}
          <div className="result-card">
            <div className="section-label"><span>Synthèse des configurations</span></div>
            <div className="table-scroll"><table>
              <caption className="sr-only">Comparaison des configurations</caption>
              <thead><tr><th scope="col">Configuration</th><th scope="col">Pilotage</th><th scope="col">Emplacements</th><th scope="col">Emprise</th>
                <th scope="col">Débit max (bacs/h)</th><th scope="col">Seuil</th>{done.params.base === 'pareto' && <th scope="col">Pareto</th>}{rows.length > 1 && <th scope="col">Front</th>}</tr></thead>
              <tbody>{rows.map((s, i) => <tr key={s.name}><th scope="row">{rows.length > 1 ? `${i + 1}. ` : ''}{s.name}</th><td>{s.method}</td><td>{s.slots}</td><td>{s.area}</td>
                <td>{s.peak ? `${number(s.peak.meanThroughput.mean)} ± ${number(s.peak.meanThroughput.half)} (${s.peak.fleet} r.)` : '—'}</td>
                <td>{s.saturation !== null ? `${s.saturation} r.` : '—'}</td>
                {done.params.base === 'pareto' && <td>{s.peak ? s.front ? 'sur le front' : 'dominée' : '—'}</td>}
                {rows.length > 1 && <td>{s.peak ? s.capacityFront ? 'sur le front' : 'dominé' : '—'}</td>}</tr>)}</tbody>
            </table></div>
          </div>

          {/* Tableau détaillé par flotte */}
          <div className="result-card">
            <div className="section-label">
              <span>Détail par taille de flotte</span>
              <label className="inline-select">Tri
                <select aria-label="Trier le tableau" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)}>
                  <option value="default">Ordre des scénarios</option>
                  <option value="throughput">Débit décroissant</option>
                  <option value="perRobot">Débit / robot décroissant</option>
                  <option value="cycle">Cycle moyen croissant</option>
                  <option value="lostShare">Temps perdu croissant</option>
                  <option value="stationOccupancy">Occupation stations décroissante</option>
                </select>
              </label>
            </div>
            <div className="table-scroll"><table>
              <caption className="sr-only">Résultats par configuration et taille de flotte</caption>
              <thead><tr><th scope="col">Configuration</th><th scope="col">Robots</th><th scope="col">Débit (bacs/h)</th><th scope="col">Perdu / libre</th><th scope="col">Chauffe</th>
                <th scope="col">Débit par robot</th><th scope="col">Gain marginal</th><th scope="col">Cycle moyen (s)</th><th scope="col">Temps-robot travail</th><th scope="col">Temps-robot perdu</th><th scope="col">Temps-robot sans tâche</th><th scope="col">Occupation des stations</th><th scope="col">Simuler</th></tr></thead>
              <tbody>{sortedResults.map((r) => { const g = gains.find((m) => m.configuration === r.configuration && m.to === r.fleet)
                return <tr key={`${r.configuration}-${r.fleet}`}><td>{done.params.configurations[r.configuration].name}</td><th scope="row">{r.fleet}</th>
                {r.detected ? <>
                  <td>{number(r.meanThroughput.mean)} ± {number(r.meanThroughput.half)}</td>
                  <td>{number(r.meanLostRatio.mean * 100)} ± {number(r.meanLostRatio.half * 100)} %</td>
                  <td>{number(r.warmupSeconds)} s</td>
                  <td>{number(r.perRobot.mean, 1)} ± {number(r.perRobot.half, 1)}</td>
                  <td>{g ? <span className={g.gain.mean + g.gain.half < 0 ? 'error' : ''}>{number(g.gain.mean, 1)} ± {number(g.gain.half, 1)}</span> : '—'}</td>
                  <td>{Number.isFinite(r.cycleSeconds.mean) ? `${number(r.cycleSeconds.mean)} ± ${number(r.cycleSeconds.half)}${r.cycleReplications < r.throughput.length ? ` (${r.cycleReplications}/${r.throughput.length})` : ''}` : '—'}</td>
                  <td>{number(r.workShare.mean * 100)} ± {number(r.workShare.half * 100)} %</td>
                  <td>{number(r.lostShare.mean * 100)} ± {number(r.lostShare.half * 100)} %</td>
                  <td>{number(r.idleShare.mean * 100)} ± {number(r.idleShare.half * 100)} %</td>
                  <td>{r.stationOccupancy ? `${number(r.stationOccupancy.mean * 100)} ± ${number(r.stationOccupancy.half * 100)} %` : '—'}</td>
                </> : <td colSpan={10} className="error">Chauffe non détectée : allonger la durée simulée.</td>}
                <td><button type="button" className="btn-compact" title="Rejouer la première graine de réplication, en pause à t = 0" onClick={() => {
                  try { onSimulate(done.params.configurations[r.configuration], r.fleet, done.seeds[0]) } catch (e) { setError((e as Error).message) }
                }}>Ouvrir dans Simuler</button></td>
              </tr> })}</tbody>
            </table></div>
          </div>

          {/* Coût de calcul du pilotage */}
          {done.params.configurations.some((c) => c.control) && <div className="result-card">
            <div className="section-label">
              <h2>Coût de calcul du pilotage</h2>
            </div>
            <div className="table-scroll"><table><caption className="sr-only">Opérations reproductibles et durée réelle du calcul</caption>
              <thead><tr><th scope="col">Méthode</th><th scope="col">Robots</th><th scope="col">Opérations</th><th scope="col">Recherches</th><th scope="col">Budgets épuisés</th><th scope="col">Temps réel (s)</th><th scope="col">Horizon</th><th scope="col">Budget</th></tr></thead>
              <tbody>{done.results.map((r) => {
                const reps = done.replications.filter((v) => v.configuration === r.configuration && v.fleet === r.fleet)
                const sum = (key: 'operations' | 'searches' | 'exhausted') => reps.reduce((n, v) => n + (v.controlStats?.[key] ?? 0), 0)
                const pilotage = done.params.configurations[r.configuration].control
                const seconds = (done.timings ?? []).filter((v) => v.configuration === r.configuration && v.fleet === r.fleet).reduce((n, v) => n + v.seconds, 0)
                return <tr key={`${r.configuration}-${r.fleet}`}><th scope="row">{done.params.configurations[r.configuration].name}</th><td>{r.fleet}</td><td>{number(sum('operations'))}</td><td>{number(sum('searches'))}</td><td>{number(sum('exhausted'))}</td><td>{number(seconds, 3)}</td><td>{pilotage?.method !== 'whole' ? pilotage?.horizon ?? '—' : '—'}</td><td>{pilotage?.method !== 'whole' ? number(pilotage?.budget ?? NaN) : '—'}</td></tr>
              })}</tbody></table></div>
          </div>}
        </>}
      </main>
    </div>
  </section>
}
