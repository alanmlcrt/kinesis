// Lancement réel du Lab sous Node : 3 candidats, objectif en lignes/h, budget de 10 min d'horloge sonde comprise,
// 4 threads persistants (nombre maximal de Workers de l'écran). Contrôle de réalisme du lot 5, un seul run.
// Usage (depuis web/) : node check/launch.mjs <journal.jsonl> [objectif=900 | max] [budget_s=600] ; max = capacité maximale ; une ligne par réplication
// puis le résumé (durée, réplications, verdict, « un seul run ») en dernière ligne du journal et sur la sortie.
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { appendFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const sim = (f) => import(pathToFileURL(fileURLToPath(new URL(`../src/sim/${f}`, import.meta.url))).href)
const { runReplication } = await sim('campaign.ts')

if (!isMainThread) {
  parentPort.on('message', ({ layout, control, fleet, seed, seconds, configuration }) => {
    try {
      const start = performance.now(), replication = runReplication(layout, fleet, seed, seconds, configuration, control)
      parentPort.postMessage({ replication, ms: performance.now() - start })
    } catch (e) { parentPort.postMessage({ error: String(e) }) }
  })
} else {
  const { templateLayout, validateLayout } = await sim('layout.ts')
  const { prepareCandidates, defaultMethod } = await sim('candidates.ts')
  const { DEFAULT_DEMAND } = await sim('demand.ts')
  const { LAB_SECONDS } = await sim('convergence.ts')
  const { largePlan, nextJob, verdict } = await sim('launch.ts')
  const log = process.argv[2], max = process.argv[3] === 'max', objective = max ? undefined : Number(process.argv[3] ?? 900), budget = Number(process.argv[4] ?? 600), WORKERS = 4
  if (!log || !(max || objective > 0) || !(budget > 0)) throw new Error('Usage : node check/launch.mjs <journal.jsonl> [objectif > 0] [budget_s > 0]')
  writeFileSync(log, '')
  const ids = ['skypod-balanced', 'autostore-grid', 'classic-back']
  const prepared = prepareCandidates(DEFAULT_DEMAND, ids.map((id) => { const layout = templateLayout(id, 48, 32, 4, 4); return { name: id, layout, method: defaultMethod(layout) } }))
  const bad = prepared.find((p) => p.reason)
  if (bad) throw new Error(`${bad.name} éliminé : ${bad.reason}`)
  const capacities = prepared.map((p) => validateLayout(p.layout)), t0 = performance.now()
  const elapsed = () => (performance.now() - t0) / 1000
  const pool = Array.from({ length: WORKERS }, () => new Worker(fileURLToPath(import.meta.url)))
  const run = (w, job) => new Promise((resolve) => { w.once('message', resolve); w.postMessage({ ...job, layout: prepared[job.configuration].layout, control: prepared[job.configuration].control, seconds: LAB_SECONDS }) })

  // Sonde (une réplication à 10 % de la capacité, au moins 1 robot), comprise dans le budget ; non réutilisée.
  const probes = await Promise.all(prepared.map((_, c) => run(pool[c], { configuration: c, fleet: Math.max(1, Math.round(capacities[c] * 0.1)), seed: 1 })))
  const secondsPerRobot = probes.map((p) => p.ms / 1000 / p.replication.fleet)
  // Budget restant après la sonde pour juger du grand plan.
  const probeSeconds = elapsed()
  const l = { capacities, secondsPerRobot, large: capacities.map((cap, c) => largePlan(cap, secondsPerRobot[c], WORKERS, budget - probeSeconds, prepared.length)), ...(max ? {} : { objective }), seed: 1, results: [], pending: [], exhausted: false }

  // Chaque thread libre prend la prochaine réplication ; à l'échéance, les réplications en cours sont abandonnées.
  // Thread sans réplication à prendre : il attend le prochain résultat (qui peut ouvrir une flotte) au lieu de s'arrêter.
  let killed = 0, wake = [], failure = null
  const notify = () => { const w = wake; wake = []; w.forEach((r) => r()) }
  const timer = setTimeout(() => { l.exhausted = true; killed = l.pending.length; pool.forEach((w) => w.terminate()); notify() }, Math.max(0, budget * 1000 - (performance.now() - t0)))
  await Promise.all(pool.map(async (w) => {
    const gone = new Promise((r) => w.once('exit', () => r(null)))
    while (!l.exhausted) {
      const job = nextJob(l)
      if (!job) { if (!l.pending.length) return notify(); await new Promise((r) => wake.push(r)); continue }
      l.pending.push(job)
      const done = await Promise.race([run(w, job), gone])
      if (done?.error) { failure = done.error; l.exhausted = true; notify(); return }
      if (!done || l.exhausted) return
      l.pending.splice(l.pending.indexOf(job), 1)
      l.results.push(done.replication)
      notify()
      appendFileSync(log, JSON.stringify({ ...job, ms: Math.round(done.ms), frozen: done.replication.frozenSince !== undefined, lines: done.replication.lines.reduce((a, v) => a + v, 0) }) + '\n')
    }
  }))
  clearTimeout(timer); pool.forEach((w) => w.terminate())
  const wall = elapsed()
  l.pending = [] // réplications abandonnées à l'échéance : ni comptées ni utilisées
  const v = verdict(l)
  const summary = JSON.stringify({ oneRun: true, failure, objective: objective ?? 'max', budget, workers: WORKERS, seconds: LAB_SECONDS, wallSeconds: +wall.toFixed(1), probeSeconds: +probeSeconds.toFixed(1), killed,
    candidates: prepared.map((p, c) => ({ name: p.name, capacity: capacities[c], secondsPerRobot: +secondsPerRobot[c].toFixed(3), large: l.large[c],
      replications: l.results.filter((r) => r.configuration === c).length, retained: v.candidates[c].retained, reason: v.candidates[c].reason,
      retainedPoint: v.candidates[c].points.find((pt) => pt.fleet === v.candidates[c].retained)?.decision ?? null,
      peak: v.candidates[c].peak, peakPoint: v.candidates[c].points.find((pt) => pt.fleet === v.candidates[c].peak)?.decision ?? null,
      fleets: v.candidates[c].points.length, converged: v.candidates[c].points.filter((pt) => pt.decision.state === 'converged').length, saturation: v.candidates[c].saturation })),
    order: v.order.map((c) => prepared[c].name) })
  appendFileSync(log, summary + '\n')
  console.log(summary)
  if (failure) process.exitCode = 1 // réplication en échec : résultat inutilisable
}
