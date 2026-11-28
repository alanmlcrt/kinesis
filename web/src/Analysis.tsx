// Analyser, deux usages. « Explorer un plan » : une grille, UN paramètre qui varie (robots et commandes compris), tout le
// reste fixé et visible comme tel. « Comparer des plans » : 2 ou 3 grilles réglées, robots et commandes communs.
// Toute règle et tout chiffre viennent de sim/ ; ce composant met en forme et répartit les réplications sur les Workers
// (protocole : experiment-protocol, section Lab).
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, ErrorBar, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Replication } from './sim/campaign.ts'
import { configure, defaultMethod, exploration, MAX_CANDIDATES, paramLabel, prepareCandidates, PROFILES, settingsOf, TECHNOLOGIES, valueLabel, VARY,
  type Candidate, type ParamKey, type Prepared, type Settings } from './sim/candidates.ts'
import { LAB_SECONDS, MIN_REPLICATIONS, TOLERANCE } from './sim/convergence.ts'
import { templateLayout, TEMPLATES, validateLayout, validateSeed, withTechnology, type Layout } from './sim/layout.ts'
import { influence, largePlan, measures, nextJob, validateFleetSizes, verdict, type Job, type Launch, type Verdict } from './sim/launch.ts'
import { loadPlans, loadTrials, parseBrief, parseTrial, saveTrials, type SavedBrief, type Trial } from './preferences.ts'
import { trialCsv } from './trialCsv.ts'
import type { WorkerJob } from './replication.worker.ts'

declare const __COMMIT__: string
type Simulated = Extract<Prepared, { layout: unknown }>
type Grid = { id: string; name: string; layout: Layout; method: Candidate['method'] }
type View = Pick<Trial, 'brief' | 'candidates' | 'launch' | 'protocol'> & { verdict: Verdict; date?: string }
type Metric = 'lines' | 'perRobot' | 'lost'
type Running = View & { start: number }
type Mode = 'explore' | 'compare'
type Factor = ParamKey | 'robots'
type Range = { from: string; to: string; count: string }

// Grilles prêtes à la taille des mesures de référence (48 × 32, 4 niveaux, 4 stations), technologie de leur modèle par
// défaut. « Étages et gaines » a la grille d'« Équilibré » : non répétée.
const GRIDS: Grid[] = TEMPLATES.filter((t) => t.id !== 'lifts-balanced').map((t) => {
  const layout = templateLayout(t.id, 48, 32, 4, 4)
  return { id: `t:${t.id}`, name: t.name, layout, method: defaultMethod(layout) }
})
const DEMAND = { references: 20, hot: 20, share: 80, queue: 50 }
// Paramètres d'un plan (Comparer : commandes à part, communes) et facteurs d'Explorer (robots et commandes compris).
const PARAMS: ParamKey[] = ['technology', 'storage', 'method', 'grouping', 'levels', 'fill', 'liftSteps']
const FACTORS: Factor[] = ['robots', 'profile', ...PARAMS]
const NUMBERS: Partial<Record<ParamKey, string[]>> = { levels: ['1', '2', '3', '4', '5', '6', '8'], fill: ['25', '50', '75', '100'], liftSteps: ['5', '10', '15', '20', '40'] }
const METRICS: { key: Metric; label: string; unit: string }[] = [
  { key: 'lines', label: 'Débit', unit: 'lignes/h' },
  { key: 'perRobot', label: 'Débit par robot', unit: 'lignes/h par robot' },
  { key: 'lost', label: 'Temps perdu', unit: '% du trajet libre' },
]
const COLORS = ['var(--c1)', 'var(--c2)', 'var(--c3)']
const DASH = ['', '7 4', '2 4']
const HISTORY = 10 // ponytail : 10 essais gardés (localStorage ~5 Mo), export CSV pour conserver plus
const fmt = (v: number, digits = 0) => v.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
const simulated = (candidates: Prepared[]) => candidates.filter((c): c is Simulated => 'layout' in c)
const factorLabel = (f: Factor) => f === 'robots' ? 'Robots' : paramLabel(f)
// Réplication conservée : séries utiles au verdict et aux trois mesures affichées.
const reduce = (r: Replication) => ({ configuration: r.configuration, fleet: r.fleet, seed: r.seed, lines: r.lines, served: r.served, lost: r.lost, free: r.free,
  ...(r.frozenSince !== undefined ? { frozenSince: r.frozenSince } : {}) }) as Replication
// n tailles réparties de a à b, entières et distinctes.
const spread = (a: number, b: number, n: number) => [...new Set(Array.from({ length: n }, (_, i) => Math.round(a + (b - a) * i / Math.max(1, n - 1))))]
// Valeurs possibles d'un paramètre sur une grille et pour des réglages : technologies applicables à la grille, trajet
// entier seul en Classique et Ascenseurs (defaultMethod), ascenseur seulement en technologie Ascenseurs.
function choices(key: ParamKey, grid: Layout, s: Settings): string[] {
  if (key === 'technology') return TECHNOLOGIES.map(([k]) => k).filter((k) => { try { withTechnology(grid, k); return true } catch { return false } })
  if (key === 'method') return defaultMethod(withTechnology(grid, s.technology)) === 'whole' ? ['whole'] : VARY.method.options!.map(([k]) => k)
  if (key === 'liftSteps' && s.technology !== 'lifts') return []
  if (key === 'profile') return PROFILES.map(([k]) => k)
  return NUMBERS[key] ?? VARY[key].options!.map(([k]) => k)
}
// Changer de technologie remet le pilotage par défaut s'il n'y est plus permis.
const adjust = (grid: Layout, s: Settings): Settings => choices('method', grid, s).includes(s.method) ? s : { ...s, method: defaultMethod(withTechnology(grid, s.technology)) }
const short = (key: ParamKey, v: string) => NUMBERS[key] ? (key === 'liftSteps' ? valueLabel(key, v).replace(' par niveau', '') : valueLabel(key, v)) : valueLabel(key, v)

// Essai importé : rapport de la ligne de commande (experiment.mjs --out) ou essai déjà au format de l'écran.
// Verdict toujours recalculé par parseTrial ; réplications réduites comme celles de l'écran.
function imported(json: Record<string, any>): Trial { // eslint-disable-line @typescript-eslint/no-explicit-any
  if (json.brief) return parseTrial(json)
  const l = json.launch, o = json.options ?? {}, full = `Ligne de commande · ${o.grid ?? o.plan ?? 'plan'} · ${o.vary ?? 'robots'}`
  const brief = { ...DEMAND, profile: json.candidates?.[0]?.layout?.demand?.profile ?? 'concentrated', name: full.length > 40 ? `${full.slice(0, 39)}…` : full,
    plans: [String(o.grid ?? o.plan ?? 'plan')], ...(l?.fleet !== undefined ? { fleet: l.fleet } : { fleetSizes: l?.fleetSizes }) }
  return parseTrial({ brief, candidates: json.candidates, launch: { ...l, results: (l?.results ?? []).map(reduce), pending: [] },
    date: String(json.date ?? new Date().toISOString()), code: String(json.code ?? 'cli'), protocol: json.protocol })
}

function Preview({ layout }: { layout: Layout }) {
  const wide = layout.profile === 'autostore' ? 1 : 3
  const racks = layout.racks.map((p) => `M${p.x - (wide - 1) / 2} ${p.z}h${wide}v1h-${wide}z`).join('')
  return <svg className="an-preview" viewBox={`0 0 ${layout.width} ${layout.depth}`} aria-hidden="true">
    <rect width={layout.width} height={layout.depth} className="ground" />
    <path d={racks} className="racks" />
    {layout.stations.map((s, i) => <rect key={i} x={s.x - .5} y={s.z} width="2" height="2" className="station" />)}
  </svg>
}

// Réglages fixés : une liste par paramètre, sauf ceux de `skip`.
function SettingsRows({ grid, settings, onChange, idPrefix, keys }: { grid: Layout; settings: Settings; onChange: (s: Settings) => void; idPrefix: string; keys: ParamKey[] }) {
  return <div className="an-rows">
    {keys.map((key) => {
      const values = choices(key, grid, settings)
      if (!values.length) return null
      return <div key={key} className="an-row">
        <label htmlFor={`${idPrefix}-${key}`}>{paramLabel(key)}</label>
        <select id={`${idPrefix}-${key}`} name={`${idPrefix}-${key}`} value={settings[key]} disabled={values.length < 2}
          onChange={(e) => onChange(adjust(grid, { ...settings, [key]: e.target.value } as Settings))}>
          {values.map((v) => <option key={v} value={v}>{valueLabel(key, v)}</option>)}
        </select>
      </div>
    })}
  </div>
}

function RangeInputs({ range, onChange }: { range: Range; onChange: (r: Range) => void }) {
  return <div className="an-robots">
    de <input name="robots-from" inputMode="numeric" autoComplete="off" aria-label="Robots, de" value={range.from} onChange={(e) => onChange({ ...range, from: e.target.value })} />
    à <input name="robots-to" inputMode="numeric" autoComplete="off" aria-label="Robots, à" value={range.to} onChange={(e) => onChange({ ...range, to: e.target.value })} />
    <select name="robots-count" aria-label="Nombre de points" value={range.count} onChange={(e) => onChange({ ...range, count: e.target.value })}>
      {[2, 3, 4, 5, 6, 8, 10].map((n) => <option key={n} value={n}>{n} points</option>)}
    </select>
  </div>
}

function MetricTabs({ metric, onChange }: { metric: Metric; onChange: (m: Metric) => void }) {
  return <div className="an-seg" role="radiogroup" aria-label="Mesure affichée">
    {METRICS.map((m) => <button key={m.key} type="button" role="radio" aria-checked={metric === m.key} onClick={() => onChange(m.key)}>{m.label}</button>)}
  </div>
}

function ChartTip({ active, payload, label, names, metric }: { active?: boolean; payload?: { payload: Record<string, unknown> }[]; label?: number; names: string[]; metric: Metric }) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload, unit = METRICS.find((m) => m.key === metric)!.unit, digits = metric === 'lines' ? 0 : 1
  return <div className="an-tip">
    <strong>{label} robots</strong>
    {names.map((name, i) => {
      const m = row[`m${i}`] as number | undefined
      return <div key={name} style={{ color: COLORS[i] }}><span className="an-dot" />{name}
        <b>{m === undefined ? '—' : `${fmt(m, digits)} ± ${fmt(row[`h${i}`] as number, digits)}`}</b>
        {m !== undefined && <small>R = {row[`n${i}`] as number}{row[`f${i}`] ? ` · ${row[`f${i}`]} figée(s)` : ''}</small>}</div>
    })}
    <small>{unit}, IC 95 %</small>
  </div>
}

// Courbes selon le nombre de robots (robots qui varient, ou plans comparés) : 3 séries au plus.
function Curves({ view }: { view: View }) {
  const [metric, setMetric] = useState<Metric>('lines')
  const series = simulated(view.candidates).slice(0, 3), names = series.map((c) => c.name)
  const fleets = view.launch.fleetSizes ?? []
  const scale = metric === 'lost' ? 100 : 1
  const data = fleets.map((fleet) => {
    const row: Record<string, unknown> = { fleet }
    series.forEach((_, i) => {
      const p = view.verdict.candidates[i].points.find((q) => q.fleet === fleet), m = p && measures(view.launch, i, p)?.[metric]
      if (!p || !m) return
      row[`m${i}`] = m.mean * scale; row[`h${i}`] = m.half * scale
      row[`b${i}`] = [(m.mean - m.half) * scale, (m.mean + m.half) * scale]
      row[`n${i}`] = p.decision.n; row[`f${i}`] = p.decision.frozen
    })
    return row
  })
  const unit = METRICS.find((m) => m.key === metric)!.unit
  return <>
    <div className="an-result-head">
      <MetricTabs metric={metric} onChange={setMetric} />
      <ul className="an-legend" aria-label="Séries">
        {names.map((n, i) => <li key={n}><svg width="22" height="8" aria-hidden="true"><line x1="1" y1="4" x2="21" y2="4" stroke={COLORS[i]} strokeWidth="2.5" strokeDasharray={DASH[i]} /></svg>{n}</li>)}
      </ul>
    </div>
    <figure className="an-chart" aria-label={`${METRICS.find((m) => m.key === metric)!.label} selon le nombre de robots, en ${unit}`}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 12, right: 24, bottom: 28, left: 8 }}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="fleet" type="number" domain={['dataMin', 'dataMax']} ticks={fleets} tickLine={false} stroke="var(--muted)"
            label={{ value: 'robots', position: 'insideBottom', offset: -16, fill: 'var(--muted)' }} />
          <YAxis tickLine={false} axisLine={false} stroke="var(--muted)" width={64} tickFormatter={(v: number) => fmt(v, metric === 'lines' ? 0 : 1)}
            label={{ value: unit, angle: -90, position: 'insideLeft', offset: 4, fill: 'var(--muted)', style: { textAnchor: 'middle' } }} />
          <Tooltip content={<ChartTip names={names} metric={metric} />} cursor={{ stroke: 'var(--control-line)', strokeDasharray: '3 3' }} />
          {names.map((n, i) => <Area key={`b${n}`} dataKey={`b${i}`} stroke="none" fill={COLORS[i]} fillOpacity={0.12} isAnimationActive={false} activeDot={false} />)}
          {names.map((n, i) => <Line key={n} dataKey={`m${i}`} name={n} stroke={COLORS[i]} strokeWidth={2.5} strokeDasharray={DASH[i]}
            dot={{ r: 4, fill: COLORS[i], strokeWidth: 0 }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false} />)}
        </ComposedChart>
      </ResponsiveContainer>
    </figure>
  </>
}

type BarRow = { name: string; mean?: number; half?: number; n?: number; frozen?: number; delta?: number; distinct?: boolean }
function BarTip({ active, payload, metric, reference }: { active?: boolean; payload?: { payload: BarRow }[]; metric: Metric; reference: string }) {
  if (!active || !payload?.length) return null
  const r = payload[0].payload, digits = metric === 'lines' ? 0 : 1
  return <div className="an-tip"><strong>{r.name}</strong>
    {r.mean === undefined ? <span>Non mesuré (budget épuisé)</span> : <>
      <span><b>{fmt(r.mean, digits)} ± {fmt(r.half!, digits)}</b> {METRICS.find((m) => m.key === metric)!.unit}</span>
      <small>R = {r.n}{r.frozen ? ` · ${r.frozen} figée(s)` : ''}, IC 95 %</small>
      {r.delta !== undefined && <small>Débit : {r.delta > 0 ? '+' : ''}{fmt(r.delta * 100, 1)} % par rapport à {reference}, {r.distinct ? 'écart distingué' : 'écart non distingué (IC chevauchants)'}</small>}
    </>}
  </div>
}

// Un paramètre varie, robots fixés : une barre par valeur testée, intervalle de confiance en moustache.
function Bars({ view }: { view: View }) {
  const [metric, setMetric] = useState<Metric>('lines')
  const fleet = view.launch.fleet!, names = simulated(view.candidates).map((c) => c.name), scale = metric === 'lost' ? 100 : 1
  const inf = influence(view.verdict, fleet)
  const data: BarRow[] = names.map((name, i) => {
    const p = view.verdict.candidates[i].points[0], m = p && measures(view.launch, i, p)?.[metric]
    return m ? { name, mean: m.mean * scale, half: m.half * scale, n: p.decision.n, frozen: p.decision.frozen, ...(inf[i] ? { delta: inf[i]!.delta, distinct: inf[i]!.distinct } : {}) } : { name }
  })
  const unit = METRICS.find((m) => m.key === metric)!.unit
  return <>
    <div className="an-result-head"><MetricTabs metric={metric} onChange={setMetric} /><span className="an-hint">{fleet} robots</span></div>
    <figure className="an-chart" aria-label={`${METRICS.find((m) => m.key === metric)!.label} pour chaque valeur testée, à ${fleet} robots, en ${unit}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 12, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid stroke="var(--line)" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="name" tickLine={false} stroke="var(--muted)" interval={0} />
          <YAxis tickLine={false} axisLine={false} stroke="var(--muted)" width={64} tickFormatter={(v: number) => fmt(v, metric === 'lines' ? 0 : 1)}
            label={{ value: unit, angle: -90, position: 'insideLeft', offset: 4, fill: 'var(--muted)', style: { textAnchor: 'middle' } }} />
          <Tooltip content={<BarTip metric={metric} reference={names[0]} />} cursor={{ fill: 'var(--accent-soft)' }} />
          <Bar dataKey="mean" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={96} isAnimationActive={false}>
            <ErrorBar dataKey="half" width={10} stroke="var(--text)" strokeWidth={1.5} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </figure>
  </>
}

function Result({ view, running, now }: { view: View; running: Running | null; now: number }) {
  const points = view.verdict.candidates.flatMap((v) => v.points), done = points.filter((p) => p.decision.state !== 'continue').length
  const missing = points.filter((p) => p.decision.state === 'uncertain').length
  const elapsed = running ? Math.min(running.protocol.budget, Math.max(0, (now - running.start) / 1000)) : 0
  return <>
    {running && <div className="an-progress" role="status">
      <progress max={running.protocol.budget} value={elapsed} aria-label="Temps de calcul" />
      <span>{done} / {points.length} points mesurés · {fmt(elapsed)} s / {running.protocol.budget} s</span>
    </div>}
    {view.launch.fleet !== undefined ? <Bars view={view} /> : <Curves view={view} />}
    <p className="an-note">
      Moyenne de R ≥ {MIN_REPLICATIONS} réplications (IC 95 % ± {TOLERANCE * 100} %), {fmt(view.protocol.seconds)} s simulées démarrage inclus, mêmes graines pour toutes les valeurs. Temps perdu : descriptif.
      {missing > 0 && ` ${missing} point${missing > 1 ? 's' : ''} non conclu${missing > 1 ? 's' : ''} (budget épuisé) : absent${missing > 1 ? 's' : ''}.`}
    </p>
  </>
}

export function Analysis({ active, onEdit }: { active: boolean; onEdit: () => void }) {
  const initial = useMemo(() => loadTrials(), [])
  const [trials, setTrials] = useState(initial.trials)
  const [selected, setSelected] = useState<Trial | null>(initial.trials.at(-1) ?? null)
  const [mode, setMode] = useState<Mode>('explore')
  // Explorer : une grille, un facteur qui varie et ses valeurs, le reste fixé (robots compris).
  const [gridId, setGridId] = useState(GRIDS[1].id)
  const [fixed, setFixed] = useState<Settings>(() => settingsOf(GRIDS[1].layout, GRIDS[1].method))
  const [factor, setFactor] = useState<Factor>('storage')
  const [values, setValues] = useState<string[]>(['random', 'abc'])
  const [fleetFixed, setFleetFixed] = useState<string | null>(null)
  // Robots dans « Ce qui reste fixé » : un nombre (barres par valeur) ou une plage (une courbe par valeur, 3 au plus).
  const [robotsSpan, setRobotsSpan] = useState<'number' | 'range'>('number')
  // Comparer : 2 ou 3 plans, chacun sa grille et ses réglages ; commandes communes.
  const [slots, setSlots] = useState<{ gridId: string; settings: Settings }[]>(() => [GRIDS[1], GRIDS[0]].map((g) => ({ gridId: g.id, settings: settingsOf(g.layout, g.method) })))
  const [profile, setProfile] = useState<Settings['profile']>('concentrated')
  const [range, setRange] = useState<Range | null>(null)
  const [budget, setBudget] = useState('600')
  const [seed, setSeed] = useState('1')
  const [running, setRunning] = useState<Running | null>(null)
  const [now, setNow] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(initial.warning)
  const control = useRef<{ cancel: () => void } | null>(null)
  const trialsRef = useRef(trials)
  trialsRef.current = trials
  // active : plans enregistrés relus à chaque retour sur l'onglet (Concevoir peut en ajouter).
  const saved = useMemo(() => loadPlans(), [active])
  const grids: Grid[] = useMemo(() => [...GRIDS, ...saved.plans.map((p) => ({ ...p, id: `p:${p.name}` }))], [saved])
  const gridOf = (id: string) => grids.find((g) => g.id === id) ?? GRIDS[1]
  useEffect(() => () => control.current?.cancel(), [])
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(performance.now()), 1000); return () => clearInterval(t) }, [running !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  const grid = gridOf(gridId)
  const robotsVary = mode === 'compare' || factor === 'robots' || robotsSpan === 'range'
  // Candidats préparés par sim/ et capacité commune des robots.
  const prepared = useMemo(() => {
    try {
      const candidates = mode === 'compare'
        ? slots.map((s, i) => configure(`${'ABC'[i]} · ${gridOf(s.gridId).name}`, gridOf(s.gridId).layout, { ...s.settings, profile }))
        : factor === 'robots' ? [configure(grid.name, grid.layout, fixed)] : exploration(grid.layout, fixed, factor, values)
      const all = prepareCandidates({ ...DEMAND, profile: mode === 'compare' ? profile : fixed.profile }, candidates), sims = simulated(all)
      if (!sims.length) return { error: all.map((c) => `${c.name} : ${'reason' in c ? c.reason : ''}`).join(' ; ') }
      return { candidates: all, sims, capacities: sims.map((s) => validateLayout(s.layout)) }
    } catch (e) { return { error: (e as Error).message } }
  }, [mode, grid, fixed, factor, values, slots, profile, grids]) // eslint-disable-line react-hooks/exhaustive-deps
  const capacity = prepared.capacities ? Math.min(...prepared.capacities) : 0
  const rangeShown = range ?? { from: String(Math.max(1, Math.round(capacity * 0.1))), to: String(Math.max(2, Math.round(capacity * 0.4))), count: '5' }
  const fleetSizes = spread(Number(rangeShown.from), Number(rangeShown.to), Number(rangeShown.count))
  const fleetShown = fleetFixed ?? String(Math.max(1, Math.round(capacity * 0.2)))

  const reset = () => { setError(''); setRange(null); setFleetFixed(null) }
  const pickGrid = (id: string) => { const g = gridOf(id), s = settingsOf(g.layout, g.method); setGridId(id); setFixed(s); pickFactor(factor, g.layout, s); reset() }
  // Nouveau facteur : la valeur fixée et la suivante proposées ; facteur à une seule valeur possible : non choisissable.
  function pickFactor(f: Factor, layout = grid.layout, s = fixed) {
    setFactor(f); setError('')
    if (f === 'robots') return
    const all = choices(f, layout, s)
    setValues(all.length < 2 ? [] : [s[f], all.find((v) => v !== s[f])!].sort((a, b) => all.indexOf(a) - all.indexOf(b)))
  }
  const toggleValue = (v: string) => {
    const all = choices(factor as ParamKey, grid.layout, fixed)
    setValues((values.includes(v) ? values.filter((x) => x !== v) : values.length < MAX_CANDIDATES ? [...values, v] : values).sort((a, b) => all.indexOf(a) - all.indexOf(b)))
    setError('')
  }
  const setSlot = (i: number, patch: Partial<{ gridId: string; settings: Settings }>) => {
    setSlots(slots.map((s, k) => k !== i ? s : patch.gridId ? { gridId: patch.gridId, settings: settingsOf(gridOf(patch.gridId).layout, gridOf(patch.gridId).method) } : { ...s, ...patch }))
    reset()
  }

  const start = () => {
    setError('')
    try {
      if (prepared.error || !prepared.sims) throw new RangeError(prepared.error)
      let robots: { fleetSizes: number[] } | { fleet: number }
      if (robotsVary) {
        if (![rangeShown.from, rangeShown.to].every((v) => /^\d+$/.test(v.trim()))) throw new RangeError('Robots : nombres entiers.')
        validateFleetSizes(fleetSizes, capacity); robots = { fleetSizes }
        if (mode === 'explore' && factor !== 'robots' && values.length > 3) throw new RangeError('Avec une plage de robots : 3 valeurs au plus (une courbe chacune).')
      } else {
        const n = Number(fleetShown)
        if (!/^\d+$/.test(fleetShown.trim()) || n < 1 || n > capacity) throw new RangeError(`Robots : entier de 1 à ${capacity}.`)
        robots = { fleet: n }
      }
      const b = Number(budget), s = Number(seed)
      if (!Number.isInteger(b) || b < 30 || b > 600) throw new RangeError('Temps de calcul : 30 à 600 s.')
      validateSeed(s)
      const full = mode === 'compare' ? slots.map((x) => gridOf(x.gridId).name).join(' / ') : `${grid.name} · ${factorLabel(factor)}`
      const plans = [...new Set(mode === 'compare' ? slots.map((x) => gridOf(x.gridId).name) : [grid.name])]
      const brief = parseBrief({ ...DEMAND, profile: mode === 'compare' ? profile : fixed.profile, name: full.length > 40 ? `${full.slice(0, 39)}…` : full, plans, ...robots })
      void run(brief, prepared.candidates!, prepared.sims, prepared.capacities!, b, s)
    } catch (e) { setError((e as Error).message) }
  }

  async function run(brief: SavedBrief, candidates: Prepared[], sims: Simulated[], capacities: number[], budget: number, seed: number) {
    const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)), t0 = performance.now(), seconds = LAB_SECONDS
    const protocol = { seconds, budget, workers: size }
    const l: Launch = { capacities, large: capacities.map(() => false), secondsPerRobot: capacities.map(() => 1), seed, results: [], pending: [], exhausted: false,
      ...(brief.fleet !== undefined ? { fleet: brief.fleet } : { fleetSizes: brief.fleetSizes }) }
    let failure = '', cancelled = false, probed = false, stop!: () => void, wake: (() => void)[] = []
    const stopped = new Promise<null>((r) => { stop = () => r(null) })
    const pool: Worker[] = []
    const notify = () => { const w = wake; wake = []; w.forEach((r) => r()) }
    const finish = () => { pool.forEach((w) => w.terminate()); pool.length = 0; stop(); notify() }
    const fail = (message: string) => { failure ||= message; finish() }
    control.current = { cancel: () => { cancelled = true; finish() } }
    const show = () => { setNow(performance.now()); setRunning({ brief, candidates, protocol, start: t0,
      launch: { ...l, results: [...l.results], pending: [...l.pending] }, verdict: verdict({ ...l, pending: [...l.pending] }) }) }
    type Done = { replication: Replication; seconds: number }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const runs = Array.from({ length: size }, () => {
        const w = new Worker(new URL('./replication.worker.ts', import.meta.url), { type: 'module' })
        let current: ((d: Done) => void) | null = null
        w.onmessage = (e) => e.data.type === 'error' ? fail(e.data.message) : current?.(e.data)
        w.onerror = (e) => fail(`Calcul interrompu : ${e.message}`)
        pool.push(w)
        return (job: Job) => Promise.race([new Promise<Done>((r) => {
          current = r
          const message: WorkerJob = { ...job, layout: sims[job.configuration].layout, control: sims[job.configuration].control, seconds }
          w.postMessage(message)
        }), stopped])
      })
      // Échéance : plus rien n'est lancé, les réplications en cours sont abandonnées (Workers arrêtés).
      timer = setTimeout(() => { l.exhausted = true; finish() }, budget * 1000)
      const over = () => l.exhausted || cancelled || failure !== ''
      show()
      // Sonde : une réplication par candidat à 10 % de la capacité (au moins 1 robot), graine du lancement, non réutilisée.
      const probes: number[] = []
      let k = 0
      await Promise.all(runs.map(async (r) => { while (k < sims.length && !over()) {
        const c = k++, d = await r({ configuration: c, fleet: Math.max(1, Math.round(capacities[c] * 0.1)), seed })
        if (!d) return
        probes[c] = d.seconds / d.replication.fleet
      } }))
      probed = sims.every((_, c) => probes[c] > 0)
      if (!over()) {
        const remaining = budget - (performance.now() - t0) / 1000
        l.secondsPerRobot = probes
        l.large = capacities.map((cap, c) => remaining > 0 && largePlan(cap, probes[c], size, remaining, sims.length))
        show()
        // Chaque Worker libre prend la prochaine réplication ; sans réplication à prendre, il attend le prochain résultat.
        await Promise.all(runs.map(async (r) => {
          while (!over()) {
            const job = nextJob(l)
            if (!job) { if (!l.pending.length) return notify(); await Promise.race([new Promise<void>((res) => wake.push(res)), stopped]); continue }
            l.pending.push(job)
            const d = await r(job)
            if (!d || over()) return
            l.pending.splice(l.pending.indexOf(job), 1)
            l.results.push(reduce(d.replication))
            notify(); show()
          }
        }))
      }
    } catch (e) { fail((e as Error).message) }
    clearTimeout(timer); finish(); control.current = null
    if (cancelled) { setRunning(null); return }
    if (failure) { setRunning(null); setError(`${failure} Calcul arrêté, aucun essai ajouté.`); return }
    if (!probed) { setRunning(null); setError('Temps de calcul épuisé avant le premier point : l’augmenter.'); return }
    l.pending = [] // réplications abandonnées à l'échéance : ni comptées ni utilisées
    const trial: Trial = { brief, candidates, launch: l, verdict: verdict(l), date: new Date().toISOString(), code: __COMMIT__, protocol }
    const next = [...trialsRef.current, trial].slice(-HISTORY)
    setTrials(next); setNotice(saveTrials(next))
    setSelected(trial); setRunning(null)
  }

  const importFile = async (file: File) => {
    try {
      const trial = imported(JSON.parse(await file.text()))
      const next = [...trials, trial].slice(-HISTORY)
      setTrials(next); setSelected(trial); setNotice(saveTrials(next) || `Essai importé : ${file.name}.`)
    } catch (e) { setNotice(`Import impossible : ${(e as Error).message || 'fichier illisible ou incomplet'}.`) }
  }
  const exportCsv = (t: Trial) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([trialCsv(t)], { type: 'text/csv;charset=utf-8' }))
    a.download = `kinesis-${t.brief.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.csv`
    a.click(); URL.revokeObjectURL(a.href)
  }

  const view: View | null = running ?? selected
  const field = (name: string, value: string, set: (v: string) => void, aria: string) =>
    <input name={name} inputMode="numeric" autoComplete="off" aria-label={aria} value={value} onChange={(e) => { set(e.target.value); setError('') }} />
  const capacityHint = capacity > 0 && <small className="an-hint">au plus {capacity} robots sur ce plan</small>
  const varyOptions = factor === 'robots' ? [] : choices(factor, grid.layout, fixed)
  if (!active && !running) return null
  return <section className="an" aria-labelledby="analysis-title" hidden={!active}>
    <h1 id="analysis-title" className="sr-only">Analyser</h1>
    <aside className="an-setup">
      <div className="an-seg an-mode" role="radiogroup" aria-label="Usage">
        <button type="button" role="radio" aria-checked={mode === 'explore'} disabled={!!running} onClick={() => { setMode('explore'); reset() }}>Explorer un plan</button>
        <button type="button" role="radio" aria-checked={mode === 'compare'} disabled={!!running} onClick={() => { setMode('compare'); reset() }}>Comparer des plans</button>
      </div>

      {mode === 'explore' ? <>
        <section className="an-step" aria-labelledby="step-grid">
          <h2 id="step-grid"><span className="an-num">1</span>Grille</h2>
          <div className="an-plans">
            {grids.map((g) => <button key={g.id} type="button" className="an-plan" aria-pressed={g.id === gridId} disabled={!!running} onClick={() => pickGrid(g.id)}>
              <Preview layout={g.layout} /><span>{g.name}</span>{g.id.startsWith('p:') && <small>mon plan</small>}
            </button>)}
          </div>
          <button type="button" className="an-link" onClick={onEdit}>Dessiner une grille dans Concevoir</button>
        </section>

        <section className="an-step an-vary" aria-labelledby="step-vary">
          <h2 id="step-vary"><span className="an-num">2</span>Ce qui varie</h2>
          <div className="an-factors" role="radiogroup" aria-label="Paramètre qui varie">
            {FACTORS.map((f) => {
              const possible = f === 'robots' || choices(f, grid.layout, fixed).length >= 2
              if (f === 'liftSteps' && fixed.technology !== 'lifts') return null
              return <button key={f} type="button" role="radio" aria-checked={factor === f} disabled={!possible || !!running}
                title={possible ? undefined : 'Une seule valeur possible sur cette grille'} onClick={() => pickFactor(f)}>{factorLabel(f)}</button>
            })}
          </div>
          <div className="an-values-panel">
            {factor === 'robots' ? <>
              <span className="an-label">Nombre de robots testés</span>
              <RangeInputs range={rangeShown} onChange={(r) => { setRange(r); setError('') }} />
              {capacity > 0 && <small className="an-hint">{fleetSizes.join(' · ')} robots — au plus {capacity}</small>}
            </> : <>
              <span className="an-label">Valeurs testées <small>{values.length} sur {varyOptions.length}</small></span>
              <div className="an-chips" role="group" aria-label={`${factorLabel(factor)} : valeurs testées`}>
                {varyOptions.map((v) => <button key={v} type="button" aria-pressed={values.includes(v)} onClick={() => toggleValue(v)}>{short(factor, v)}</button>)}
              </div>
            </>}
          </div>
        </section>

        <section className="an-step" aria-labelledby="step-fixed">
          <h2 id="step-fixed"><span className="an-num">3</span>Ce qui reste fixé</h2>
          <div className="an-rows">
            {factor !== 'robots' && <div className="an-row an-robots-row">
              <span className="an-label">Robots</span>
              <div className="an-seg an-span" role="radiogroup" aria-label="Robots : nombre ou plage">
                <button type="button" role="radio" aria-checked={robotsSpan === 'number'} onClick={() => { setRobotsSpan('number'); setError('') }}>Un nombre</button>
                <button type="button" role="radio" aria-checked={robotsSpan === 'range'} onClick={() => { setRobotsSpan('range'); setError('') }}>Une plage</button>
              </div>
              {robotsSpan === 'number' ? field('fixed-robots', fleetShown, setFleetFixed, 'Robots')
                : <><RangeInputs range={rangeShown} onChange={(r) => { setRange(r); setError('') }} />
                  {capacity > 0 && <small className="an-hint">{fleetSizes.join(' · ')} robots · une courbe par valeur, 3 valeurs au plus</small>}</>}
            </div>}
            {factor !== 'profile' && <div className="an-row">
              <label htmlFor="fixed-profile">Commandes</label>
              <select id="fixed-profile" name="fixed-profile" value={fixed.profile} onChange={(e) => { setFixed({ ...fixed, profile: e.target.value as Settings['profile'] }); setError('') }}>
                {PROFILES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </div>}
          </div>
          <SettingsRows idPrefix="fixed" grid={grid.layout} settings={fixed} keys={PARAMS.filter((k) => k !== factor)}
            onChange={(s) => { setFixed(s); if (factor !== 'robots' && !choices(factor, grid.layout, s).every((v) => varyOptions.includes(v))) pickFactor(factor, grid.layout, s); setError('') }} />
          {factor !== 'robots' && capacityHint}
        </section>
      </> : <>
        <section className="an-step" aria-labelledby="step-plans">
          <h2 id="step-plans"><span className="an-num">1</span>Ce qui varie : les plans</h2>
          {slots.map((s, i) => {
            const g = gridOf(s.gridId)
            return <div key={i} className="an-slot" style={{ '--series': COLORS[i] } as CSSProperties}>
              <div className="an-slot-head">
                <span className="an-badge">{'ABC'[i]}</span>
                <select aria-label={`Grille du plan ${'ABC'[i]}`} name={`slot-${i}-grid`} value={s.gridId} disabled={!!running} onChange={(e) => setSlot(i, { gridId: e.target.value })}>
                  {grids.map((x) => <option key={x.id} value={x.id}>{x.name}{x.id.startsWith('p:') ? ' (mon plan)' : ''}</option>)}
                </select>
                {slots.length > 2 && <button type="button" className="an-ghost" aria-label={`Retirer le plan ${'ABC'[i]}`} onClick={() => setSlots(slots.filter((_, k) => k !== i))}>×</button>}
              </div>
              <div className="an-slot-body"><Preview layout={g.layout} />
                <SettingsRows idPrefix={`slot-${i}`} grid={g.layout} settings={s.settings} keys={PARAMS} onChange={(settings) => setSlot(i, { settings })} /></div>
            </div>
          })}
          {slots.length < 3 && <button type="button" className="an-ghost" onClick={() => setSlots([...slots, { gridId: GRIDS[2].id, settings: settingsOf(GRIDS[2].layout, GRIDS[2].method) }])}>+ Ajouter un plan</button>}
        </section>
        <section className="an-step" aria-labelledby="step-common">
          <h2 id="step-common"><span className="an-num">2</span>Commun aux plans</h2>
          <div className="an-field"><span className="an-label">Robots</span><RangeInputs range={rangeShown} onChange={(r) => { setRange(r); setError('') }} />
            {capacity > 0 && <small className="an-hint">{fleetSizes.join(' · ')} robots — au plus {capacity}</small>}</div>
          <div className="an-row">
            <label htmlFor="common-profile">Commandes</label>
            <select id="common-profile" name="common-profile" value={profile} onChange={(e) => { setProfile(e.target.value as Settings['profile']); setError('') }}>
              {PROFILES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </div>
        </section>
      </>}

      <details className="an-more an-step">
        <summary>Calcul</summary>
        <div className="an-pair">
          <label>Temps de calcul (s){field('budget', budget, setBudget, 'Temps de calcul en secondes')}</label>
          <label>Graine{field('seed', seed, setSeed, 'Graine')}</label>
        </div>
      </details>

      <div className="an-go">
        {error && <p role="alert" className="an-error">{error}</p>}
        {running
          ? <button type="button" className="an-primary" onClick={() => control.current?.cancel()}>Arrêter</button>
          : <button type="button" className="an-primary" onClick={start}>Lancer</button>}
      </div>
    </aside>

    <main className="an-board" aria-labelledby="step-result">
      <header className="an-board-head">
        <h2 id="step-result">Résultat{view && <small>{view.brief.name}</small>}</h2>
        {!running && trials.length > 0 && <select aria-label="Essais précédents" value={selected ? trials.indexOf(selected) : ''} onChange={(e) => setSelected(trials[Number(e.target.value)])}>
          {[...trials.keys()].reverse().map((i) => <option key={trials[i].date} value={i}>{trials[i].brief.name} · {new Date(trials[i].date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</option>)}
        </select>}
        {!running && selected && <button type="button" className="an-ghost" onClick={() => exportCsv(selected)}>Exporter CSV</button>}
        {!running && <label className="an-ghost an-import">Importer<input type="file" accept=".json,application/json" className="sr-only"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importFile(f) }} /></label>}
      </header>
      {notice && <p className="an-note" role="status">{notice}</p>}
      {view ? <Result key={view.date ?? 'running'} view={view} running={running} now={now} />
        : <div className="an-empty"><p><b>Explorer</b> : une grille, un seul paramètre qui varie, tout le reste fixé.</p><p><b>Comparer</b> : 2 ou 3 plans réglés, côte à côte.</p></div>}
    </main>
  </section>
}
