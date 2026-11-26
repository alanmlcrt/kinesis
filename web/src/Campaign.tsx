import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { footprint, PRESETS, storageSlots, validateLayout, type Layout } from './sim/layout.ts'
import { BATCH, marginalGains, pareto, type Marginal, peak, resultsCsv, validateCampaign, WINDOW_STEPS, type Base, type CampaignParams, type FleetResult, type Interval, type Replication } from './sim/campaign.ts'
import { declineAfterPeak, PLATEAU_FRACTION, saturation } from './sim/exploration.ts'
import { DT } from './sim/sim.ts'
import { loadPlans, savePlans, type NamedPlan } from './preferences.ts'
import { Exploration } from './Exploration.tsx'
import { DEFAULT_CONTROL } from './sim/control.ts'

declare const __COMMIT__: string
type Timing = { configuration: number; fleet: number; seed: number; seconds: number }
type Done = { params: CampaignParams; seeds: number[]; replications: Replication[]; results: FleetResult[]; date: string; timings?: Timing[] }

const SOLVER = 'non validé scientifiquement ; contrôles MAPF 3D et limites dans docs/VALIDATION.md'
const APPLIED = 'Plan appliqué'
const BUILT_IN: NamedPlan[] = [
  { name: 'Démonstration · 4 rangées', layout: PRESETS.demo },
  { name: 'Compact · 8 rangées', layout: PRESETS.dense },
  { name: 'Étendu · 10 rangées', layout: PRESETS.large },
]
const BASES: Record<Base, string> = {
  capacity: 'Capacité de stockage égale', footprint: 'Emprise au sol égale',
  pareto: 'Front de Pareto (emplacements, emprise, débit maximal mesuré)',
}
const MARKERS = ['circle', 'square', 'triangle'] as const // forme en plus de la couleur pour chaque série
const number = (v: number, digits = 0) => Number.isFinite(v) ? v.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—'
const baseText = (p: CampaignParams) => p.base ? BASES[p.base] : 'sans objet : une seule configuration, aucune comparaison'

function summary(d: Done) {
  const peaks = d.params.configurations.map((_, i) => peak(d.results.filter((r) => r.configuration === i)))
  const front = pareto(d.params.configurations.map((c, i) => ({ slots: storageSlots(c.layout), area: footprint(c.layout), throughput: peaks[i]?.meanThroughput.mean ?? NaN })))
  return d.params.configurations.map((c, i) => ({ name: c.name, slots: storageSlots(c.layout), area: footprint(c.layout), peak: peaks[i], front: front[i],
    saturation: saturation(d.results.filter((r) => r.configuration === i)), decline: declineAfterPeak(d.results.filter((r) => r.configuration === i)),
    undetected: d.results.filter((r) => r.configuration === i && !r.detected).map((r) => r.fleet).sort((a, b) => a - b) }))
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
      comparaison: 'Même plan, capacité et emprise identiques ; seules les réservations des trajets changent.',
      operations: 'Totaux bruts, chauffe incluse : candidats voisins, insertions robot/pas et tests temporels de collision ; budget par recherche.',
      tempsReel: 'Durée totale simulation + pilotage + collecte dans le Worker, chauffe incluse ; observation de ce lot sur cette machine, sans IC.',
      dureesReplications: d.timings,
    } : null,
    configurations: summary(d).map((s) => ({ nom: s.name, emplacements: s.slots, empriseCases: s.area,
      debitMaximalMesure: s.peak ? { flotte: s.peak.fleet, ...s.peak.meanThroughput } : null, seuilSaturationObserve: s.saturation, chuteApresPic: s.decline,
      ...(d.params.base === 'pareto' ? { surLeFront: s.front } : {}) })),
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
      partTempsRobotPerdu: 'pas perdus (attentes après refus et détours) / (robots × pas mesurés), après la chauffe',
      partTempsRobotSansTache: 'pas en phase idle hors attente après refus / (robots × pas mesurés), après la chauffe',
      emplacements: 'colonnes ou piles × niveaux ; puits temporaires AutoStore exclus', emprise: 'largeur × profondeur du sol, en cases, baies et puits inclus',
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
const downloadCsv = (d: Done) => save(resultsCsv(d.params.configurations.map((c) => c.name), d.results, d.params.replications), 'text/csv', `kinesis-campagne-graine-${d.params.seed}.csv`)

function Marker({ kind, x, y }: { kind: typeof MARKERS[number]; x: number; y: number }) {
  if (kind === 'square') return <rect x={x - 4} y={y - 4} width={8} height={8} />
  if (kind === 'triangle') return <polygon points={`${x},${y - 5} ${x + 5},${y + 4} ${x - 5},${y + 4}`} />
  return <circle cx={x} cy={y} r={4} />
}

// Mesure moyenne par taille de flotte avec son intervalle à 95 %, une série par configuration ;
// trait pointillé au seuil de saturation observé de chaque configuration.
function Chart({ done, value, unit, label, kind }: { done: Done; value: (r: FleetResult) => Interval; unit: string; label: string; kind: string }) {
  const names = done.params.configurations.map((c) => c.name)
  const series = names.map((_, i) => done.results.filter((r) => r.configuration === i && r.detected))
  const shown = series.flat()
  if (!shown.length) return null
  const many = names.length > 1
  const W = 380, H = 220, L = 46, B = 36, T = 24, R = 14 // petit repère : texte lisible une fois réduit sur téléphone
  const maxX = Math.max(...shown.map((r) => r.fleet)), maxY = Math.max(...shown.map((r) => value(r).mean + value(r).half))
  const marks = names.map((_, i) => saturation(done.results.filter((r) => r.configuration === i)))
  const raw = maxY / 4 || 1, magnitude = 10 ** Math.floor(Math.log10(raw))
  const stepY = [1, 2, 5, 10].find((m) => m * magnitude >= raw)! * magnitude // graduations rondes
  const topY = Math.ceil(maxY / stepY) * stepY || 1
  // Décalage horizontal léger entre séries : les barres d'erreur d'une même flotte ne se recouvrent pas.
  const x = (v: number, i = 0) => L + v / maxX * (W - L - R) + (many ? (i - (names.length - 1) / 2) * 5 : 0)
  const y = (v: number) => H - B - v / topY * (H - B - T)
  const ticks = Array.from({ length: Math.round(topY / stepY) + 1 }, (_, i) => i * stepY)
  const fleets = [...new Set(shown.map((r) => r.fleet))]
  return <>
    <svg className={`chart ${kind}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} selon la taille de flotte, avec intervalle de confiance à 95 %${marks.some((m) => m !== null) ? ' ; seuil de saturation observé en pointillé' : ''}`}>
      {ticks.map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
        <text x={L - 6} y={y(v) + 4} textAnchor="end">{number(v, stepY < 1 ? 1 : 0)}</text></g>)}
      {fleets.map((f) => <text key={f} x={x(f)} y={H - B + 16} textAnchor="middle">{f}</text>)}
      <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle">robots</text>
      <text x={4} y={12}>{unit}</text>
      {marks.map((m, i) => m !== null && <g key={`mark-${i}`} className={`saturation s${i}`} data-saturation={m}>
        <line className="saturation-mark" x1={x(m, i)} x2={x(m, i)} y1={T} y2={H - B} />
        <text x={x(m, i) + 4} y={T + 10 + i * 12}>saturation {m}</text></g>)}
      {series.map((points, i) => <g key={names[i]} className={`s${i}`}>
        <polyline className="series" points={points.map((r) => `${x(r.fleet, i)},${y(value(r).mean)}`).join(' ')} />
        {points.map((r) => { const m = value(r), cx = x(r.fleet, i)
          const low = Math.max(0, m.mean - m.half) // un débit n'est pas négatif : tracé arrêté à 0, valeur exacte dans le tableau
          return <g key={r.fleet} className="point">
            <title>{`${names[i]} · ${r.fleet} robots : ${number(m.mean, 1)} ± ${number(m.half, 1)} ${unit}`}</title>
            <line x1={cx} x2={cx} y1={y(low)} y2={y(m.mean + m.half)} />
            <line x1={cx - 3} x2={cx + 3} y1={y(low)} y2={y(low)} />
            <line x1={cx - 3} x2={cx + 3} y1={y(m.mean + m.half)} y2={y(m.mean + m.half)} />
            <Marker kind={MARKERS[i]} x={cx} y={y(m.mean)} />
            <rect x={cx - 8} y={T} width={16} height={H - B - T} fill="transparent" />
          </g> })}
      </g>)}
    </svg>
  </>
}

export function Campaign({ layout, onClose }: { layout: Layout; onClose: () => void }) {
  const [exploring, setExploring] = useState(false)
  useLayoutEffect(() => { if (!exploring) document.getElementById('campaign-title')?.focus() }, [exploring])
  const capacity = validateLayout(layout)
  const [saved, setSaved] = useState(loadPlans)
  const [notice, setNotice] = useState(saved.warning)
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<string[]>([APPLIED])
  const [base, setBase] = useState<Base | null>(null)
  const [compareControl, setCompareControl] = useState(false)
  const [controlFields, setControlFields] = useState({ horizon: '8', budget: '100000' })
  const [rolling, setRolling] = useState(false)
  const [fields, setFields] = useState({
    fleets: [10, 20, 50, 100, 150, 200, 300].filter((n) => n <= capacity).join(', '), replications: '10', seconds: '3600', seed: '1',
  })
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [error, setError] = useState('')
  const worker = useRef<Worker | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  useEffect(() => () => worker.current?.terminate(), [])
  // Résultats sous le formulaire : y amener le lecteur (et le lecteur d'écran) dès qu'ils sont prêts.
  useEffect(() => { if (done) document.getElementById('campaign-results')?.focus() }, [done])
  const library: NamedPlan[] = [{ name: APPLIED, layout }, ...BUILT_IN, ...saved.plans]
  const stop = () => { worker.current?.terminate(); worker.current = null; setProgress(null) }
  const store = (plans: NamedPlan[], message: string) => {
    const warning = savePlans(plans)
    setSaved({ plans, warning }); setNotice(warning || message)
  }
  const saveApplied = () => {
    const n = name.trim()
    if (!n || n.length > 40 || library.some((p) => p.name === n)) { setNotice('Choisir un nom de 1 à 40 caractères, différent des plans existants.'); return }
    store([...saved.plans, { name: n, layout: structuredClone(layout) }], `Plan « ${n} » enregistré.`)
    setName('')
  }
  const remove = (n: string) => {
    setSelected((s) => s.filter((x) => x !== n)); store(saved.plans.filter((p) => p.name !== n), `Plan « ${n} » supprimé.`)
    nameInput.current?.focus() // le bouton disparaît : le focus reste dans la fenêtre
  }
  const toggle = (n: string) => setSelected((s) => s.includes(n) ? s.filter((x) => x !== n) : [...s, n])
  const start = () => {
    if (Object.values(fields).some((v) => !v.trim()) || compareControl && Object.values(controlFields).some((v) => !v.trim())) {
      setError('Remplir tous les paramètres de la campagne et du pilotage.'); return
    }
    let configurations = library.filter((p) => selected.includes(p.name)) as CampaignParams['configurations']
    if (compareControl) {
      if (configurations.length !== 1) { setError('Choisir un seul plan pour comparer les deux méthodes de pilotage.'); return }
      if (base !== 'capacity' && base !== 'footprint') { setError('Choisir capacité ou emprise égale pour ce même plan.'); return }
      const plan = configurations[0].layout, control = { ...DEFAULT_CONTROL, horizon: Number(controlFields.horizon), budget: Number(controlFields.budget) }
      configurations = [{ name: 'Trajet entier', layout: plan, control }, { name: rolling ? 'RHCR priorisé' : 'Fenêtre glissante', layout: plan, control: { ...control, method: rolling ? 'rhcr' : 'window' } }]
    }
    const params: CampaignParams = { configurations, base: configurations.length > 1 ? base : null,
      fleets: fields.fleets.split(/[\s,;]+/).filter(Boolean).map(Number),
      replications: Number(fields.replications), seconds: Number(fields.seconds), seed: Number(fields.seed) }
    try { validateCampaign(params) } catch (e) { setError((e as Error).message); return }
    stop(); setError(''); setDone(null); setProgress({ done: 0, total: configurations.length * params.fleets.length * params.replications })
    const w = new Worker(new URL('./campaign.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onmessage = (e) => {
      if (e.data.type === 'progress') setProgress({ done: e.data.done, total: e.data.total })
      else {
        if (e.data.type === 'done') setDone({ params, seeds: e.data.seeds, replications: e.data.replications, results: e.data.results, timings: e.data.timings, date: new Date().toISOString() })
        else setError(e.data.message)
        w.terminate(); worker.current = null; setProgress(null)
      }
    }
    w.onerror = (e) => { setError(`Calcul interrompu : ${e.message}`); stop() }
    w.postMessage(params)
  }
  const field = (key: keyof typeof fields, label: string, help?: string) => <label>{label}
    <input name={key} value={fields[key]} inputMode={key === 'fleets' ? 'text' : 'numeric'} disabled={!!progress}
      onChange={(e) => { setFields({ ...fields, [key]: e.target.value }); setError('') }} />{help && <small>{help}</small>}</label>
  const R = done?.params.replications
  const rows = done ? summary(done) : []
  const { gains, error: gainsError } = done ? gainsOf(done.results) : { gains: [], error: '' }
  const exporting = (f: (d: Done) => void) => () => { try { f(done!) } catch (e) { setError(`Export impossible : ${(e as Error).message}`) } }
  if (exploring) return <Exploration layout={layout} onClose={onClose} onBack={() => setExploring(false)} campaignManifest={manifest} />
  return <section className="editor" aria-labelledby="campaign-title" onKeyDown={(e) => { if (e.key === 'Escape') { stop(); onClose() } }}>
    <header><div><h1 id="campaign-title" tabIndex={-1}>Mesurer et comparer</h1>
      <p>Même campagne pour chaque configuration : mêmes flottes, R, durée et graines.</p></div>
      <button onClick={() => { stop(); onClose() }}>Fermer</button></header>
    <div className="campaign-body">
      <button onClick={() => { stop(); setExploring(true) }}>Explorer densité / débit</button>
      <fieldset disabled={!!progress}>
        <legend>Configurations (1 à 3)</legend>
        <ul className="plans">{library.map((p) => <li key={p.name}>
          <label><input type="checkbox" checked={selected.includes(p.name)} onChange={() => toggle(p.name)}
            disabled={!selected.includes(p.name) && selected.length >= 3} />{p.name}</label>
          <span className="meta">{storageSlots(p.layout)} empl. · {p.layout.width} × {p.layout.depth} · {p.layout.levels} niv.</span>
          {saved.plans.includes(p) && <button onClick={() => remove(p.name)} aria-label={`Supprimer ${p.name}`}>Supprimer</button>}
        </li>)}</ul>
        <div className="coordinates save-plan">
          <label>Nom<input ref={nameInput} name="plan-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <button onClick={saveApplied}>Enregistrer le plan appliqué</button>
        </div>
        {notice && <p role="status" className="meta">{notice}</p>}
      </fieldset>
      <fieldset disabled={!!progress}>
        <legend>Pilotage des trajets</legend>
        <label className="choice"><input type="checkbox" name="compare-control" checked={compareControl} onChange={(e) => setCompareControl(e.target.checked)} />Comparer trajet entier / fenêtre glissante</label>
        {compareControl && <><p className="meta">Un seul plan identique pour les deux méthodes. Colonnes, tâches et tours de flotte conservés · solveur non validé.</p>
          <label className="choice"><input type="checkbox" name="rhcr" checked={rolling} onChange={(e) => { setRolling(e.target.checked); setError('') }} />RHCR priorisé : replanifier au premier arrêt sûr</label>
          <div className="field-grid">{(['horizon', 'budget'] as const).map((key) => <label key={key}>{key === 'horizon' ? 'Horizon (créneaux de 0,5 s)' : 'Budget (opérations / recherche)'}
            <input name={`control-${key}`} inputMode="numeric" autoComplete="off" value={controlFields[key]} onChange={(e) => { setControlFields({ ...controlFields, [key]: e.target.value }); setError('') }} />
            <small>{key === 'horizon' ? '2 à 32 ; préfixe renouvelé à son terme' : '100 à 1 000 000 ; aucune limite en temps réel'}</small></label>)}</div></>}
      </fieldset>
      {(selected.length > 1 || compareControl) && <fieldset disabled={!!progress}>
        <legend>Base de normalisation (obligatoire)</legend>
        {(Object.keys(BASES) as Base[]).filter((b) => !compareControl || b !== 'pareto').map((b) => <label key={b} className="choice">
          <input type="radio" name="base" checked={base === b} onChange={() => setBase(b)} />{BASES[b]}</label>)}
      </fieldset>}
      <div className="field-grid campaign-fields">
        {field('fleets', 'Tailles de flotte', 'séparées par des virgules')}
        {field('replications', 'Réplications R', '2 à 30')}
        {field('seconds', 'Durée simulée (s)', 'par réplication')}
        {field('seed', 'Graine de campagne')}
      </div>
      <div className="tools">
        <button className={progress ? '' : 'primary'} onClick={progress ? stop : start}>{progress ? 'Annuler' : 'Lancer la campagne'}</button>
        {done && !progress && <button onClick={exporting(download)}>Exporter (JSON + manifeste)</button>}
        {done && !progress && <button onClick={exporting(downloadCsv)}>Télécharger le tableau (CSV)</button>}
      </div>
      {progress && <p role="status"><progress value={progress.done} max={progress.total} /> {progress.done} / {progress.total} réplications · calcul hors affichage</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {gainsError && <p role="alert" className="error">Gain marginal non calculé : {gainsError}</p>}
      {done && <>
        <h2 id="campaign-results" tabIndex={-1}>Débit selon la taille de flotte</h2>
        <p className="meta">Moyenne de R = {R} réplications · IC 95 % (Student) · chauffe écartée (MSER-5) · solveur non validé ·
          base : {baseText(done.params)} · graine de campagne {done.params.seed}</p>
        <ul className="saturation-note" aria-label="Seuil de saturation observé">{rows.map((s) => <li key={s.name} data-saturation-row={s.name}>
          {rows.length > 1 && <strong>{s.name} : </strong>}
          {s.undetected.length ? <>saturation non identifiée : <strong>chauffe non détectée à {s.undetected.join(', ')} robots</strong>, flotte{s.undetected.length > 1 ? 's' : ''} sans mesure. Allonger la durée simulée.</>
            : s.saturation !== null ? <>débit ≥ {PLATEAU_FRACTION * 100} % du maximum dès <strong>{s.saturation} robots</strong> (maximum mesuré {number(s.peak!.meanThroughput.mean)} ± {number(s.peak!.meanThroughput.half)} bacs/h à {s.peak!.fleet} robots) : au-delà, le débit moyen des flottes testées n’augmente plus de façon notable.{s.decline !== null && <> Creux sous {PLATEAU_FRACTION * 100} % du maximum à {s.decline} robots, avant le seuil.</>}</>
            : s.decline !== null ? <>saturation non identifiée : <strong>le débit moyen baisse au-delà du pic</strong> ({number(s.peak!.meanThroughput.mean)} ± {number(s.peak!.meanThroughput.half)} bacs/h à {s.peak!.fleet} robots, sous {PLATEAU_FRACTION * 100} % de ce maximum à {s.decline} robots). Constat sur les flottes testées, sans cause établie : voir les parts du temps-robot perdu et sans tâche. Resserrer les flottes autour du pic pour situer le seuil.</>
            : <>saturation non identifiée : il faut au moins deux flottes testées au-delà du seuil. Ajouter de plus grandes flottes.</>}
        </li>)}</ul>
        <p className="meta">Seuil observé : plus petite flotte testée à {PLATEAU_FRACTION * 100} % du débit maximal mesuré, suivie de deux flottes testées au moins, toutes au-dessus. Critère descriptif sur les flottes échantillonnées, pas une preuve de congestion.</p>
        {rows.length > 1 && <ul className="legend-list" aria-label="Configurations">{rows.map((s, i) => <li key={s.name}>
          <svg width="14" height="14" viewBox="-7 -7 14 14" className={`s${i}`} aria-hidden="true"><Marker kind={MARKERS[i]} x={0} y={0} /></svg>{s.name}</li>)}</ul>}
        <div className="chart-pair">
          <figure><figcaption>Débit total</figcaption>
            <Chart done={done} kind="total" value={(r) => r.meanThroughput} unit="bacs/h" label="Débit moyen" /></figure>
          <figure><figcaption>Productivité par robot</figcaption>
            <Chart done={done} kind="per-robot" value={(r) => r.perRobot} unit="bacs/h/robot" label="Débit par robot" />
            <p className="meta">Débit divisé par la flotte. Une baisse signale que chaque robot ajouté rapporte moins : congestion, files de station ou manque de tâches (voir les parts du temps-robot dans le tableau).</p></figure>
        </div>
        <div className="table-scroll"><table>
          <caption className="sr-only">Comparaison des configurations</caption>
          <thead><tr><th scope="col">Configuration</th><th scope="col">Emplacements</th><th scope="col">Emprise (cases)</th>
            <th scope="col">Débit maximal mesuré (bacs/h)</th>{done.params.base === 'pareto' && <th scope="col">Pareto</th>}</tr></thead>
          <tbody>{rows.map((s) => <tr key={s.name}><th scope="row">{s.name}</th><td>{s.slots}</td><td>{s.area}</td>
            <td>{s.peak ? `${number(s.peak.meanThroughput.mean)} ± ${number(s.peak.meanThroughput.half)} (${s.peak.fleet} robots)` : '—'}</td>
            {done.params.base === 'pareto' && <td>{s.peak ? s.front ? 'sur le front' : 'dominée' : '—'}</td>}</tr>)}</tbody>
        </table></div>
        <div className="table-scroll"><table>
          <caption className="sr-only">Résultats par configuration et taille de flotte</caption>
          <thead><tr><th scope="col">Configuration</th><th scope="col">Robots</th><th scope="col">Débit (bacs/h)</th><th scope="col">Temps perdu / trajet libre</th><th scope="col">Chauffe écartée</th>
            <th scope="col">Débit par robot (bacs/h)</th><th scope="col">Gain marginal (bacs/h par robot ajouté)</th><th scope="col">Cycle moyen (s)</th><th scope="col">Temps-robot perdu</th><th scope="col">Temps-robot sans tâche</th></tr></thead>
          <tbody>{done.results.map((r) => { const g = gains.find((m) => m.configuration === r.configuration && m.to === r.fleet)
            return <tr key={`${r.configuration}-${r.fleet}`}><td>{done.params.configurations[r.configuration].name}</td><th scope="row">{r.fleet}</th>
            {r.detected ? <>
              <td>{number(r.meanThroughput.mean)} ± {number(r.meanThroughput.half)}</td>
              <td>{number(r.meanLostRatio.mean * 100)} ± {number(r.meanLostRatio.half * 100)} %</td>
              <td>{number(r.warmupSeconds)} s</td>
              <td>{number(r.perRobot.mean, 1)} ± {number(r.perRobot.half, 1)}</td>
              <td>{g ? <span className={g.gain.mean + g.gain.half < 0 ? 'error' : ''}>{number(g.gain.mean, 1)} ± {number(g.gain.half, 1)}</span> : '—'}</td>
              <td>{Number.isFinite(r.cycleSeconds.mean) ? `${number(r.cycleSeconds.mean)} ± ${number(r.cycleSeconds.half)}${r.cycleReplications < r.throughput.length ? ` (${r.cycleReplications}/${r.throughput.length} réplications)` : ''}` : '—'}</td>
              <td>{number(r.lostShare.mean * 100)} ± {number(r.lostShare.half * 100)} %</td>
              <td>{number(r.idleShare.mean * 100)} ± {number(r.idleShare.half * 100)} %</td>
            </> : <td colSpan={8} className="error">Chauffe non détectée : allonger la durée simulée.</td>}
          </tr> })}</tbody>
        </table></div>
        {done.params.configurations.some((c) => c.control) && <>
          <h2>Coût de calcul du pilotage</h2>
          <p className="meta">Horizon : {done.params.configurations[1].control?.horizon} créneaux de 0,5 s · budget : {number(done.params.configurations[1].control?.budget ?? 0)} opérations par recherche, pour chaque méthode.</p>
          <p className="meta">Totaux des R réplications, chauffe incluse. Temps réel : simulation + pilotage + collecte, observation de ce lot sur cette machine, sans IC. Un budget épuisé conserve un préfixe sûr ou attend ; aucun progrès garanti.</p>
          <div className="table-scroll"><table><caption className="sr-only">Opérations reproductibles et durée réelle du calcul</caption>
            <thead><tr><th scope="col">Méthode</th><th scope="col">Robots</th><th scope="col">Opérations</th><th scope="col">Recherches</th><th scope="col">Budgets épuisés</th><th scope="col">Temps réel (s)</th></tr></thead>
            <tbody>{done.results.map((r) => {
              const reps = done.replications.filter((v) => v.configuration === r.configuration && v.fleet === r.fleet)
              const sum = (key: 'operations' | 'searches' | 'exhausted') => reps.reduce((n, v) => n + (v.controlStats?.[key] ?? 0), 0)
              const seconds = (done.timings ?? []).filter((v) => v.configuration === r.configuration && v.fleet === r.fleet).reduce((n, v) => n + v.seconds, 0)
              return <tr key={`${r.configuration}-${r.fleet}`}><th scope="row">{done.params.configurations[r.configuration].name}</th><td>{r.fleet}</td><td>{number(sum('operations'))}</td><td>{number(sum('searches'))}</td><td>{number(sum('exhausted'))}</td><td>{number(seconds, 3)}</td></tr>
            })}</tbody></table></div>
        </>}
      </>}
    </div>
  </section>
}
