import { test } from 'node:test'
import assert from 'node:assert/strict'
import { binsPerHour, converge, linesPerHour, MIN_REPLICATIONS } from './convergence.ts'
import { runReplication, type Replication } from './campaign.ts'
import { DEFAULT_LAYOUT } from './layout.ts'

// 36 fenêtres de 10 s : lignes/h = lignes servies × 10.
const rep = (seed: number, lines: number, frozen = false, fleet = 4, configuration = 0, windows = 36): Replication => ({
  configuration, fleet, seed, served: Array(36).fill(0), lines: [lines, ...Array(windows - 1).fill(0)], lost: Array(36).fill(0), free: Array(36).fill(0),
  ...(frozen ? { frozenSince: 0 } : {}),
})

test('lignes/h en durée complète, depuis la série d’une réplication réelle', () => {
  const r = runReplication(DEFAULT_LAYOUT, 20, 3, 300)
  assert.equal(linesPerHour(r), r.lines.reduce((a, v) => a + v, 0) / 300 * 3600)
  assert.equal(linesPerHour(rep(1, 200)), 2000)
})

test('bacs/h en durée complète, depuis la série served d’une réplication réelle', () => {
  const r = runReplication(DEFAULT_LAYOUT, 20, 3, 300)
  assert.ok(r.served.some((v) => v > 0))
  assert.equal(binsPerHour(r), r.served.reduce((a, v) => a + v, 0) / 300 * 3600)
  assert.equal(binsPerHour({ served: [50, ...Array(35).fill(0)] }), 500)
})

test('convergente : continue sous le minimum même seuil atteint, convergée exactement au minimum', () => {
  const reps = [rep(1, 200), rep(2, 201), rep(3, 202)]
  assert.deepEqual(converge(reps.slice(0, 1), false, 3), { state: 'continue', n: 1, frozen: 0 })
  assert.deepEqual(converge(reps.slice(0, 2), false, 3), { state: 'continue', n: 2, frozen: 0 }) // demi-largeur 63,5 ≤ 5 % de 2 005
  const d = converge(reps, false, 3)
  assert.equal(d.state, 'converged')
  if (d.state === 'converged') { assert.equal(d.mean, 2010); assert.ok(Math.abs(d.half - 4.303 * Math.sqrt(100 / 3)) < 1e-9); assert.equal(d.n, 3) }
  // Minimum par défaut : valeur mesurée (docs/bmad/lab-minimum.jsonl).
  assert.equal(MIN_REPLICATIONS, 2)
  assert.equal(converge([rep(1, 200)], false).state, 'continue')
  assert.equal(converge([rep(1, 2000), rep(2, 2001)], false).state, 'converged')
})

test('budget épuisé : incertain sans chiffre, sauf si le seuil est atteint', () => {
  const spread = [rep(1, 10), rep(2, 100), rep(3, 50)]
  const d = converge(spread, true, 2)
  assert.deepEqual(d, { state: 'uncertain', n: 3, frozen: 0 })
  assert.ok(!('mean' in d) && !('half' in d))
  assert.equal(converge(spread, false, 2).state, 'continue')
  assert.equal(converge([rep(1, 200), rep(2, 201), rep(3, 202)], true, 3).state, 'converged')
})

test('figées : comptées, hors minimum et hors IC', () => {
  assert.deepEqual(converge([rep(1, 200), rep(2, 201), rep(3, 0, true)], false, 3), { state: 'continue', n: 2, frozen: 1 })
  const d = converge([rep(1, 200), rep(2, 201), rep(3, 202), rep(4, 0, true)], false, 3)
  assert.equal(d.state, 'converged')
  if (d.state === 'converged') { assert.equal(d.mean, 2010); assert.equal(d.frozen, 1) }
  assert.deepEqual(converge([rep(1, 0, true), rep(2, 0, true)], true, 2), { state: 'uncertain', n: 0, frozen: 2 })
})

test('aucune ligne servie : jamais convergée', () => {
  const zero = [1, 2, 3, 4, 5].map((s) => rep(s, 0))
  assert.equal(converge(zero, false, 2).state, 'continue')
  assert.equal(converge(zero, true, 2).state, 'uncertain')
})

test('ordre des réplications sans effet sur la décision', () => {
  const reps = [rep(5, 203), rep(1, 200), rep(9, 0, true), rep(3, 207), rep(2, 199)]
  assert.deepEqual(converge(reps, false, 3), converge([...reps].reverse(), false, 3))
  assert.deepEqual(converge(reps, true, 4), converge([reps[2], reps[0], reps[4], reps[1], reps[3]], true, 4))
})

test('entrée vide, points mêlés ou minimum invalide : refusés', () => {
  assert.throws(() => converge([], false, 2), RangeError)
  assert.throws(() => converge([rep(1, 200), rep(2, 200, false, 5)], false, 2), RangeError)
  assert.throws(() => converge([rep(1, 200), rep(2, 200, false, 4, 1)], false, 2), RangeError)
  assert.throws(() => converge([rep(1, 200)], false, 1), RangeError)
  assert.throws(() => converge([rep(1, 200), rep(1, 200)], false, 2), /Graine répétée/)
  assert.throws(() => converge([rep(1, 200), rep(2, 200, false, 4, 0, 18)], false, 2), /durées différentes/)
  assert.throws(() => converge([{ ...rep(1, 200), lines: [] }], false, 2), /sans série/)
})
