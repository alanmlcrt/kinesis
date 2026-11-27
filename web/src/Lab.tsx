import { useEffect, useMemo, useRef, useState } from 'react'
import { DT, type Phase, type State } from './sim/sim.ts'
import { cycleAlert, cycleAlertAfter, fleetStats, hotspots, recentRate, soloCycleSeconds } from './sim/metrics.ts'

declare const __COMMIT__: string

const number = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
const phases: Record<Phase, string> = {
  idle: 'Prêt au départ', toRack: 'Vers le stockage', engageTake: 'Accès au bac', upTake: 'Montée vers le bac',
  take: 'Prise du bac', downTake: 'Descente avec le bac', bufferToStation: 'Départ vers la station',
  toStation: 'Vers la station', service: 'Service en station', bufferToReturn: 'Départ pour le retour',
  toReturn: 'Retour au stockage', engagePut: 'Accès au rangement', upPut: 'Montée pour ranger',
  put: 'Rangement du bac', downPut: 'Descente après rangement', home: 'Retour à la baie',
}
type Sample = { time: number; throughput: number; recent: number | null; congestion: number | null; cycle: number | null; served: number }
const RECENT = 60 // secondes simulées du débit glissant
const HISTORY = 600 // relevés gardés pour le débit glissant ; les courbes montrent les 120 derniers
const percent = (v: number) => Number.isFinite(v) ? `${number(v * 100)} %` : '—'
const robotName = (id: number) => `R${String(id + 1).padStart(3, '0')}`
const metrics = [
  { key: 'throughput', label: 'Débit cumulé', unit: 'bacs/h' },
  { key: 'recent', label: `Débit sur ${RECENT} s`, unit: 'bacs/h' },
  { key: 'congestion', label: 'Temps perdu / trajet libre', unit: '%' },
  { key: 'cycle', label: 'Cycle moyen terminé', unit: 's' },
  { key: 'served', label: 'Bacs servis', unit: 'bacs' },
] as const

// Lecture à 4 Hz ; historique borné et indépendant des instruments affichés.
export function LiveLab({ sim, selected, onSelect }: { sim: State; selected: number | null; onSelect: (id: number | null) => void }) {
  const [samples, setSamples] = useState<Sample[]>([])
  const [enabled, setEnabled] = useState<string[]>(['throughput'])
  const [, refresh] = useState(0)
  useEffect(() => {
    const update = () => {
      refresh((n) => n + 1)
      setSamples((previous) => {
        if (previous.at(-1)?.time === sim.tick * DT) return previous
        const served = sim.robots.reduce((n, r) => n + r.visits, 0)
        const cycles = sim.robots.reduce((n, r) => n + r.returns, 0)
        const time = sim.tick * DT, kept = previous.slice(1 - HISTORY)
        return [...kept, { time, served, throughput: time ? served * 3600 / time : 0,
          recent: recentRate([...kept, { time, served }], RECENT),
          congestion: sim.freeSteps ? sim.lostSteps / sim.freeSteps * 100 : null,
          cycle: cycles ? sim.robots.reduce((n, r) => n + r.cycleSteps, 0) * DT / cycles : null }]
      })
    }
    update()
    const timer = setInterval(update, 250)
    return () => clearInterval(timer)
  }, [sim])
  const robot = selected === null ? null : sim.robots[selected]
  const inspector = useRef<HTMLDetailsElement>(null)
  // Depuis la lecture de la flotte : la fiche s'ouvre même si l'utilisateur l'avait refermée.
  const inspect = (id: number) => { onSelect(id); if (inspector.current) inspector.current.open = true }
  const latest = samples.at(-1), shown = samples.slice(-120)
  const fleet = fleetStats(sim), hot = hotspots(sim, 5)
  // Cycle à vide d'un robot seul (même plan, pilotage, graine) : l'alerte « sans cycle » attend qu'un cycle ait pu finir.
  const solo = useMemo(() => soloCycleSeconds(sim.seed, sim.layout, sim.control), [sim])
  const alert = cycleAlert(fleet, solo)
  const exportRun = () => {
    const data = { format: 'kinesis-run-1', date: new Date().toISOString(), code: __COMMIT__,
      statut: 'un seul run · solveur non validé · chauffe incluse ; descriptif, sans intervalle de confiance',
      graine: sim.seed, pasSecondes: DT, tick: sim.tick, plan: sim.layout, pilotage: sim.control,
      flotte: fleet, pointsChauds: hot, releves: samples,
      robots: sim.robots.map((r) => ({ id: r.id, services: r.visits, cycles: r.returns, cycleMoyenSecondes: r.returns ? r.cycleSteps * DT / r.returns : null,
        tempsPerduSecondes: r.lostSteps * DT, sansTacheSecondes: r.idleSteps * DT, phase: r.phase })),
      definitions: '.agents/skills/experiment-protocol/SKILL.md : « Instruments du run » et « Lecture de la flotte »' }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
    a.download = `kinesis-run-graine-${sim.seed}-t${Math.round(sim.tick * DT)}s.json`
    a.click(); URL.revokeObjectURL(a.href)
  }
  return <aside className="live-lab" aria-label="Instruments du laboratoire">
    <details ref={inspector} className="robot-inspector" open={robot !== null}>
      <summary>{robot ? `Robot ${robotName(robot.id)}` : 'Inspecter un robot'}</summary>
      <label className="robot-choice">Robot<select name="inspect-robot" value={selected ?? ''} onChange={(e) => onSelect(e.target.value === '' ? null : Number(e.target.value))}><option value="">Choisir dans la flotte</option>{sim.robots.map((r) => <option key={r.id} value={r.id}>{robotName(r.id)}</option>)}</select></label>
      {robot ? <>
        <p className="meta">Un seul run · solveur non validé · chauffe incluse</p>
        <p className="robot-phase">{phases[robot.phase]}</p>
        <dl className="robot-stats">
          <div><dt>Position moteur</dt><dd>({robot.x}, {robot.z}) · N{robot.level}</dd></div>
          <div><dt>Bac affecté</dt><dd>{robot.bin < 0 ? 'Aucun' : `B${robot.bin + 1}`}</dd></div>
          <div><dt>Station</dt><dd>({robot.station % sim.width}, {Math.floor(robot.station / sim.width)})</dd></div>
          <div><dt>Services / cycles</dt><dd>{robot.visits} / {robot.returns}</dd></div>
          <div><dt>Cycle moyen terminé</dt><dd>{robot.returns ? `${number(robot.cycleSteps * DT / robot.returns)} s` : 'Aucun cycle terminé'}</dd></div>
          <div><dt>Temps perdu</dt><dd data-robot="lost">{number(robot.lostSteps * DT)} s · {percent(sim.tick ? robot.lostSteps / sim.tick : NaN)}</dd></div>
          <div><dt>Sans tâche</dt><dd data-robot="idle">{number(robot.idleSteps * DT)} s · {percent(sim.tick ? robot.idleSteps / sim.tick : NaN)}</dd></div>
        </dl><button onClick={() => onSelect(null)}>Désélectionner</button>
      </> : <p className="meta">Cliquez sur un robot dans la scène, ou choisissez son identifiant. Ses données suivent le moteur en direct.</p>}
    </details>
    <details className="fleet-reading">
      <summary>Lecture de la flotte</summary>
      <p className="meta">Un seul run · solveur non validé · chauffe incluse · t = {number(fleet.seconds)} s</p>
      <p className="fleet-headline" data-fleet="without-cycle" data-alert={alert}>{fleet.withoutCycle ? <><strong className={alert ? 'error' : ''}>{fleet.withoutCycle}</strong> robot{fleet.withoutCycle > 1 ? 's' : ''} sur {fleet.robots} sans cycle terminé{!alert && ' pour l’instant'}</> : `Les ${fleet.robots} robots ont terminé au moins un cycle`}</p>
      {fleet.withoutCycle > 0 && <p className="meta" data-fleet="cycle-alert">{solo === null ? 'Un robot seul ne termine aucun cycle sur ce plan en 2 000 s simulées.' : `Cycle à vide d’un robot seul : ${number(solo)} s.`} {alert ? 'Alerte : robots toujours sans cycle' : 'Alerte'} au-delà de {number(cycleAlertAfter(solo))} s simulées (3 × ce cycle, repère non calibré).</p>}
      <dl className="robot-stats">
        <div><dt>Cycles par robot (min · médiane · max)</dt><dd data-fleet="cycles">{fleet.cycles.min} · {number(fleet.cycles.median)} · {fleet.cycles.max}</dd></div>
      </dl>
      <h3>Temps-robot</h3>
      {Number.isFinite(fleet.workShare) ? <>
        <div className="share-bar" role="img" aria-label={`Travail ${percent(fleet.workShare)}, temps perdu ${percent(fleet.lostShare)}, sans tâche ${percent(fleet.idleShare)}`}>
          <span className="work" style={{ width: `${fleet.workShare * 100}%` }} /><span className="lost" style={{ width: `${fleet.lostShare * 100}%` }} /><span className="idle" style={{ width: `${fleet.idleShare * 100}%` }} />
        </div>
        <ul className="share-legend">
          <li><i className="work" />Travail <strong data-fleet="work">{percent(fleet.workShare)}</strong></li>
          <li><i className="lost" />Temps perdu <strong data-fleet="lost">{percent(fleet.lostShare)}</strong></li>
          <li><i className="idle" />Sans tâche <strong data-fleet="idle">{percent(fleet.idleShare)}</strong></li>
        </ul>
      </> : <p className="meta">Lancer le run pour répartir le temps-robot.</p>}
      {fleet.mostLost.length > 0 && <><h3>Robots les plus gênés</h3>
        <ul className="rank">{fleet.mostLost.map((r) => <li key={r.id}><button onClick={() => inspect(r.id)} aria-label={`Inspecter ${robotName(r.id)}`}>{robotName(r.id)}</button>
          <span>{number(r.lostSeconds)} s perdues · {r.cycles} cycle{r.cycles > 1 ? 's' : ''}</span></li>)}</ul></>}
      {hot.length > 0 && <><h3>Points chauds</h3>
        <ol className="rank" data-fleet="hotspots">{hot.map((h) => <li key={`${h.level}-${h.x}-${h.z}`}><span>({h.x}, {h.z}) · {h.level ? `N${h.level}` : 'sol'}</span>
          <span>{number(h.seconds)} s · {percent(h.share)}</span></li>)}</ol></>}
      <p className="meta">Travail : trajet libre, manutention et service. Temps perdu : attentes après refus et détours, imputés au robot. Sans tâche : robot au repos sans bac affecté (avance limitée sur la flotte, cadence d’essai). Points chauds : part du temps perdu total, cumulée depuis le lancement.</p>
      <button onClick={exportRun}>Exporter ce run (JSON)</button>
    </details>
    <details className="live-instruments">
      <summary>Courbes en direct</summary>
      <p className="meta">Un seul run · solveur non validé · chauffe incluse</p>
      <details className="instrument-picker"><summary>Choisir les courbes</summary><fieldset><legend>Instruments affichés</legend>{metrics.map((m) => <label className="choice" key={m.key}><input type="checkbox" checked={enabled.includes(m.key)} onChange={(e) => setEnabled((old) => e.target.checked ? [...old, m.key] : old.filter((key) => key !== m.key))} />{m.label}</label>)}</fieldset></details>
      {!enabled.length && <p className="meta">Activez un instrument pour suivre son évolution.</p>}
      {metrics.filter((m) => enabled.includes(m.key)).map((m) => {
        const values = shown.flatMap((p) => p[m.key] === null ? [] : [p[m.key]!])
        const max = Math.max(1, ...values), start = shown[0]?.time ?? 0, end = latest?.time ?? 0
        const points = shown.flatMap((p) => p[m.key] === null ? [] : [`${36 + (p.time - start) / Math.max(1, end - start) * 208},${86 - p[m.key]! / max * 66}`]).join(' ')
        return <figure className="live-chart" key={m.key}>
          <figcaption>{m.label} <strong data-metric={m.key}>{latest?.[m.key] == null ? '—' : number(latest[m.key]!)} {m.unit}</strong></figcaption>
          <svg viewBox="0 0 260 112" role="img" aria-label={`${m.label}, de ${number(start)} à ${number(end)} secondes simulées`}>
            <path className="live-axis" d="M36 18V86H244" /><text x="0" y="22">{number(max)}</text><text x="12" y="90">0</text>
            <polyline className="live-line" points={points} /><text x="36" y="107">{number(start)} s</text><text x="244" y="107" textAnchor="end">{number(end)} s</text>
          </svg>
          {!values.length && <p className="meta">{m.key === 'cycle' ? 'En attente du premier cycle terminé.' : m.key === 'recent' ? `En attente de ${RECENT} s simulées d’historique.` : 'En attente de trajets libres terminés.'}</p>}
        </figure>
      })}
      <p className="meta">120 derniers relevés, temps simulé en abscisse. Débit et ratio cumulés depuis le lancement ; débit sur {RECENT} s : bacs servis sur les {RECENT} dernières secondes simulées, révèle un blocage que le cumul masque ; ratio pouvant dépasser 100 %. Cycle : attente, service et retour inclus, cycles inachevés exclus. Les courbes sont descriptives, sans intervalle de confiance.</p>
    </details>
  </aside>
}
