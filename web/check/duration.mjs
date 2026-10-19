// Plancher de durée simulée et minimum de réplications du Lab (protocole : experiment-protocol, section Lab).
// 8 modèles prêts de Concevoir, flotte à 60 % de la capacité, pilotage par défaut de la technologie.
// Usage (depuis web/) :
//   node check/duration.mjs floor <journal.jsonl>          graines 1 et 2, 10 800 s, lignes/h et temps réel relevés
//   node check/duration.mjs minimum <T> <journal.jsonl>    10 graines (replicationSeeds(1, 10)), T secondes
// Un processus par réplication, DURATION_PARALLEL à la fois (8 par défaut), reprise depuis le journal comme frozen.mjs.
import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const sim = (f) => import(pathToFileURL(fileURLToPath(new URL(`../src/sim/${f}`, import.meta.url))).href)
const CHECKPOINTS = [300, 600, 900, 1200, 1800, 3600, 5400, 7200, 10800], SHARE = .6
const { TOLERANCE } = await sim('convergence.ts')
const job = process.env.DURATION_JOB

if (job) {
  const { createSim, step, DT } = await sim('sim.ts')
  const { runReplication, FROZEN_STEPS } = await sim('campaign.ts')
  const { templateLayout, validateLayout } = await sim('layout.ts')
  const { defaultMethod, controlFor } = await sim('candidates.ts')
  const { mode, id, seed, seconds } = JSON.parse(job)
  const layout = templateLayout(id, 48, 32, 4, 4), fleet = Math.max(1, Math.round(validateLayout(layout) * SHARE))
  const control = controlFor(layout, defaultMethod(layout)), start = performance.now()
  let row
  if (mode === 'floor') {
    // Boucle de runReplication réécrite pour relever lignes servies et temps réel à chaque instant de CHECKPOINTS.
    const s = createSim(seed, fleet, layout, control), perSecond = Math.round(1 / DT), points = []
    let steps = 0, lines = s.demand.served, lastLine = 0
    for (const t of CHECKPOINTS) {
      while (steps < t * perSecond) { step(s); steps++; if (s.demand.served !== lines) { lines = s.demand.served; lastLine = steps } }
      points.push({ t, lines, ms: Math.round(performance.now() - start) })
    }
    row = { mode, id, method: control.method, fleet, seed, frozen: steps - lastLine >= FROZEN_STEPS, points }
  } else {
    const r = runReplication(layout, fleet, seed, seconds, 0, control)
    row = { mode, id, method: control.method, fleet, seed, seconds, frozen: r.frozenSince !== undefined, lines: r.lines.reduce((a, v) => a + v, 0), ms: Math.round(performance.now() - start) }
  }
  console.log(JSON.stringify(row))
} else {
  const { TEMPLATES } = await sim('layout.ts')
  const { replicationSeeds } = await sim('campaign.ts')
  const mode = process.argv[2], seconds = mode === 'minimum' ? Number(process.argv[3]) : 10800
  const log = resolve(process.argv[mode === 'minimum' ? 4 : 3] ?? '')
  if (!['floor', 'minimum'].includes(mode) || !process.argv[mode === 'minimum' ? 4 : 3] || !(seconds > 120))
    throw new Error('Usage : node check/duration.mjs floor <journal.jsonl> | minimum <T> <journal.jsonl>')
  const seeds = mode === 'floor' ? [1, 2] : replicationSeeds(1, 10)
  const all = TEMPLATES.flatMap((t) => seeds.map((seed) => ({ mode, id: t.id, seed, seconds })))
  const key = (r) => `${r.mode} ${r.id} ${r.seed} ${r.mode === 'minimum' ? r.seconds : ''}`, wanted = new Set(all.map(key))
  const done = new Map((existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    .filter((r) => !r.error && wanted.has(key(r))).map((r) => [key(r), r]))
  const jobs = all.filter((j) => !done.has(key(j))), results = [...done.values()]
  let next = 0
  const run = () => new Promise((finish) => {
    if (next >= jobs.length) return finish()
    const j = jobs[next++]
    execFile(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, DURATION_JOB: JSON.stringify(j) }, maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
      let row
      try {
        if (error) throw error
        row = JSON.parse(stdout.trim().split('\n').at(-1))
      } catch (e) {
        row = { ...j, error: String(stderr).split('\n').find((l) => l.includes('Error')) ?? e.message.split('\n')[0] }
      }
      appendFileSync(log, JSON.stringify(row) + '\n')
      results.push(row)
      process.stderr.write(`${results.length}/${all.length}\r`)
      run().then(finish)
    })
  })
  await Promise.all(Array.from({ length: Number(process.env.DURATION_PARALLEL) || 8 }, run))
  const ok = results.filter((r) => !r.error).sort((a, b) => a.id.localeCompare(b.id) || a.seed - b.seed), errors = results.filter((r) => r.error)
  const live = ok.filter((r) => !r.frozen), frozen = ok.filter((r) => r.frozen).map((r) => `${r.id} graine ${r.seed}`)
  let summary
  if (mode === 'floor') {
    // Plancher : plus petit relevé avant 10 800 s à partir duquel lignes/h reste à ±5 % de sa valeur à 10 800 s, sur tous
    // les cas non figés ; null si aucun (le relevé de référence ne compte pas, il tient par construction).
    const lph = (p) => p.lines / p.t * 3600
    const within = (r, i) => { const ref = lph(r.points.at(-1)); return ref > 0 && Math.abs(lph(r.points[i]) - ref) <= TOLERANCE * ref }
    const index = CHECKPOINTS.findIndex((_, i) => live.length > 0 && CHECKPOINTS.every((__, k) => k < i || live.every((r) => within(r, k))))
    summary = { floorSeconds: index < 0 || index === CHECKPOINTS.length - 1 ? null : CHECKPOINTS[index],
      // Rapport temps réel / durée simulée à chaque relevé : vérifie « coût proportionnel à T » (campaign-cost.md).
      cases: live.map((r) => ({ id: r.id, method: r.method, fleet: r.fleet, seed: r.seed,
        linesPerHour: r.points.map((p) => Math.round(lph(p))), msPerSimulatedSecond: r.points.map((p) => +(p.ms / p.t).toFixed(2)) })) }
  } else {
    // Minimum : plus petit k ≥ 2 tel que, sur chaque cas ayant au moins k non figées, la moyenne des k premières
    // (ordre des graines de replicationSeeds) soit à ±5 % de la moyenne de toutes les non figées du cas.
    const order = new Map(seeds.map((s, i) => [s, i]))
    const series = TEMPLATES.map((t) => live.filter((r) => r.id === t.id).sort((a, b) => order.get(a.seed) - order.get(b.seed)).map((r) => r.lines / r.seconds * 3600))
    const mean = (v) => v.reduce((a, x) => a + x, 0) / v.length
    const holds = (k) => series.every((v) => v.length < k || Math.abs(mean(v.slice(0, k)) - mean(v)) <= TOLERANCE * mean(v))
    const k = [2, 3, 4, 5, 6, 7, 8, 9, 10].find(holds) ?? null
    // Cas sans au moins k non figées : ne contraignent pas k, nommés dans skipped.
    summary = { minimum: k, skipped: TEMPLATES.filter((_, i) => series[i].length < (k ?? 2)).map((t) => t.id), cases: TEMPLATES.map((t, i) => ({ id: t.id, linesPerHour: series[i].map(Math.round) })) }
  }
  console.log(JSON.stringify({ mode, seconds, seeds, share: SHARE, frozen, total: ok.length, errors, ...summary }, null, 1))
  if (errors.length) process.exitCode = 1 // résultat incomplet : à relancer avec le même journal
}
