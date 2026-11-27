import { useEffect, useMemo, useState } from 'react'
import { DT, type Phase, type State } from './sim/sim.ts'
import { cycleAlert, cycleAlertAfter, fleetStats, hotspots, recentRate, soloCycleSeconds } from './sim/metrics.ts'
import { CongestionCut } from './Congestion.tsx'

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
type InspectorTab = 'fleet' | 'charts' | 'congestion' | 'robot'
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

const TABS: [InspectorTab, string][] = [
  ['fleet', 'Flotte'],
  ['charts', 'Courbes'],
  ['congestion', 'Congestion'],
  ['robot', 'Robot'],
]

// Lecture à 4 Hz ; historique borné et indépendant de l'onglet affiché dans l'inspecteur.
export function LiveLab({ sim, selected, onSelect, level, onLevel, showHeat, onToggleHeat }: {
  sim: State; selected: number | null; onSelect: (id: number | null) => void
  level: number; onLevel: (l: number) => void; showHeat: boolean; onToggleHeat: () => void
}) {
  const [samples, setSamples] = useState<Sample[]>([])
  const [enabled, setEnabled] = useState<string[]>(['throughput', 'recent'])
  const [open, setOpen] = useState(() => matchMedia('(min-width: 701px)').matches)
  const [panel, setPanel] = useState<InspectorTab>('fleet')
  const [helpOpen, setHelpOpen] = useState(false)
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

  // Clic sur un robot dans la scène 3D → ouvre directement sa fiche.
  useEffect(() => {
    if (selected !== null) { setPanel('robot'); setOpen(true) }
  }, [selected])

  const robot = selected === null ? null : sim.robots[selected]
  const latest = samples.at(-1), shown = samples.slice(-120)
  const fleet = fleetStats(sim), hot = hotspots(sim, 5)
  const totalCycles = sim.robots.reduce((n, r) => n + r.returns, 0)
  // Cycle à vide d'un robot seul (même plan, pilotage, graine) : l'alerte « sans cycle » attend qu'un cycle ait pu finir.
  const solo = useMemo(() => soloCycleSeconds(sim.seed, sim.layout, sim.control), [sim])
  const alert = cycleAlert(fleet, solo)

  const inspect = (id: number) => { onSelect(id); setPanel('robot'); setOpen(true) }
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

  return <>
    {/* Bandeau KPI temps réel + mention unique d'honnêteté scientifique */}
    <div className="sim-hud" aria-label="Télémesure du run">
      <div className="sim-kpis">
        <div className="sim-kpi"><span>t</span><strong data-hud="time">{number(fleet.seconds)} s</strong></div>
        <div className="sim-kpi"><span>Débit 60 s</span><strong data-hud="recent">{latest?.recent == null ? '—' : `${number(latest.recent)} /h`}</strong></div>
        <div className="sim-kpi"><span>Débit cumulé</span><strong data-hud="throughput">{number(latest?.throughput ?? 0)} /h</strong></div>
        <div className="sim-kpi"><span>Perdu</span><strong data-hud="lost">{percent(fleet.lostShare)}</strong></div>
        <div className="sim-kpi"><span>Cycles</span><strong data-hud="cycles">{totalCycles}</strong></div>
        {fleet.withoutCycle > 0 && <div className="sim-kpi"><span>Sans cycle</span><strong className={alert ? 'error' : ''} data-hud="without-cycle">{fleet.withoutCycle}/{fleet.robots}</strong></div>}
      </div>
      <div className="sim-status-strip">
        <span>Un seul run · solveur non validé · chauffe incluse</span>
        <div className="protocol-wrap">
          <button type="button" className="protocol-btn" aria-expanded={helpOpen} aria-label="Définitions du protocole" onClick={() => setHelpOpen((v) => !v)}>?</button>
          {helpOpen && <div className="protocol-popover" role="region" aria-label="Définitions des mesures du run">
            <h3>Mesures en direct (descriptives)</h3>
            <p><strong>Un seul run</strong> : sans réplications ni intervalle de confiance, chauffe incluse. Pour comparer des plans, utiliser l’onglet <strong>Analyser</strong>.</p>
            <p><strong>Temps-robot</strong> : Travail = trajet libre, manutention et service ; Temps perdu = attentes après refus et détours ; Sans tâche = robot au repos sans bac affecté.</p>
            <p><strong>Débit sur {RECENT} s</strong> : bacs servis sur les {RECENT} dernières secondes simulées ; révèle un blocage masqué par le cumul.</p>
            <p><strong>Alerte sans cycle</strong> : déclenchée au-delà de 3 × le cycle à vide d’un robot seul ({solo === null ? 'non bouclé en 2 000 s' : `${number(solo)} s`}, repère non calibré).</p>
            <p><strong>Points chauds & coupe</strong> : cumul du temps perdu par case depuis t = 0.</p>
          </div>}
        </div>
      </div>
    </div>

    {/* Inspecteur latéral unique et repliable */}
    <aside className="sim-inspector-wrap live-lab" aria-label="Instruments du laboratoire">
      {!open ? (
        <button type="button" className="sim-inspector-toggle" aria-expanded="false" onClick={() => setOpen(true)}>
          Inspecteur {robot ? `· ${robotName(robot.id)}` : ''}
        </button>
      ) : (
        <div className="sim-inspector">
          <div className="inspector-head">
            <div className="inspector-tabs" role="tablist" aria-label="Vues de l’inspecteur">
              {TABS.map(([id, label], i) => (
                <button key={id} id={`inspector-tab-${id}`} type="button" role="tab" aria-selected={panel === id}
                  tabIndex={panel === id ? 0 : -1} onClick={() => setPanel(id)}
                  onKeyDown={(e) => {
                    const next = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
                    if (next >= 0) { e.preventDefault(); setPanel(TABS[next][0]); document.getElementById(`inspector-tab-${TABS[next][0]}`)?.focus() }
                  }}>{id === 'robot' && robot ? robotName(robot.id) : label}</button>
              ))}
            </div>
            <button type="button" className="ghost inspector-close" aria-label="Replier l’inspecteur" title="Replier" onClick={() => setOpen(false)}>✕</button>
          </div>

          <div className="inspector-body">
            {panel === 'fleet' && <div className="fleet-reading">
              <div className="fleet-headline" data-fleet="without-cycle" data-alert={alert}>
                <div>{fleet.withoutCycle ? <><strong className={alert ? 'error' : ''}>{fleet.withoutCycle}</strong> robot{fleet.withoutCycle > 1 ? 's' : ''} sur {fleet.robots} sans cycle terminé{!alert && ' pour l’instant'}</> : `Les ${fleet.robots} robots ont terminé au moins un cycle`}</div>
                {fleet.withoutCycle > 0 && <div className="fleet-sub" data-fleet="cycle-alert">{solo === null ? 'Robot seul sans cycle en 2 000 s.' : `Cycle seul : ${number(solo)} s · alerte > ${number(cycleAlertAfter(solo))} s`}</div>}
              </div>

              <dl className="stat-grid">
                <div className="stat-row"><dt>Cycles / robot (min · méd. · max)</dt><dd data-fleet="cycles">{fleet.cycles.min} · {number(fleet.cycles.median)} · {fleet.cycles.max}</dd></div>
              </dl>

              <div>
                <div className="section-label"><span>Temps-robot</span></div>
                {Number.isFinite(fleet.workShare) ? <>
                  <div className="share-bar" role="img" aria-label={`Travail ${percent(fleet.workShare)}, temps perdu ${percent(fleet.lostShare)}, sans tâche ${percent(fleet.idleShare)}`}>
                    <span className="work" style={{ width: `${fleet.workShare * 100}%` }} /><span className="lost" style={{ width: `${fleet.lostShare * 100}%` }} /><span className="idle" style={{ width: `${fleet.idleShare * 100}%` }} />
                  </div>
                  <ul className="share-legend">
                    <li><span className="leg-head"><i className="work" />Travail</span><strong data-fleet="work">{percent(fleet.workShare)}</strong></li>
                    <li><span className="leg-head"><i className="lost" />Perdu</span><strong data-fleet="lost">{percent(fleet.lostShare)}</strong></li>
                    <li><span className="leg-head"><i className="idle" />Sans tâche</span><strong data-fleet="idle">{percent(fleet.idleShare)}</strong></li>
                  </ul>
                </> : <p className="meta">Lancer le run pour répartir le temps-robot.</p>}
              </div>

              {fleet.mostLost.length > 0 && <div>
                <div className="section-label"><span>Robots les plus gênés</span></div>
                <ul className="rank">{fleet.mostLost.map((r) => <li key={r.id}><button type="button" onClick={() => inspect(r.id)} aria-label={`Inspecter ${robotName(r.id)}`}>{robotName(r.id)}</button>
                  <span>{number(r.lostSeconds)} s · {r.cycles} cyc.</span></li>)}</ul>
              </div>}

              {hot.length > 0 && <div>
                <div className="section-label"><span>Points chauds</span></div>
                <ol className="rank" data-fleet="hotspots">{hot.map((h) => <li key={`${h.level}-${h.x}-${h.z}`}><span>({h.x}, {h.z}) · {h.level ? `N${h.level}` : 'sol'}</span>
                  <span>{number(h.seconds)} s · {percent(h.share)}</span></li>)}</ol>
              </div>}

              <button type="button" onClick={exportRun}>Exporter ce run (JSON)</button>
            </div>}

            {panel === 'charts' && <div className="live-instruments">
              <div className="metric-chips" role="group" aria-label="Instruments affichés">
                {metrics.map((m) => <label className="metric-chip" key={m.key}>
                  <input type="checkbox" checked={enabled.includes(m.key)} onChange={(e) => setEnabled((old) => e.target.checked ? [...old, m.key] : old.filter((key) => key !== m.key))} />
                  {m.label}
                </label>)}
              </div>
              {!enabled.length && <p className="meta">Activez un instrument pour suivre son évolution.</p>}
              {metrics.filter((m) => enabled.includes(m.key)).map((m) => {
                const values = shown.flatMap((p) => p[m.key] === null ? [] : [p[m.key]!])
                const max = Math.max(1, ...values), start = shown[0]?.time ?? 0, end = latest?.time ?? 0
                const points = shown.flatMap((p) => p[m.key] === null ? [] : [`${36 + (p.time - start) / Math.max(1, end - start) * 208},${82 - p[m.key]! / max * 64}`]).join(' ')
                return <figure className="live-chart" key={m.key}>
                  <figcaption>{m.label} <strong data-metric={m.key}>{latest?.[m.key] == null ? '—' : number(latest[m.key]!)} {m.unit}</strong></figcaption>
                  <svg viewBox="0 0 260 104" role="img" aria-label={`${m.label}, de ${number(start)} à ${number(end)} secondes simulées`}>
                    <path className="live-axis" d="M36 16V82H244" /><text x="0" y="20">{number(max)}</text><text x="12" y="85">0</text>
                    <polyline className="live-line" points={points} /><text x="36" y="98">{number(start)} s</text><text x="244" y="98" textAnchor="end">{number(end)} s</text>
                  </svg>
                  {!values.length && <p className="meta" style={{ fontSize: 11, marginTop: 4 }}>{m.key === 'cycle' ? 'En attente du premier cycle terminé.' : m.key === 'recent' ? `En attente de ${RECENT} s simulées d’historique.` : 'En attente de trajets libres terminés.'}</p>}
                </figure>
              })}
            </div>}

            {panel === 'congestion' && <CongestionCut sim={sim} level={level} onLevel={onLevel} showHeat={showHeat} onToggleHeat={onToggleHeat} />}

            {panel === 'robot' && <div className="robot-inspector">
              <div className="robot-bar">
                <label className="sr-only" htmlFor="inspect-robot">Robot</label>
                <select id="inspect-robot" name="inspect-robot" value={selected ?? ''} onChange={(e) => onSelect(e.target.value === '' ? null : Number(e.target.value))}>
                  <option value="">Choisir un robot…</option>
                  {sim.robots.map((r) => <option key={r.id} value={r.id}>{robotName(r.id)}</option>)}
                </select>
                {robot && <button type="button" className="ghost" onClick={() => onSelect(null)}>Désélectionner</button>}
              </div>
              {robot ? <>
                <div className="robot-phase-badge">{phases[robot.phase]}</div>
                <dl className="stat-grid robot-stats">
                  <div className="stat-row"><dt>Position moteur</dt><dd>({robot.x}, {robot.z}) · N{robot.level}</dd></div>
                  <div className="stat-row"><dt>Bac affecté</dt><dd>{robot.bin < 0 ? 'Aucun' : `B${robot.bin + 1}`}</dd></div>
                  <div className="stat-row"><dt>Station</dt><dd>({robot.station % sim.width}, {Math.floor(robot.station / sim.width)})</dd></div>
                  <div className="stat-row"><dt>Services / cycles</dt><dd>{robot.visits} / {robot.returns}</dd></div>
                  <div className="stat-row"><dt>Cycle moyen terminé</dt><dd>{robot.returns ? `${number(robot.cycleSteps * DT / robot.returns)} s` : 'Aucun'}</dd></div>
                  <div className="stat-row"><dt>Temps perdu</dt><dd data-robot="lost">{number(robot.lostSteps * DT)} s · {percent(sim.tick ? robot.lostSteps / sim.tick : NaN)}</dd></div>
                  <div className="stat-row"><dt>Sans tâche</dt><dd data-robot="idle">{number(robot.idleSteps * DT)} s · {percent(sim.tick ? robot.idleSteps / sim.tick : NaN)}</dd></div>
                </dl>
              </> : <p className="meta">Cliquez sur un robot dans la scène 3D ou choisissez son identifiant ci-dessus.</p>}
            </div>}
          </div>
        </div>
      )}
    </aside>
  </>
}
