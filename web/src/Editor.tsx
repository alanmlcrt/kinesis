import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { binCount, editLayout, layoutMetrics, rackBounds, regularLayout, resizeLayout, TEMPLATES, templateLayout, validateLayout, profileLabel, withProfile, type Architecture, type Layout } from './sim/layout.ts'
import { loadPlans, savePlans } from './preferences.ts'
import type { Control } from './sim/control.ts'
import { DEFAULT_CAP, DEFAULT_DEMAND, type DemandSettings } from './sim/demand.ts'
import { POPULARITY, referenceColor } from './colors.ts'

type Tool = 'rack' | 'station' | 'lift' | 'erase'
type Cell = { x: number; z: number }
type Method = Control['method']
// Pilotage des robots au sol ; détails et limites dans docs/VALIDATION.md.
const METHODS: [Method, string, string][] = [
  ['rhcr', 'RHCR priorisé', 'Par défaut. Recherche espace-temps par ordre de priorité, replanifiée au premier arrêt sûr (version simplifiée de la méthode MAPF). Le plus de robots en mouvement, mais le plus coûteux en calcul.'],
  ['yield', 'RHCR + cession', 'RHCR priorisé ; en plus, un robot arrêté qui barre le passage d’un autre s’écarte sur une case voisine dès qu’il n’est ni en service ni en manutention, puis reprend sa route.'],
  ['window', 'Fenêtre glissante', 'Réserve seulement les prochains déplacements, puis replanifie.'],
  ['whole', 'Trajet entier', 'Chaque robot réserve tout son trajet avant de partir. Le plus prudent, mais les robots attendent beaucoup dès que la flotte grandit.'],
]
const ARCHITECTURES: [Architecture, string][] = [['skypod', 'Skypod 2025+'], ['classic', 'Skypod classique'], ['lifts', 'Ascenseurs'], ['autostore', 'AutoStore']]
const STORAGE = [
  { value: 'random', name: 'Aléatoire', description: 'Références mélangées, sans zone dédiée.', cells: '1324241331422431' },
  { value: 'near-station', name: 'Près des stations', description: 'À stock partiel, les places proches des stations sont remplies en premier.', cells: '........12341234' },
  { value: 'by-article', name: 'Par référence', description: 'Les bacs de la même référence sont regroupés.', cells: '1234123412341234' },
  { value: 'abc', name: 'Par popularité', description: 'Référence 1, la plus demandée, près des sorties ; les suivantes aux accès plus éloignés.', cells: '4444333322221111' },
] as const
// Ce qu'il faut savoir d'une technologie pour la configurer ; hypothèses détaillées dans docs/SKYPOD.md et docs/PROFILES.md.
const HOW: Record<Architecture, string> = {
  skypod: 'Le robot roule au sol, passe sous les rayonnages et grimpe dans l’allée entre deux rayonnages face à face : un bac de chaque côté par niveau.',
  classic: 'Même robot grimpeur, mais le sol sous les rayonnages est plein : on circule seulement dans les allées et par les transversales.',
  lifts: 'Robots par étage ; des gaines d’ascenseur relient les étages, une gaine pour un robot à la fois. Placer 1 à 8 gaines.',
  autostore: 'Piles de bacs en grille ; les robots roulent au sommet, creusent la pile et restituent les bacs. Ports en bordure.',
}
// Nouveau plan (modèle, génération) : la demande suit, au plus une référence par bac.
const fitDemand = (d: DemandSettings, plan: Layout): DemandSettings => ({ ...d, references: Math.min(d.references, binCount(plan)) })
const architecture = (l: Layout): Architecture => l.profile === 'lifts' || l.profile === 'autostore' ? l.profile : l.generation === 'classic' ? 'classic' : 'skypod'

function Stepper({ id, label, value, min, max, step = 1, onChange }: { id: string; label: string; value: string; min: number; max: number; step?: number; onChange: (v: string) => void }) {
  const n = Number(value)
  return <div className="field"><label htmlFor={id}>{label}</label><div className="stepper">
    <button type="button" aria-label="Diminuer" title={`${label} : diminuer`} disabled={!(n > min)} onClick={() => onChange(String(Math.max(min, n - step)))}>−</button>
    <input id={id} name={id.replace(/^edit-/, '')} type="number" inputMode="numeric" autoComplete="off" min={min} max={max} step={step} value={value} onChange={(e) => onChange(e.target.value)} />
    <button type="button" aria-label="Augmenter" title={`${label} : augmenter`} disabled={!(n < max)} onClick={() => onChange(String(Math.min(max, n + step)))}>+</button>
  </div></div>
}

function Pills<T extends string>({ name, legend, value, options, onChange }: { name: string; legend: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <fieldset className="pills"><legend>{legend}</legend>{options.map(([v, text]) =>
    <label key={v} className="pill"><input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />{text}</label>)}</fieldset>
}

function MiniPlan({ layout }: { layout: Layout }) {
  return <svg viewBox={`0 0 ${layout.width} ${layout.depth}`} aria-hidden="true">
    <rect className="mini-floor" width={layout.width} height={layout.depth} rx="2" />
    {layout.racks.map((p) => <rect key={`${p.x}-${p.z}`} className="mini-rack" x={layout.profile === 'autostore' ? p.x : p.x - 1} y={p.z} width={layout.profile === 'autostore' ? 1 : 3} height="1" />)}
    {layout.stations.map((p) => <rect key={`${p.x}-${p.z}`} className="mini-station" x={p.x} y={p.z} width="1.6" height="1.6" />)}
  </svg>
}

export function Editor({ layout, count, method: initialMethod, onApply }: { layout: Layout; count: number; method: Method; onApply: (layout: Layout, count: number, method: Method) => void }) {
  useLayoutEffect(() => { document.getElementById('editor-title')?.focus({ preventScroll: true }) }, [])
  const [draft, setDraft] = useState(layout)
  const [history, setHistory] = useState<Layout[]>([])
  const [robots, setRobots] = useState(String(count))
  const [fields, setFields] = useState(() => {
    const rows = new Set(layout.racks.map((p) => p.x))
    return { levels: String(layout.levels), fill: String(layout.fill), rows: String(rows.size), stations: String(layout.stations.length),
      bays: String(Math.max(...Array.from(rows, (x) => layout.racks.filter((p) => p.x === x).length))) }
  })
  const [size, setSize] = useState({ width: String(layout.width), depth: String(layout.depth) })
  const [liftSteps, setLiftSteps] = useState(String(layout.liftSteps ?? 15))
  const [storage, setStorage] = useState(layout.storage)
  const [tool, setTool] = useState<Tool>('rack')
  const [stationKind, setStationKind] = useState<'inbound' | 'outbound'>('outbound')
  const [method, setMethod] = useState(initialMethod)
  const [cursor, setCursor] = useState({ x: 2, z: 2 })
  const [hover, setHover] = useState<Cell | null>(null)
  const [frame, setFrame] = useState<{ w: number; d: number } | null>(null)
  const [error, setError] = useState('')
  const [planName, setPlanName] = useState('')
  const [notice, setNotice] = useState('Brouillon : la simulation en cours continue jusqu’à « Appliquer le plan ».')
  const svg = useRef<SVGSVGElement>(null)
  const current = useRef(draft); current.current = draft
  // Geste en cours : trait de pinceau (un seul pas d'annulation) ou poignée de redimensionnement (base figée au début du geste).
  type Stroke = { kind: 'paint'; tool: Tool; last: Cell; seen: Set<string>; base: Layout; done: number; skipped: number; error: string }
  const gesture = useRef<Stroke | { kind: 'resize'; axis: 'x' | 'z' | 'xz'; x: number; y: number; scale: number; base: Layout } | null>(null)

  const commit = (plan: Layout, record = true) => {
    const previous = current.current
    if (record) setHistory((items) => [...items.slice(-49), previous])
    current.current = plan; setDraft(plan); setSize({ width: String(plan.width), depth: String(plan.depth) })
    setError(''); setNotice('Plan modifié. « Appliquer le plan » redémarre la simulation avec ce plan.')
  }
  const fail = (e: unknown) => setError((e as Error).message)
  const pointAt = (e: PointerEvent) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return { x: p.x, z: p.y }
  }
  const onFloor = (p: Cell) => p.x >= 0 && p.z >= 0 && p.x < current.current.width && p.z < current.current.depth
  // Position visée par l'outil : la travée se centre sous le pointeur (allée sur la colonne paire la plus proche),
  // ramenée dans la zone permise ; stations et gaines sur l'emplacement pair le plus proche ; gomme sur la cellule.
  const snap = (t: Tool, p: Cell): Cell => {
    const l = current.current, b = rackBounds(l), even = (v: number) => Math.round((v - .5) / 2) * 2, clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
    if (t === 'erase') return { x: Math.floor(p.x), z: Math.floor(p.z) }
    if (t === 'rack') return { x: clamp(l.profile === 'autostore' || l.generation !== 'classic' ? Math.floor(p.x) : even(p.x), b.x0, b.x1), z: clamp(Math.floor(p.z), b.z0, b.z1) }
    return { x: clamp(even(p.x), 0, l.width - 2), z: clamp(even(p.z), 0, l.depth - 2) }
  }
  const items = (l: Layout) => l.racks.length + l.stations.length + (l.lifts?.length ?? 0)
  // Pinceau : chaque position traversée depuis le dernier point est traitée, même si le pointeur va vite ;
  // les positions refusées (occupées, hors règles) sont sautées sans interrompre le trait.
  const paint = (g: Stroke, to: Cell, first = false) => {
    const from = g.last, n = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) * 3)
    let plan = current.current
    for (let i = first ? 0 : 1; i <= n; i++) {
      const c = snap(g.tool, { x: from.x + (to.x - from.x) * i / Math.max(1, n), z: from.z + (to.z - from.z) * i / Math.max(1, n) }), id = `${c.x},${c.z}`
      if (g.seen.has(id)) continue
      g.seen.add(id)
      try { const next = editLayout(plan, g.tool, c.x, c.z, stationKind); if (items(next) !== items(plan)) { plan = next; g.done++ } } catch (e) { g.skipped++; g.error ||= (e as Error).message }
      setCursor(c)
    }
    g.last = to
    if (plan !== current.current) commit(plan, false)
  }
  const use = (x: number, z: number) => {
    setCursor({ x, z })
    try { commit(editLayout(current.current, tool, x, z, stationKind)) } catch (e) { fail(e) }
  }
  const resize = (width: number, depth: number, base = current.current, record = true) => {
    try { commit(resizeLayout(base, width, depth), record) } catch (e) { setError(`Sol ${width} × ${depth} impossible : ${(e as Error).message}`) }
  }
  const editSize = (key: 'width' | 'depth', value: string) => {
    setSize((s) => ({ ...s, [key]: value }))
    const n = Number(value), [min, max] = key === 'width' ? [16, 80] : [16, 64]
    if (Number.isInteger(n) && n % 2 === 0 && n >= min && n <= max && n !== current.current[key]) {
      resize(key === 'width' ? n : current.current.width, key === 'depth' ? n : current.current.depth)
    }
  }
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 2) return
    const handle = (e.target as Element).getAttribute('data-handle') as 'x' | 'z' | 'xz' | null
    if (handle && e.button === 0) {
      const box = svg.current!.getBoundingClientRect(), view = svg.current!.viewBox.baseVal
      gesture.current = { kind: 'resize', axis: handle, x: e.clientX, y: e.clientY, scale: box.width / view.width, base: current.current }
      const previous = current.current
      setFrame({ w: previous.width, d: previous.depth }); setHistory((items) => [...items.slice(-49), previous])
    } else {
      const p = pointAt(e)
      if (!onFloor(p)) return
      // Clic droit : gomme le temps du geste, quel que soit l'outil choisi.
      const t: Tool = e.button === 2 ? 'erase' : tool
      setHover(null)
      const g: Stroke = { kind: 'paint', tool: t, last: p, seen: new Set(), base: current.current, done: 0, skipped: 0, error: '' }
      gesture.current = g; paint(g, p, true)
    }
    svg.current!.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const g = gesture.current
    if (g?.kind === 'resize') {
      const step = (start: number, delta: number, max: number) => Math.max(16, Math.min(max, Math.round((start + delta / g.scale) / 2) * 2))
      const width = g.axis === 'z' ? g.base.width : step(g.base.width, e.clientX - g.x, 80)
      const depth = g.axis === 'x' ? g.base.depth : step(g.base.depth, e.clientY - g.y, 64)
      if (width !== current.current.width || depth !== current.current.depth) resize(width, depth, g.base, false)
      return
    }
    const p = pointAt(e), l = current.current
    if (g?.kind === 'paint') { paint(g, { x: Math.max(0, Math.min(l.width - .01, p.x)), z: Math.max(0, Math.min(l.depth - .01, p.z)) }); return }
    const c = onFloor(p) ? snap(tool, p) : null
    setHover((h) => h?.x === c?.x && h?.z === c?.z ? h : c)
  }
  const up = () => {
    const g = gesture.current
    if (g?.kind === 'paint') {
      const plan = current.current
      if (plan !== g.base) { setHistory((items) => [...items.slice(-49), g.base]); setNotice(`${g.done} ${g.tool === 'erase' ? 'retrait' : 'ajout'}${g.done > 1 ? 's' : ''}${g.skipped ? ` · ${g.skipped} position${g.skipped > 1 ? 's' : ''} sautée${g.skipped > 1 ? 's' : ''} (occupée ou hors règles)` : ''}. « Appliquer le plan » redémarre la simulation avec ce plan.`) }
      else if (g.error) setError(g.error) // trait sans effet : raison du refus (gomme comprise, ex. dernière travée)
    }
    gesture.current = null; setFrame(null)
  }
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    const row = tool === 'rack' || tool === 'erase' ? 1 : 2, col = row === 1 && draft.generation !== 'classic' ? 1 : 2
    const dx = e.key === 'ArrowRight' ? col : e.key === 'ArrowLeft' ? -col : 0
    const dz = e.key === 'ArrowDown' ? row : e.key === 'ArrowUp' ? -row : 0
    if (dx || dz) {
      e.preventDefault(); setCursor({ x: Math.max(0, Math.min(draft.width - 2, cursor.x + dx)), z: Math.max(0, Math.min(draft.depth - 2, (row === 2 ? cursor.z - cursor.z % 2 : cursor.z) + dz)) })
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); use(cursor.x - cursor.x % col, cursor.z - cursor.z % row) }
  }
  const ghost = hover
  // Fantôme : emprise de ce que l'outil poserait, ou de l'équipement que la gomme retirerait.
  const ghostShape = useMemo(() => {
    if (!ghost) return null
    const autostore = draft.profile === 'autostore'
    if (tool === 'erase') {
      const rack = draft.racks.find((p) => p.z === ghost.z && Math.abs(p.x - ghost.x) <= (autostore ? 0 : 1))
      const other = [...draft.stations, ...draft.lifts ?? []].some((p) => p.x === ghost.x && p.z === ghost.z)
      return rack && !autostore ? { x: rack.x - 1, w: 3, valid: true } : { x: ghost.x, w: 1, valid: !!rack || other }
    }
    let valid = true
    try { editLayout(draft, tool, ghost.x, ghost.z, stationKind) } catch { valid = false }
    return tool === 'rack' && !autostore ? { x: ghost.x - 1, w: 3, valid } : { x: ghost.x, w: 1, valid }
  }, [draft, tool, ghost?.x, ghost?.z])

  const setArchitecture = (value: Architecture) => {
    try {
      const plan = withProfile(draft, value === 'classic' ? 'skypod' : value, undefined, Number(liftSteps))
      if (value === 'classic') plan.generation = 'classic'
      else if (plan.generation) plan.generation = '2025+'
      validateLayout(plan); commit(plan); setTool('rack')
    } catch (e) { fail(e) }
  }
  const arch = architecture(draft)
  const templates = useMemo(() => TEMPLATES.filter((t) => t.architecture === arch).map((t) => {
    try { const plan = templateLayout(t.id, draft.width, draft.depth, Number(fields.levels) || 1, Number(fields.stations) || 1); return { ...t, plan, metrics: layoutMetrics(plan), error: '' } }
    catch (e) { return { ...t, plan: null, metrics: null, error: (e as Error).message } }
  }), [arch, draft.width, draft.depth, fields.levels, fields.stations])
  const useTemplate = (plan: Layout) => {
    try {
      const next = { ...plan, flow: 'through' as const, fill: Number(fields.fill), storage, ...(plan.profile === 'lifts' ? { liftSteps: Number(liftSteps) } : {}), ...(draft.demand ? { demand: fitDemand(draft.demand, { ...plan, fill: Number(fields.fill) }) } : {}) }
      validateLayout(next); commit(next); setTool('rack'); setCursor({ x: 2, z: 2 })
      setFields((f) => ({ ...f, stations: String(plan.stations.length) }))
    } catch (e) { fail(e) }
  }
  const build = () => {
    try {
      const plan = withProfile(regularLayout(draft.width, draft.depth, Number(fields.rows), Number(fields.bays), Number(fields.levels), Number(fields.stations), Number(fields.fill), storage, draft.generation), draft.profile ?? 'skypod', undefined, Number(liftSteps))
      commit(draft.demand ? { ...plan, demand: fitDemand(draft.demand, plan) } : plan)
      setCursor({ x: 2, z: 2 })
    } catch (e) { fail(e) }
  }
  const finished = () => ({ ...draft, levels: Number(fields.levels), fill: Number(fields.fill), storage, ...(draft.profile === 'lifts' ? { liftSteps: Number(liftSteps) } : {}) })
  // Le brouillon rejoint les plans comparables (onglet Analyser) sans redémarrer le run.
  const savePlan = () => {
    try {
      const name = planName.trim(), { plans } = loadPlans()
      if (!name || name.length > 40 || plans.some((p) => p.name === name)) throw new RangeError('Choisir un nom de 1 à 40 caractères, différent des plans enregistrés.')
      const plan = finished(); validateLayout(plan)
      const warning = savePlans([...plans, { name, layout: plan, method: pilot }])
      if (warning) throw new RangeError(warning)
      setError(''); setPlanName(''); setNotice(`Plan « ${name} » enregistré pour les comparaisons.`)
    } catch (e) { fail(e) }
  }
  const apply = () => { try { const plan = finished(); validateLayout(plan); onApply(plan, Number(robots), pilot) } catch (e) { fail(e) } }
  const metrics = (() => { try { return layoutMetrics({ ...draft, levels: Number(fields.levels) || 1 }) } catch { return null } })()
  const autostore = draft.profile === 'autostore', classic = draft.generation === 'classic', lifts = draft.profile === 'lifts'
  // Classique et Lifts : fenêtre, RHCR et cession se figent (campagne du 20 octobre) ; seul le trajet entier est proposé.
  const wholeOnly = classic || lifts
  const pilot: Method = wholeOnly ? 'whole' : method
  const view = frame ?? { w: draft.width, d: draft.depth }
  // Demande : écrite dans le brouillon au premier réglage (annulable) ; carte jamais touchée, plan sans champ demand.
  const bins = binCount({ ...draft, levels: Number(fields.levels) || 1, fill: Number(fields.fill) || 1 }), maxReferences = Math.min(500, bins)
  const demand: DemandSettings = draft.demand ?? { ...DEFAULT_DEMAND, references: Math.min(DEFAULT_DEMAND.references, bins) }
  const capRows = Math.max(0, Math.min(500, Math.floor(demand.references) || 0))
  const editDemand = (patch: Partial<DemandSettings>) => commit({ ...current.current, demand: { ...demand, ...patch } })
  const fleetLimit = Math.min(300, metrics?.fleet ?? 300)
  const sliderMax = Math.max(1, fleetLimit)
  useLayoutEffect(() => { setRobots((value) => String(Math.min(sliderMax, Math.max(1, Number(value) || 1)))) }, [sliderMax])

  // Couches mémorisées : survoler le plan ne redessine ni la grille (jusqu'à 5 120 cases) ni les équipements.
  const grid = useMemo(() => Array.from({ length: draft.width * draft.depth }, (_, i) => {
    // Une case = une cellule du moteur ; emplacements aux coordonnées paires, voies entre eux.
    const x = i % draft.width, z = Math.floor(i / draft.width), slot = x % 2 === 0 && z % 2 === 0
    return <rect key={i} className={slot ? 'plan-cell' : 'plan-lane'} data-cell={x % 2 === 0 || autostore ? `${x},${z}` : undefined} x={x + .06} y={z + .06} width=".88" height=".88" rx=".18" />
  }), [draft.width, draft.depth, autostore])
  const equipment = useMemo(() => <>
    {draft.racks.map((p) => <g key={`r${p.x}-${p.z}`} className="plan-rack">
      {!autostore && [-1, 1].map((side) => <rect key={side} className="plan-stock" x={p.x + side + .08} y={p.z + .08} width=".84" height=".84" rx=".2" />)}
      <rect x={p.x + .08} y={p.z + .08} width=".84" height=".84" rx=".2" />
      <text x={p.x + .5} y={p.z + .7} style={{ fontSize: '.6px' }}>{autostore ? 'P' : 'R'}</text></g>)}
    {draft.lifts?.map((p) => <g key={`l${p.x}-${p.z}`} className="plan-station plan-lift"><rect x={p.x + .08} y={p.z + .08} width=".84" height=".84" rx=".2" /><text x={p.x + .5} y={p.z + .7}>L</text></g>)}
    {draft.stations.map((p) => <g key={`s${p.x}-${p.z}`} className="plan-station"><title>{p.kind === 'inbound' ? 'Réception · charge' : 'Préparation · décharge'}</title><rect x={p.x + .08} y={p.z + .08} width=".84" height=".84" rx=".2" /><text x={p.x + .5} y={p.z + .7}>{p.kind === 'inbound' ? 'E' : 'S'}</text></g>)}
  </>, [draft, autostore])

  return <section className="editor studio" aria-labelledby="editor-title">
    <div className="board">
      <header className="board-head">
        <div><h1 id="editor-title" tabIndex={-1}>Concevoir l’entrepôt</h1><p className="meta">{profileLabel(draft)} · implantation illustrative · dimensions en cellules de simulation</p></div>
      </header>
      <div className="toolbar">
        <div className="tools" role="group" aria-label="Outil de placement">
          {(['rack', 'station', ...(draft.profile === 'lifts' ? ['lift'] as const : []), 'erase'] as const).map((t) => <button key={t} type="button" className={`tool tool-${t}`} aria-pressed={tool === t} onClick={() => setTool(t)}>
            <i aria-hidden="true" />{t === 'rack' ? (autostore ? 'Pile' : 'Travée') : t === 'station' ? 'Station' : t === 'lift' ? 'Ascenseur' : 'Gomme'}</button>)}
        </div>
        <button type="button" className="undo" disabled={!history.length} onClick={() => {
          const previous = history[history.length - 1]
          if (tool === 'lift' && previous.profile !== 'lifts') setTool('rack')
          current.current = previous; setDraft(previous); setSize({ width: String(previous.width), depth: String(previous.depth) }); setLiftSteps(String(previous.liftSteps ?? 15)); setStorage(previous.storage)
          setHistory(history.slice(0, -1)); setCursor({ x: 2, z: 2 }); setError(''); setNotice('Dernière modification du plan annulée.')
        }}><span aria-hidden="true">↶ </span>Annuler la modification</button>
      </div>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Type de station">
          <button type="button" aria-pressed={tool === 'station' && stationKind === 'inbound'} onClick={() => { setTool('station'); setStationKind('inbound') }}>Charger l’entrepôt</button>
          <button type="button" aria-pressed={tool === 'station' && stationKind === 'outbound'} onClick={() => { setTool('station'); setStationKind('outbound') }}>Décharger les articles</button>
        </div>
        <p className="meta">Entrée / sortie de marchandises · poser en bordure du plan pour relier les convoyeurs.</p>
      </div>
      <div className="matrix">
        <div className="ruler ruler-x"><span className="ruler-line" aria-hidden="true" />
          <div className="dimension"><label htmlFor="edit-width">Largeur (cellules)</label><div className="stepper">
            <button type="button" aria-label="Largeur : moins" disabled={draft.width <= 16} onClick={() => resize(draft.width - 2, draft.depth)}>−</button>
            <input id="edit-width" name="width" type="number" min="16" max="80" step="2" autoComplete="off" value={size.width} aria-invalid={size.width !== String(draft.width)}
              onChange={(e) => editSize('width', e.target.value)} onBlur={() => setSize((s) => ({ ...s, width: String(current.current.width) }))} />
            <button type="button" aria-label="Largeur : plus" disabled={draft.width >= 80} onClick={() => resize(draft.width + 2, draft.depth)}>+</button></div></div>
          <span className="ruler-line" aria-hidden="true" /></div>
        <div className="ruler ruler-z"><span className="ruler-line" aria-hidden="true" />
          <div className="dimension"><label htmlFor="edit-depth">Profondeur (cellules)</label><div className="stepper">
            <button type="button" aria-label="Profondeur : moins" disabled={draft.depth <= 16} onClick={() => resize(draft.width, draft.depth - 2)}>−</button>
            <input id="edit-depth" name="depth" type="number" min="16" max="64" step="2" autoComplete="off" value={size.depth} aria-invalid={size.depth !== String(draft.depth)}
              onChange={(e) => editSize('depth', e.target.value)} onBlur={() => setSize((s) => ({ ...s, depth: String(current.current.depth) }))} />
            <button type="button" aria-label="Profondeur : plus" disabled={draft.depth >= 64} onClick={() => resize(draft.width, draft.depth + 2)}>+</button></div></div>
          <span className="ruler-line" aria-hidden="true" /></div>
        <svg ref={svg} className="plan" viewBox={`-1 -1 ${view.w + 4} ${view.d + 4}`} style={{ '--ratio': (view.w + 4) / (view.d + 4) } as CSSProperties} tabIndex={0} role="group"
          aria-label={`Plan ${draft.width} par ${draft.depth}. Emplacement x ${cursor.x}, z ${cursor.z}. Outil ${tool}.`} aria-describedby="plan-help"
          onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setHover(null)} onContextMenu={(e) => e.preventDefault()}>
          <rect className="plan-ground" width={draft.width} height={draft.depth} rx=".6" />
          {grid}
          {equipment}
          {ghostShape && <rect className={`plan-ghost${ghostShape.valid ? '' : ' invalid'}${tool === 'erase' ? ' erase' : ''}`} x={ghostShape.x} y={ghost!.z} width={ghostShape.w} height="1" rx=".25" />}
          <rect className="plan-cursor" x={cursor.x} y={cursor.z} width="1" height="1" rx=".25" />
          <rect className="handle" data-handle="x" x={draft.width + .5} y={draft.depth / 2 - 2.5} width="1" height="5" rx=".5"><title>Étirer la largeur</title></rect>
          <rect className="handle" data-handle="z" x={draft.width / 2 - 2.5} y={draft.depth + .5} width="5" height="1" rx=".5"><title>Étirer la profondeur</title></rect>
          <circle className="handle" data-handle="xz" cx={draft.width + 1} cy={draft.depth + 1} r=".9"><title>Étirer le sol</title></circle>
        </svg>
      </div>
      <p id="plan-help" className="meta">Cliquer pour poser, maintenir le clic et glisser pour dessiner. Clic droit : gommer. Poignées pour étirer le sol ; au clavier : flèches puis Entrée. {autostore ? 'Une pile occupe une cellule.' : `Une travée = allée de grimpe R entre deux rayonnages, un bac de chaque côté par niveau ; ${classic ? 'deux allées voisines à 4 cellules (cellule pleine entre les rayonnages)' : 'rayonnages voisins dos à dos, sans case vide'}.`}</p>
      <span className="sr-only" role="status">Emplacement x {cursor.x}, z {cursor.z}.</span>
    </div>

    <aside className="side" aria-label="Réglages du plan"><div className="side-scroll">
      <div className="card setup">
        <div className="setup-step"><Pills name="architecture" legend="1 · Technologie" value={arch} options={ARCHITECTURES} onChange={setArchitecture} />
          <p className="meta how">{HOW[arch]}</p></div>
        <div className="setup-step"><h2>2 · Partir d’un modèle <span className="meta">généré sur le sol actuel, {draft.width} × {draft.depth}</span></h2>
          <div className="presets" role="group" aria-label="Modèles pour cette technologie">
            {templates.map((t) => <button key={t.id} type="button" data-preset={t.id} className="preset" disabled={!t.plan} title={t.error || t.purpose} onClick={() => t.plan && useTemplate(t.plan)}>
              {t.plan ? <MiniPlan layout={t.plan} /> : <span className="mini-empty" aria-hidden="true" />}
              <span>{t.name}<small>{t.metrics ? `${t.metrics.slots} empl. · ${Math.round((1 - t.metrics.freeShare) * 100)} % du sol occupé · ${t.metrics.fleet} robots max` : t.error}</small><small className="purpose">{t.purpose}</small></span></button>)}
          </div></div>
      </div>
      <div className="card">
        <h2>Stock et flux</h2>
        <label className="choice"><input type="checkbox" checked={draft.flow === 'through'} onChange={(e) => {
          try { const next = { ...draft, flow: e.target.checked ? 'through' as const : undefined }; validateLayout(next); commit(next) } catch (e) { fail(e) }
        }} />Flux entrée → stock → sortie</label>
        <p className="meta">{draft.flow ? 'Les caisses quittent le stock et disparaissent en bout de convoyeur. De nouvelles caisses arrivent par les entrées.' : 'Cycle fermé : le robot rapporte la caisse en stock.'}</p>
        {draft.profile === 'lifts' && <Stepper id="lift-duration" label="Ascenseur · pas par niveau (0,1 s)" value={liftSteps} min={5} max={100} step={5} onChange={setLiftSteps} />}
        <div className="field-grid">
          <Stepper id="edit-levels" label="Niveaux" value={fields.levels} min={1} max={8} onChange={(v) => setFields({ ...fields, levels: v })} />
          <Stepper id="edit-fill" label="Remplissage (%)" value={fields.fill} min={1} max={100} step={5} onChange={(v) => setFields({ ...fields, fill: v })} />
        </div>
        <p className="meta">Le remplissage fixe le stock présent au lancement. Un seul type d’article par bac.</p>
      </div>
      <div className="card storage-card">
        <fieldset className="storage-options" aria-describedby="storage-key">
          <legend>Rangement</legend>
          {STORAGE.map((option) => <label className="storage-option" key={option.value}>
            <input type="radio" name="storage" value={option.value} checked={storage === option.value} onChange={() => setStorage(option.value)} aria-labelledby={`storage-${option.value}-name`} aria-describedby={`storage-${option.value}-help`} />
            <span className="storage-name" id={`storage-${option.value}-name`}>{option.name}<span className="storage-check" aria-hidden="true">{storage === option.value ? '✓' : ''}</span></span>
            <span className="storage-sketch" aria-hidden="true">
              <span className="storage-grid">{[...option.cells].map((ref, i) => {
                const article = Number(ref) - 1
                return <span className={`storage-cell${ref === '.' ? ' empty' : ''}`} key={i} style={ref === '.' ? undefined : { backgroundColor: referenceColor(article, 4) }}>
                  {ref !== '.' && <span className="storage-letter">{ref}</span>}
                </span>
              })}</span>
              <span className="storage-station">↓ {option.value === 'near-station' ? 'stations' : 'sortie'}</span>
            </span>
            <span className="meta" id={`storage-${option.value}-help`}>{option.description}</span>
          </label>)}
        </fieldset>
        <div className="storage-legend" id="storage-key">
          <div className="scale"><span>Réf. 1</span><span className="ramp" style={{ background: `linear-gradient(90deg, ${POPULARITY.join(', ')})` }} /><span>Réf. {capRows || '—'}</span></div>
          <p className="meta">{demand.profile === 'uniform' ? 'Profil uniforme : toutes les références sont également demandées ; la couleur suit seulement le numéro de référence.' : 'Couleur = rang de popularité : référence 1 = la plus demandée (foncé), jusqu’à la dernière, la moins demandée (clair).'} Forme du contenu = référence modulo 4. Schémas sur 4 références ; case vide : place libre.</p>
        </div>
        <details className="storage-help">
          <summary>Comment sont rangées les nouvelles caisses ?</summary>
          <p className="meta">Le choix organise le stock au lancement. En flux entrée → stock → sortie, une caisse entrante reprend la référence et l’emplacement d’une caisse sortie : les robots conservent ainsi le rangement, sans déplacer les autres bacs.</p>
          <p className="meta">AutoStore : insertion au sommet de la pile. Le rangement par popularité place la référence 1 aux meilleurs accès, puis les suivantes, hauteur ou profondeur incluses. L’ordre de popularité vient du profil de la carte Demande, hypothèse illustrative : aucune donnée de vente réelle n’est utilisée.</p>
        </details>
      </div>
      <div className="card demand-card">
        <h2>Demande <span className="meta">commandes monolignes, file toujours pleine</span></h2>
        <Pills name="demand-profile" legend="Profil de commandes" value={demand.profile} options={[['uniform', 'Uniforme'], ['concentrated', 'Concentré']]} onChange={(profile) => editDemand({ profile })} />
        {demand.profile === 'concentrated' && <>
          <div className="field-grid">
            <Stepper id="demand-hot" label="X % des références" value={String(demand.hot)} min={1} max={98} onChange={(v) => editDemand({ hot: Number(v) })} />
            <Stepper id="demand-share" label="Y % de la demande" value={String(demand.share)} min={2} max={99} onChange={(v) => editDemand({ share: Number(v) })} />
          </div>
          <p className="meta">Hypothèse illustrative : {demand.hot} % des références font {demand.share} % des lignes, sans données de vente réelles.</p>
        </>}
        <div className="field-grid">
          <Stepper id="demand-references" label="Références" value={String(demand.references)} min={1} max={maxReferences} onChange={(v) => editDemand({ references: Number(v) })} />
          <Stepper id="demand-queue" label="File (lignes)" value={String(demand.queue)} min={1} max={1000} step={10} onChange={(v) => editDemand({ queue: Number(v) })} />
        </div>
        <p className="meta">1 à {maxReferences} références (au plus une par bac, {bins} bac{bins > 1 ? 's' : ''} au lancement) ; file de 1 à 1 000 lignes. File toujours pleine : on mesure une capacité, pas un taux de service.</p>
        <Pills name="demand-grouping" legend="Regroupement" value={demand.grouping ?? 'line'} options={[['line', 'Une ligne par visite'], ['batch', 'Batch par référence']]} onChange={(grouping) => editDemand({ grouping })} />
        {demand.grouping === 'batch' && <>
          <p className="meta" id="demand-caps-help">Un bac présenté sert les lignes en attente de sa référence, jusqu’à son plafond (1 à 1 000 lignes, {DEFAULT_CAP} par défaut).</p>
          <div className="demand-caps" role="region" aria-label="Plafonds par référence" aria-describedby="demand-caps-help" tabIndex={0}>
            <table><thead><tr><th scope="col">Référence</th><th scope="col">Plafond (lignes / visite)</th></tr></thead>
              <tbody>{Array.from({ length: capRows }, (_, i) => <tr key={i}>
                <th scope="row"><label htmlFor={`demand-cap-${i}`}><span className="article-swatch" aria-hidden="true" style={{ backgroundColor: referenceColor(i, capRows) }} />Réf. {i + 1}<span className="sr-only"> · plafond</span></label></th>
                <td><input id={`demand-cap-${i}`} name={`demand-cap-${i}`} type="number" inputMode="numeric" autoComplete="off" min={1} max={1000} value={String(demand.caps?.[i] ?? DEFAULT_CAP)}
                  onChange={(e) => editDemand({ caps: Array.from({ length: capRows }, (_, j) => j === i ? Number(e.target.value) : demand.caps?.[j] ?? DEFAULT_CAP) })} /></td>
              </tr>)}</tbody></table>
          </div>
        </>}
      </div>
      <div className="card fleet-card">
        <h2 className="fleet-heading">Flotte <output id="fleet-value" htmlFor="edit-robots-slider">{robots} robot{Number(robots) > 1 ? 's' : ''}</output></h2>
        <label htmlFor="edit-robots-slider" className="sr-only">Nombre de robots</label>
        <input id="edit-robots-slider" className="fleet-slider" name="robots-slider" type="range" min={1} max={sliderMax} step={1}
          value={Math.min(sliderMax, Math.max(1, Number(robots) || 1))} disabled={fleetLimit < 1} aria-describedby="fleet-capacity"
          onChange={(e) => setRobots(e.target.value)} />
        <div className="fleet-bounds meta" aria-hidden="true"><span>1 robot</span><span>{fleetLimit} robots max</span></div>
        <p id="fleet-capacity" className="meta">{metrics ? `${robots || 0} robots pour ${metrics.fleet} baies de stationnement au plus.` : 'De 1 à 300 robots ; la compatibilité du plan est vérifiée à l’application.'}</p>
      </div>
      <div className="card">
        <Pills name="method" legend="Pilotage des robots (recherche de chemin)" value={pilot} options={METHODS.filter(([v]) => !wholeOnly || v === 'whole').map(([v, text]) => [v, text])} onChange={setMethod} />
        <p className="meta how">{wholeOnly ? `${classic ? 'Skypod classique' : 'Étages et gaines'} : fenêtre, RHCR et cession se figent sur ces plans (${classic ? '36' : '18'} réplications figées sur ${classic ? '36' : '18'}, campagne du 20 octobre, un seul run par case) ; seul le trajet entier est proposé.` : METHODS.find(([v]) => v === pilot)![2]}</p>
      </div>
      {metrics && <dl className="card tiles">
        <div><dt>Emplacements</dt><dd>{metrics.slots}</dd></div>
        <div><dt>Sol libre</dt><dd>{Math.round(metrics.freeShare * 100)} %</dd></div>
        <div><dt>{autostore ? 'Piles' : 'Travées'}</dt><dd>{draft.racks.length}</dd></div>
        <div><dt>Stations</dt><dd>{draft.stations.length}</dd></div>
        <p className="plan-metrics meta">{metrics.slots} emplacements · sol libre {Math.round(metrics.freeShare * 100)} % · {metrics.fleet} robots au plus (baies de stationnement). Sol libre : part du sol sans stockage au-dessus (hypothèse du modèle).</p>
      </dl>}
      <details className="card regular-settings"><summary>Remplir automatiquement</summary>
        <p className="meta">Répartit des rangées régulières sur le sol actuel ({draft.width} × {draft.depth}). Remplace le plan ; annulation disponible.</p>
        <div className="field-grid">
          <Stepper id="edit-rows" label="Rangées" value={fields.rows} min={1} max={25} onChange={(v) => setFields({ ...fields, rows: v })} />
          <Stepper id="edit-bays" label="Travées / rangée" value={fields.bays} min={1} max={60} onChange={(v) => setFields({ ...fields, bays: v })} />
          <Stepper id="edit-stations" label="Stations" value={fields.stations} min={1} max={12} onChange={(v) => setFields({ ...fields, stations: v })} />
        </div>
        <button type="button" onClick={build}>Générer le plan</button>
      </details>
      <div className="card save-plan">
        <label htmlFor="plan-save-name">Nom pour comparer</label>
        <div className="inline"><input id="plan-save-name" name="plan-save-name" value={planName} maxLength={40} placeholder="Ex. Dense" onChange={(e) => setPlanName(e.target.value)} />
          <button type="button" onClick={savePlan}>Enregistrer pour comparer</button></div>
      </div>
      </div><footer className="side-foot">
        {error ? <p role="alert" className="error">{error}</p> : <p role="status">{notice}</p>}
        <button className="primary launch" type="button" onClick={apply}>Appliquer le plan →</button>
        <p className="meta">Redémarre la simulation, graine conservée ; plan sauvegardé sur cet appareil.</p>
      </footer>
    </aside>
  </section>
}
