// Taux de réplications figées (critère experiment-protocol) sur les 8 modèles prêts de Concevoir,
// 4 pilotages (configuration du Lab, `controlFor`), flottes à 25/60/100 % de la capacité, 2 graines, 1 800 s simulées. Mesure avant/après CAP-8.
// Usage (depuis web/) : node check/frozen.mjs <dossier sim/> <journal.jsonl> > résultats.json ; un processus par
// réplication, FROZEN_PARALLEL à la fois (8 par défaut : mémoire). Chaque résultat est ajouté au journal dès qu'il
// arrive ; relancée avec le même journal, la mesure saute les réplications déjà abouties (les erreurs sont refaites).
import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const SECONDS = 1800, SEEDS = [1, 2], SHARES = [.25, .6, 1], METHODS = ['whole', 'window', 'rhcr', 'yield']
const dir = resolve(process.argv[2] ?? fileURLToPath(new URL('../src/sim', import.meta.url)))
const job = process.env.FROZEN_JOB

if (job) {
  const { runReplication } = await import(pathToFileURL(`${dir}/campaign.ts`).href)
  const { templateLayout, validateLayout } = await import(pathToFileURL(`${dir}/layout.ts`).href)
  const { controlFor } = await import(pathToFileURL(`${dir}/candidates.ts`).href)
  const { id, method, share, seed } = JSON.parse(job)
  // Plan prêt tel que Concevoir le propose : sol 48 × 32, 4 niveaux, 4 stations.
  const layout = templateLayout(id, 48, 32, 4, 4), fleet = Math.max(1, Math.round(validateLayout(layout) * share))
  const start = performance.now()
  // Pilotage du Lab (horizon selon les gaines) : celui de `controlFor` du dossier mesuré.
  const control = controlFor(layout, method)
  const r = runReplication(layout, fleet, seed, SECONDS, 0, control)
  console.log(JSON.stringify({ id, method, share, fleet, seed, horizon: control.horizon, frozenSince: r.frozenSince ?? null, bins: r.served.reduce((a, v) => a + v, 0), ms: Math.round(performance.now() - start) }))
} else {
  const { TEMPLATES } = await import(pathToFileURL(`${dir}/layout.ts`).href)
  const log = process.argv[3] && resolve(process.argv[3])
  if (!log) throw new Error('Journal manquant : node check/frozen.mjs <dossier sim/> <journal.jsonl>')
  const key = (r) => `${r.id} ${r.method} ${r.share} ${r.seed}`
  const all = TEMPLATES.flatMap((t) => METHODS.flatMap((method) => SHARES.flatMap((share) => SEEDS.map((seed) => ({ id: t.id, method, share, seed })))))
  const wanted = new Set(all.map(key))
  const done = new Map((existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    .filter((r) => !r.error && wanted.has(key(r))).map((r) => [key(r), r]))
  const jobs = all.filter((j) => !done.has(key(j))), results = [...done.values()]
  let next = 0
  const run = () => new Promise((finish) => {
    if (next >= jobs.length) return finish()
    const j = jobs[next++]
    execFile(process.execPath, [fileURLToPath(import.meta.url), dir], { env: { ...process.env, FROZEN_JOB: JSON.stringify(j) }, maxBuffer: 1 << 20 }, (error, stdout, stderr) => {
      // Sortie illisible ou processus en échec : ligne d'erreur, le lot continue sans perdre les autres résultats.
      let row
      try {
        if (error) throw error
        row = JSON.parse(stdout.trim().split('\n').at(-1))
      } catch (e) {
        row = { ...j, fleet: null, error: String(stderr).split('\n').find((l) => l.includes('Error')) ?? e.message.split('\n')[0] }
      }
      appendFileSync(log, JSON.stringify(row) + '\n')
      results.push(row)
      process.stderr.write(`${results.length}/${all.length}\r`)
      run().then(finish)
    })
  })
  await Promise.all(Array.from({ length: Number(process.env.FROZEN_PARALLEL) || 8 }, run))
  // Erreurs à part (flotte inconnue : tri par part de capacité) ; total = réplications abouties seulement.
  const ok = results.filter((r) => !r.error), errors = results.filter((r) => r.error)
  ok.sort((a, b) => a.id.localeCompare(b.id) || a.method.localeCompare(b.method) || a.fleet - b.fleet || a.seed - b.seed)
  errors.sort((a, b) => a.id.localeCompare(b.id) || a.method.localeCompare(b.method) || a.share - b.share || a.seed - b.seed)
  const frozen = ok.filter((r) => r.frozenSince !== null).length
  console.log(JSON.stringify({ seconds: SECONDS, seeds: SEEDS, shares: SHARES, dir, frozen, total: ok.length, errors, results: ok }, null, 1))
}
