import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_DEMAND } from './demand.ts'
import { regularLayout, templateLayout, withProfile, type Layout } from './layout.ts'
import { createSim, DT, linesPerHour, pendingLines, step, STATION_STEPS, type State } from './sim.ts'

const TEMPLATES = ['skypod-dense', 'classic-back', 'lifts-balanced', 'autostore-grid']

// Coût d'accès attendu, recalculé indépendamment du moteur.
const cost = (s: State, id: number, station: number) => {
  const b = s.bins[id], cell = s.columns[b.column].cell
  return Math.abs(cell % s.width - station % s.width) + Math.abs(Math.floor(cell / s.width) - Math.floor(station / s.width)) +
    (s.layout.profile === 'autostore' ? s.stacks[b.column].length - b.level : b.level)
}

for (const id of TEMPLATES) for (const flow of [false, true]) {
  test(`missions : bac présenté conforme à la ligne et conservation des lignes, ${id}${flow ? ' en flux' : ''}`, () => {
    const s = createSim(3, 4, { ...templateLayout(id, 16, 16, 2, 2), fill: 50, ...(flow ? { flow: 'through' as const } : {}) })
    let presented = 0
    for (let tick = 0; tick < 40000 && s.robots.some((r) => r.returns < 2); tick++) {
      step(s)
      for (const r of s.robots) {
        if (r.job === 'receive' || r.job === 'restore') assert.equal(r.lines.length, 0, `mission ${r.job} sans ligne`)
        if (r.phase === 'service' && r.job !== 'receive') {
          assert.equal(r.lines.length, 1); assert.ok(r.lines.includes(s.bins[r.bin].article), 'bac présenté sans sa ligne'); presented++
        }
      }
      const pending = pendingLines(s)
      assert.equal(s.demand.generated, s.demand.served + pending, 'conservation')
      assert.equal(pending, s.demand.lines.length + s.robots.reduce((n, r) => n + r.lines.length, 0), 'en attente = file + lignes portées')
      assert.equal(s.demand.served, s.robots.reduce((n, r) => n + r.visits, 0), 'une ligne par visite')
    }
    assert.ok(s.robots.every((r) => r.returns >= 2), 'deux cycles par robot')
    assert.ok(s.demand.served > 0 && presented > 0)
    assert.equal(linesPerHour(s), s.demand.served * 3600 / (s.tick * DT))
  })
}

test('lignes : début de run, lignes/h nulle et en attente = file', () => {
  const s = createSim(3, 4, templateLayout('skypod-dense', 16, 16, 2, 2))
  assert.equal(s.tick, 0); assert.equal(s.demand.served, 0)
  assert.equal(linesPerHour(s), 0)
  assert.equal(pendingLines(s), s.demand.lines.length)
})

test('lignes : en flux, poste de sortie occupé, compteur inchangé jusqu’à la fin du service', () => {
  const s = createSim(3, 4, { ...templateLayout('skypod-dense', 16, 16, 2, 2), fill: 50, flow: 'through' as const })
  const portOf = (x: State['robots'][number]) => s.ports.findIndex((p) => p.cell === x.station)
  const ready = () => s.robots.find((x) => x.phase === 'service' && x.job === 'serve' && s.ports[portOf(x)].bin === -1)
  let r = ready()
  for (let tick = 0; tick < 40000 && !r; tick++) { step(s); r = ready() }
  assert.ok(r, 'un robot en service de sortie')
  const port = portOf(r)
  s.ports[port].bin = 1e9 // poste occupé par une caisse fictive, jamais expédiée
  const visits = r.visits
  for (let i = 0; i < 3 * STATION_STEPS; i++) {
    step(s)
    assert.equal(r.phase, 'service'); assert.equal(r.lines.length, 1); assert.equal(r.visits, visits)
    assert.equal(s.demand.served, s.robots.reduce((n, x) => n + x.visits, 0), 'ligne du robot bloqué non comptée')
  }
  s.ports[port].bin = -1
  step(s)
  assert.equal(r.visits, visits + 1); assert.equal(r.lines.length, 0)
  assert.equal(s.demand.served, s.robots.reduce((n, x) => n + x.visits, 0), 'compté une seule fois')
})

test('missions : bac libre au coût d’accès le plus faible, départage par identifiant', () => {
  const base = regularLayout(16, 16, 2, 3, 2, 2)
  for (const layout of [base, withProfile(base, 'lifts'), withProfile(base, 'autostore')] as Layout[]) {
    const s = createSim(5, 1, { ...layout, demand: { ...DEFAULT_DEMAND, references: 1 } })
    const r = s.robots[0], bins = s.binsByReference[0]
    assert.equal(bins.length, s.bins.length)
    const expected = [...bins].sort((a, b) => cost(s, a, r.station) - cost(s, b, r.station) || a - b)[0]
    for (let tick = 0; tick < 100 && r.targetBin === -1; tick++) step(s)
    assert.equal(r.targetBin, expected, layout.profile ?? 'skypod')
    assert.deepEqual(r.lines, [0])
  }
})

test('missions : ligne non servable laissée en tête, ligne plus récente servie', () => {
  const s = createSim(5, 1, regularLayout(16, 16, 2, 3, 2, 2))
  const blocked = 0, open = 1
  for (const id of s.binsByReference[blocked]) s.bins[id].reservedBy = 99 // bacs indisponibles
  s.demand.lines.splice(0, 2, blocked, open)
  const rest = s.demand.lines.slice(2), r = s.robots[0]
  for (let tick = 0; tick < 100 && !r.lines.length; tick++) step(s)
  assert.deepEqual(r.lines, [open])
  assert.equal(s.bins[r.targetBin].article, open)
  assert.deepEqual(s.demand.lines.slice(0, -1), [blocked, ...rest], 'ordre inchangé, remplaçante en fin de file')
})

test('missions : aucune ligne servable, attente comptée, file intacte', () => {
  const s = createSim(5, 1, { ...regularLayout(16, 16, 2, 3, 2, 2), demand: { ...DEFAULT_DEMAND, references: 1 } })
  for (const b of s.bins) b.reservedBy = 99
  const lines = [...s.demand.lines], r = s.robots[0]
  for (let tick = 0; tick < 50; tick++) step(s)
  assert.equal(r.phase, 'idle'); assert.equal(r.blocked, true); assert.ok(s.lostSteps > 0)
  assert.deepEqual(s.demand.lines, lines); assert.equal(r.lines.length, 0)
})

test('missions : ancien plan à 6 bacs, 6 références toutes logées, cycles complets', () => {
  for (const layout of [regularLayout(16, 16, 2, 3, 1, 2, 50), withProfile(regularLayout(16, 16, 2, 3, 2, 2, 50), 'autostore')]) {
    const s = createSim(2, 2, layout)
    assert.equal(s.bins.length, 6)
    assert.equal(s.binsByReference.length, 6)
    assert.ok(s.binsByReference.every((bins) => bins.length === 1))
    for (let tick = 0; tick < 40000 && s.robots.some((r) => r.returns < 2); tick++) step(s)
    assert.ok(s.robots.every((r) => r.returns >= 2), layout.profile ?? 'skypod')
  }
})

test('missions : déterminisme et reprise JSON en cours de run', () => {
  for (const [id, flow] of [['skypod-dense', false], ['autostore-grid', true], ['lifts-balanced', true]] as const) {
    const layout = { ...templateLayout(id, 16, 16, 2, 2), fill: 50, ...(flow ? { flow: 'through' as const } : {}) }
    const a = createSim(9, 4, layout), b = createSim(9, 4, layout)
    for (let i = 0; i < 1500; i++) { step(a); step(b) }
    assert.deepEqual(a, b)
    const copy = JSON.parse(JSON.stringify(a)) as State
    for (let i = 0; i < 1500; i++) { step(a); step(copy) }
    assert.deepEqual(copy, a)
    assert.ok(a.demand.generated > a.demand.lines.length, 'des lignes ont été prises')
    assert.ok(a.demand.served > 0, 'compteur repris avec l’état JSON')
    assert.equal(linesPerHour(copy), linesPerHour(a)); assert.equal(pendingLines(copy), pendingLines(a))
  }
})
