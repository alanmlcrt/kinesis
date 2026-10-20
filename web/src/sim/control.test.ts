import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CONTROL, nodeOf, route, validateControl } from './control.ts'
import { createSim, robotPosition, step, type State, onGround, PERIOD } from './sim.ts'
import { regularLayout, DEFAULT_LAYOUT, PRESETS, TEMPLATES, templateLayout, validateLayout } from './layout.ts'
import { runReplication, validateCampaign } from './campaign.ts'

const windowControl = { ...DEFAULT_CONTROL, method: 'window' as const }

function invariant(s: State): void {
  const cells = new Set<number>(), reserved = Array(s.floor.length).fill(-1)
  for (const r of s.robots) {
    const c = r.z * s.width + r.x
    // Un robot en hauteur a libéré sa cellule au sol ; il possède sa colonne.
    if (onGround(s, r)) { assert.ok(!cells.has(c), 'collision'); cells.add(c); assert.equal(s.occupied[c], r.id) }
    else assert.equal(s.columns[r.column].owner, r.id)
    assert.notEqual(s.floor[c], 'blocked')
    if (r.level) assert.equal(s.columns[r.column].cell, c)
    if (r.column !== -1) assert.equal(s.columns[r.column].owner, r.id)
    let previous = c
    for (let i = r.pathIndex; i < r.pathLength; i++) {
      const next = r.path[i]
      assert.ok(Math.abs(next % s.width - previous % s.width) + Math.abs(Math.floor(next / s.width) - Math.floor(previous / s.width)) <= 1)
      assert.notEqual(s.floor[next], 'blocked'); previous = next
    }
    if (r.pathIndex < r.pathLength && r.path[r.pathIndex] !== c) {
      const next = r.path[r.pathIndex]
      assert.equal(reserved[next], -1); assert.equal(s.occupied[next], -1)
      reserved[next] = r.id
    }
  }
  assert.equal(s.occupied.filter((id) => id !== -1).length, s.robots.filter((r) => onGround(s, r)).length)
  assert.deepEqual(s.reserved, reserved)
  assert.equal(s.lost.reduce((a, b) => a + b, 0), s.lostSteps)
  for (const b of s.bins) if (b.carrier !== -1) {
    assert.equal(s.robots[b.carrier].bin, b.id); assert.equal(b.reservedBy, b.carrier)
  }
}

test('pilotage : paramètres refusés à la frontière de simulation et de campagne', () => {
  for (const bad of [{ method: 'bad' }, { horizon: 0 }, { horizon: 33 }, { horizon: NaN }, { budget: 99 }, { budget: 1e6 + 1 }, { budget: 1.5 }]) {
    const control = { ...DEFAULT_CONTROL, ...bad } as typeof DEFAULT_CONTROL
    assert.throws(() => validateControl(control), /Pilotage/)
    assert.throws(() => createSim(1, 2, DEFAULT_LAYOUT, control), /Pilotage/)
    assert.throws(() => validateCampaign({ configurations: [{ name: 'Test', layout: DEFAULT_LAYOUT, control }], base: null, fleets: [2], replications: 2, seconds: 400, seed: 1 }), /Pilotage/)
  }
})

for (const generation of ['2025+', 'classic'] as const) test(`fenêtre ${generation} : deux cycles, continuité, réservations, déterminisme et reprise`, () => {
  const layout = regularLayout(16, 16, 2, 3, 2, 2, 100, 'random', generation)
  // Rangées décalées du bord : un mur classique continu contre le couloir de bordure
  // bloque la fenêtre (aucune garantie de progrès, limite documentée dans VALIDATION.md).
  const s = createSim(3, 4, layout, windowControl), copy = createSim(3, 4, layout, windowControl)
  const positions = s.robots.map((r) => { const out = { x: 0, y: 0, z: 0 }; robotPosition(s, r, out); return out })
  const phases = new Set<string>()
  for (let i = 0; i < 8000 && !s.robots.every((r) => r.returns >= 2); i++) {
    step(s); step(copy); invariant(s); assert.deepEqual(s, copy)
    for (const r of s.robots) {
      const out = { x: 0, y: 0, z: 0 }; robotPosition(s, r, out)
      assert.ok(Math.hypot(out.x - positions[r.id].x, out.y - positions[r.id].y, out.z - positions[r.id].z) <= .2 + 1e-9)
      positions[r.id] = out
      if (!phases.has(r.phase)) {
        phases.add(r.phase)
        const a = JSON.parse(JSON.stringify(s)) as State, b = structuredClone(s)
        for (let t = 0; t < 10; t++) { step(a); step(b); invariant(a) }
        assert.deepEqual(a, b)
      }
    }
  }
  assert.ok(s.robots.every((r) => r.returns >= 2))
  assert.ok(phases.has('upTake') && phases.has('put') && phases.has('service'))
  assert.ok(s.controlStats.searches > 4 && s.controlStats.operations > 0)
})

test('budget épuisé : attente sûre et reproductible, pas de réservation résiduelle', () => {
  for (const method of ['whole', 'window'] as const) {
    const s = createSim(0, 20, PRESETS.large, { ...windowControl, method, budget: 100 })
    for (let i = 0; i < 100; i++) step(s)
    assert.equal(s.controlStats.operations, s.controlStats.searches * 100)
    assert.equal(s.controlStats.exhausted, s.controlStats.searches)
    assert.ok(s.robots.every((r) => r.pathLength === 0))
    assert.ok(s.reserved.every((id) => id === -1))
    assert.ok(s.lostSteps > 0)
  }
  const s = createSim(1, 1, regularLayout(16, 16, 2, 3, 2, 2), { ...windowControl, budget: 1000 })
  step(s)
  assert.equal(s.controlStats.exhausted, 1)
  assert.ok(s.robots[0].pathLength > 0, 'préfixe sûr conservé malgré épuisement')
  for (let i = 0; i < 100; i++) { step(s); invariant(s) }
  assert.ok(s.controlStats.operations <= s.controlStats.searches * 1000)
})

test('attente planifiée sur une colonne : verrou conservé et temps perdu compté une fois', () => {
  const s = createSim(1, 1, DEFAULT_LAYOUT, windowControl), r = s.robots[0], col = s.columns[0]
  s.occupied[r.home] = -1
  Object.assign(r, { x: col.cell % s.width, z: Math.floor(col.cell / s.width), column: 0, bin: 0,
    goal: col.cell, phase: 'toRack', pathLength: 1, pathIndex: 0, legFrom: col.cell })
  r.path[0] = col.cell; s.occupied[col.cell] = r.id; col.owner = r.id; s.bins[0].reservedBy = r.id
  for (let i = 0; i < 5; i++) { step(s); invariant(s); assert.equal(col.owner, r.id) }
  assert.equal(r.phase, 'engageTake')
  assert.equal(s.lostSteps, 5)
  assert.equal(r.legMoved, 0)
})

test('horizons aux bornes : trajectoires bornées et reprise sans conflit', () => {
  for (const horizon of [2, 32]) {
    const s = createSim(7, 20, DEFAULT_LAYOUT, { ...windowControl, horizon })
    for (let t = 0; t < 200; t++) {
      step(s); invariant(s)
      assert.ok(s.robots.every((r) => r.pathLength <= horizon))
    }
    assert.ok(s.controlStats.operations <= s.controlStats.searches * s.control.budget)
  }
})

test('fenêtre : un transit engagé libère sa source dans le futur, face-à-face refusé', () => {
  const s = createSim(1, 2, DEFAULT_LAYOUT, windowControl)
  // Couloir de test : deux robots, second engagé vers la droite, départ du premier en dessous.
  s.floor.fill('blocked'); s.occupied.fill(-1); s.reserved.fill(-1)
  for (const c of [10, 11, 12, 13, 14, 58]) s.floor[c] = 'lane'
  const [a, b] = s.robots
  Object.assign(a, { x: 10, z: 1, home: 58, goal: 58 })
  Object.assign(b, { x: 10, z: 0, home: 10, goal: 14 })
  s.occupied[58] = a.id; s.occupied[10] = b.id
  b.path[0] = 11; b.path[1] = 12; b.path[2] = 13; b.path[3] = 14
  b.pathLength = 4; b.phase = 'home'; s.reserved[11] = b.id
  assert.equal(route(s, a, 12, 'home'), true)
  assert.equal(a.path[0], 58, 'attente temporelle nécessaire')
  assert.ok(a.path.slice(0, a.pathLength).includes(10), 'source future traversable')
  for (let i = 0; i < 15; i++) { step(s); invariant(s) }
  assert.ok(a.legMoved > 0)
})

test('campagne : séries et opérations identiques au moteur, méthodes actuelles conservées', () => {
  const layout = regularLayout(16, 16, 2, 3, 2, 2)
  const result = runReplication(layout, 4, 3, 400, 1, windowControl), s = createSim(3, 4, layout, windowControl)
  for (let i = 0; i < 4000; i++) step(s)
  assert.deepEqual(result.controlStats, s.controlStats)
  assert.equal(result.served.reduce((a, b) => a + b, 0), s.robots.reduce((a, r) => a + r.visits, 0))
  assert.equal(result.lost.reduce((a, b) => a + b, 0), s.lostSteps)
  const whole = runReplication(layout, 4, 3, 400, 0, DEFAULT_CONTROL)
  const old = runReplication(layout, 4, 3, 400)
  const { controlStats, ...series } = whole
  assert.deepEqual(series, old)
  assert.ok(controlStats!.operations > 0)
})

test('fenêtre : flotte de 300 robots, réservations et occupations sûres', () => {
  const s = createSim(0xffffffff, 300, DEFAULT_LAYOUT, windowControl)
  for (let i = 0; i < 300; i++) { step(s); invariant(s) }
})

test('cession : invariants, déterminisme et places cédées sur plan dense', () => {
  const layout = templateLayout('skypod-dense', DEFAULT_LAYOUT.width, DEFAULT_LAYOUT.depth, DEFAULT_LAYOUT.levels, 2)
  const run = () => {
    // 90 robots : avec la planification périodique, aucune cession à 60 sur ces 300 s (1 à 90).
    const s = createSim(1, 90, layout, { ...DEFAULT_CONTROL, method: 'yield' })
    for (let i = 0; i < 3000; i++) { step(s); if (i % 50 === 0) invariant(s) }
    invariant(s)
    return s
  }
  const a = run(), b = run()
  assert.ok((a.controlStats.yields ?? 0) > 0, 'aucune cession')
  assert.deepEqual(a.robots.map((r) => [r.x, r.z, r.level, r.phase, r.visits]), b.robots.map((r) => [r.x, r.z, r.level, r.phase, r.visits]))
})

// Règles de sécurité (CAP-8) : un cas figé reproductible par mécanisme, mesuré avant (58c063f) et après.
// Mêmes plans repassés pas à pas sous l'invariant : les nouvelles cessions n'introduisent aucun conflit.
function checked(layout: Parameters<typeof createSim>[2], fleet: number, seed: number, seconds: number, control: typeof DEFAULT_CONTROL): void {
  const s = createSim(seed, fleet, layout, control)
  for (let i = 0; i < seconds * 10; i++) {
    step(s)
    // Invariant valable pour tous les profils (celui du haut suppose le sol Skypod).
    const nodes = new Set<number>()
    for (const r of s.robots) {
      const node = nodeOf(s, r)
      if (onGround(s, r)) { assert.ok(!nodes.has(node), 'collision'); nodes.add(node); assert.equal(s.occupied[node], r.id) }
      if (r.pathIndex < r.pathLength) {
        const next = r.path[r.pathIndex]
        assert.ok(s.occupied[next] === -1 || s.occupied[next] === r.id, 'trajet occupé')
        assert.ok(s.reserved[next] === -1 || s.reserved[next] === r.id, 'réservation double')
      }
    }
    for (let n = 0; n < s.occupied.length; n++) if (s.occupied[n] !== -1) assert.equal(nodeOf(s, s.robots[s.occupied[n]]), n)
  }
}

test('sécurité A : AutoStore en fenêtre, arrêt intermédiaire permis sur la grille', () => {
  // Avant : toute la grille est « colonne », aucun but à plus de 8 déplacements ; 12 lignes servies, figée depuis 206 s.
  const layout = templateLayout('autostore-grid', 20, 16, 6, 4)
  assert.equal(runReplication(layout, 7, 1, 600, 0, windowControl).frozenSince, undefined)
  checked(layout, 7, 1, 600, windowControl)
})

test('sécurité D : cession retenue seulement si le demandeur quitte sa case (Skypod dense)', () => {
  // Avant : deux robots oscillent sans fin ; 513 lignes servies, figée depuis 1 522,1 s. Cas le moins coûteux mesuré.
  // Protège R2 et R3 ensemble (R2 seul : voir le test de troncature RHCR ci-dessous).
  const rep = runReplication(templateLayout('skypod-dense', 40, 22, 6, 4), 53, 1, 1800, 0, { ...DEFAULT_CONTROL, method: 'yield' })
  assert.equal(rep.frozenSince, undefined)
})

test('sécurité E : RHCR, échange de places entre deux robots arrêtés (AutoStore)', () => {
  // Avant : chacun vise la case de l'autre ; 46 lignes servies en 1 h, figée depuis 682 s. 900 s suffisent à la voir.
  const layout = templateLayout('autostore-grid', 20, 16, 6, 4), rhcr = { ...DEFAULT_CONTROL, method: 'rhcr' as const }
  const rep = runReplication(layout, 17, 2, 900, 0, rhcr)
  assert.equal(rep.frozenSince, undefined)
  assert.ok((rep.controlStats!.yields ?? 0) > 0, 'cession en blocage mutuel attendue')
  checked(layout, 17, 2, 900, rhcr)
})

// Couloir 10..14 (rangée 0) et poche 60 sous la case 12 ; a (robot 0) en 11 vise 14, b (robot 1) arrêté en 12.
function corridor(method: 'window' | 'rhcr' | 'yield', bGoal: number) {
  const s = createSim(1, 2, DEFAULT_LAYOUT, { ...DEFAULT_CONTROL, method })
  s.floor.fill('blocked'); s.occupied.fill(-1); s.reserved.fill(-1)
  for (const c of [10, 11, 12, 13, 14, 60]) s.floor[c] = 'lane'
  const [a, b] = s.robots
  Object.assign(a, { x: 11, z: 0, home: 11, goal: 11, pathLength: 0, pathIndex: 0 })
  Object.assign(b, { x: 12, z: 0, home: 12, goal: bGoal, pathLength: 0, pathIndex: 0 })
  s.occupied[11] = a.id; s.occupied[12] = b.id
  return { s, a, b }
}

for (const method of ['window', 'rhcr'] as const) test(`sécurité R4 (${method}) : cession seulement en blocage mutuel`, () => {
  // Bloqueur dont le trajet libre ne passe pas par a (but 14) : aucune cession, b reste en place.
  const free = corridor(method, 14)
  assert.equal(route(free.s, free.a, 14, 'home'), false)
  assert.equal(free.s.controlStats.yields, undefined)
  assert.equal(free.b.pathLength, 0)
  // Bloqueur qui doit passer par a (but 10) : b s'écarte dans la poche, a obtient un trajet.
  const mutual = corridor(method, 10)
  assert.equal(route(mutual.s, mutual.a, 14, 'home'), true)
  assert.equal(mutual.s.controlStats.yields, 1)
  assert.equal(mutual.b.path[mutual.b.pathLength - 1], 60)
  for (let i = 0; i < 15; i++) { step(mutual.s); invariant(mutual.s) }
})

test('sécurité R2 : RHCR ne coupe jamais le trajet sur une attente à la case de départ', () => {
  // Même couloir que le test du transit engagé : a doit d'abord attendre en 58 que b libère 10.
  const s = createSim(1, 2, DEFAULT_LAYOUT, { ...DEFAULT_CONTROL, method: 'rhcr' })
  s.floor.fill('blocked'); s.occupied.fill(-1); s.reserved.fill(-1)
  for (const c of [10, 11, 12, 13, 14, 58]) s.floor[c] = 'lane'
  const [a, b] = s.robots
  Object.assign(a, { x: 10, z: 1, home: 58, goal: 58 })
  Object.assign(b, { x: 10, z: 0, home: 10, goal: 14 })
  s.occupied[58] = a.id; s.occupied[10] = b.id
  b.path[0] = 11; b.path[1] = 12; b.path[2] = 13; b.path[3] = 14
  b.pathLength = 4; b.phase = 'home'; s.reserved[11] = b.id
  assert.equal(route(s, a, 12, 'home'), true)
  const kept = a.path.slice(0, a.pathLength)
  assert.equal(kept[0], 58, 'attente temporelle nécessaire')
  assert.notEqual(kept.at(-1), 58, 'préfixe gardé réduit à des attentes sur place')
})

// Planification périodique (fenêtre, RHCR, cession) : aucune recherche entre deux périodes, toute la flotte d'un coup.
test('fenêtre, RHCR, cession : recherches seulement aux pas de période', () => {
  for (const method of ['window', 'rhcr', 'yield'] as const) {
    const s = createSim(2, 40, DEFAULT_LAYOUT, { ...DEFAULT_CONTROL, method })
    let searches = 0
    for (let i = 0; i < 600; i++) {
      const tick = s.tick
      step(s)
      if (s.controlStats.searches !== searches) assert.equal(tick % PERIOD, 0, `${method} : recherche au pas ${tick}`)
      searches = s.controlStats.searches
    }
    assert.ok(searches > 0 && s.demand.served > 0, method)
  }
})

// Planification périodique : sur les 8 modèles prêts, flotte à 60 % de la capacité, aucun conflit en fenêtre, RHCR, cession.
test('planification périodique : aucun conflit sur les 8 modèles prêts', () => {
  for (const t of TEMPLATES) for (const method of ['window', 'rhcr', 'yield'] as const) {
    const layout = templateLayout(t.id, 24, 16, 3, 2)
    checked(layout, Math.max(1, Math.round(validateLayout(layout) * .6)), 1, 120, { ...DEFAULT_CONTROL, method })
  }
})

// Attente d'un robot sans trajet hors de son but jusqu'à la période suivante : comptée en temps perdu, à sa case.
test('planification périodique : attente hors du but comptée en temps perdu', () => {
  const s = createSim(1, 40, DEFAULT_LAYOUT, { ...DEFAULT_CONTROL, method: 'rhcr' })
  let checks = 0
  for (let i = 0; i < 1200; i++) {
    const waiting = s.tick % PERIOD !== 0 ? s.robots.filter((r) => r.pathIndex === r.pathLength && onGround(s, r) && nodeOf(s, r) !== r.goal) : []
    const before = waiting.map((r) => s.lost[r.level * s.width * s.depth + r.z * s.width + r.x])
    step(s)
    // Chaque robot en attente pendant ce pas (hors période) ajoute un pas perdu à sa case.
    waiting.forEach((r, k) => { checks++; assert.ok(s.lost[r.level * s.width * s.depth + r.z * s.width + r.x] > before[k], `robot ${r.id} au pas ${s.tick - 1}`) })
  }
  assert.ok(checks > 0, 'aucune attente observée')
})

// Classique et Lifts (lot 7) : deux cas figés reproduits sur 5f58671, débloqués par R6 et R7 (mesuré : chacun reste figé sans sa règle).
test('sécurité R6 : cession mutuelle hors ordre des cycles', () => {
  for (const method of ['window', 'rhcr', 'yield'] as const) {
    // a a fini plus de cycles que b : l'ordre strict interdisait à b de céder, même en blocage mutuel.
    const free = corridor(method, 14); free.a.returns = 1
    assert.equal(route(free.s, free.a, 14, 'home'), false, `${method} : hors blocage mutuel, l'ordre strict reste`)
    const mutual = corridor(method, 10); mutual.a.returns = 1
    assert.equal(route(mutual.s, mutual.a, 14, 'home'), true, method)
    assert.equal(mutual.b.path[mutual.b.pathLength - 1], 60) // poche : seule case de côté libre
    for (let i = 0; i < 15; i++) { step(mutual.s); invariant(mutual.s) }
  }
})

test('sécurité R6 : Classique, embouchure d’allée de grimpe tenue des deux côtés', () => {
  // Avant : A chargé au bas de l'allée x = 4 veut sortir, C attend à l'embouchure ; 16 lignes, figée depuis 200,1 s.
  const layout = templateLayout('classic-back', 20, 16, 4, 2)
  const rep = runReplication(layout, 4, 1, 600, 0, windowControl)
  assert.equal(rep.frozenSince, undefined)
  assert.deepEqual(runReplication(layout, 4, 1, 600, 0, windowControl), rep)
  checked(layout, 4, 1, 600, windowControl)
})

test('sécurité R7 : Lifts, gaine encerclée, jamais d’arrêt dans une cabine hors but', () => {
  // Avant : D dans la cabine (22, 0) au niveau 3, cases voisines tenues par B, F, G ; 16 lignes, figée depuis 293,6 s.
  const layout = templateLayout('lifts-balanced', 24, 16, 3, 2)
  const rep = runReplication(layout, 8, 1, 600, 0, windowControl)
  assert.equal(rep.frozenSince, undefined)
  assert.deepEqual(runReplication(layout, 8, 1, 600, 0, windowControl), rep)
  checked(layout, 8, 1, 600, windowControl)
})

test('sécurité R7 : gaine de 8 niveaux, montée planifiée sans arrêt en cabine', () => {
  // Traversée complète (8 × 15 pas) plus longue que l'horizon de 8 déplacements : mesuré 30 à 31 lignes en 600 s.
  const layout = templateLayout('lifts-balanced', 24, 16, 8, 2)
  for (const method of ['window', 'rhcr', 'yield'] as const) {
    const rep = runReplication(layout, 4, 1, 600, 0, { ...DEFAULT_CONTROL, method })
    assert.equal(rep.frozenSince, undefined, method)
    assert.ok(rep.lines.reduce((a, v) => a + v, 0) > 0, method)
  }
})

test('lot 7 : les 12 petits cas reproduits restent non figés (fenêtre, RHCR, cession ; graines 1 et 2)', () => {
  // Mesuré avant R6 et R7 : 7 figés sur 12 à 600 s ; après : 0.
  for (const [id, levels, fleet] of [['classic-back', 4, 4], ['lifts-balanced', 3, 8]] as const) {
    const layout = templateLayout(id, id === 'classic-back' ? 20 : 24, 16, levels, 2)
    for (const method of ['window', 'rhcr', 'yield'] as const) for (const seed of [1, 2]) {
      assert.equal(runReplication(layout, fleet, seed, 600, 0, { ...DEFAULT_CONTROL, method }).frozenSince, undefined, `${id} ${method} graine ${seed}`)
    }
  }
})
