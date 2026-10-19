// Temps réel et lignes servies d'un même jeu de cas pour un dossier sim/ (mesure avant/après de la planification
// périodique). Cas : les plus lents de la campagne CAP-8 (figés et servis), plans prêts 48 × 32, 4 niveaux, 4 stations,
// graine 1, 300 s simulées. Un cas à la fois, dans ce processus : lancer sur machine non chargée, un seul run par cas.
// Usage (depuis web/) : node check/speed.mjs [<dossier sim/>]
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { cpus } from 'node:os'

const SECONDS = 300
const CASES = [['classic-cross', 'yield', 1], ['classic-back', 'rhcr', 1], ['lifts-balanced', 'window', .6], ['lifts-balanced', 'rhcr', .25],
  ['skypod-flow', 'rhcr', 1], ['skypod-balanced', 'yield', .6], ['skypod-dense', 'window', 1], ['autostore-grid', 'rhcr', .6]]
const dir = resolve(process.argv[2] ?? fileURLToPath(new URL('../src/sim', import.meta.url)))
const { createSim, step, DT } = await import(pathToFileURL(`${dir}/sim.ts`).href)
const { templateLayout, validateLayout, TEMPLATES } = await import(pathToFileURL(`${dir}/layout.ts`).href)
// Cas choisis parmi les plus longs du journal de la campagne CAP-8 « après » (R1 à R4) du 19 octobre, servis et figés.
console.log(JSON.stringify({ node: process.version, cpu: cpus()[0]?.model, dir }))
for (const [id, method, share] of CASES) {
  if (!TEMPLATES.some((t) => t.id === id)) { console.log(JSON.stringify({ id, error: 'modèle inconnu' })); continue }
  const layout = templateLayout(id, 48, 32, 4, 4), fleet = Math.max(1, Math.round(validateLayout(layout) * share))
  const start = performance.now(), s = createSim(1, fleet, layout, { method, horizon: 8, budget: 100000 })
  for (let i = 0; i < Math.round(SECONDS / DT); i++) step(s)
  console.log(JSON.stringify({ id, method, fleet, seconds: SECONDS, lines: s.demand.served, searches: s.controlStats.searches, ms: Math.round(performance.now() - start) }))
}
