// Dispersion entre graines d'un plan du Lab, flotte par flotte : une réplication par (flotte, graine), configuration du Lab.
// Usage (depuis web/) : node check/dispersion.mjs <journal.jsonl> [plan=autostore-grid] [graines=10] [flottes=8,24,40,56,72]
// Une ligne par réplication (lignes servies sur 1 800 s, et par fenêtre), puis une ligne de synthèse par flotte. Un seul run.
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { appendFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const sim = (f) => import(pathToFileURL(fileURLToPath(new URL(`../src/sim/${f}`, import.meta.url))).href)
const { runReplication } = await sim('campaign.ts')
const { templateLayout } = await sim('layout.ts')
const { prepareCandidates, defaultMethod } = await sim('candidates.ts')
const { DEFAULT_DEMAND } = await sim('demand.ts')
const { LAB_SECONDS } = await sim('convergence.ts')
const id = process.argv[3] ?? 'autostore-grid', layout = templateLayout(id, 48, 32, 4, 4)
const [p] = prepareCandidates(DEFAULT_DEMAND, [{ name: id, layout, method: defaultMethod(layout) }])

if (!isMainThread) {
  parentPort.on('message', ({ fleet, seed }) => {
    const r = runReplication(p.layout, fleet, seed, LAB_SECONDS, 0, p.control)
    parentPort.postMessage({ fleet, seed, total: r.lines.reduce((a, v) => a + v, 0), lines: r.lines, frozen: r.frozenSince !== undefined })
  })
} else {
  const log = process.argv[2], seeds = Number(process.argv[4] ?? 10), fleets = (process.argv[5] ?? '8,24,40,56,72').split(',').map(Number)
  writeFileSync(log, '')
  const jobs = fleets.flatMap((fleet) => Array.from({ length: seeds }, (_, i) => ({ fleet, seed: i + 1 }))).reverse() // grandes flottes d'abord
  const out = []
  await Promise.all(Array.from({ length: 4 }, async () => {
    const w = new Worker(fileURLToPath(import.meta.url), { argv: process.argv.slice(2) })
    for (let job; (job = jobs.shift());) {
      const r = await new Promise((res) => { w.once('message', res); w.postMessage(job) })
      out.push(r); appendFileSync(log, JSON.stringify(r) + '\n')
    }
    w.terminate()
  }))
  for (const fleet of fleets) {
    const x = out.filter((r) => r.fleet === fleet).map((r) => r.total * 3600 / LAB_SECONDS), n = x.length
    const mean = x.reduce((a, v) => a + v, 0) / n, sd = Math.sqrt(x.reduce((a, v) => a + (v - mean) ** 2, 0) / (n - 1))
    const s = { plan: id, fleet, n, mean: Math.round(mean), sd: Math.round(sd), cv: +(sd / mean * 100).toFixed(1), min: Math.min(...x), max: Math.max(...x), frozen: out.filter((r) => r.fleet === fleet && r.frozen).length, oneRun: true }
    appendFileSync(log, JSON.stringify(s) + '\n'); console.log(JSON.stringify(s))
  }
}
