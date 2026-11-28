// Analyser : écran du Lab (spec docs/bmad/specs/spec-lab/SPEC.md ; protocole : experiment-protocol, section Lab).
// Toute règle et tout chiffre viennent de sim/ ; ce composant met en forme et répartit les réplications sur les Workers,
// comme check/launch.mjs (sonde, grand plan, nextJob, verdict).
import { useEffect, useMemo, useRef, useState } from 'react'
import { FROZEN_STEPS, interval, replicationSeeds, type Replication } from './sim/campaign.ts'
import { baseVariationValue, variationKeys, prepareCandidates, VARY, variants, type Prepared, type VaryKey } from './sim/candidates.ts'
import { binsPerHour, LAB_SECONDS, linesPerHour, MIN_REPLICATIONS, TOLERANCE } from './sim/convergence.ts'
import { footprint, profileLabel, storageSlots, validateLayout, validateSeed } from './sim/layout.ts'
import { largePlan, nextJob, validateLaunch, verdict, type Job, type Launch, type Verdict } from './sim/launch.ts'
import { binRule, DT } from './sim/sim.ts'
import { loadBriefs, loadPlans, loadTrials, parseBrief, saveBriefs, saveTrials, type SavedBrief, type Trial } from './preferences.ts'
import { trialCsv } from './trialCsv.ts'
import type { WorkerJob } from './replication.worker.ts'

declare const __COMMIT__: string
type Simulated = Extract<Prepared, { layout: unknown }>
type Form = { name: string; profile: SavedBrief['profile']; hot: string; share: string; references: string; queue: string
  mode: 'max' | 'objective' | 'fleet'; target: string; stock: string; surface: string; plans: string[]
  vary: boolean; varyKey: VaryKey; values: string[] }
type Expert = { seconds: string; budget: string; seed: string }
// Ce que l'écran montre : un essai enregistré, ou le lancement en cours (verdict recalculé à chaque réplication).
type View = Pick<Trial, 'brief' | 'candidates' | 'launch' | 'protocol'> & { verdict: Verdict; date?: string; code?: string }
type Control = { cancel: () => void }

const METHODS: Record<string, string> = { whole: 'Trajet entier', window: 'Fenêtre', rhcr: 'RHCR', yield: 'Cession' }
const SHAPES = ['cercle', 'carré', 'triangle']
const fmt = (v: number) => Math.round(v).toLocaleString('fr-FR')
const simulated = (candidates: Prepared[]) => candidates.filter((c): c is Simulated => 'layout' in c)
const horizon = (seconds: number) => seconds === LAB_SECONDS ? 'lignes/h sur la première demi-heure' : `lignes/h sur les ${fmt(seconds)} premières secondes`
const toForm = (b: SavedBrief): Form => ({ name: b.name, profile: b.profile, hot: String(b.hot), share: String(b.share), references: String(b.references), queue: String(b.queue),
  mode: b.fleet !== undefined ? 'fleet' : b.objective !== undefined ? 'objective' : 'max', target: String(b.fleet ?? b.objective ?? ''), stock: b.stock === undefined ? '' : String(b.stock),
  surface: b.surface === undefined ? '' : String(b.surface), plans: [...b.plans],
  vary: !!b.vary, varyKey: b.vary?.key ?? 'levels', values: [0, 1, 2].map((i) => b.vary?.values[i] ?? '') })
const toBrief = (f: Form): SavedBrief => ({ name: f.name.trim(), profile: f.profile, hot: Number(f.hot), share: Number(f.share), references: Number(f.references), queue: Number(f.queue),
  ...(f.stock.trim() ? { stock: Number(f.stock) } : {}), ...(f.surface.trim() ? { surface: Number(f.surface) } : {}),
  ...(f.mode === 'objective' ? { objective: Number(f.target) } : f.mode === 'fleet' ? { fleet: Number(f.target) } : {}), plans: f.plans,
  ...(f.vary && f.plans.length === 1 ? { vary: { key: f.varyKey, values: f.values.map((v) => v.trim()).filter(Boolean) } } : {}) })
const EMPTY: Form = { name: '', profile: 'concentrated', hot: '20', share: '80', references: '20', queue: '50', mode: 'max', target: '', stock: '', surface: '', plans: [],
  vary: false, varyKey: 'levels', values: ['', '', ''] }
// Réplication conservée : seulement ce que demandent le verdict et les bacs/h de Détails.
const reduce = (r: Replication) => ({ configuration: r.configuration, fleet: r.fleet, seed: r.seed, lines: r.lines, served: r.served,
  ...(r.frozenSince !== undefined ? { frozenSince: r.frozenSince } : {}) }) as Replication

function motive(view: View, c: number): string {
  const v = view.verdict.candidates[c]
  if (v.reason === 'budget') return 'budget de temps épuisé'
  if (v.reason === 'capacity' && view.launch.objective === undefined) return `sans plateau jusqu’à la capacité du plan (${view.launch.capacities[c]} robots)`
  if (v.reason === 'capacity') return `capacité du plan atteinte (${view.launch.capacities[c]} robots)`
  if (v.reason === 'plateau') return `plateau à ${v.saturation} robots sous l’objectif`
  return 'incertain'
}

// Le verdict en une phrase, depuis verdict() seulement ; robots retenus = flotte simulée, jamais interpolée.
function sentence(view: View): string {
  const names = simulated(view.candidates).map((c) => c.name), v = view.verdict, l = view.launch, parts: string[] = []
  if (l.objective !== undefined) {
    const N = fmt(l.objective)
    if (v.order.length) parts.push(v.order.map((c, i) => i === 0 ? `${names[c]} tient ${N} lignes/h avec ${v.candidates[c].retained} robots` : `${names[c]} en demande ${v.candidates[c].retained}`).join(', '))
    names.forEach((n, c) => { if (!v.order.includes(c)) parts.push(`${n} : objectif de ${N} lignes/h non démontré : ${motive(view, c)}`) })
  } else if (l.fleet === undefined) {
    // Capacité maximale : pic mesuré (flotte convergée de plus forte moyenne) et plus petite flotte à 95 % de ce pic.
    const peak = (c: number) => v.candidates[c].points.find((p) => p.fleet === v.candidates[c].peak)?.decision
    const said = (c: number) => { const d = peak(c), r = v.candidates[c].retained
      return d?.state === 'converged' ? `${fmt(d.mean)} ± ${fmt(d.half)} lignes/h (IC 95 %, R = ${d.n}, pic à ${v.candidates[c].peak} robots)${r !== null ? ` ; débit stable (au moins 95 % du plafond) à partir de ${r} robots` : ''}` : '' }
    for (const c of v.order) parts.push(v.candidates[c].retained !== null ? `${names[c]} plafonne à ${said(c)}` : `${names[c]} : ${said(c)}, ${motive(view, c)}`)
    for (const [a, b] of v.equivalent) parts.push(`${names[a]} et ${names[b]} ont des IC 95 % chevauchants`)
    names.forEach((n, c) => { if (v.order.includes(c)) return
      const d = peak(c)
      parts.push(d?.state === 'converged' ? `${n} : plafond non trouvé, ${motive(view, c)} ; au moins ${fmt(d.mean - d.half)} lignes/h mesurés à ${v.candidates[c].peak} robots` : `${n} incertain : ${motive(view, c)}`) })
  } else {
    const point = (c: number) => v.candidates[c].points[0].decision
    if (v.order.length) parts.push(`À ${l.fleet} robots, ` + v.order.map((c) => { const d = point(c)
      return d.state === 'converged' ? `${names[c]} fait ${fmt(d.mean)} ± ${fmt(d.half)} lignes/h (IC 95 %, R = ${d.n})` : '' }).join(', '))
    for (const [a, b] of v.equivalent) parts.push(`${names[a]} et ${names[b]} ont des IC 95 % chevauchants`)
    names.forEach((n, c) => { if (!v.order.includes(c)) parts.push(`${n} incertain à ${l.fleet} robots`) })
  }
  for (const c of view.candidates) if ('reason' in c) parts.push(`${c.name} éliminé : ${c.reason}`)
  return parts.join('. ') + '.'
}
const short = (t: Trial) => simulated(t.candidates).map((c, i) => {
  const v = t.verdict.candidates[i], d = v.points[0]?.decision
  const peak = v.points.find((p) => p.fleet === v.peak)?.decision
  if (t.launch.objective === undefined && t.launch.fleet === undefined) return `${c.name} : ${peak?.state === 'converged' ? `${t.verdict.order.includes(i) ? '' : 'pic observé '}${fmt(peak.mean)} ± ${fmt(peak.half)} lignes/h${v.retained !== null ? `, ${v.retained} robots` : ''}` : 'incertain'}`
  return `${c.name} : ${t.launch.objective !== undefined ? v.retained !== null ? `${v.retained} robots` : 'objectif non démontré' : d?.state === 'converged' ? `${fmt(d.mean)} ± ${fmt(d.half)} lignes/h` : 'incertain'}`
}).concat(t.candidates.filter((c) => 'reason' in c).map((c) => `${c.name} : éliminé`)).join(' · ')

function Comparison({ brief, candidates, seconds, seed, budget }: {
  brief: SavedBrief; candidates: Prepared[]; seconds: string; seed: string; budget: string
}) {
  const question = brief.fleet !== undefined ? `Quel débit avec ${brief.fleet || '…'} robots ?`
    : brief.objective !== undefined ? `Combien de robots pour tenir ${brief.objective > 0 ? fmt(brief.objective) : '…'} lignes/h ?`
    : 'À partir de quelle flotte le débit plafonne-t-il ?'
  const factor = brief.vary ? `${VARY[brief.vary.key].label} sur le plan ${brief.plans[0]}` : brief.plans.length > 1
    ? 'Plans complets. Plusieurs réglages peuvent changer ensemble.' : brief.plans.length ? `Plan ${brief.plans[0]}` : 'Choisir un plan dans le cahier des charges.'
  return <section className="comparison" aria-label="Conditions de comparaison">
    <h2>{question}</h2>
    <dl>
      <div><dt>Comparaison</dt><dd>{factor}</dd></div>
      <div><dt>Demande commune</dt><dd>{brief.references} références · file de {brief.queue} lignes · {brief.profile === 'uniform' ? 'uniforme' : `${brief.hot} % des références concentrent ${brief.share} % de la demande`}</dd></div>
      <div><dt>Mesure commune</dt><dd>{seconds || '…'} s simulées par réplication, démarrage inclus · graine {seed || '…'} · budget total {budget || '…'} s</dd></div>
      {(brief.stock !== undefined || brief.surface !== undefined) && <div><dt>Contraintes</dt><dd>{[brief.stock !== undefined && `au moins ${brief.stock} emplacements`, brief.surface !== undefined && `au plus ${brief.surface} cases`].filter(Boolean).join(' · ')}</dd></div>}
    </dl>
    {candidates.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label="Configurations des candidats"><table>
      <thead><tr><th scope="col">Candidat</th><th scope="col">Implantation</th><th scope="col">Stockage</th><th scope="col">Service et pilotage</th></tr></thead>
      <tbody>{candidates.map((c) => <tr key={c.name}><th scope="row">{c.name}</th>
        {'reason' in c ? <td colSpan={3}>Éliminé · {c.reason}</td> : <>
          <td>{profileLabel(c.layout)}<small>{c.layout.width} × {c.layout.depth} cases · {c.layout.levels} niv. · {c.layout.stations.length} stations</small></td>
          <td>{VARY.storage.name(c.layout.storage)}<small>Remplissage {c.layout.fill} %</small></td>
          <td>{METHODS[c.control.method]}<small>{VARY.grouping.name(c.layout.demand?.grouping ?? 'line')} · {c.layout.flow === 'through' ? 'flux traversant' : 'cycle fermé'}</small></td>
        </>}</tr>)}</tbody>
    </table></div>}
  </section>
}

function manifest(t: Trial) {
  return {
    format: 'kinesis-lab-1', date: t.date, code: t.code,
    solveur: 'non validé scientifiquement ; contrôles MAPF 3D et limites dans docs/VALIDATION.md', modeles: 'non calibrés (docs/PROFILES.md)',
    cahier: t.brief,
    candidats: t.candidates.map((c) => 'reason' in c ? { nom: c.name, elimine: c.reason }
      : { nom: c.name, configuration: simulated(t.candidates).indexOf(c), plan: c.layout, pilotage: c.control, regleChoixBac: binRule(c.layout), capacite: validateLayout(c.layout), emplacements: storageSlots(c.layout), emprise: footprint(c.layout) }),
    protocole: {
      secondesSimulees: t.protocol.seconds, horizon: horizon(t.protocol.seconds), budgetSecondes: t.protocol.budget, workers: t.protocol.workers,
      mesure: 'lignes/h en durée complète (lignes servies sur [0, T] / T), démarrage inclus ; mesure après chauffe non disponible',
      confiance: 'intervalle à 95 %, loi de Student, R − 1 degrés de liberté (29 au-delà de R = 30)',
      convergence: `au moins ${MIN_REPLICATIONS} réplications non figées et demi-largeur ≤ ${TOLERANCE * 100} % de la moyenne ; budget épuisé sans convergence : incertain, aucun chiffre`,
      tenir: 'borne basse de l’IC 95 % au-dessus de l’objectif ; robots retenus = plus petite flotte simulée qui tient, jamais interpolée',
      capaciteMaximale: 'sans objectif ni robots fixés : flottes au pas de 10 % de la capacité (au moins 1 robot), capacité comprise, ouvertes jusqu’au plateau (plus petite flotte de la grille à 95 % du maximum, suivie de 2 flottes de la grille toutes à 95 %) ; flotte close sans converger si la borne haute de son IC est sous 95 % de la borne basse d’une autre ; pic = flotte convergée de plus forte moyenne, repère descriptif ; robots retenus = flotte du plateau ; plafond non trouvé si budget épuisé',
      variantes: 'cahier.vary : un plan enregistré décliné sur un paramètre, plan de chaque variante complet dans candidats',
      equivalence: 'IC 95 % chevauchants signalés pour les deux moyennes ; aucun test d’équivalence',
      figee: `aucune ligne servie pendant les ${FROZEN_STEPS * DT} dernières secondes simulées ; exclue de la moyenne et de l’IC ; frozenSince = dernier service (s)`,
      sonde: 'une réplication par candidat à 10 % de la capacité (au moins 1 robot), graine du lancement, comprise dans le budget, non réutilisée',
    },
    graines: { lancement: t.launch.seed, replications: 'replicationSeeds(lancement, k) de sim/campaign.ts, mêmes rangs pour tous les candidats et toutes les flottes ; graine de chaque réplication dans launch.results' },
    vitesseSonde: { secondesParRobot: t.launch.secondsPerRobot, mesure: 'temps réel du Worker, cette machine, un seul run' },
    recalcul: 'verdict(launch) de web/src/sim/launch.ts redonne verdict ; launch.results[].configuration et verdict.candidates indexent les seuls candidats simulés (champ configuration de candidats, éliminés exclus) ; chaque réplication se rejoue par runReplication(plan, fleet, seed, secondesSimulees, configuration, pilotage) du candidat de même configuration',
  }
}

function download(t: Trial, format: 'json' | 'csv' = 'json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(format === 'csv' ? new Blob([trialCsv(t)], { type: 'text/csv;charset=utf-8' }) : new Blob([JSON.stringify({ manifeste: manifest(t), launch: t.launch, verdict: t.verdict }, null, 1)], { type: 'application/json' }))
  a.download = `kinesis-lab-${t.brief.name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${t.date.slice(0, 19).replace(/:/g, '-')}.${format}`
  a.click(); URL.revokeObjectURL(a.href)
}

function ticks(max: number) {
  const raw = max / 4 || 1, magnitude = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].find((m) => m * magnitude >= raw)! * magnitude
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
}
function Marker({ shape, x, y, r = 5 }: { shape: number; x: number; y: number; r?: number }) {
  if (shape === 1) return <rect x={x - r} y={y - r} width={2 * r} height={2 * r} />
  if (shape === 2) return <path d={`M${x} ${y - r * 1.2}L${x + r * 1.1} ${y + r * .8}L${x - r * 1.1} ${y + r * .8}Z`} />
  return <circle cx={x} cy={y} r={r} />
}

// Lignes/h en fonction des robots : points convergés seulement, bande d'IC, objectif en tirets, flotte retenue marquée.
function Curves({ view }: { view: View }) {
  const W = 640, H = 300, L = 56, B = 40, T = 36, R = 130
  const names = simulated(view.candidates).map((c) => c.name), l = view.launch
  const series = view.verdict.candidates.map((cv) => cv.points.flatMap((p) => p.decision.state === 'converged' ? [{ fleet: p.fleet, mean: p.decision.mean, half: p.decision.half }] : []))
  const xMax = Math.max(1, l.fleet ?? 0, ...view.verdict.candidates.flatMap((cv) => cv.points.map((p) => p.fleet)))
  const yMarks = ticks(Math.max(l.objective ?? 0, ...series.flat().map((p) => p.mean + p.half)) * 1.05 || 1), yMax = yMarks.at(-1)!
  // Robots : pas entier (sous 4 robots, chaque flotte), sinon ticks() donne des pas ≥ 1.
  const xMarks = xMax < 4 ? Array.from({ length: xMax + 1 }, (_, i) => i) : ticks(xMax), xTop = Math.max(xMax, xMarks.at(-1)!)
  const x = (f: number) => L + f / xTop * (W - L - R), y = (v: number) => H - B - v / yMax * (H - B - T)
  // Étiquettes dans la marge droite, à hauteur de la fin de courbe : noms tronqués, écartés d'au moins 26 unités, dans le cadre.
  // Variante « plan · valeur » : la valeur seule, seule partie qui les distingue.
  const labels = [...series.flatMap((pts, c) => { const n = names[c].split(' · ').at(-1)!
    return pts.length ? [{ c, text: n.length > 10 ? `${n.slice(0, 9)}…` : n, y: y(pts.at(-1)!.mean) + 6 }] : [] }),
    ...(l.objective !== undefined ? [{ c: -1, text: 'objectif', y: y(l.objective) + 6 }] : [])].sort((a, b) => a.y - b.y)
  labels.forEach((t, i) => { t.y = Math.max(t.y, T, i ? labels[i - 1].y + 26 : 0) })
  for (let i = labels.length - 1; i >= 0; i--) labels[i].y = Math.min(labels[i].y, (i < labels.length - 1 ? labels[i + 1].y - 26 : H - B))
  return <svg className="lab-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Lignes/h selon le nombre de robots, IC 95 %, ${names.join(', ')}`}>
    {yMarks.map((v) => <g key={`y${v}`}><line className="grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
    {xMarks.map((v) => <text key={`x${v}`} x={x(v)} y={H - B + 18} textAnchor="middle">{fmt(v)}</text>)}
    <text x={W - R + 8} y={H - 4}>robots</text>
    <text x={L} y={20} textAnchor="middle">lignes/h</text>
    {l.objective !== undefined && <g className="objective"><line x1={L} x2={W - R} y1={y(l.objective)} y2={y(l.objective)} /></g>}
    {series.map((pts, c) => {
      if (!pts.length) return null
      const band = `M${pts.map((p) => `${x(p.fleet)} ${y(p.mean + p.half)}`).join('L')}L${[...pts].reverse().map((p) => `${x(p.fleet)} ${y(Math.max(0, p.mean - p.half))}`).join('L')}Z`
      // Même flotte retenue qu'un candidat précédent : marque sans second nombre superposé.
      const last = pts.at(-1)!, retained = view.verdict.candidates[c].retained, repeated = view.verdict.candidates.slice(0, c).some((o) => o.retained === retained)
      return <g key={c} className={`series s${c + 1}`}>
        <path className="band" d={band} />
        {pts.length === 1 && <line className="bar" x1={x(last.fleet)} x2={x(last.fleet)} y1={y(last.mean + last.half)} y2={y(Math.max(0, last.mean - last.half))} />}
        {pts.length > 1 && <path className="line" d={`M${pts.map((p) => `${x(p.fleet)} ${y(p.mean)}`).join('L')}`} />}
        {pts.map((p) => <g key={p.fleet} className="mark" data-candidate={c} data-fleet={p.fleet}><title>{`${names[c]}, ${p.fleet} robots : ${fmt(p.mean)} ± ${fmt(p.half)} lignes/h (IC 95 %)`}</title><Marker shape={c} x={x(p.fleet)} y={y(p.mean)} /></g>)}
        {retained !== null && (() => { const p = pts.find((q) => q.fleet === retained)!
          return <g className="retained" data-candidate={c} data-fleet={retained}><Marker shape={c} x={x(p.fleet)} y={y(p.mean)} r={9} />{!repeated && <text x={x(p.fleet)} y={Math.min(H - B - 4, y(Math.max(0, p.mean - p.half)) + 24)} textAnchor="middle">{retained}</text>}</g> })()}
      </g>
    })}
    {labels.map((t) => <text key={t.text + t.c} className={t.c < 0 ? 'objective-label' : `name s${t.c + 1}`} x={W - R + 8} y={t.y}>{t.text}</text>)}
  </svg>
}

function Details({ view, expert, setExpert, running, probing }: { view: View | null; expert: Expert; setExpert: (e: Expert) => void; running: boolean; probing: boolean }) {
  const cands = view ? simulated(view.candidates) : []
  const seeds = view ? replicationSeeds(view.launch.seed, Math.max(1, ...view.verdict.candidates.flatMap((cv) => cv.points.map((p) => p.decision.n + p.decision.frozen)))) : []
  return <div className="lab-details">
    <p className="meta">Lignes/h en durée complète (lignes servies sur [0, T] / T), démarrage inclus, {horizon(view?.protocol.seconds ?? LAB_SECONDS)}. Un point converge quand au moins {MIN_REPLICATIONS} réplications non figées (R) donnent un IC 95 % (Student) de demi-largeur ≤ {TOLERANCE * 100} % de la moyenne ; budget épuisé sans convergence : « incertain », aucun chiffre. Tenir l’objectif : borne basse de l’IC au-dessus. Capacité maximale : flottes au pas de 10 % de la capacité, plateau = plus petite flotte à 95 % du pic suivie de deux flottes à 95 %, robots retenus à un pas près ; pic = point convergé de plus forte moyenne. Le chevauchement des IC 95 % est signalé pour les deux moyennes. Réplication figée : aucune ligne servie pendant ses {FROZEN_STEPS * DT} dernières secondes simulées, exclue de la moyenne et de l’IC. Bacs/h : secondaire, ici seulement.</p>
    {view && <>
      <p className="meta">Graine du lancement {view.launch.seed} ; graines des réplications, mêmes rangs pour tous : {seeds.join(', ')}.{probing ? ' Sonde en cours.' : <> Sonde : {cands.map((c, i) => `${c.name} ${view.launch.secondsPerRobot[i].toLocaleString('fr-FR', { maximumFractionDigits: 3 })} s par robot`).join(' · ')} (temps réel, cette machine, un seul run).</>} {view.protocol.workers} Worker{view.protocol.workers > 1 ? 's' : ''}, budget {view.protocol.budget} s.</p>
      <p className="meta">Version du code : {view.code ?? __COMMIT__}{view.code && view.code !== __COMMIT__ ? ` (écran : ${__COMMIT__})` : ''}.</p>
      {cands.map((c, i) => { const cv = view.verdict.candidates[i]
        return <section key={c.name} className="lab-candidate" aria-label={`Détails de ${c.name}`}>
          <h3><span className={`key s${i + 1}`} aria-hidden="true" />{c.name} <span className="meta">{profileLabel(c.layout)} · {METHODS[c.control.method]} · capacité {view.launch.capacities[i]} robots · {storageSlots(c.layout)} emplacements · emprise {footprint(c.layout)} cases{view.launch.large[i] && view.launch.objective !== undefined ? ' · grand plan : plage bornée par l’objectif' : ''}</span></h3>
          <p className="meta">Règle de choix du bac : {binRule(c.layout)}.</p>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={`Points de ${c.name}`}><table>
            <thead><tr><th scope="col">Robots</th><th scope="col">Lignes/h (IC 95 %)</th><th scope="col">R</th><th scope="col">Figées</th><th scope="col">Bacs/h (IC 95 %)</th></tr></thead>
            <tbody>{cv.points.map(({ fleet, decision: d }) => {
              const live = view.launch.results.filter((r) => r.configuration === i && r.fleet === fleet && r.frozenSince === undefined).sort((a, b) => a.seed - b.seed)
              const bins = d.state === 'converged' ? interval(live.map(binsPerHour)) : null
              return <tr key={fleet} className={cv.retained === fleet ? 'is-retained' : undefined}><th scope="row">{fleet}{cv.retained === fleet ? ' (retenue)' : ''}{cv.peak === fleet ? ' (pic)' : ''}</th>
                <td>{d.state === 'converged' ? `${fmt(d.mean)} ± ${fmt(d.half)}` : d.state === 'uncertain' ? 'incertain' : 'en cours'}</td>
                <td>{d.n}</td><td>{d.frozen}</td><td>{bins ? `${fmt(bins.mean)} ± ${fmt(bins.half)}` : '—'}</td></tr>
            })}</tbody></table></div>
        </section> })}
    </>}
    <fieldset className="expert" disabled={running}>
      <legend>Mode expert · prochain lancement</legend>
      <div className="field-grid protocol">
        <label>Durée simulée (s)<input name="lab-seconds" inputMode="numeric" autoComplete="off" value={expert.seconds} onChange={(e) => setExpert({ ...expert, seconds: e.target.value })} /></label>
        <label>Budget (s)<input name="lab-budget" inputMode="numeric" autoComplete="off" value={expert.budget} onChange={(e) => setExpert({ ...expert, budget: e.target.value })} /></label>
        <label>Graine<input name="lab-seed" inputMode="numeric" autoComplete="off" value={expert.seed} onChange={(e) => setExpert({ ...expert, seed: e.target.value })} /></label>
      </div>
      <p className="meta">Durée : plus de 120 s, multiple de 10 s ({fmt(LAB_SECONDS)} par défaut, horizon déclaré). Budget : 30 à 600 s d’horloge, sonde comprise. Mesure après chauffe : non disponible.</p>
    </fieldset>
  </div>
}

export function Analysis({ active, onEdit }: { active: boolean; onEdit: () => void }) {
  const initial = useMemo(() => ({ briefs: loadBriefs(), trials: loadTrials() }), [])
  const [briefs, setBriefs] = useState(initial.briefs.briefs)
  const [form, setForm] = useState<Form>(() => initial.briefs.briefs.length ? toForm(initial.briefs.briefs.at(-1)!) : EMPTY)
  const [trials, setTrials] = useState(initial.trials.trials)
  const [selected, setSelected] = useState<Trial | null>(initial.trials.trials.at(-1) ?? null)
  const [fresh, setFresh] = useState<Trial | null>(null)
  const [expert, setExpert] = useState<Expert>({ seconds: String(LAB_SECONDS), budget: '600', seed: '1' })
  const [details, setDetails] = useState(false)
  const [running, setRunning] = useState<(View & { start: number; phase: string }) | null>(null)
  const [now, setNow] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState([initial.briefs.warning, initial.trials.warning].filter(Boolean).join(' '))
  const control = useRef<Control | null>(null)
  const trialsRef = useRef(trials)
  trialsRef.current = trials
  const summary = useRef<HTMLElement>(null)
  // active : plans enregistrés relus à chaque retour sur l'onglet (Concevoir peut en ajouter).
  const plans = useMemo(() => loadPlans(), [active])
  useEffect(() => () => control.current?.cancel(), [])
  useEffect(() => { if (!running) return; const t = setInterval(() => setNow(performance.now()), 1000); return () => clearInterval(t) }, [running !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  const edit = (patch: Partial<Form>) => { setSelected(null); setForm({ ...form, ...patch }); setError('') }
  // Plans du cahier supprimés ou renommés dans Concevoir : affichés cochés, à décocher.
  const lost = form.plans.filter((n) => !plans.plans.some((p) => p.name === n))
  const base = form.plans.length === 1 ? plans.plans.find((p) => p.name === form.plans[0]) : undefined
  // Pilotage non proposé en variante pour Classique et Lifts (trajet entier seul).
  const keys = base ? variationKeys(base) : []
  const togglePlan = (name: string) => edit({ vary: false, plans: form.plans.includes(name) ? form.plans.filter((p) => p !== name) : [...form.plans, name] })

  const draft = useMemo(() => toBrief(form), [form])
  const preview = useMemo(() => {
    const chosen = draft.plans.flatMap((name) => plans.plans.filter((p) => p.name === name))
    if (chosen.length !== draft.plans.length || !chosen.length) return { candidates: [] }
    try {
      return { candidates: prepareCandidates(draft, draft.vary ? variants(chosen[0], draft.vary) : chosen) }
    } catch (e) { return { candidates: [], error: (e as Error).message } }
  }, [draft, plans])

  // Cahier vérifié par sim/ (demande, candidats, objectif ou robots) ; lève le message à afficher.
  const checkBrief = () => {
    if (!form.name.trim()) throw new RangeError('Nommer le cahier des charges.')
    const draft = toBrief(form)
    const missing = draft.plans.find((n) => !plans.plans.some((p) => p.name === n))
    if (missing) throw new RangeError(`Plan enregistré introuvable : ${missing}. Le décocher ou l’enregistrer dans Concevoir.`)
    const chosen = draft.plans.map((n) => plans.plans.find((p) => p.name === n)!)
    const prepared = prepareCandidates(draft, draft.vary ? variants(chosen[0], draft.vary) : chosen)
    const capacities = simulated(prepared).map((p) => validateLayout(p.layout))
    if (capacities.length) validateLaunch({ capacities, large: capacities.map(() => false), secondsPerRobot: capacities.map(() => 1), objective: draft.objective, fleet: draft.fleet, seed: 1, results: [], pending: [], exhausted: false })
    return { brief: parseBrief(draft), prepared, capacities }
  }
  const keep = (brief: SavedBrief) => { const next = [...briefs.filter((b) => b.name !== brief.name), brief]; setBriefs(next); return saveBriefs(next) }
  const saveBrief = () => {
    setError('')
    try { const { brief } = checkBrief(); setNotice(keep(brief) || `Cahier « ${brief.name} » enregistré.`) } catch (e) { setError((e as Error).message) }
  }

  const start = () => {
    setError('')
    let brief: SavedBrief, prepared: Prepared[], capacities: number[], seconds: number, budget: number, seed: number
    try {
      ({ brief, prepared, capacities } = checkBrief())
      seconds = Number(expert.seconds); budget = Number(expert.budget); seed = Number(expert.seed)
      if (!Number.isInteger(seconds) || seconds <= 120 || seconds % 10) throw new RangeError('Durée simulée : entier de plus de 120 s, multiple de 10 s.')
      if (!Number.isInteger(budget) || budget < 30 || budget > 600) throw new RangeError('Budget : entier de 30 à 600 s.')
      if (!expert.seed.trim()) throw new RangeError('Saisir la graine du lancement.')
      validateSeed(seed)
    } catch (e) { setError((e as Error).message); return }
    // Lancer enregistre le cahier (le plus récent en dernier, un seul par nom).
    setNotice(keep(brief))
    const sims = simulated(prepared)
    if (!sims.length) { setError(`Tous les candidats sont éliminés, rien n’est lancé : ${prepared.map((p) => `${p.name} : ${'reason' in p ? p.reason : ''}`).join(' ; ')}.`); return }
    void run(brief, prepared, sims, capacities, seconds, budget, seed)
  }

  async function run(brief: SavedBrief, prepared: Prepared[], sims: Simulated[], capacities: number[], seconds: number, budget: number, seed: number) {
    const size = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)), t0 = performance.now()
    const protocol = { seconds, budget, workers: size }
    const l: Launch = { capacities, large: capacities.map(() => false), secondsPerRobot: capacities.map(() => 1), seed, results: [], pending: [], exhausted: false,
      ...(brief.objective !== undefined ? { objective: brief.objective } : brief.fleet !== undefined ? { fleet: brief.fleet } : {}) }
    let failure = '', cancelled = false, probed = false, stop!: () => void, wake: (() => void)[] = []
    const stopped = new Promise<null>((r) => { stop = () => r(null) })
    const pool: Worker[] = []
    const notify = () => { const w = wake; wake = []; w.forEach((r) => r()) }
    const finish = () => { pool.forEach((w) => w.terminate()); pool.length = 0; stop(); notify() }
    const fail = (message: string) => { failure ||= message; finish() }
    control.current = { cancel: () => { cancelled = true; finish() } }
    const show = (phase: string) => { setNow(performance.now()); setRunning({ brief, candidates: prepared, protocol, start: t0, phase,
      launch: { ...l, results: [...l.results], pending: [...l.pending] }, verdict: verdict({ ...l, pending: [...l.pending] }) }) }
    type Done = { replication: Replication; seconds: number }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const runs = Array.from({ length: size }, () => {
        const w = new Worker(new URL('./replication.worker.ts', import.meta.url), { type: 'module' })
        let current: ((d: Done) => void) | null = null
        w.onmessage = (e) => e.data.type === 'error' ? fail(e.data.message) : current?.(e.data)
        w.onerror = (e) => fail(`Calcul interrompu : ${e.message}`)
        pool.push(w)
        return (job: Job) => Promise.race([new Promise<Done>((r) => {
          current = r
          const message: WorkerJob = { ...job, layout: sims[job.configuration].layout, control: sims[job.configuration].control, seconds }
          w.postMessage(message)
        }), stopped])
      })
      // Échéance : plus rien n'est lancé, les réplications en cours sont abandonnées (Workers arrêtés).
      timer = setTimeout(() => { l.exhausted = true; finish() }, budget * 1000)
      const over = () => l.exhausted || cancelled || failure !== ''
      show('sonde')
      // Sonde : une réplication par candidat à 10 % de la capacité (au moins 1 robot), graine du lancement, non réutilisée.
      const probes: number[] = []
      let k = 0
      await Promise.all(runs.map(async (r) => { while (k < sims.length && !over()) {
        const c = k++, d = await r({ configuration: c, fleet: Math.max(1, Math.round(capacities[c] * 0.1)), seed })
        if (!d) return
        probes[c] = d.seconds / d.replication.fleet
      } }))
      probed = sims.every((_, c) => probes[c] > 0)
      if (!over()) {
        const remaining = budget - (performance.now() - t0) / 1000
        l.secondsPerRobot = probes
        l.large = capacities.map((cap, c) => remaining > 0 && largePlan(cap, probes[c], size, remaining, sims.length))
        show('réplications')
        // Chaque Worker libre prend la prochaine réplication ; sans réplication à prendre, il attend le prochain résultat.
        await Promise.all(runs.map(async (r) => {
          while (!over()) {
            const job = nextJob(l)
            if (!job) { if (!l.pending.length) return notify(); await Promise.race([new Promise<void>((res) => wake.push(res)), stopped]); continue }
            l.pending.push(job)
            const d = await r(job)
            if (!d || over()) return
            l.pending.splice(l.pending.indexOf(job), 1)
            l.results.push(reduce(d.replication))
            notify(); show('réplications')
          }
        }))
      }
    } catch (e) { fail((e as Error).message) }
    clearTimeout(timer); finish(); control.current = null
    if (cancelled) { setRunning(null); return }
    if (failure) { setRunning(null); setError(`${failure} Tous les calculs sont arrêtés ; aucun essai n’est ajouté. Relancer pour réessayer.`); return }
    if (!probed) { setRunning(null); setError('Budget épuisé pendant la sonde : aucun résultat. Augmenter le budget (Détails, mode expert).'); return }
    l.pending = [] // réplications abandonnées à l'échéance : ni comptées ni utilisées
    const trial: Trial = { brief, candidates: prepared, launch: l, verdict: verdict(l), date: new Date().toISOString(), code: __COMMIT__, protocol }
    const next = [...trialsRef.current, trial]
    setTrials(next); setNotice(saveTrials(next))
    setSelected(trial); setFresh(trial); setRunning(null)
  }

  const remove = (t: Trial) => {
    if (!confirm(`Supprimer l’essai « ${t.brief.name} » du ${new Date(t.date).toLocaleString('fr-FR')} ? Exporter d’abord pour le garder.`)) return
    const next = trials.filter((x) => x !== t)
    setTrials(next); setNotice(saveTrials(next))
    if (selected === t) setSelected(null)
  }
  const openDetails = () => { setDetails(true); requestAnimationFrame(() => summary.current?.focus()) }

  const view: View | null = running ?? selected
  const sorted = [...trials].sort((a, b) => a.brief.name.localeCompare(b.brief.name, 'fr') || b.date.localeCompare(a.date))
  const elapsed = running ? Math.min(running.protocol.budget, Math.max(0, (now - running.start) / 1000)) : 0
  // Monté hors de l'onglet (lancement et saisie conservés) mais sans DOM : aucun libellé en double avec Concevoir.
  if (!active) return null
  return <section className="bench lab" aria-labelledby="analysis-title">
    <div className="board">
      <div className="board-head">
        <h1 id="analysis-title" tabIndex={-1}>{running ? 'Calcul en cours' : selected ? 'Résultat enregistré' : 'Préparer la comparaison'}</h1>
        {view && <span className="meta">{view.brief.name}{view.date && ` · ${new Date(view.date).toLocaleString('fr-FR')}`}</span>}
      </div>
      <p className="honesty">cible de convergence ±5 % · solveur non validé · modèles non calibrés · <button type="button" className="link" onClick={openDetails}>Détails</button></p>
      {notice && <p role="status" className="error">{notice}</p>}
      {running && <p className="meta"><progress aria-label="Temps de calcul écoulé sur le budget" value={elapsed} max={running.protocol.budget} /> <span role="status">{running.phase === 'sonde' ? 'Sonde de vitesse…' : 'Réplications en cours…'}</span> {running.phase !== 'sonde' && `${running.launch.results.length} réplications · `}{fmt(elapsed)} / {running.protocol.budget} s</p>}
      <Comparison brief={view?.brief ?? draft} candidates={view?.candidates ?? preview.candidates}
        seconds={view ? String(view.protocol.seconds) : expert.seconds} seed={view ? String(view.launch.seed) : expert.seed} budget={view ? String(view.protocol.budget) : expert.budget} />
      {!view && preview.error && <p className="meta">{preview.error}</p>}
      {selected && !running && <button className="link draft-link" onClick={() => setSelected(null)}>Voir la comparaison en préparation</button>}
      {view && <>
        {!running && <p key={view.date} className="verdict-sentence" role="status">{sentence(view)}</p>}
        {selected && !running && selected.code !== __COMMIT__ && <p className="error">Essai obtenu avec une autre version du code ({selected.code}) : à refaire.</p>}
        <figure className="lab-figure">
          <Curves view={view} />
          <figcaption className="meta">Lignes/h selon le nombre de robots, {horizon(view.protocol.seconds)} ; points convergés seulement, bande = IC 95 % ; {view.launch.objective !== undefined ? 'tirets = objectif ; marque agrandie = robots retenus' : view.launch.fleet !== undefined ? `${view.launch.fleet} robots fixés` : 'capacité maximale ; marque agrandie = début du débit stable (au moins 95 % du plafond)'}. {simulated(view.candidates).map((c, i) => `${c.name} : ${SHAPES[i]}`).join(' · ')}.</figcaption>
        </figure>
      </>}
      <details className="lab-more" open={details} onToggle={(e) => setDetails(e.currentTarget.open)}>
        <summary ref={summary}>Détails</summary>
        <Details view={view} expert={expert} setExpert={(e) => { setExpert(e); setSelected(null); setError('') }} running={!!running} probing={running?.phase === 'sonde'} />
      </details>
      <section className="trials" aria-labelledby="trials-title">
        <h2 id="trials-title">Essais</h2>
        {sorted.length ? <div className="table-scroll" tabIndex={0} role="region" aria-label="Essais par cahier des charges"><table>
          <thead><tr><th scope="col">Cahier</th><th scope="col">Date</th><th scope="col">Résultat</th><th scope="col">Code</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>{sorted.map((t) => <tr key={`${t.brief.name}-${t.date}`} className={t === fresh ? 'fresh' : undefined} aria-current={t === selected ? 'true' : undefined}>
            <th scope="row">{t.brief.name}</th>
            <td>{new Date(t.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td>{short(t)}</td>
            <td>{t.code.slice(0, 7)}{t.code !== __COMMIT__ && <span className="redo"> à refaire</span>}</td>
            <td className="actions"><button onClick={() => setSelected(t)} aria-pressed={t === selected} disabled={!!running}>Voir</button>
              <button onClick={() => download(t)} aria-label="Exporter" title="Exporter l’essai complet en JSON">JSON</button>
              <button onClick={() => download(t, 'csv')} aria-label="Exporter le tableau CSV">CSV</button>
              <button onClick={() => remove(t)} disabled={!!running}>Supprimer</button></td>
          </tr>)}</tbody>
        </table></div> : <p className="meta">Aucun essai enregistré.</p>}
      </section>
    </div>
    <div className="side"><div className="side-scroll">
      <section className="card" aria-labelledby="brief-title">
        <h2 id="brief-title">Cahier des charges</h2>
        <fieldset className="brief" disabled={!!running}>
          {briefs.length > 0 && <label>Cahiers enregistrés<select name="brief-pick" value={briefs.some((b) => b.name === form.name.trim()) ? form.name.trim() : ''}
            onChange={(e) => { const b = briefs.find((x) => x.name === e.target.value); if (b) { setSelected(null); setForm(toForm(b)); setError('') } }}>
            <option value="">—</option>{briefs.map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></label>}
          <label>Nom<input name="brief-name" autoComplete="off" maxLength={40} value={form.name} onChange={(e) => edit({ name: e.target.value })} /></label>
          <fieldset className="pills"><legend>Question</legend>
            {([['max', 'Capacité maximale'], ['objective', 'Objectif en lignes/h'], ['fleet', 'Robots fixés']] as const).map(([v, text]) =>
              <label key={v} className="pill"><input type="radio" name="brief-mode" checked={form.mode === v} onChange={() => edit({ mode: v, target: '' })} />{text}</label>)}</fieldset>
          <div className="field-grid">
            {form.mode !== 'max' && <label>{form.mode === 'objective' ? 'Objectif (lignes/h)' : 'Robots'}<input name="brief-target" inputMode="numeric" autoComplete="off" value={form.target} onChange={(e) => edit({ target: e.target.value })} /></label>}
            <label>Stock à loger<input name="brief-stock" inputMode="numeric" autoComplete="off" placeholder="facultatif" value={form.stock} onChange={(e) => edit({ stock: e.target.value })} /></label>
            <label>Surface max (cases)<input name="brief-surface" inputMode="numeric" autoComplete="off" placeholder="facultatif" value={form.surface} onChange={(e) => edit({ surface: e.target.value })} /></label>
          </div>
          {form.mode === 'max' && <p className="meta">Sans objectif : le Lab essaie des flottes de 10 % en 10 % de la capacité du plan jusqu’au plateau du débit, et donne le plafond de chaque candidat avec le nombre de robots à partir duquel il est atteint (à un pas près). Pour un nombre exact, relancer avec un objectif proche du plafond.</p>}
          <p className="meta">Stock en emplacements, surface en cases de simulation (non calibrées) : un candidat hors contraintes est éliminé sans être simulé.</p>
          <fieldset className="pills"><legend>Profil de commandes</legend>
            {([['uniform', 'Uniforme'], ['concentrated', 'Concentré']] as const).map(([v, text]) =>
              <label key={v} className="pill"><input type="radio" name="brief-profile" checked={form.profile === v} onChange={() => edit({ profile: v })} />{text}</label>)}</fieldset>
          <div className="field-grid">
            {form.profile === 'concentrated' && <>
              <label>X % des références<input name="brief-hot" inputMode="numeric" autoComplete="off" value={form.hot} onChange={(e) => edit({ hot: e.target.value })} /></label>
              <label>Y % de la demande<input name="brief-share" inputMode="numeric" autoComplete="off" value={form.share} onChange={(e) => edit({ share: e.target.value })} /></label>
            </>}
            <label>Références<input name="brief-references" inputMode="numeric" autoComplete="off" value={form.references} onChange={(e) => edit({ references: e.target.value })} /></label>
            <label>File (lignes)<input name="brief-queue" inputMode="numeric" autoComplete="off" value={form.queue} onChange={(e) => edit({ queue: e.target.value })} /></label>
          </div>
          {plans.plans.length || lost.length ? <><fieldset className="pills"><legend>Candidats (1 à 3 plans enregistrés)</legend>
            {plans.plans.map((p) => <label key={p.name} className="pill"><input type="checkbox" name="brief-plan" checked={form.plans.includes(p.name)} disabled={!form.plans.includes(p.name) && form.plans.length >= 3} onChange={() => togglePlan(p.name)} />{p.name}</label>)}
            {lost.map((n) => <label key={n} className="pill lost"><input type="checkbox" name="brief-plan" checked onChange={() => togglePlan(n)} />{n} (introuvable)</label>)}</fieldset>
            {base && <fieldset className="pills vary"><legend>Variantes</legend>
              <label className="pill"><input type="checkbox" name="brief-vary" checked={form.vary} onChange={() => edit({ vary: !form.vary })} />Faire varier un paramètre de {base.name}</label>
              {form.vary && <div className="field-grid">
                <label>Paramètre<select name="brief-vary-key" value={keys.includes(form.varyKey) ? form.varyKey : ''} onChange={(e) => edit({ varyKey: e.target.value as VaryKey, values: ['', '', ''] })}>
                  {!keys.includes(form.varyKey) && <option value="">—</option>}{keys.map((k) => <option key={k} value={k}>{VARY[k].label}</option>)}</select></label>
                {[0, 1, 2].map((i) => { const spec = VARY[form.varyKey], set = (v: string) => edit({ values: form.values.map((x, j) => j === i ? v : x) })
                  return <label key={i}>Valeur {i + 1}{i === 2 ? ' (facultative)' : ''}{spec.options
                    ? <select name={`brief-vary-${i}`} value={form.values[i]} onChange={(e) => set(e.target.value)}><option value="">—</option>{spec.options.map(([k, text]) => <option key={k} value={k}>{text}</option>)}</select>
                    : <input name={`brief-vary-${i}`} inputMode="numeric" autoComplete="off" value={form.values[i]} onChange={(e) => set(e.target.value)} />}</label> })}
              </div>}
              {form.vary && <p className="meta">Chaque valeur devient un candidat, copie de {base.name} ({VARY[form.varyKey].label.toLowerCase()} {baseVariationValue(base, form.varyKey)}), sans rien enregistrer dans Concevoir.</p>}
            </fieldset>}</>
            : <p className="meta">Aucun plan enregistré : en enregistrer dans Concevoir. <button type="button" onClick={onEdit}>Concevoir</button></p>}
          {plans.warning && <p className="error">{plans.warning}</p>}
          <button type="button" onClick={saveBrief}>Enregistrer le cahier</button>
        </fieldset>
      </section>
    </div>
    <div className="side-foot bench-foot">
      {error && <p role="alert" className="error">{error}</p>}
      <button className={`launch${running ? '' : ' primary'}`} onClick={running ? () => control.current?.cancel() : start}>{running ? 'Annuler' : 'Lancer'}</button>
    </div></div>
  </section>
}
