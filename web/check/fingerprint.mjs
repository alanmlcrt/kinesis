// Empreinte pas à pas du moteur : deux dossiers sim/ doivent donner le même état à chaque pas (optimisation
// sans effet sur le résultat). 8 modèles prêts × 4 pilotages × flottes à 25 % (servie) et 100 % (souvent figée)
// de la capacité, graine 1, 300 s simulées. Usage (depuis web/) : node check/fingerprint.mjs <sim/ de référence> [<sim/ testé>]
// Un processus par cas et par dossier, FINGERPRINT_PARALLEL à la fois (8 par défaut). Sortie : écarts (premier pas différent).
import { execFile } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

// FINGERPRINT_METHODS=whole : trajet entier seulement (les autres pilotages ont changé de comportement le 19 octobre).
const SECONDS = 300, SHARES = [.25, 1], METHODS = process.env.FINGERPRINT_METHODS?.split(',') ?? ['whole', 'window', 'rhcr', 'yield']
const job = process.env.FINGERPRINT_JOB

if (job) {
  const { dir, id, method, share } = JSON.parse(job)
  const { createSim, step, DT } = await import(pathToFileURL(`${dir}/sim.ts`).href)
  const { templateLayout, validateLayout } = await import(pathToFileURL(`${dir}/layout.ts`).href)
  const layout = templateLayout(id, 48, 32, 4, 4), fleet = Math.max(1, Math.round(validateLayout(layout) * share))
  const s = createSim(1, fleet, layout, { method, horizon: 8, budget: 100000 })
  // Champs observables seulement : un cache ajouté à l'état n'entre pas dans l'empreinte.
  const hashes = []
  for (let i = 0; i < SECONDS / DT; i++) {
    step(s)
    const text = JSON.stringify([s.demand.served, s.demand.lines, s.lostSteps, s.freeSteps, s.lost, s.controlStats, s.reserved, s.occupied, s.lifts,
      s.columns.map((c) => c.owner), s.stacks, s.buffers, s.bins.map((b) => [b.status, b.reservedBy, b.carrier, b.column, b.level]),
      s.robots.map((r) => [r.x, r.z, r.level, r.phase, r.progress, r.bin, r.goal, r.pathIndex, r.pathLength, r.path.slice(0, r.pathLength), r.lines,
        r.blocked, r.returns, r.station, r.job, r.targetBin, r.column])])
    let h = 0x811c9dc5
    for (let k = 0; k < text.length; k++) h = Math.imul(h ^ text.charCodeAt(k), 16777619)
    hashes.push(h >>> 0)
  }
  console.log(JSON.stringify({ fleet, served: s.demand.served, hashes }))
} else {
  const dirs = [process.argv[2], process.argv[3] ?? fileURLToPath(new URL('../src/sim', import.meta.url))].map((d) => d && resolve(d))
  if (!dirs[0]) throw new Error('Usage : node check/fingerprint.mjs <sim/ de référence> [<sim/ testé>]')
  const { TEMPLATES } = await import(pathToFileURL(`${dirs[1]}/layout.ts`).href)
  const cases = TEMPLATES.flatMap((t) => METHODS.flatMap((method) => SHARES.map((share) => ({ id: t.id, method, share }))))
  const jobs = cases.flatMap((c) => dirs.map((dir) => ({ ...c, dir })))
  const out = new Map()
  let next = 0
  const run = () => new Promise((finish) => {
    if (next >= jobs.length) return finish()
    const j = jobs[next++]
    execFile(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, FINGERPRINT_JOB: JSON.stringify(j) }, maxBuffer: 1 << 26 }, (error, stdout, stderr) => {
      let value
      try { value = error ? { error: String(stderr).split('\n').find((l) => l.includes('Error')) ?? error.message } : JSON.parse(stdout.trim().split('\n').at(-1)) }
      catch (e) { value = { error: `sortie illisible : ${e.message}` } }
      out.set(JSON.stringify(j), value)
      process.stderr.write(`${out.size}/${jobs.length}\r`)
      run().then(finish)
    })
  })
  await Promise.all(Array.from({ length: Number(process.env.FINGERPRINT_PARALLEL) || 8 }, run))
  const rows = cases.map((c) => {
    const [a, b] = dirs.map((dir) => out.get(JSON.stringify({ ...c, dir })))
    if (a.error || b.error) return { ...c, error: a.error ?? b.error }
    const first = a.hashes.findIndex((h, i) => h !== b.hashes[i])
    return { ...c, fleet: a.fleet, served: [a.served, b.served], firstDifferentStep: first < 0 ? null : first + 1 }
  })
  const different = rows.filter((r) => r.error || r.firstDifferentStep !== null)
  console.log(JSON.stringify({ seconds: SECONDS, dirs, cases: rows.length, different: different.length, rows }, null, 1))
  process.exitCode = different.length ? 1 : 0
}
