// Expériences en ligne de commande (npm run experiment -- …), pour Alan et les agents : mêmes fonctions sim/ que l'écran
// Analyser (configure, exploration, prepareCandidates, nextJob, verdict, measures, influence), réplications réparties sur
// des worker_threads. Protocole : experiment-protocol, section Lab. `--help` pour l'usage.
// ponytail : boucle de lancement recopiée d'Analysis.tsx (sonde, largePlan, nextJob, échéance) ; à factoriser si elle
// change une troisième fois. Le nombre de réplications dépend de la vitesse de la machine (budget en temps réel).
import { parseArgs } from 'node:util'
import { availableParallelism } from 'node:os'
import { readFile, writeFile } from 'node:fs/promises'
import { execSync } from 'node:child_process'
import { isMainThread, parentPort, Worker } from 'node:worker_threads'
import { runReplication } from './src/sim/campaign.ts'
import { configure, defaultMethod, exploration, paramLabel, prepareCandidates, PROFILES, settingsOf, TECHNOLOGIES, valueLabel, VARY } from './src/sim/candidates.ts'
import { LAB_SECONDS } from './src/sim/convergence.ts'
import { parseLayout, templateLayout, TEMPLATES, validateLayout, withTechnology } from './src/sim/layout.ts'
import { influence, largePlan, measures, nextJob, validateFleetSizes, verdict } from './src/sim/launch.ts'

if (!isMainThread) {
  parentPort.on('message', (j) => {
    try {
      const t = performance.now(), replication = runReplication(j.layout, j.fleet, j.seed, j.seconds, j.configuration, j.control)
      parentPort.postMessage({ replication, seconds: (performance.now() - t) / 1000 })
    } catch (e) { parentPort.postMessage({ error: e.message }) }
  })
}

const HELP = `Expérience Kinesis : un facteur varie, le reste est fixé (même grille, mêmes graines).

  npm run experiment -- --grid skypod-balanced --vary storage --values random,abc --robots 20
  npm run experiment -- --grid skypod-dense --vary robots --robots 10-50:5
  npm run experiment -- --grid classic-back --vary levels --values 2,4,6 --robots 10-40:4 --out essai.json
  npm run experiment -- --vary grid --values skypod-balanced,classic-back --robots 20

Grille       --grid <modèle> (--list) ou --plan <fichier.json> (Layout ou plan enregistré { name, layout, method }) ;
             --size 48x32 --stations 4 pour les modèles.
Réglages     --technology --storage --method --grouping --levels --fill --lift-steps --profile (défaut : ceux de la grille).
Facteur      --vary robots|profile|technology|storage|method|grouping|levels|fill|liftSteps|grid --values a,b,…
             (grid : modèles comparés, chacun avec ses réglages par défaut et les réglages passés en option ;
             « modèle@N » fixe ses N stations, ex. skypod-dense@4,skypod-flow@8).
Robots       --robots 20 (fixé) ou --robots 10-40:5 (plage, 5 points).
Mesure       --budget 600 (s de calcul) --seed 1 --seconds ${LAB_SECONDS} (s simulées) --workers N.
Sortie       tableau ; --json pour le résultat complet sur la sortie ; --out fichier.json pour l'enregistrer.
--list       grilles, technologies applicables et valeurs de chaque réglage.`

const S = { type: 'string' }
const OPTIONS = { grid: S, plan: S, size: S, stations: S, technology: S, storage: S, method: S, grouping: S, levels: S, fill: S, 'lift-steps': S,
  profile: S, vary: S, values: S, robots: S, budget: S, seed: S, seconds: S, workers: S, out: S, json: { type: 'boolean' }, list: { type: 'boolean' }, help: { type: 'boolean' } }
const KEYS = { technology: 'technology', storage: 'storage', method: 'method', grouping: 'grouping', levels: 'levels', fill: 'fill', 'lift-steps': 'liftSteps', profile: 'profile' }
const int = (v, what) => { if (!/^\d+$/.test(String(v))) throw new RangeError(`${what} : entier attendu (${v}).`); return Number(v) }
const pad = (s, n) => String(s).padEnd(n)
const num = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d })

// Modèle, avec un nombre de stations propre facultatif : « skypod-flow@8 ».
function grid(spec, a) {
  const [w, d] = (a.size ?? '48x32').split('x').map((v) => int(v, 'Taille')), [name, own] = spec.split('@')
  if (!TEMPLATES.some((t) => t.id === name)) throw new RangeError(`Grille inconnue : ${name} (--list).`)
  const stations = int(own ?? a.stations ?? 4, 'Stations'), layout = templateLayout(name, w, d, 4, stations)
  return { name: own ? `${name} · ${layout.stations.length} stations` : name, layout, method: defaultMethod(layout) }
}
async function plan(file) {
  const raw = JSON.parse(await readFile(file, 'utf8')), layout = parseLayout(raw.layout ?? raw)
  return { name: raw.name ?? file, layout, method: raw.method ?? defaultMethod(layout) }
}
// Réglages : ceux de la grille, puis les options passées.
const settings = (g, a) => Object.entries(KEYS).reduce((s, [opt, key]) => a[opt] === undefined ? s : { ...s, [key]: a[opt] }, settingsOf(g.layout, g.method))

function list() {
  const lines = TEMPLATES.map((t) => {
    const l = templateLayout(t.id, 48, 32, 4, 4), techs = TECHNOLOGIES.filter(([k]) => { try { withTechnology(l, k); return true } catch { return false } }).map(([k]) => k)
    return `  ${pad(t.id, 16)} ${pad(t.name, 22)} technologies : ${techs.join(', ')} ; robots max (48 × 32) : ${validateLayout(l)}`
  })
  const values = { technology: TECHNOLOGIES.map(([k]) => k), profile: PROFILES.map(([k]) => k), storage: VARY.storage.options.map(([k]) => k), method: VARY.method.options.map(([k]) => k),
    grouping: VARY.grouping.options.map(([k]) => k), levels: ['1 à 8'], fill: ['1 à 100 (%)'], liftSteps: ['pas de 0,1 s par niveau, ascenseurs seulement'] }
  console.log(`Grilles (--grid) :\n${lines.join('\n')}\n\nRéglages et valeurs :\n${Object.entries(values).map(([k, v]) => `  ${pad(k, 11)} ${v.join(', ')}`).join('\n')}`)
}

async function main(argv) {
  const { values: a } = parseArgs({ args: argv, options: OPTIONS, strict: true })
  if (a.help || !argv.length) return console.log(HELP)
  if (a.list) return list()
  const base = a.plan ? await plan(a.plan) : grid(a.grid ?? 'skypod-balanced', a)
  const fixed = settings(base, a), factor = a.vary ?? 'robots', values = a.values?.split(',').map((v) => v.trim()) ?? []
  // Candidats : un par valeur du facteur (ou une seule configuration si les robots varient).
  const candidates = factor === 'robots' ? [configure(base.name, base.layout, fixed)]
    : factor === 'grid' ? values.map((id) => { const g = grid(id, a); return configure(g.name, g.layout, settings(g, a)) })
    : exploration(base.layout, fixed, factor, values)
  const prepared = prepareCandidates({ profile: fixed.profile, references: 20, hot: 20, share: 80, queue: 50 }, candidates)
  const sims = prepared.filter((c) => 'layout' in c)
  for (const c of prepared) if (!('layout' in c)) console.log(`Éliminé : ${c.name} (${c.reason})`)
  if (!sims.length) throw new RangeError('Aucun candidat simulable.')
  const capacities = sims.map((s) => validateLayout(s.layout)), cap = Math.min(...capacities)
  const r = a.robots ?? (factor === 'robots' ? `${Math.max(1, Math.round(cap * 0.1))}-${Math.round(cap * 0.4)}:5` : String(Math.round(cap * 0.2)))
  const m = /^(\d+)-(\d+):(\d+)$/.exec(r)
  let robots
  if (m) {
    const [from, to, n] = m.slice(1).map(Number)
    const sizes = [...new Set(Array.from({ length: n }, (_, i) => Math.round(from + (to - from) * i / Math.max(1, n - 1))))]
    validateFleetSizes(sizes, cap); robots = { fleetSizes: sizes }
  } else {
    const n = int(r, 'Robots')
    if (factor === 'robots') throw new RangeError('Robots qui varient : plage attendue, ex. --robots 10-40:5.')
    if (n < 1 || n > cap) throw new RangeError(`Robots : entier de 1 à ${cap}.`)
    robots = { fleet: n }
  }
  const budget = int(a.budget ?? 600, 'Budget'), seed = int(a.seed ?? 1, 'Graine'), seconds = int(a.seconds ?? LAB_SECONDS, 'Durée simulée')
  const size = Math.max(1, int(a.workers ?? Math.max(1, availableParallelism() - 1), 'Workers'))
  if (seconds <= 120 || seconds % 10) throw new RangeError('Durée simulée : plus de 120 s, multiple de 10 s.')

  const l = { capacities, large: capacities.map(() => false), secondsPerRobot: capacities.map(() => 1), seed, results: [], pending: [], exhausted: false, ...robots }
  console.error(`${sims.length} candidat(s) · ${factor === 'robots' ? 'robots qui varient' : `facteur ${factor === 'grid' ? 'grille' : paramLabel(factor)}`} · robots ${robots.fleet ?? robots.fleetSizes.join(', ')} · ${seconds} s simulées · budget ${budget} s · ${size} worker(s)`)
  const t0 = performance.now(), pool = Array.from({ length: size }, () => new Worker(new URL(import.meta.url)))
  let failure = '', stop
  const stopped = new Promise((res) => { stop = () => res(null) })
  const runs = pool.map((w) => (job) => Promise.race([new Promise((res) => {
    w.once('message', (d) => d.error ? (failure ||= d.error, stop(), res(null)) : res(d))
    w.postMessage({ ...job, layout: sims[job.configuration].layout, control: sims[job.configuration].control, seconds })
  }), stopped]))
  const timer = setTimeout(() => { l.exhausted = true; stop() }, budget * 1000)
  const over = () => l.exhausted || failure !== ''
  let wake = []
  const notify = () => { const w = wake; wake = []; w.forEach((f) => f()) }
  try {
    // Sonde : une réplication par candidat à 10 % de la capacité, graine du lancement, non réutilisée.
    const probes = []
    let k = 0
    await Promise.all(runs.map(async (run) => { while (k < sims.length && !over()) {
      const c = k++, d = await run({ configuration: c, fleet: Math.max(1, Math.round(capacities[c] * 0.1)), seed })
      if (!d) return
      probes[c] = d.seconds / d.replication.fleet
    } }))
    if (!sims.every((_, c) => probes[c] > 0)) throw new RangeError(failure || 'Budget épuisé pendant la sonde : l’augmenter.')
    l.secondsPerRobot = probes
    const remaining = budget - (performance.now() - t0) / 1000
    l.large = capacities.map((c, i) => remaining > 0 && largePlan(c, probes[i], size, remaining, sims.length))
    let done = 0
    await Promise.all(runs.map(async (run) => {
      while (!over()) {
        const job = nextJob(l)
        if (!job) { if (!l.pending.length) return notify(); await Promise.race([new Promise((res) => wake.push(res)), stopped]); continue }
        l.pending.push(job)
        const d = await run(job)
        if (!d || over()) return
        l.pending.splice(l.pending.indexOf(job), 1)
        l.results.push(d.replication)
        if (++done % 10 === 0) process.stderr.write(`\r${done} réplications, ${Math.round((performance.now() - t0) / 1000)} s`)
        notify()
      }
    }))
  } finally { clearTimeout(timer); await Promise.all(pool.map((w) => w.terminate())) }
  if (failure) throw new RangeError(failure)
  l.pending = []
  const v = verdict(l), wall = (performance.now() - t0) / 1000
  process.stderr.write('\n')

  // Tableau : une ligne par candidat et par flotte.
  const fleets = l.fleetSizes ?? [l.fleet]
  const rows = sims.flatMap((s, c) => fleets.map((f) => {
    const p = v.candidates[c].points.find((q) => q.fleet === f), x = p && measures(l, c, p), inf = influence(v, f)[c]
    return { candidat: s.name, robots: f, état: p?.decision.state ?? 'absent', R: p?.decision.n ?? 0, figées: p?.decision.frozen ?? 0,
      lignesH: x?.lines, parRobot: x?.perRobot, tempsPerdu: x?.lost, écart: inf }
  }))
  const ic = (i, d = 0, k = 1) => i ? `${num(i.mean * k, d)} ± ${num(i.half * k, d)}` : '—'
  const head = ['candidat', 'robots', 'état', 'R', 'figées', 'lignes/h', 'par robot', 'temps perdu %', `écart à ${sims[0].name}`]
  const table = rows.map((x) => [x.candidat, x.robots, x.état, x.R, x.figées, ic(x.lignesH), ic(x.parRobot, 1), ic(x.tempsPerdu, 1, 100),
    x.écart ? `${x.écart.delta > 0 ? '+' : ''}${num(x.écart.delta * 100, 1)} %${x.écart.distinct ? '' : ' (non distingué)'}` : ''])
  const widths = head.map((h, i) => Math.max(h.length, ...table.map((t) => String(t[i]).length)))
  const line = (t) => t.map((c, i) => pad(c, widths[i])).join('  ')
  const report = { date: new Date().toISOString(), code: (() => { try { return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return 'inconnu' } })(),
    options: a, protocol: { seconds, budget, workers: size, wallSeconds: Math.round(wall), note: 'réplications selon la vitesse de cette machine ; résultats rejouables depuis launch.results' },
    candidates: sims.map((s) => ({ name: s.name, layout: s.layout, control: s.control })), rows, launch: l, verdict: v }
  if (a.out) await writeFile(a.out, JSON.stringify(report))
  if (a.json) return console.log(JSON.stringify(report))
  console.log([line(head), ...table.map(line)].join('\n'))
  console.log(`\n${l.results.length} réplications en ${Math.round(wall)} s ; IC 95 % (Student), lignes/h sur [0, ${seconds} s] ; temps perdu descriptif ; mêmes graines pour tous.${a.out ? ` Détail : ${a.out}` : ''}`)
}

if (isMainThread) try { await main(process.argv.slice(2)) } catch (e) { console.error(`Erreur : ${e.message}`); process.exitCode = 1 }
