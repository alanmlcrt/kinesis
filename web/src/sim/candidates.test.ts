import { test } from 'node:test'
import assert from 'node:assert/strict'
import { configure, controlFor, defaultMethod, exploration, prepareCandidates, settingsOf, type Brief, type Candidate } from './candidates.ts'
import { createDemand, takeLine } from './demand.ts'
import { replicationSeeds, runReplication } from './campaign.ts'
import { DEFAULT_LAYOUT, PRESETS, technologyOf, templateLayout, withProfile, withTechnology } from './layout.ts'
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

test('exploration : un candidat par valeur du seul paramètre étudié, le reste fixé ; grille intacte ; technologie liée à la grille', () => {
  const grid = templateLayout('skypod-balanced', 48, 32, 4, 4), before = structuredClone(grid)
  const fixed = settingsOf(grid, 'rhcr')
  const levels = exploration(grid, fixed, 'levels', ['2', '6'])
  assert.deepEqual(grid, before, 'grille modifiée')
  assert.deepEqual(levels.map((x) => [x.name, x.layout.levels, x.layout.storage, x.method]), [['2 niveaux', 2, 'random', 'rhcr'], ['6 niveaux', 6, 'random', 'rhcr']])
  const tech = exploration(grid, fixed, 'technology', ['skypod', 'lifts'])
  assert.deepEqual(tech.map((x) => [x.name, x.method, x.layout.profile ?? 'skypod']), [['Skypod 2025+', 'rhcr', 'skypod'], ['Ascenseurs (trajet entier)', 'whole', 'lifts']])
  assert.equal(exploration(grid, fixed, 'grouping', ['line', 'batch'])[1].layout.demand?.grouping, 'batch')
  // Commandes : profil propre à chaque candidat, appliqué par prepareCandidates ; sinon profil du cahier, commun.
  const demand = prepareCandidates(brief, exploration(grid, fixed, 'profile', ['concentrated', 'uniform']))
  assert.deepEqual(demand.map((x) => 'layout' in x && x.layout.demand?.profile), ['concentrated', 'uniform'])
  assert.deepEqual(prepareCandidates({ ...brief, profile: 'uniform' }, candidates()).map((x) => 'layout' in x && x.layout.demand?.profile), candidates().map(() => 'uniform'))
  assert.throws(() => exploration(grid, fixed, 'levels', ['4']), /2 à 9/)
  assert.throws(() => exploration(grid, fixed, 'levels', ['4', '4']), /2 à 9/)
  assert.throws(() => exploration(grid, fixed, 'levels', ['4', '9']), RangeError) // 8 niveaux au plus
  assert.throws(() => exploration(grid, fixed, 'technology', ['skypod', 'classic']), RangeError) // classique : ses propres grilles
  assert.throws(() => exploration(grid, fixed, 'technology', ['skypod', 'autostore']), /AutoStore/)
  assert.throws(() => configure('C', templateLayout('classic-back', 48, 32, 4, 4), { ...fixed, technology: 'classic' }), /trajet entier seul/)
  assert.throws(() => configure('C', grid, { ...fixed, profile: 'x' as 'uniform' }), /Commandes/)
  assert.equal(technologyOf(withTechnology(templateLayout('classic-back', 48, 32, 4, 4), 'skypod')), 'skypod')
})
