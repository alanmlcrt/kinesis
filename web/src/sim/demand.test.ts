import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemand, DEFAULT_DEMAND, takeLine, type Demand, type DemandSettings } from './demand.ts'
import { DEFAULT_LAYOUT, parseConfiguration, parseLayout, PRESETS, regularLayout, validateLayout, withProfile, type Layout } from './layout.ts'
import { createSim, step } from './sim.ts'
import { DEFAULT_CONTROL } from './control.ts'

// Suite des références générées : la file initiale, puis chaque remplaçante.
function generated(d: Demand, layout: Layout, count: number, at: (k: number) => number): number[] {
  const out = [...d.lines]
  for (let k = 0; out.length < count; k++) { takeLine(d, layout, at(k) % d.lines.length); out.push(d.lines.at(-1)!) }
  return out
}

test('demande : même graine, même suite quel que soit le plan ou le pilotage ; autre graine, autre suite', () => {
  const demand: DemandSettings = { ...DEFAULT_DEMAND, queue: 30 }
  const a = createSim(7, 20, { ...DEFAULT_LAYOUT, demand })
  const b = createSim(7, 12, { ...PRESETS.dense, fill: 60, storage: 'abc', demand }, { ...DEFAULT_CONTROL, method: 'window' })
  const first = generated(a.demand, a.layout, 1000, (k) => k * 7)
  assert.equal(first.length, 1000)
  assert.deepEqual(generated(b.demand, b.layout, 1000, () => 0), first)
  assert.equal(a.demand.generated, 1000)
  const other = createSim(8, 20, { ...DEFAULT_LAYOUT, demand })
  assert.notDeepEqual(generated(other.demand, other.layout, 1000, () => 0), first)
})

test('demande : file toujours pleine et état JSON', () => {
  const layout = { ...DEFAULT_LAYOUT, demand: { ...DEFAULT_DEMAND, queue: 37 } }
  const d = createDemand(3, layout)
  for (let k = 0; k < 200; k++) {
    const index = (k * 13) % d.lines.length, expected = d.lines[index]
    assert.equal(takeLine(d, layout, index), expected)
    assert.equal(d.lines.length, 37)
  }
  assert.equal(d.generated, 237)
  assert.deepEqual(JSON.parse(JSON.stringify(d)), d)
  assert.throws(() => takeLine(d, layout, 37), RangeError)
})

test('demande : profil concentré, uniforme et référence unique', () => {
  const draws = (demand: DemandSettings) => {
    const layout = { ...DEFAULT_LAYOUT, demand }
    return generated(createDemand(11, layout), layout, 10000, () => 0)
  }
  const hot = draws(DEFAULT_DEMAND).filter((r) => r < 4).length / 10000
  assert.ok(Math.abs(hot - 0.8) < 0.02, `part des 4 premières : ${hot}`)
  const uniform = draws({ ...DEFAULT_DEMAND, profile: 'uniform' }).filter((r) => r < 4).length / 10000
  assert.ok(Math.abs(uniform - 0.2) < 0.02, `uniforme : ${uniform}`)
  assert.ok(draws({ ...DEFAULT_DEMAND, references: 1 }).every((r) => r === 0))
  // Toutes « chaudes » : round(98 % × 2) = 2 références sur 2, tirage uniforme sur toutes.
  const all = draws({ ...DEFAULT_DEMAND, references: 2, hot: 98, share: 99 })
  assert.ok(Math.abs(all.filter((r) => r === 0).length / 10000 - 0.5) < 0.02)
  assert.ok(draws(DEFAULT_DEMAND).every((r) => Number.isInteger(r) && r >= 0 && r < 20))
})

test('demande : bornes refusées, ancien plan et sauvegarde', () => {
  const small = regularLayout(16, 16, 2, 3, 2, 2, 50) // 6 travées × 2 niveaux × 2 côtés × 50 % = 12 bacs
  const bad: Partial<DemandSettings>[] = [{ references: 0 }, { references: 501 }, { references: 13 }, { references: 2.5 }, { queue: 0 }, { queue: 1001 },
    { hot: 80, share: 80 }, { hot: 90, share: 80 }, { hot: 0 }, { share: 100 }, { profile: 'pareto' as DemandSettings['profile'] }]
  for (const change of bad) assert.throws(() => validateLayout({ ...small, demand: { ...DEFAULT_DEMAND, references: 12, ...change } }), RangeError, JSON.stringify(change))
  assert.throws(() => validateLayout({ ...small, demand: null as unknown as DemandSettings }), RangeError)
  for (const plan of [small, withProfile(regularLayout(16, 16, 2, 3, 3, 2, 40), 'autostore')]) {
    const n = createSim(7, 1, plan).bins.length
    validateLayout({ ...plan, demand: { ...DEFAULT_DEMAND, references: n } })
    assert.throws(() => validateLayout({ ...plan, demand: { ...DEFAULT_DEMAND, references: n + 1 } }), RangeError, `${plan.profile} : ${n} bacs`)
  }
  validateLayout({ ...small, demand: { ...DEFAULT_DEMAND, references: 12 } })
  validateLayout({ ...small, demand: { ...DEFAULT_DEMAND, references: 12, profile: 'uniform', hot: 75, share: 70 } }) // X et Y ignorés hors profil concentré
  validateLayout({ ...PRESETS.large, demand: { profile: 'uniform', references: 500, hot: 1, share: 99, queue: 1000 } })

  assert.equal('demand' in parseLayout(DEFAULT_LAYOUT), false, 'ancien plan : pas de champ créé')
  const old = createSim(7, 20, DEFAULT_LAYOUT)
  assert.equal(old.demand.lines.length, DEFAULT_DEMAND.queue)
  assert.deepEqual(old.demand, createSim(7, 20, { ...DEFAULT_LAYOUT, demand: DEFAULT_DEMAND }).demand, 'défauts appliqués')

  const demand: DemandSettings = { profile: 'uniform', references: 7, hot: 10, share: 60, queue: 120 }
  const draft = { ...DEFAULT_LAYOUT, demand: { ...demand } }, running = createSim(7, 20, draft)
  draft.demand.queue = 5
  assert.deepEqual(running.layout.demand, demand, 'brouillon modifié : run inchangé')
  const saved = JSON.parse(JSON.stringify({ version: 1, seed: 7, count: 20, layout: { ...DEFAULT_LAYOUT, demand: { ...demand, extra: 1 } } }))
  assert.deepEqual(parseConfiguration(saved).layout.demand, demand)
})

// La demande dicte les missions (lot 2) et les références des bacs, jamais la flotte, la place des bacs ni s.rng.
test('demande : placement initial (flotte, place des bacs) et s.rng inchangés', () => {
  const place = (s: ReturnType<typeof createSim>) => s.bins.map((b) => ({ ...b, article: 0 }))
  for (const demand of [DEFAULT_DEMAND, { profile: 'uniform' as const, references: 300, hot: 5, share: 50, queue: 1000 }]) {
    const base = createSim(7, 20, DEFAULT_LAYOUT)
    const s = createSim(7, 20, { ...DEFAULT_LAYOUT, demand })
    assert.deepEqual(s.robots, base.robots); assert.deepEqual(place(s), place(base)); assert.equal(s.rng, base.rng)
    for (let i = 0; i < 300; i++) { step(s); step(base) }
    assert.equal(s.rng, base.rng)
  }
})

test('demande : regroupement et plafonds, bornes refusées et sauvegarde', () => {
  const small = regularLayout(16, 16, 2, 3, 2, 2, 50), base = { ...DEFAULT_DEMAND, references: 12 }
  const bad: Partial<DemandSettings>[] = [{ grouping: 'wave' as DemandSettings['grouping'] }, { caps: [0] }, { caps: [1.5] }, { caps: [1001] }, { caps: [3, -1] },
    { caps: Array(501).fill(3) }, { caps: Array(2) }, { caps: 3 as unknown as number[] }]
  for (const change of bad) assert.throws(() => validateLayout({ ...small, demand: { ...base, ...change } }), RangeError, JSON.stringify(change))
  validateLayout({ ...small, demand: { ...base, grouping: 'line', caps: [1, 1000] } })
  validateLayout({ ...small, demand: { ...base, grouping: 'batch', caps: Array(500).fill(2) } }) // au-delà des 12 références : ignorées

  assert.deepEqual(parseLayout({ ...small, demand: base }).demand, base, 'plan sans regroupement : aucun champ créé')
  const demand: DemandSettings = { ...base, grouping: 'batch', caps: [1, 2, 5] }
  const saved = JSON.parse(JSON.stringify({ version: 1, seed: 7, count: 2, layout: { ...small, demand: { ...demand, extra: 1 } } }))
  assert.deepEqual(parseConfiguration(saved).layout.demand, demand)

  const draft = { ...small, demand: { ...demand, caps: [...demand.caps!] } }, running = createSim(7, 2, draft)
  draft.demand.caps[0] = 9; draft.demand.grouping = 'line'
  assert.deepEqual(running.layout.demand, demand, 'brouillon modifié : run inchangé')
})
