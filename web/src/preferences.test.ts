import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { BRIEFS_KEY, CONFIGURATION_KEY, loadBriefs, loadConfiguration, loadPlans, loadTrials, PLANS_KEY, saveBriefs, saveConfiguration, savePlans, saveTrials, TRIALS_KEY, type SavedBrief, type Trial } from './preferences.ts'
import { prepareCandidates } from './sim/candidates.ts'
import { runReplication } from './sim/campaign.ts'
import { verdict, type Launch } from './sim/launch.ts'
import { DEFAULT_LAYOUT, PRESETS, type Configuration } from './sim/layout.ts'

function storage(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map<string, string>()
  const fake = { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) } }
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: fake })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  })
  return { values, fake }
}

test('sans sauvegarde : configuration par défaut valide et aucun écrit', (t) => {
  const { values } = storage(t), result = loadConfiguration()
  assert.deepEqual(result, { configuration: { version: 1, seed: 1, count: 20, layout: DEFAULT_LAYOUT }, warning: '' })
  assert.equal(values.size, 0)
})

test('sauvegarde puis lecture : graine, flotte, plan et copies indépendantes', (t) => {
  storage(t)
  const configuration: Configuration = { version: 1, seed: 0xffffffff, count: 37, layout: structuredClone(PRESETS.large) }
  assert.equal(saveConfiguration(configuration), '')
  const first = loadConfiguration()
  assert.equal(first.warning, '')
  assert.deepEqual(first.configuration, configuration)
  configuration.layout.racks[0].x = 100
  first.configuration.layout.stations[0].x = 100
  assert.notEqual(loadConfiguration().configuration.layout.racks[0].x, 100)
  assert.notEqual(loadConfiguration().configuration.layout.stations[0].x, 100)
})

test('sauvegardes invalides et lecture refusée : repli sans écrasement', (t) => {
  const { values, fake } = storage(t)
  for (const data of ['{invalid', '{"version":2}', 'null', JSON.stringify({ version: 1, seed: 1, count: 301, layout: PRESETS.dense })]) {
    values.set(CONFIGURATION_KEY, data)
    const result = loadConfiguration()
    assert.match(result.warning, /illisible/)
    assert.deepEqual(result.configuration, { version: 1, seed: 1, count: 20, layout: DEFAULT_LAYOUT })
    assert.equal(values.get(CONFIGURATION_KEY), data)
  }
  fake.getItem = () => { throw new Error('SecurityError') }
  assert.match(loadConfiguration().warning, /inaccessible/)
})

test('écriture refusée ou configuration invalide : avertissement sans perte de la sauvegarde', (t) => {
  const { values, fake } = storage(t)
  const valid: Configuration = { version: 1, seed: 0, count: 20, layout: DEFAULT_LAYOUT }
  assert.equal(saveConfiguration(valid), '')
  const saved = values.get(CONFIGURATION_KEY)
  assert.match(saveConfiguration({ ...valid, count: 0 }), /échoué/)
  assert.equal(values.get(CONFIGURATION_KEY), saved)
  fake.setItem = () => { throw new Error('QuotaExceededError') }
  assert.match(saveConfiguration({ ...valid, count: 100 }), /échoué/)
  assert.equal(values.get(CONFIGURATION_KEY), saved)
})

test('plans nommés : aller-retour, entrées invalides ignorées, stockage refusé', (t) => {
  const { values, fake } = storage(t)
  assert.deepEqual(loadPlans(), { plans: [], warning: '' })
  const plans = [{ name: 'A', layout: structuredClone(PRESETS.dense), method: 'window' as const }, { name: 'B', layout: structuredClone(DEFAULT_LAYOUT), method: 'yield' as const }]
  assert.equal(savePlans(plans), '')
  assert.deepEqual(loadPlans(), { plans, warning: '' })
  values.set(PLANS_KEY, JSON.stringify([...plans, { name: 'A', layout: DEFAULT_LAYOUT }, { name: 'C', layout: { width: 3 } }, { name: '', layout: DEFAULT_LAYOUT }]))
  const partial = loadPlans()
  assert.deepEqual(partial.plans.map((p) => p.name), ['A', 'B'])
  assert.match(partial.warning, /illisibles/)
  values.set(PLANS_KEY, '{oops')
  assert.deepEqual(loadPlans().plans, [])
  fake.setItem = () => { throw new Error('quota') }
  assert.match(savePlans(plans), /échoué/)
  assert.equal(values.get(PLANS_KEY), '{oops', 'sauvegarde existante écrasée')
  assert.throws(() => JSON.parse(values.get(PLANS_KEY)!))
})

test('plans nommés : pilotage relu, plan ancien → défaut de sa technologie, pilotage inconnu ignoré', (t) => {
  const { values } = storage(t)
  const classic = { ...structuredClone(DEFAULT_LAYOUT), generation: 'classic' as const }
  values.set(PLANS_KEY, JSON.stringify([{ name: 'A', layout: DEFAULT_LAYOUT, method: 'whole' }, { name: 'Ancien', layout: DEFAULT_LAYOUT },
    { name: 'Classique', layout: classic }, { name: 'X', layout: DEFAULT_LAYOUT, method: 'x' }]))
  const { plans, warning } = loadPlans()
  assert.deepEqual(plans.map((p) => [p.name, p.method]), [['A', 'whole'], ['Ancien', 'rhcr'], ['Classique', 'whole']])
  assert.match(warning, /illisibles/)
})

const brief: SavedBrief = { name: 'Client A', profile: 'concentrated', references: 20, hot: 20, share: 80, queue: 50, objective: 900, stock: 100, plans: ['A', 'B'] }

test('cahiers : aller-retour à l’identique, entrées invalides ignorées et signalées, écriture refusée', (t) => {
  const { values, fake } = storage(t)
  assert.deepEqual(loadBriefs(), { briefs: [], warning: '' })
  const fixed: SavedBrief = { name: 'Client B', profile: 'uniform', references: 5, hot: 20, share: 80, queue: 10, fleet: 12, surface: 2000, plans: ['C'] }
  // Capacité maximale (ni objectif ni robots) et variantes d'un seul plan.
  const max: SavedBrief = { ...fixed, name: 'Client C', fleet: undefined, plans: ['C'], vary: { key: 'levels', values: ['4', '6'] } }
  delete max.fleet
  assert.equal(saveBriefs([brief, fixed, max]), '')
  assert.deepEqual(loadBriefs(), { briefs: [brief, fixed, max], warning: '' })
  values.set(BRIEFS_KEY, JSON.stringify([brief, { ...brief, name: '' }, { ...brief, references: 0 }, { ...brief, fleet: 3 }, { ...brief, vary: { key: 'levels', values: ['4', '6'] } },
    { ...max, vary: { key: 'colour', values: ['4', '6'] } }, { ...max, vary: { key: 'levels', values: ['4'] } },
    { ...brief, plans: [] }, { ...brief, plans: ['A', 'B', 'C', 'D'] }, { ...brief, stock: 1.5 }]))
  const partial = loadBriefs()
  assert.deepEqual(partial.briefs, [brief])
  assert.match(partial.warning, /illisibles/)
  values.set(BRIEFS_KEY, '{oops')
  assert.match(loadBriefs().warning, /illisibles/)
  fake.setItem = () => { throw new Error('quota') }
  assert.match(saveBriefs([brief]), /échoué/)
  assert.equal(values.get(BRIEFS_KEY), '{oops')
})

test('essais : aller-retour, verdict recalculable, entrée illisible ignorée, quota dépassé signalé', (t) => {
  const { values, fake } = storage(t)
  const prepared = prepareCandidates(brief, [{ name: 'A', layout: DEFAULT_LAYOUT, method: 'whole' }])
  const p = prepared[0] as Extract<typeof prepared[number], { layout: unknown }>
  const r = runReplication(p.layout, 2, 7, 150, 0, p.control)
  const reduced = { configuration: r.configuration, fleet: r.fleet, seed: r.seed, lines: r.lines, served: r.served }
  const launch = { capacities: [20], large: [false], secondsPerRobot: [0.1], objective: 900, seed: 1, results: [reduced], pending: [], exhausted: true } as unknown as Launch
  const trial: Trial = { brief, candidates: [...prepared, { name: 'B', reason: '10 emplacements pour 100 à loger' }], launch, verdict: verdict(launch), date: '2026-10-19T00:00:00.000Z', code: 'abc1234', protocol: { seconds: 150, budget: 40, workers: 1 } }
  assert.equal(saveTrials([trial]), '')
  const back = loadTrials()
  assert.equal(back.warning, '')
  assert.deepEqual(back.trials, [JSON.parse(JSON.stringify(trial))])
  assert.deepEqual(verdict(back.trials[0].launch), back.trials[0].verdict)
  const otherSeed = { ...reduced, seed: 8 }
  values.set(TRIALS_KEY, JSON.stringify([trial, { ...trial, launch: { ...launch, capacities: [] } }, { ...trial, code: 3 }, null,
    { ...trial, launch: { ...launch, capacities: [20, 20], large: [false, false], secondsPerRobot: [0.1, 0.1] } }, // deux rangs pour un candidat simulé
    { ...trial, launch: { ...launch, results: [{ ...reduced, configuration: 1 }] } }, // rang hors des candidats simulés
    { ...trial, candidates: [{ ...p, control: { ...p.control, method: 'x' } }] }, // pilotage inconnu
    { ...trial, launch: { ...launch, results: [reduced, { ...otherSeed, lines: [1] }] } }, // durées différentes : verdict() lève
    { ...trial, verdict: { candidates: [], order: [], equivalent: [] } }])) // verdict enregistré faux : remplacé
  const partial = loadTrials()
  assert.equal(partial.trials.length, 2)
  assert.deepEqual(partial.trials[1].verdict, verdict(launch), 'verdict enregistré cru au lieu d’être recalculé')
  assert.match(partial.warning, /illisibles/)
  fake.setItem = () => { throw new Error('QuotaExceededError') }
  assert.match(saveTrials([trial, trial]), /plein/)
})
