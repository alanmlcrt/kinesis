import { test } from 'node:test'
import assert from 'node:assert/strict'
import { controlFor, defaultMethod, prepareCandidates, variants, type Brief, type Candidate } from './candidates.ts'
import { createDemand, takeLine } from './demand.ts'
import { replicationSeeds, runReplication } from './campaign.ts'
import { DEFAULT_LAYOUT, PRESETS, templateLayout, withProfile } from './layout.ts'
import { DEFAULT_CONTROL } from './control.ts'

const brief: Brief = { profile: 'concentrated', references: 20, hot: 20, share: 80, queue: 50 }
const candidates = (): Candidate[] => [
  { name: 'A', layout: { ...structuredClone(DEFAULT_LAYOUT), demand: { profile: 'uniform', references: 5, hot: 20, share: 80, queue: 3, grouping: 'batch', caps: [2, 4] } }, method: 'whole' },
  { name: 'B', layout: structuredClone(PRESETS.dense), method: 'window' },
]

test('nominal : demande du cahier, regroupement et plafonds du candidat, même suite de lignes par graine', () => {
  const received = candidates(), before = structuredClone(received)
  const out = prepareCandidates(brief, received)
  assert.deepEqual(received, before, 'plans reçus modifiés')
  assert.deepEqual(out.map((c) => c.name), ['A', 'B'])
  const [a, b] = out
  assert.ok('layout' in a && 'layout' in b)
  assert.deepEqual(a.layout.demand, { ...brief, grouping: 'batch', caps: [2, 4] })
  assert.deepEqual(b.layout.demand, brief)
  assert.deepEqual(a.control, { ...DEFAULT_CONTROL, method: 'whole' })
  assert.equal(b.control.method, 'window')
  for (const seed of replicationSeeds(1, 3)) {
    const da = createDemand(seed, a.layout), db = createDemand(seed, b.layout)
    const la = Array.from({ length: 200 }, () => takeLine(da, a.layout, 0)), lb = Array.from({ length: 200 }, () => takeLine(db, b.layout, 0))
    assert.deepEqual(la, lb)
    assert.ok(la.every((r) => r >= 0 && r < brief.references))
  }
  const seed = replicationSeeds(1, 1)[0]
  for (const c of [a, b]) assert.ok(runReplication(c.layout, 10, seed, 60, 0, c.control).served.length > 0)
  assert.deepEqual(received, before, 'plans reçus modifiés par la simulation')
})

test('éliminations : motifs avec les deux nombres, jamais de plan ni de pilotage', () => {
  const half = { ...structuredClone(DEFAULT_LAYOUT), fill: 50 } // 512 emplacements, emprise 1536, 256 bacs
  const cases: [Brief, RegExp][] = [
    [{ ...brief, stock: 600 }, /^512 emplacements pour 600 à loger$/],
    [{ ...brief, surface: 1000 }, /1536.*1000/],
    [{ ...brief, references: 300 }, /256.*300/],
  ]
  for (const [b, reason] of cases) {
    const [out, kept] = prepareCandidates(b, [{ name: 'X', layout: half, method: 'rhcr' }, { name: 'Y', layout: structuredClone(PRESETS.large), method: 'rhcr' }])
    assert.deepEqual(Object.keys(out).sort(), ['name', 'reason'])
    assert.match((out as { reason: string }).reason, reason)
    if (!b.surface) assert.ok('layout' in kept, 'le grand plan passe') // 2 560 cases : éliminé aussi par la surface
  }
  // Limites atteintes exactement : pas d'élimination.
  assert.ok('layout' in prepareCandidates({ ...brief, stock: 512, surface: 1536, references: 256 }, [{ name: 'X', layout: half, method: 'rhcr' }])[0])
})

test('erreurs : nombre de candidats, noms, cahier invalide même si tous seraient éliminés', () => {
  const one = candidates().slice(0, 1)
  assert.throws(() => prepareCandidates(brief, []), RangeError)
  assert.throws(() => prepareCandidates(brief, [...candidates(), ...candidates()]), RangeError)
  assert.throws(() => prepareCandidates(brief, [{ ...one[0], name: ' ' }]), RangeError)
  assert.equal(prepareCandidates(brief, [{ ...one[0], name: ' A' }])[0].name, 'A')
  assert.throws(() => prepareCandidates(brief, [one[0], { ...candidates()[1], name: 'A' }]), RangeError)
  for (const bad of [{ references: 0 }, { references: 501 }, { profile: 'x' }, { hot: 90 }, { queue: 0 }, { stock: 0 }, { surface: 1.5 }]) {
    assert.throws(() => prepareCandidates({ ...brief, stock: 1e9, ...bad } as Brief, one), RangeError, JSON.stringify(bad))
  }
})

test('pilotage par défaut : entier en Classique, RHCR ailleurs ; horizon selon la durée des gaines', () => {
  assert.equal(defaultMethod({ ...DEFAULT_LAYOUT, generation: 'classic' }), 'whole')
  assert.equal(defaultMethod(DEFAULT_LAYOUT), 'rhcr')
  assert.equal(defaultMethod(templateLayout('lifts-balanced', 24, 16, 3, 2)), 'whole')
  assert.equal(controlFor(DEFAULT_LAYOUT, 'rhcr').horizon, 8)
  const lifts = withProfile(DEFAULT_LAYOUT, 'lifts', undefined, 50)
  assert.equal(controlFor(lifts, 'rhcr').horizon, 10)
})

test('variantes : un paramètre, 2 ou 3 valeurs, plan d’origine intact ; bornes et Classique vérifiés', () => {
  const [a] = candidates(), before = structuredClone(a)
  const levels = prepareCandidates(brief, variants(a, { key: 'levels', values: ['2', '6'] }))
  assert.deepEqual(a, before, 'plan d’origine modifié')
  assert.deepEqual(levels.map((c) => [c.name, 'layout' in c && c.layout.levels]), [['A · 2 niveaux', 2], ['A · 6 niveaux', 6]])
  const grouping = variants(a, { key: 'grouping', values: ['line', 'batch'] })
  assert.deepEqual(grouping.map((c) => c.layout.demand?.grouping), ['line', 'batch'])
  assert.deepEqual(variants(a, { key: 'method', values: ['rhcr', 'whole', 'yield'] }).map((c) => c.method), ['rhcr', 'whole', 'yield'])
  assert.deepEqual(variants(a, { key: 'storage', values: ['abc', 'random'] }).map((c) => c.name), ['A · Par popularité', 'A · Aléatoire'])
  assert.throws(() => prepareCandidates(brief, variants(a, { key: 'levels', values: ['4', '9'] })), RangeError) // 8 niveaux au plus
  for (const values of [['4'], ['4', '4'], ['1', '2', '3', '4'], ['4', 'x']]) assert.throws(() => variants(a, { key: 'levels', values }), RangeError)
  assert.throws(() => variants(a, { key: 'storage', values: ['random', 'nowhere'] }), RangeError)
  const classic = { name: 'C', layout: templateLayout('classic-back', 48, 32, 4, 4), method: 'whole' as const }
  assert.throws(() => variants(classic, { key: 'method', values: ['whole', 'rhcr'] }), /trajet entier seul/)
})
