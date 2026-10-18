// Analyser : banc d'essai, un paramètre à la fois autour du plan appliqué (protocole : experiment-protocol).
import { useEffect, useMemo, useRef, useState } from 'react'
import { BATCH, FROZEN_STEPS, WINDOW_STEPS, type FleetResult, type Replication } from './sim/campaign.ts'
import type { Control } from './sim/control.ts'
import { CONVEYOR_STEPS, SUPPLY_WAIT } from './sim/flow.ts'
import { footprint, profileLabel, storageSlots, validateLayout, type Layout } from './sim/layout.ts'
import { binRule, DT } from './sim/sim.ts'
import { analyzeStudy, checkPoint, MAX_SIMULATIONS, pointOf, studyJobs, studyPlan, type Effect, type Factor, type StudyParams, type Value } from './sim/study.ts'
import { loadPlans } from './preferences.ts'

declare const __COMMIT__: string
type Done = { params: StudyParams; analysis: ReturnType<typeof analyzeStudy>; replications: Replication[]; timings: { run: number; seed: number; seconds: number }[]; date: string }

const NAMES: Record<string, string> = {
  whole: 'Entier', window: 'Fenêtre', rhcr: 'RHCR', yield: 'Cession',
  random: 'Aléatoire', 'near-station': 'Proximité', 'by-article': 'Référence', abc: 'Popularité',
  skypod: '2025+', classic: 'Classique', lifts: 'Ascenseurs', autostore: 'AutoStore',
}
const FACTORS: { factor: Factor; label: string; values: (ref: Layout, fleet: number) => Value[]; pick?: Value[] }[] = [
  { factor: 'fleet', label: 'Robots', values: (_, n) => [...new Set([5, 10, 20, 40, 80, 150, 300, n])].sort((a, b) => a - b) },
  { factor: 'method', label: 'Pilotage', values: () => ['whole', 'window', 'rhcr', 'yield'] },
  { factor: 'technology', label: 'Technologie', values: () => ['skypod', 'classic', 'lifts', 'autostore'] },
  { factor: 'fill', label: 'Remplissage (%)', values: () => [25, 50, 75, 100] },
  { factor: 'levels', label: 'Niveaux', values: () => [1, 2, 3, 4, 5, 6, 7, 8] },
  // En flux, le débit établi est borné par les entrées : stock vidé puis réapprovisionné par elles seules.
  { factor: 'inlets', label: 'Entrées', values: (ref) => ref.flow ? Array.from({ length: ref.stations.length - 1 }, (_, i) => i + 1) : [], pick: [1, 2, 4] },
  { factor: 'aisle', label: 'Allée (cases)', values: () => [1, 3, 5, 7, 9], pick: [1, 3, 5] },
  { factor: 'block', label: 'Rangées par bloc', values: () => [1, 2, 3, 4, 6, 8, 12], pick: [2, 4, 8] },
  { factor: 'stations', label: 'Stations', values: () => [2, 3, 4, 6, 8, 12], pick: [2, 4, 8] },
  { factor: 'plan', label: 'Plan enregistré', values: () => loadPlans().plans.map((p) => p.name) },
]
const LABEL = Object.fromEntries(FACTORS.map((f) => [f.factor, f.label])) as Record<Factor, string>
const name = (v: Value) => typeof v === 'number' ? String(v) : NAMES[v] ?? v
const number = (v: number, digits = 0) => Number.isFinite(v) ? v.toLocaleString('fr-FR', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—'
// Sans chiffre : chauffe non détectée, ou moins de 2 réplications non figées (blocage du pilotage).
const frozenNote = (n: number) => n ? ` · ${n} figée${n > 1 ? 's' : ''}` : ''
const missing = (r: FleetResult) => r.throughput.length ? `chauffe non détectée${frozenNote(r.frozen)}` : `${r.frozen} figée${r.frozen > 1 ? 's' : ''}`
const signature = (layout: Layout, fleet: number, control: Control) => JSON.stringify([layout, fleet, control])

function manifest(d: Done) {
  const { analysis: a, params: p } = d
  return {
    format: 'kinesis-banc-2', date: d.date, code: __COMMIT__,
    solveur: 'non validé scientifiquement ; contrôles MAPF 3D et limites dans docs/VALIDATION.md',
    plan: 'Un paramètre à la fois autour de la référence ; tous les autres à leur valeur de référence.',
    parametres: { ...p, dtSecondes: DT, fenetreObservationSecondes: WINDOW_STEPS * DT },
    grainesReplications: a.seeds,
    mesure: p.measurement === 'horizon' ? 'durée complète, démarrage inclus' : 'après chauffe MSER-5',
    diagnostics: a.diagnostics,
    simulations: a.runs.map((r, i) => ({ simulation: i, flotte: r.fleet, pilotage: r.control, emplacements: storageSlots(r.layout), regleChoixBac: binRule(r.layout), plan: r.layout,
      chauffeSecondes: a.results[i].warmupSeconds, chauffeDetectee: p.measurement === 'horizon' ? null : a.results[i].detected })),
    points: a.points.map((pt, i) => ({ parametre: pt.factor ?? 'reference', valeur: pt.value, simulation: a.runOf[i] })),
    chauffe: p.measurement === 'horizon' ? 'Aucune troncature : durée complète, démarrage inclus, pas une estimation du régime établi.' : `MSER-${BATCH} sur les bacs servis par fenêtre de ${WINDOW_STEPS * DT} s, recherche dans la première moitié ; chauffe d’une simulation = la plus longue de ses réplications`,
    confiance: 'intervalle à 95 %, loi de Student, R − 1 degrés de liberté',
    baseNormalisation: `emprise au sol égale : ${footprint(p.reference.layout)} cases pour tous les points`,
    effets: a.effects.map((e) => ({ parametre: e.factor, ecartBacsHeure: e.range, net: e.clear })),
    definitions: {
      debit: 'bacs par heure simulée sur la durée complète ou après chauffe selon le mode choisi : sortie en fin de convoyeur en flux entrée/sortie, service en station en cycle fermé',
      effet: 'écart entre la plus haute et la plus basse moyenne de débit ; absent si une valeur manque, dépend des valeurs choisies',
      net: 'intervalles à 95 % de ces deux valeurs disjoints ; repère descriptif, sans correction des comparaisons multiples ni effet d’interaction',
      entrees: 'k stations du plan en entrée, réparties régulièrement, les autres en sortie ; mêmes positions. En flux, le débit établi est borné par les entrées (stock initial d’abord vidé)',
      figee: `réplication sans ligne servie pendant ses ${FROZEN_STEPS * DT} dernières secondes simulées (moins de ${FROZEN_STEPS * DT} s : jamais marquée) ; frozenSince = dernier instant de service en secondes simulées (0 si aucune ligne) ; exclue du débit, du temps perdu, de la moyenne et de l’IC ; moins de 2 réplications utilisables : aucun chiffre`,
      nonStable: 'chauffe MSER-5 non détectée dans la première moitié du run : aucun chiffre, allonger la durée',
      evolution: 'débits sur la première et la seconde moitié du run, démarrage inclus ; sans sortie en seconde moitié ne prouve pas un blocage',
      tempsPerdu: 'temps perdu / trajet libre terminé ; peut dépasser 100 %, attentes en cours incluses au numérateur',
      plansGeneres: 'technologie, allée, rangées par bloc et stations : plan régénéré depuis le modèle équilibré de la technologie, à la taille de la référence',
      fluxCaisses: { convoyeurSecondes: CONVEYOR_STEPS * DT, attenteArriveeSecondes: SUPPLY_WAIT * DT },
      profils: 'Modèles illustratifs non calibrés (docs/PROFILES.md).',
    },
    dureesReelles: { mesure: 'temps réel par réplication dans le Worker, cette machine, sans IC', valeurs: d.timings },
  }
}

function download(d: Done) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ manifeste: manifest(d), resultats: d.analysis.results, replications: d.replications }, null, 1)], { type: 'application/json' }))
  a.download = `kinesis-banc-graine-${d.params.seed}.json`
  a.click(); URL.revokeObjectURL(a.href)
}

// Une carte par paramètre, même échelle pour toutes : les écarts se comparent d'un coup d'œil.
function ticks(max: number) {
  const raw = max / 4 || 1, magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find((m) => m * magnitude >= raw)! * magnitude
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
}
function EffectChart({ effect, top, reference }: { effect: Effect; top: number; reference: number | null }) {
  const W = 560, H = 250, L = 56, B = 34, T = 12, R = 12
  const marks = ticks(top), max = marks.at(-1)!
  const band = (W - L - R) / effect.levels.length, x = (i: number) => L + band * (i + .5)
  const y = (v: number) => H - B - v / max * (H - B - T)
  return <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Débit selon ${LABEL[effect.factor]}, intervalles à 95 %`}>
    {marks.map((v) => <g key={v}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 5} textAnchor="end">{number(v)}</text></g>)}
    {reference !== null && <line className="ref" x1={L} x2={W - R} y1={y(reference)} y2={y(reference)}><title>Référence</title></line>}
    {effect.levels.map((l, i) => { const m = l.result.meanThroughput
      return <g key={String(l.value)} className="pt">
        <text x={x(i)} y={H - 10} textAnchor="middle">{name(l.value).slice(0, 14)}</text>
        {l.result.detected ? <>
          <title>{`${name(l.value)} : ${number(m.mean)} ± ${number(m.half)} bacs/h`}</title>
          <line x1={x(i)} x2={x(i)} y1={y(Math.max(0, m.mean - m.half))} y2={y(m.mean + m.half)} />
          <line x1={x(i) - 6} x2={x(i) + 6} y1={y(Math.max(0, m.mean - m.half))} y2={y(Math.max(0, m.mean - m.half))} />
          <line x1={x(i) - 6} x2={x(i) + 6} y1={y(m.mean + m.half)} y2={y(m.mean + m.half)} />
          <circle cx={x(i)} cy={y(m.mean)} r={6} />
          <text className="value" x={x(i) + 10} y={y(m.mean) + 5}>{number(m.mean)}</text>
        </> : l.result.throughput.length ? <><title>Chauffe non détectée : allonger la durée ou mesurer la durée complète</title><text className="unstable" x={x(i)} y={y(max / 2)} textAnchor="middle">chauffe ?</text></>
          : <><title>{`${l.result.frozen} réplication${l.result.frozen > 1 ? 's' : ''} figée${l.result.frozen > 1 ? 's' : ''} : moins de 2 utilisables, aucun chiffre`}</title><text className="unstable" x={x(i)} y={y(max / 2)} textAnchor="middle">figées</text></>}
      </g> })}
  </svg>
}

export function Analysis({ active, layout, fleet, control, onEdit }: { active: boolean; layout: Layout; fleet: number; control: Control; onEdit: () => void }) {
  const reference = useMemo(() => ({ layout, fleet, control }), [layout, fleet, control])
  const [chosen, setChosen] = useState<Partial<Record<Factor, Value[]>>>({})
  const [fields, setFields] = useState({ replications: '5', seconds: '10800', seed: '1' })
  const [measurement, setMeasurement] = useState<'horizon' | 'steady'>('horizon')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [error, setError] = useState('')
  const workers = useRef<Worker[]>([])
  const stop = () => { workers.current.forEach((w) => w.terminate()); workers.current = []; setProgress(null) }
  useEffect(() => stop, [])

  // Chaque valeur proposée est vérifiée d'avance : une valeur impossible est grisée, sa raison en infobulle.
  const options = useMemo(() => {
    const plans = Object.fromEntries(loadPlans().plans.map((p) => [p.name, p.layout]))
    const own = signature(layout, fleet, control)
    return FACTORS.map((f) => ({ ...f, plans, choices: f.values(layout, fleet).map((value) => {
      try { const p = pointOf(reference, f.factor, value, plans); checkPoint(p); return { value, why: '', isRef: signature(p.layout, p.fleet, p.control) === own } }
      catch (e) { return { value, why: (e as Error).message, isRef: false } }
    }) })).filter((f) => f.choices.length)
  }, [reference, layout, fleet, control, active]) // active : plans enregistrés relus à chaque retour sur l'onglet

  const params: StudyParams = { reference, plans: options[0]?.plans ?? {}, factors: options.filter((f) => chosen[f.factor]).map((f) => ({ factor: f.factor, values: chosen[f.factor]! })),
    replications: Number(fields.replications), seconds: Number(fields.seconds), seed: Number(fields.seed), measurement }
  const plan = useMemo(() => { try { return { count: studyPlan(params).runs.length * params.replications, why: '' } } catch (e) { return { count: 0, why: (e as Error).message } } },
    [JSON.stringify(params.factors), fields, reference, measurement]) // eslint-disable-line react-hooks/exhaustive-deps

  const toggleFactor = (f: typeof options[number]) => { setError(''); setChosen((c) => {
    const next = { ...c }
    if (next[f.factor]) delete next[f.factor]
    else {
      const ok = f.choices.filter((v) => !v.why), pick = f.pick ?? ok.map((v) => v.value)
      // Valeurs de départ : les valeurs proposées possibles, ou la référence et ses voisines.
      const near = f.factor === 'fleet' || f.factor === 'levels' ? (() => { const i = ok.findIndex((v) => v.isRef); return ok.slice(Math.max(0, i - 1), i + 2).map((v) => v.value) })() : pick
      next[f.factor] = ok.map((v) => v.value).filter((v) => near.includes(v))
    }
    return next
  }) }
  const toggleValue = (factor: Factor, v: Value) => { setError(''); setChosen((c) => {
    const list = c[factor]!, order = options.find((f) => f.factor === factor)!.choices.map((x) => x.value)
    return { ...c, [factor]: list.includes(v) ? list.filter((x) => x !== v) : order.filter((x) => x === v || list.includes(x)) }
  }) }

  const start = () => {
    let jobs: ReturnType<typeof studyJobs>
    try { jobs = studyJobs(params) } catch (e) { setError((e as Error).message); return }
    stop(); setError(''); setDone(null)
    const run = structuredClone(params), reps: Replication[] = [], timings: Done['timings'] = []
    let next = 0
    const fail = (message: string) => { stop(); setError(message) }
    const feed = (w: Worker) => { if (next < jobs.length) w.postMessage(jobs[next++]) }
    const size = Math.min(jobs.length, Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)))
    setProgress({ done: 0, total: jobs.length })
    workers.current = Array.from({ length: size }, () => {
      const w = new Worker(new URL('./replication.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e) => {
        if (e.data.type === 'error') return fail(e.data.message)
        reps.push(e.data.replication); timings.push({ run: e.data.replication.configuration, seed: e.data.replication.seed, seconds: e.data.seconds })
        if (reps.length < jobs.length) { setProgress({ done: reps.length, total: jobs.length }); return feed(w) }
        stop()
        try {
          // Ordre de fin des Workers sans effet : réplications rangées par simulation puis graine.
          reps.sort((a, b) => a.configuration - b.configuration || a.seed - b.seed); timings.sort((a, b) => a.run - b.run || a.seed - b.seed)
          setDone({ params: run, analysis: analyzeStudy(run, reps), replications: reps, timings, date: new Date().toISOString() })
        } catch (e) { setError((e as Error).message) }
      }
      w.onerror = (e) => fail(`Calcul interrompu : ${e.message}`)
      return w
    })
    workers.current.forEach(feed)
  }

  const a = done?.analysis
  const shown = a ? [a.reference, ...a.results].filter((r) => r.detected) : []
  const top = shown.length ? Math.max(...shown.map((r) => r.meanThroughput.mean + r.meanThroughput.half)) * 1.05 || 1 : 1
  const capacity = validateLayout(layout)
  // Monté hors de l'onglet (calcul et réglages conservés) mais sans DOM : aucun libellé en double avec Concevoir.
  if (!active) return null
  return <section className="bench" aria-labelledby="analysis-title">
    <div className="board">
      <div className="board-head">
        <h1 id="analysis-title" tabIndex={-1}>Ce qui fait varier le débit</h1>
        {done && !progress && <button onClick={() => download(done)}>Exporter</button>}
      </div>
      {progress && <p role="status"><progress value={progress.done} max={progress.total} /> {progress.done} / {progress.total}</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {!a && !progress && <p className="meta empty">Choisir des paramètres, puis lancer.</p>}
      {a && <>
        {a.results.some((r) => !r.detected && r.throughput.length) && <p className="error">Chauffe non détectée sur certains points. Allonger la durée ou choisir « Durée complète » ; classement incomplet.</p>}
        <p className="meta">Débit en bacs/h · R = {done!.params.replications}{frozenNote(a.results.reduce((n, r) => n + r.frozen, 0))}{a.results.some((r) => r.frozen) && ` sur ${a.runs.length * done!.params.replications} réplications`} · IC 95 % · {done!.params.measurement === 'horizon' ? `durée complète ${number(done!.params.seconds)} s · démarrage inclus` : 'chauffe écartée'} · emprise égale · solveur non validé</p>
        {done!.params.reference.layout.flow && <p className="meta">Le stock initial peut se vider avant que les entrées le renouvellent. Comparer les débits de début et de fin ci-dessous ; augmenter la durée change la mesure sur durée complète.</p>}
        {a.diagnostics.some((d) => d.noOutput > 0) && <p className="error">Certaines réplications n’ont aucune sortie sur la seconde moitié du run : arrêt ou alimentation insuffisante à examiner dans Simuler.</p>}
        <p className="bench-ref"><span className="ref-key" aria-hidden="true" />Référence {a.reference.detected ? <strong>{number(a.reference.meanThroughput.mean)} ± {number(a.reference.meanThroughput.half)}</strong> : missing(a.reference)}</p>
        <p className="meta">Δ : écart entre les moyennes extrêmes testées, en bacs/h. « Net » : leurs IC 95 % ne se chevauchent pas ; repère descriptif, sans correction des comparaisons multiples.</p>
        <ol className="effects">{a.effects.map((e) => <li key={e.factor} className="effect">
          <header><h2>{LABEL[e.factor]}</h2>
            <span className="delta">{e.range === null ? '—' : `Δ ${number(e.range)}`}</span>
            <span className={`tag${e.clear ? ' clear' : ''}`}>{e.range === null ? 'incomplet' : e.clear ? 'net' : 'incertain'}</span></header>
          <EffectChart effect={e} top={top} reference={a.reference.detected ? a.reference.meanThroughput.mean : null} />
        </li>)}</ol>
        <details open><summary>Valeurs</summary><p className="meta">Début / fin : première / seconde moitié du run, démarrage inclus (bacs/h). Temps perdu / trajet libre : ratio pouvant dépasser 100 %, attentes en cours incluses.</p><div className="table-scroll" tabIndex={0} role="region" aria-label="Valeurs de la comparaison"><table>
          <thead><tr><th scope="col">Paramètre</th><th scope="col">Valeur</th><th scope="col">Débit (bacs/h)</th><th scope="col">Début / fin (bacs/h)</th><th scope="col">Temps perdu / trajet libre</th><th scope="col">Emplacements</th><th scope="col">Chauffe écartée</th></tr></thead>
          <tbody>{a.points.map((pt, i) => { const r = a.results[a.runOf[i]]
            const d = a.diagnostics[a.runOf[i]]
            return <tr key={i}><th scope="row">{pt.factor ? LABEL[pt.factor] : 'Référence'}</th><td>{pt.value === null ? '' : name(pt.value)}</td>
              <td>{r.detected ? `${number(r.meanThroughput.mean)} ± ${number(r.meanThroughput.half)}${frozenNote(r.frozen)}` : missing(r)}</td>
              <td>{number(d.first.mean)} ± {number(d.first.half)} / {number(d.last.mean)} ± {number(d.last.half)}{d.noOutput > 0 && <span className="error"> · {d.noOutput}/{done!.params.replications} sans sortie en fin</span>}</td>
              <td>{r.detected && Number.isFinite(r.meanLostRatio.mean) ? `${number(r.meanLostRatio.mean * 100)} %` : '—'}</td>
              <td>{storageSlots(pt.layout)}</td><td>{r.detected ? `${number(r.warmupSeconds)} s` : r.throughput.length ? 'non détectée' : '—'}</td></tr> })}</tbody>
        </table></div></details>
      </>}
    </div>
    <div className="side"><div className="side-scroll">
      <section className="card" aria-labelledby="bench-reference">
        <div className="card-head"><h2 id="bench-reference">Référence</h2><button onClick={onEdit}>Modifier</button></div>
        <dl className="ref-facts">
          <div><dt>Technologie</dt><dd>{profileLabel(layout)}</dd></div>
          <div><dt>Sol</dt><dd>{layout.width} × {layout.depth}</dd></div>
          <div><dt>Emplacements</dt><dd>{storageSlots(layout)}</dd></div>
          <div><dt>Robots</dt><dd>{fleet} / {capacity}</dd></div>
          <div><dt>Pilotage</dt><dd>{NAMES[control.method]}</dd></div>
          <div><dt>Rangement</dt><dd>{NAMES[layout.storage]}</dd></div>
        </dl>
      </section>
      <section className="card" aria-labelledby="bench-factors">
        <h2 id="bench-factors">À faire varier</h2>
        {options.map((f) => <div key={f.factor} className="factor">
          <label className="choice"><input type="checkbox" name={`factor-${f.factor}`} checked={!!chosen[f.factor]} disabled={!!progress} onChange={() => toggleFactor(f)} />{f.label}</label>
          {chosen[f.factor] && <fieldset className="pills" disabled={!!progress}><legend className="sr-only">Valeurs de {f.label}</legend>
            {f.choices.map((c) => <label key={String(c.value)} className={`pill${c.isRef ? ' is-ref' : ''}`} title={c.why || (c.isRef ? 'Référence' : undefined)}>
              <input type="checkbox" checked={chosen[f.factor]!.includes(c.value)} disabled={!!c.why} onChange={() => toggleValue(f.factor, c.value)} />
              {name(c.value)}{c.isRef && <span className="sr-only"> (référence)</span>}</label>)}
          </fieldset>}
        </div>)}
      </section>
      <section className="card" aria-labelledby="bench-protocol">
        <h2 id="bench-protocol">Protocole</h2>
        <label>Mesure<select name="measurement" value={measurement} disabled={!!progress} onChange={(e) => setMeasurement(e.target.value as 'horizon' | 'steady')}>
          <option value="horizon">Durée complète</option><option value="steady">Après chauffe</option>
        </select></label>
        <p className="meta">{measurement === 'horizon' ? 'Toutes les sorties sur la même durée, démarrage inclus. Ne mesure pas le régime établi.' : 'Chauffe détectée et écartée. Un point sans chauffe détectée reste sans estimation.'}</p>
        <div className="field-grid protocol">{([['replications', 'Réplications'], ['seconds', 'Durée (s)'], ['seed', 'Graine']] as const).map(([key, label]) =>
          <label key={key}>{label}<input name={key} inputMode="numeric" autoComplete="off" value={fields[key]} disabled={!!progress}
            onChange={(e) => { setFields({ ...fields, [key]: e.target.value }); setError('') }} /></label>)}</div>
      </section>
    </div>
    <div className="side-foot bench-foot">
      <span className={plan.why && Object.keys(chosen).length ? 'error' : 'meta'}>{Object.keys(chosen).length ? plan.why || `${plan.count} simulations` : `${MAX_SIMULATIONS} simulations au plus`}</span>
      <button className={`launch${progress ? '' : ' primary'}`} onClick={progress ? stop : start}>{progress ? 'Annuler' : 'Lancer'}</button>
    </div></div>
  </section>
}
