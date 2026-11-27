import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LAYOUT, editLayout, floorNeighbors, layoutFloor, layoutMetrics, parseLayout, regularLayout, withProfile } from './layout.ts'
import { binPosition, createSim, robotPosition, step, type State, onGround } from './sim.ts'
import { DEFAULT_CONTROL, moveSteps, nodeOf } from './control.ts'
import { runReplication, validateCampaign } from './campaign.ts'

const base = regularLayout(16, 16, 2, 3, 3, 2)
const point = () => ({ x: 0, y: 0, z: 0 })
function invariant(s: State) {
  const nodes = new Set<number>(), carriers = new Set<number>()
  for (const r of s.robots) {
    const node = nodeOf(s, r)
    if (onGround(s, r)) { assert.ok(!nodes.has(node)); nodes.add(node); assert.equal(s.occupied[node], r.id) }
    else assert.equal(s.columns[r.column].owner, r.id)
    assert.notEqual(s.floor[node], 'blocked')
    if (r.pathIndex < r.pathLength) {
      const next = r.path[r.pathIndex]
      assert.ok(next === node || floorNeighbors(s.layout, node).includes(next))
      assert.ok(s.occupied[next] === -1 || s.occupied[next] === r.id)
      assert.ok(s.reserved[next] === -1 || s.reserved[next] === r.id)
      assert.ok(r.progress < moveSteps(s, node, next))
    }
    for (const lift of s.lifts) if (node % (s.width * s.depth) === lift.cell) assert.equal(lift.owner, r.id)
  }
  for (let n = 0; n < s.occupied.length; n++) if (s.occupied[n] !== -1) assert.equal(nodeOf(s, s.robots[s.occupied[n]]), n)
  for (const b of s.bins) {
    if (b.carrier !== -1) {
      assert.ok(!carriers.has(b.carrier)); carriers.add(b.carrier)
      assert.equal(s.robots[b.carrier].bin, b.id)
      assert.equal(b.reservedBy, b.carrier)
    }
    const p = point(); binPosition(s, b, p)
    assert.ok(Object.values(p).every(Number.isFinite))
  }
  if (s.layout.profile === 'autostore') {
    const ids: number[] = s.bins.filter((b) => b.carrier !== -1).map((b) => b.id)
    s.stacks.forEach((stack, column) => stack.forEach((id, i) => {
      const b = s.bins[id]; assert.equal(b.column, column); assert.equal(b.level, i + 1)
      assert.equal(b.carrier, -1); assert.equal(b.bufferBy, -1); ids.push(id)
    }))
    s.buffers.forEach((stack, owner) => {
      assert.ok(stack.length < s.levels)
      stack.forEach((id, i) => { const b = s.bins[id]; assert.equal(b.bufferBy, owner); assert.equal(b.bufferLevel, i + 1); assert.equal(b.carrier, -1); ids.push(id) })
    })
    assert.deepEqual(ids.sort((a, b) => a - b), s.bins.map((b) => b.id))
  }
  assert.equal(s.lost.reduce((a, b) => a + b, 0), s.lostSteps)
}

test('profils : plans indépendants, conservation JSON, validation et édition des gaines', () => {
  const lifts = withProfile(base, 'lifts'), auto = withProfile(lifts, 'autostore')
  assert.deepEqual(parseLayout(JSON.parse(JSON.stringify(lifts))), lifts)
  assert.equal(auto.generation, undefined); assert.equal(auto.lifts, undefined)
  assert.equal(layoutFloor(lifts).length, 4 * 256)
  assert.equal(layoutMetrics(auto).freeShare, 1 - 6 / 256)
  assert.equal(layoutMetrics(auto).slots * 2, layoutMetrics(lifts).slots, 'une pile par cellule contre deux rayonnages par allée')
  assert.deepEqual(editLayout(editLayout(auto, 'rack', 6, 2), 'erase', 6, 2).racks, auto.racks, 'Effacer une pile ne retire pas sa voisine')
  const added = editLayout(lifts, 'lift', 0, 2)
  assert.equal(added.lifts!.length, 3); assert.equal(lifts.lifts!.length, 2)
  assert.equal(editLayout(added, 'erase', 0, 2).lifts!.length, 2)
  assert.throws(() => editLayout(auto, 'lift', 0, 2))
  for (const change of [{ lifts: [] }, { lifts: [base.racks[0]] }, { lifts: [lifts.lifts![0], lifts.lifts![0]] }, { liftSteps: 0 }, { liftSteps: 7 }, { liftSteps: 105 }, { generation: 'classic' }]) assert.throws(() => parseLayout({ ...lifts, ...change }))
  assert.throws(() => parseLayout({ ...auto, liftSteps: 15 }))
  assert.throws(() => parseLayout({ ...base, profile: 'other' }))
})

for (const profile of ['lifts', 'autostore'] as const) for (const method of ['whole', 'window'] as const) {
  test(`${profile}/${method} : deux cycles, exclusivité, bacs, positions et reprise déterministe`, () => {
    const s = createSim(3, 4, withProfile(base, profile), { ...DEFAULT_CONTROL, method, budget: 1000000, lead: 0 }) // repos complet vérifié en fin de test
    const stacks = structuredClone(s.stacks), seen = new Set<string>()
    let lifted = false, dug = false
    const previous = s.robots.map((r) => { const p = point(); robotPosition(s, r, p); return p })
    for (let n = 0; n < 30000 && !s.robots.every((r) => r.returns >= 2); n++) {
      step(s); invariant(s)
      s.robots.forEach((r, i) => {
        const p = point(); robotPosition(s, r, p)
        assert.ok(Math.hypot(p.x - previous[i].x, p.y - previous[i].y, p.z - previous[i].z) <= .281)
        Object.assign(previous[i], p)
        lifted ||= r.level > 0 && profile === 'lifts'
        dug ||= r.job === 'dig' && r.dropBuffer
        if (!seen.has(r.phase)) {
          seen.add(r.phase)
          const copy = JSON.parse(JSON.stringify(s)) as State, copy2 = JSON.parse(JSON.stringify(s)) as State
          for (let j = 0; j < 15; j++) { step(copy); step(copy2) }
          assert.deepEqual(copy, copy2)
        }
      })
    }
    assert.ok(s.robots.every((r) => r.returns === 2 && r.phase === 'idle'), `${profile}/${method}: cycles incomplets à ${s.tick}`)
    assert.ok(s.lifts.every((l) => l.owner === -1))
    if (profile === 'lifts') assert.ok(lifted)
    else { assert.ok(dug); assert.deepEqual(s.stacks, stacks); assert.ok(s.buffers.every((b) => !b.length)); assert.ok(s.bins.every((b) => b.reservedBy === -1)) }
    assert.ok(s.freeSteps > 0)
  })
}

// Scénario imposé : les premiers bacs candidats (robot 0, puis robot 1) sont ceux donnés.
const first = (s: ReturnType<typeof createSim>, ...bins: number[]) => bins.forEach((bin, i) => {
  const j = s.pick.indexOf(bin); [s.pick[i], s.pick[j]] = [s.pick[j], s.pick[i]]
})

test('AutoStore : extraction profonde avant service, un seul bac animé, remplissage sans trous', () => {
  const s = createSim(1, 1, withProfile({ ...base, levels: 8 }, 'autostore'))
  first(s, s.stacks[0][0]) // bac du fond : 7 bacs à déplacer avant de le servir
  let depth = 0, takeSeen = false
  for (let n = 0; n < 30000 && !s.robots[0].returns; n++) {
    const r = s.robots[0]
    if (r.phase === 'take' && r.progress > 0 && r.job === 'dig') {
      takeSeen = true
      const target = s.bins[r.targetBin], p = point(); binPosition(s, target, p)
      assert.equal(p.y, .25)
      assert.equal(r.visits, 0)
    }
    depth = Math.max(depth, s.buffers[0].length)
    step(s); invariant(s)
  }
  assert.equal(depth, 7); assert.ok(takeSeen); assert.equal(s.robots[0].returns, 1)
  for (const fill of [1, 33, 99]) {
    const a = createSim(7, 2, withProfile({ ...base, fill }, 'autostore'))
    const b = createSim(7, 2, withProfile({ ...base, fill }, 'autostore'))
    assert.deepEqual(a, b); invariant(a)
    for (let i = 0; i < 6000; i++) { step(a); invariant(a) }
    assert.ok(a.robots.every((r) => r.returns > 0))
  }
})

test('ascenseurs : accès indépendants aux bacs de la même colonne sur deux étages', () => {
  const s = createSim(3, 2, withProfile(base, 'lifts'))
  first(s, s.stacks[0][0], s.stacks[0][1]) // niveaux 1 et 2 d'une même colonne
  step(s); step(s)
  assert.ok(s.robots.every((r) => r.phase === 'toRack'))
  assert.equal(s.bins[s.robots[0].bin].column, s.bins[s.robots[1].bin].column)
  assert.notEqual(s.robots[0].goal, s.robots[1].goal)
  assert.notEqual(s.bins[s.robots[0].bin].level, s.bins[s.robots[1].bin].level)
  for (let i = 0; i < 5000 && !s.robots.every((r) => r.returns); i++) { step(s); invariant(s) }
  assert.ok(s.robots.every((r) => r.returns > 0))
})

test('ascenseurs : vitesse verticale, gaine unique lente et horizon refusé', () => {
  const plan = withProfile({ ...base, levels: 8 }, 'lifts', [{ x: 0, z: 0 }], 100)
  const s = createSim(7, 2, plan)
  for (let i = 0; i < 30000 && !s.robots.every((r) => r.returns > 0); i++) { step(s); invariant(s) }
  assert.ok(s.robots.every((r) => r.returns > 0))
  assert.throws(() => createSim(7, 2, plan, { ...DEFAULT_CONTROL, method: 'window', horizon: 2 }), /Horizon/)
  assert.throws(() => validateCampaign({ configurations: [{ name: 'L', layout: plan, control: { ...DEFAULT_CONTROL, method: 'window' } }], base: null, fleets: [2], replications: 2, seconds: 800, seed: 3 }), /Horizon/)
})

test('profils à 300 robots : sécurité, conservation et budgets', () => {
  const wide = regularLayout(80, 64, 10, 20, 4, 6)
  for (const profile of ['lifts', 'autostore'] as const) {
    const s = createSim(1, 300, withProfile(wide, profile))
    for (let i = 0; i < 5000; i++) { step(s); invariant(s) }
    assert.ok(s.robots.some((r) => r.visits > 0))
    assert.ok(s.controlStats.operations <= s.controlStats.searches * s.control.budget)
  }
})

test('campagnes : trois profils, bases explicites et réplications déterministes', () => {
  const configurations = (['skypod', 'lifts', 'autostore'] as const).map((profile) => ({ name: profile, layout: withProfile(base, profile) }))
  const p = { configurations, base: 'footprint' as const, fleets: [2], replications: 2, seconds: 800, seed: 3 }
  validateCampaign(p); assert.throws(() => validateCampaign({ ...p, base: 'capacity' }), /Capacités différentes/)
  assert.throws(() => validateCampaign({ ...p, base: null }))
  for (const c of configurations) assert.deepEqual(runReplication(c.layout, 2, 3, 800), runReplication(c.layout, 2, 3, 800))
})

// Régression (journal du 27 novembre) : gaine réservée pendant tout le trajet → 0 cycle en 300 s à 20 robots
// sur le plan de démonstration converti (2 gaines). Règle d'Alan : réservée de l'entrée à la sortie, file au pied.
// Seuil de débit : chaque cycle demande 4 traversées (monter prendre, descendre servir, monter rendre,
// redescendre) et une gaine sert un robot à la fois ; un cycle par robot n'est donc pas garanti en 300 s.
// Exigé : au moins 10 cycles (la moitié de la flotte), contre 0 avant correction ; mesuré 18/16/19 aux
// graines 1/2/3 (docs/JOURNAL.md du 27 novembre).
test('ascenseurs : gaine réservée pendant la seule traversée, 20 robots RHCR en 300 s', () => {
  const plan = withProfile(DEFAULT_LAYOUT, 'lifts'), control = { ...DEFAULT_CONTROL, method: 'rhcr' as const }
  const s = createSim(1, 20, plan, control), cells = s.width * s.depth, bins = s.bins.length
  let restored: State | undefined, held = ''
  for (let i = 0; i < 3000; i++) {
    step(s); invariant(s)
    for (const l of s.lifts) {
      // Exclusivité : un seul robot dans la gaine (tous étages), le titulaire.
      const inside = s.robots.filter((r) => nodeOf(s, r) % cells === l.cell)
      assert.ok(inside.length <= 1 && inside.every((r) => r.id === l.owner), `gaine ${l.cell} : ${inside.map((r) => r.id)} / ${l.owner}`)
      // Réservation limitée à la traversée : titulaire dedans ou en train d'y entrer.
      const o = s.robots[l.owner]
      if (o && !held && nodeOf(s, o) % cells !== l.cell && !(o.pathIndex < o.pathLength && o.path[o.pathIndex] % cells === l.cell)) held = `t = ${s.tick} : robot ${o.id} tient la gaine ${l.cell} hors de la gaine`
    }
    // Conservation : mêmes bacs, chacun à son emplacement ou sur un seul robot.
    assert.equal(s.bins.length, bins)
    assert.equal(new Set(s.bins.filter((b) => b.carrier === -1).map((b) => `${b.column}:${b.level}:${b.side}`)).size, s.bins.filter((b) => b.carrier === -1).length)
    if (s.tick === 1500) restored = JSON.parse(JSON.stringify(s))
  }
  const cycles = s.robots.reduce((n, r) => n + r.returns, 0)
  assert.ok(cycles >= 10, `cycles en 300 s : ${cycles} (robots sans cycle : ${s.robots.filter((r) => !r.returns).length})`)
  assert.equal(held, '')
  // Déterminisme : même graine ⇒ même début ; reprise JSON à 150 s ⇒ même état à 300 s.
  const a = createSim(1, 20, plan, control), b = createSim(1, 20, plan, control)
  for (let i = 0; i < 300; i++) { step(a); step(b) }
  assert.deepEqual(a, b)
  for (let i = 1500; i < 3000; i++) step(restored!)
  assert.deepEqual(restored, s)
})
