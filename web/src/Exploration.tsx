import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { manifest } from './Campaign.tsx'
import { replicationSeeds, type FleetResult, type Replication } from './sim/campaign.ts'
import { analyzeExploration, explorationCampaign, explorationJobs, explorationPlans, PLATEAU_FRACTION, type ExplorationParams } from './sim/exploration.ts'
import { storageSlots, type Layout } from './sim/layout.ts'

type Analysis = ReturnType<typeof analyzeExploration>
type Done = Analysis & { params: ExplorationParams; date: string }
const list = (text: string) => text.split(/[\s,;]+/).filter(Boolean).map(Number)
const number = (v: number, digits = 1) => Number.isFinite(v) ? v.toLocaleString('fr-FR', { maximumFractionDigits: digits }) : '—'

// Graduations rondes (1, 2, 5 × 10^n) pour des axes lisibles.
export function niceAxis(maxValue: number, targetTicks = 4) {
  const safe = maxValue > 0 ? maxValue : 1
  const raw = safe / targetTicks, mag = 10 ** Math.floor(Math.log10(raw))
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) ?? 10) * mag
  const top = Math.ceil(safe / step) * step || step
  const ticks: number[] = []
  for (let v = 0; v <= top + step * 1e-6; v += step) ticks.push(Math.round(v * 1e6) / 1e6)
  return { step, top, ticks }
}

function exportExploration(d: Done, campaignManifest: typeof manifest) {
  const campaign = { ...d, params: explorationCampaign(d.params), seeds: replicationSeeds(d.params.seed, d.params.replications) }
  // Params differ between generator and campaign: retain both in the manifest.
  const data = { manifeste: { ...campaignManifest(campaign), format: 'kinesis-exploration-1',
    exploration: d.params, workers: 2,
    saturation: { fractionDuMaximum: PLATEAU_FRACTION, flottesPlusGrandesMinimum: 2,
      definition: 'Plus petite flotte testée à au moins 95 % du maximum, toutes les suivantes aussi, avec au moins deux suivantes et chauffe détectée partout. Repère descriptif, pas une preuve de congestion.' },
    configurations: d.rows.map((r) => ({ nom: r.name, emplacements: r.slots, empriseCases: r.area, solLibre: r.freeShare,
      surLeFront: r.front, seuilSaturationObserve: r.saturation,
      debitMaximalMesure: r.peak ? { flotte: r.peak.fleet, ...r.peak.meanThroughput } : null })),
    front: 'Capacité/débit à emprise égale, classement descriptif des moyennes, sans test de significativité.' },
    resultats: d.results, replications: d.replications }
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }))
  a.href = url; a.download = `kinesis-exploration-graine-${d.params.seed}.json`; a.click(); URL.revokeObjectURL(url)
}

// Partagé avec le banc d'essai (Campaign.tsx) : graduations rondes et labels décalés sans chevauchement.
export function Front({ rows }: { rows: { name: string; slots: number; peak?: FleetResult; front: boolean }[] }) {
  const measured = rows.filter((r) => r.peak)
  if (!measured.length) return <p className="meta">Chauffe non détectée : allonger la durée pour obtenir le front.</p>
  const W = 400, H = 230, L = 50, B = 34, T = 20, R = 24
  const axisX = niceAxis(Math.max(...measured.map((r) => r.slots)) * 1.06, 4)
  const axisY = niceAxis(Math.max(...measured.map((r) => r.peak!.meanThroughput.mean + r.peak!.meanThroughput.half)) * 1.08, 4)
  const x = (v: number) => L + v / axisX.top * (W - L - R)
  const y = (v: number) => H - B - v / axisY.top * (H - B - T)
  const placed: { cx: number; cy: number; lx: number; ly: number }[] = []
  return <svg className="chart exploration-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Front capacité et débit maximal mesuré, avec intervalles à 95 % ; numéros des plans dans le tableau">
    {axisY.ticks.map((v) => <g key={`y-${v}`}>
      <line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} />
      <text x={L - 6} y={y(v) + 4} textAnchor="end">{number(v, axisY.step < 1 ? 1 : 0)}</text>
    </g>)}
    {axisX.ticks.map((v) => <text key={`x-${v}`} x={x(v)} y={H - B + 16} textAnchor="middle">{number(v, 0)}</text>)}
    <text x={4} y={12}>bacs/h</text>
    <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle">emplacements</text>
    {rows.map((r, i) => {
      if (!r.peak) return null
      const sameCapacity = rows.filter((s) => s.peak && s.slots === r.slots)
      const offset = (sameCapacity.indexOf(r) - (sameCapacity.length - 1) / 2) * 12
      const m = r.peak.meanThroughput, cx = x(r.slots) + offset, cy = y(m.mean)
      // Évite le chevauchement des numéros et des barres d'erreur quand deux points sont proches.
      const candidates = offset < 0
        ? [[cx - 13, cy + 4], [cx - 13, cy - 8], [cx + 8, cy - 8], [cx + 8, cy + 12]]
        : [[cx + 8, cy + 4], [cx + 8, cy - 8], [cx - 13, cy - 8], [cx - 13, cy + 12]]
      const [lx, ly] = candidates.find(([tx, ty]) => placed.every((p) => Math.hypot(p.lx - tx, p.ly - ty) > 14)) ?? candidates[0]
      placed.push({ cx, cy, lx, ly })
      return <g key={r.name} className={r.front ? 'front-point' : 'dominated-point'}>
        <title>{`${i + 1}. ${r.name} : ${number(m.mean)} ± ${number(m.half)} bacs/h · ${r.front ? 'sur le front' : 'dominée'}`}</title>
        <line x1={cx} x2={cx} y1={y(Math.max(0, m.mean - m.half))} y2={y(m.mean + m.half)} />
        <line x1={cx - 3} x2={cx + 3} y1={y(m.mean + m.half)} y2={y(m.mean + m.half)} />
        <line x1={cx - 3} x2={cx + 3} y1={y(Math.max(0, m.mean - m.half))} y2={y(Math.max(0, m.mean - m.half))} />
        {r.front ? <rect x={cx - 4} y={cy - 4} width={8} height={8} /> : <circle cx={cx} cy={cy} r={4} />}
        <text x={lx} y={ly}>{i + 1}</text>
      </g>
    })}
  </svg>
}

export function Exploration({ layout, onClose, onBack, onSweep, campaignManifest, onSimulate }: {
  layout: Layout; onClose: () => void; onBack: () => void; onSweep: () => void; campaignManifest: typeof manifest
  onSimulate?: (layout: Layout, fleet: number, seed: number) => void
}) {
  useLayoutEffect(() => { document.getElementById('exploration-title')?.focus() }, [])
  const [fields, setFields] = useState({ blocks: '1, 2', aisles: '1, 5, 9', fleets: '10, 20, 40, 60', replications: '10', seconds: '3600', seed: '1' })
  const [accepted, setAccepted] = useState(false)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<ReturnType<typeof explorationPlans> | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const workers = useRef<Worker[]>([])
  const stop = () => { for (const w of workers.current) w.terminate(); workers.current = []; setProgress(null) }
  useEffect(() => () => { for (const w of workers.current) w.terminate(); workers.current = [] }, [])
  const params = (): ExplorationParams => {
    if (Object.values(fields).some((v) => !v.trim())) throw new RangeError('Remplir tous les paramètres de l’exploration.')
    return {
      spec: { width: layout.width, depth: layout.depth, levels: layout.levels, fill: layout.fill, storage: layout.storage,
        profile: layout.profile, lifts: layout.lifts, liftSteps: layout.liftSteps, generation: layout.generation, stations: layout.stations.length, sides: 1, block: 1, aisle: 1, cross: 0, front: 2 },
      blocks: list(fields.blocks), aisles: list(fields.aisles), base: accepted ? 'footprint' : null,
      fleets: list(fields.fleets), replications: Number(fields.replications), seconds: Number(fields.seconds), seed: Number(fields.seed),
    }
  }
  const start = () => {
    let p: ExplorationParams, jobs: ReturnType<typeof explorationJobs>
    try { p = params(); jobs = explorationJobs(p) } catch (e) { setError((e as Error).message); return }
    stop(); setError(''); setDone(null); setPreview(null); setProgress({ done: 0, total: jobs.length })
    const replications: Replication[] = []
    let next = 0
    const fail = (message: string) => { setError(`Calcul interrompu : ${message}`); stop() }
    try {
      for (let i = 0; i < 2; i++) {
        const w = new Worker(new URL('./exploration.worker.ts', import.meta.url), { type: 'module' })
        workers.current.push(w)
        w.onerror = (e) => { if (workers.current.includes(w)) fail(e.message) }
        w.onmessage = (e) => {
          if (!workers.current.includes(w)) return
          if (e.data.type === 'error') { fail(e.data.message); return }
          replications.push(e.data.replication)
          setProgress({ done: replications.length, total: jobs.length })
          if (replications.length === jobs.length) {
            try { setDone({ ...analyzeExploration(p, replications), params: p, date: new Date().toISOString() }); stop() }
            catch (e) { fail((e as Error).message) }
          } else if (next < jobs.length) w.postMessage(jobs[next++])
        }
        w.postMessage(jobs[next++])
      }
    } catch (e) { fail((e as Error).message) }
  }
  const field = (key: keyof typeof fields, label: string) => <label>{label}
    <input name={`explore-${key}`} value={fields[key]} disabled={!!progress} autoComplete="off" spellCheck={false}
      inputMode={['blocks', 'aisles', 'fleets'].includes(key) ? 'text' : 'numeric'}
      onChange={(e) => { setFields({ ...fields, [key]: e.target.value }); setPreview(null); setError('') }} /></label>
  const profileName = layout.profile === 'lifts' ? 'Ascenseurs' : layout.profile === 'autostore' ? 'AutoStore' : `Skypod ${layout.generation === 'classic' ? 'classique' : '2025+'}`

  return <section className="workbench" aria-labelledby="exploration-title" onKeyDown={(e) => { if (e.key === 'Escape') { stop(); onClose() } }}>
    <header className="workbench-bar">
      <div className="workbench-bar-left">
        <h1 id="exploration-title" tabIndex={-1}>Explorer densité / débit</h1>
        <div className="seg" role="group" aria-label="Mode d’analyse">
          <button type="button" aria-pressed="false" onClick={() => { stop(); onBack() }}>Banc comparatif</button>
          <button type="button" aria-pressed="false" onClick={() => { stop(); onSweep() }}>Expérience paramétrique</button>
          <button type="button" aria-pressed="true">Densité / débit</button>
        </div>
      </div>
      <div className="workbench-bar-right">
        {done && !progress && <button type="button" onClick={() => exportExploration(done, campaignManifest)}>Exporter (JSON)</button>}
        <div className="protocol-wrap">
          <button type="button" className="protocol-btn" aria-expanded={helpOpen} aria-label="Définitions du protocole" onClick={() => setHelpOpen((v) => !v)}>? Protocole</button>
          {helpOpen && <div className="protocol-popover" role="region" aria-label="Définitions de l’exploration">
            <h3>Balayage densité / débit</h3>
            <p><strong>Emprise fixe</strong> : {layout.width} × {layout.depth} · {layout.levels} niv. · {profileName} · {layout.stations.length} stations sur 1 côté · remplissage {layout.fill} % · rangement {layout.storage === 'random' ? 'aléatoire' : 'proche'}.</p>
            <p><strong>Front capacité/débit</strong> : carré bleu = sur le front (non dominé), cercle gris = dominé. Classement descriptif des moyennes, sans test de significativité.</p>
            <p><strong>Seuil observé</strong> : première flotte ≥ 95 % du max suivie d’au moins deux flottes également ≥ 95 % (chauffe détectée partout).</p>
          </div>}
        </div>
      </div>
    </header>

    <div className="wb-body campaign-body">
      <aside className="wb-sidebar">
        <div className="wb-sidebar-scroll">
          <div className="wb-section">
            <div className="section-label"><span>Emprise active</span></div>
            <p className="mono" style={{ fontSize: 12 }}>{layout.width} × {layout.depth} · {layout.levels} niv. · {profileName} · {layout.stations.length} stat.</p>
          </div>

          <div className="wb-section">
            <div className="section-label"><span>Famille de plans (15 max)</span></div>
            <div className="campaign-fields">
              {field('blocks', 'Rangées / bloc (1–12)')}
              {field('aisles', 'Largeurs d’allée (1–9)')}
            </div>
            <label className="choice">
              <input type="checkbox" checked={accepted} disabled={!!progress} onChange={(e) => { setAccepted(e.target.checked); setPreview(null); setError('') }} />
              Comparer à emprise au sol égale
            </label>
            <button type="button" disabled={!!progress} onClick={() => { try { setPreview(explorationPlans(params())); setError('') } catch (e) { setError((e as Error).message) } }}>Vérifier les plans</button>
            {preview && <p role="status" className="meta" style={{ fontSize: 11.5 }}>{preview.length} plans valides à emprise égale · {preview.map((c) => `${c.name} (${storageSlots(c.layout)})`).join(', ')}</p>}
          </div>

          <div className="wb-section">
            <div className="section-label"><span>Protocole commun</span></div>
            <div className="preset-chips" role="group" aria-label="Préréglages de protocole">
              <button type="button" disabled={!!progress} onClick={() => setFields((f) => ({ ...f, fleets: '4, 10, 20', replications: '2', seconds: '600' }))}>Rapide</button>
              <button type="button" disabled={!!progress} onClick={() => setFields((f) => ({ ...f, fleets: '10, 20, 40, 60', replications: '5', seconds: '1800' }))}>Standard</button>
              <button type="button" disabled={!!progress} onClick={() => setFields((f) => ({ ...f, fleets: '10, 20, 40, 60', replications: '10', seconds: '3600' }))}>Complet</button>
            </div>
            <div className="campaign-fields">
              {field('fleets', 'Tailles de flotte')}
              {field('replications', 'Réplications R (2–30)')}
              {field('seconds', 'Durée simulée (s)')}
              {field('seed', 'Graine de campagne')}
            </div>
          </div>
        </div>

        <div className="wb-sidebar-foot">
          {error && <p role="alert" className="error">{error}</p>}
          {progress && <div className="wb-progress" role="status"><progress value={progress.done} max={progress.total} /> <span>{progress.done}/{progress.total}</span></div>}
          <button type="button" className={progress ? '' : 'primary'} onClick={progress ? stop : start}>
            {progress ? 'Annuler' : 'Lancer l’exploration'}
          </button>
        </div>
      </aside>

      <main className="wb-main">
        {!done ? (
          <div className="wb-empty">
            <h2>Balayage densité / débit</h2>
            <p>Explorez automatiquement jusqu’à 15 combinaisons de blocs et largeurs d’allées à emprise égale pour tracer le front capacité / débit.</p>
            <div className="wb-steps">
              <span>1. Choisir blocs & allées</span>
              <span>2. Valider l’emprise égale</span>
              <span>3. Lancer le balayage (2 Workers)</span>
            </div>
          </div>
        ) : <>
          <div className="protocol-banner">
            <span><strong>Base : emprise égale</strong> · R = {done.params.replications} · IC 95 % Student · MSER-5 · graine {done.params.seed}</span>
            <span>solveur non validé</span>
          </div>

          <div className="result-card">
            <div className="section-label">
              <h2>Front capacité / débit</h2>
              <span>■ sur le front · ● dominée</span>
            </div>
            <Front rows={done.rows} />
          </div>

          <div className="result-card">
            <div className="section-label"><span>Synthèse des plans</span></div>
            <div className="table-scroll"><table><caption className="sr-only">Plans et front capacité débit</caption>
              <thead><tr><th scope="col">Plan</th><th scope="col">Emplacements</th><th scope="col">Sol libre</th><th scope="col">Débit max ± IC 95 % (bacs/h)</th><th scope="col">Front</th><th scope="col">Seuil (robots)</th>{onSimulate && <th scope="col">Simuler</th>}</tr></thead>
              <tbody>{done.rows.map((r, i) => <tr key={r.name}><th scope="row">{i + 1}. {r.name}</th><td>{r.slots}</td><td>{number(r.freeShare * 100)} %</td>
                <td>{r.peak ? `${number(r.peak.meanThroughput.mean)} ± ${number(r.peak.meanThroughput.half)} (${r.peak.fleet} robots)` : 'Chauffe non détectée'}</td>
                <td>{r.peak ? r.front ? 'sur le front' : 'dominée' : 'hors front'}</td><td>{r.saturation ?? 'non identifié'}</td>
                {onSimulate && <td><button type="button" className="btn-compact" onClick={() => onSimulate(r.layout, r.peak?.fleet ?? done.params.fleets[0], replicationSeeds(done.params.seed, done.params.replications)[0])}>Simuler →</button></td>}
              </tr>)}</tbody>
            </table></div>
          </div>

          <details className="result-card"><summary className="section-label" style={{ margin: 0 }}>Mesures détaillées par plan et flotte</summary>
            <div className="table-scroll"><table>
              <thead><tr><th scope="col">Plan</th><th scope="col">Robots</th><th scope="col">Débit ± IC 95 % (bacs/h)</th><th scope="col">Perdu / libre ± IC 95 %</th><th scope="col">Chauffe</th></tr></thead>
              <tbody>{done.results.map((r) => <tr key={`${r.configuration}-${r.fleet}`}><th scope="row">{done.rows[r.configuration].name}</th><td>{r.fleet}</td>
                {r.detected ? <><td>{number(r.meanThroughput.mean)} ± {number(r.meanThroughput.half)}</td><td>{number(r.meanLostRatio.mean * 100)} ± {number(r.meanLostRatio.half * 100)} %</td><td>{r.warmupSeconds} s</td></> : <td colSpan={3} className="error">Chauffe non détectée</td>}</tr>)}</tbody>
            </table></div>
          </details>
        </>}
      </main>
    </div>
  </section>
}
