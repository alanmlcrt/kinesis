import test from 'node:test'
import assert from 'node:assert/strict'
import { rollingWindow, type Graph } from './rhcr.ts'
import { createSim, step, type State, onGround, PERIOD, STEPS_PER_CELL } from './sim.ts'
import { DEFAULT_CONTROL, nodeOf, route } from './control.ts'
import { DEFAULT_LAYOUT, regularLayout, withProfile } from './layout.ts'
import { runReplication } from './campaign.ts'

const control = { ...DEFAULT_CONTROL, method: 'rhcr' as const }
function safety(s: State) {
  const nodes = s.robots.filter((r) => onGround(s, r)).map((r) => nodeOf(s, r))
  assert.equal(new Set(nodes).size, nodes.length)
  for (const r of s.robots) {
    const node = nodeOf(s, r)
    if (onGround(s, r)) assert.equal(s.occupied[node], r.id)
    if (r.pathIndex < r.pathLength && r.path[r.pathIndex] !== node) {
      assert.equal(s.reserved[r.path[r.pathIndex]], r.id)
      assert.equal(s.occupied[r.path[r.pathIndex]], -1)
    }
  }
  assert.equal(s.lost.reduce((a, b) => a + b, 0), s.lostSteps)
  assert.ok(s.controlStats.operations <= s.controlStats.searches * control.budget)
  for (const b of s.bins) if (b.carrier !== -1) assert.equal(s.robots[b.carrier].bin, b.id)
}

test('RHCR: window w executed for h only; synchronous conflicts, edge swaps, deterministic fallback', () => {
  const graph: Graph = [[1, 3], [0, 2, 4], [1, 5], [0, 4], [1, 3, 5], [2, 4]]
  const agents = [{ node: 0, goal: 2 }, { node: 2, goal: 0 }]
  let operations = 0
  for (let epoch = 0; epoch < 20 && agents.some((a) => a.node !== a.goal); epoch++) {
    const r = rollingWindow(graph, agents, 8, 1, 10000, epoch)
    assert.deepEqual(r, rollingWindow(graph, structuredClone(agents), 8, 1, 10000, epoch))
    assert.ok(r.paths.every((p) => p.length === 2))
    assert.notEqual(r.paths[0][1], r.paths[1][1])
    assert.ok(!(r.paths[0][0] === r.paths[1][1] && r.paths[1][0] === r.paths[0][1]))
    agents.forEach((a, i) => { a.node = r.paths[i][1] }); operations += r.operations
  }
  assert.ok(agents.every((a) => a.node === a.goal)); assert.ok(operations > 0)
  assert.throws(() => rollingWindow(graph, agents, 2, 3, 100), /Invalid/)
  assert.throws(() => rollingWindow(graph, [{ node: 0, goal: 2 }, { node: 0, goal: 3 }], 2, 1, 100), /Invalid/)
  const stalled = rollingWindow([[1], [0]], [{ node: 0, goal: 1 }, { node: 1, goal: 0 }], 2, 1, 100)
  assert.deepEqual(stalled.paths, [[0, 0], [1, 1]])
})

test('RHCR : détour hors horizon autour d’un robot à son but, orienté et déterministe', () => {
  for (const directed of [false, true]) {
    const graph: Graph = Array.from({ length: 15 }, () => [])
    const bypass = [2, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 0]
    for (const [a, b] of [[2, 1], [1, 0], ...bypass.slice(1).map((n, i) => [bypass[i], n])]) {
      graph[a].push(b); if (!directed) graph[b].push(a)
    }
    const agents = [{ node: 2, goal: 0 }, { node: 1, goal: 1 }], original = structuredClone(graph)
    const trace = [2]
    for (let t = 0; t < 11; t++) {
      const before = structuredClone(agents), r = rollingWindow(graph, agents, 8, 1, 100000, t)
      assert.deepEqual(r, rollingWindow(graph, before, 8, 1, 100000, t))
      assert.deepEqual(agents, before)
      assert.deepEqual(r.paths[1], [1, 1])
      assert.ok(graph[agents[0].node].includes(r.paths[0][1]))
      assert.notEqual(r.paths[0][1], 1)
      assert.ok(r.operations <= agents.length * 100000)
      agents[0].node = r.paths[0][1]; trace.push(agents[0].node)
    }
    assert.deepEqual(trace, bypass)
    assert.deepEqual(graph, original)
  }
})

test('RHCR : détour impossible ou budget épuisé laisse une attente sûre sans déplacer le terminé', () => {
  const agents = [{ node: 0, goal: 2 }, { node: 1, goal: 1 }]
  assert.deepEqual(rollingWindow([[1], [0, 2], [1]], agents, 8, 1, 100000).paths, [[0, 0], [1, 1]])
  const graph: Graph = Array.from({ length: 120 }, () => [])
  graph[0] = [1]; graph[1] = [0, 2]; graph[2] = [1]
  const r = rollingWindow(graph, agents, 32, 1, 100)
  assert.deepEqual(r.paths, [[0, 0], [1, 1]])
  assert.ok(r.exhausted > 0); assert.ok(r.operations <= agents.length * 100)
  assert.deepEqual(r, rollingWindow(graph, agents, 32, 1, 100))
  const unrelated: Graph = Array.from({ length: 120 }, () => [])
  unrelated[0] = [2]; unrelated[2] = [0]
  assert.deepEqual(rollingWindow(unrelated, agents, 8, 1, 100).paths, [[0, 2], [1, 1]])
  const corridor: Graph = Array.from({ length: 122 }, (_, n) => n < 120 ? [n + 1] : [])
  const far = rollingWindow(corridor, [{ node: 0, goal: 120 }, { node: 121, goal: 121 }], 8, 1, 100)
  assert.equal(far.paths[0][1], 1, 'un long trajet n’épuise pas le budget en précontrôle')
  corridor[121] = [120]
  const incoming = rollingWindow(corridor, [{ node: 0, goal: 120 }, { node: 121, goal: 121 }], 8, 1, 100)
  assert.equal(incoming.paths[0][1], 1, 'une branche entrante sans rapport conserve un budget pour avancer')
  assert.ok(incoming.operations <= 200)
  const prefixGraph: Graph = Array.from({ length: 120 }, (_, n) => n >= 4 && n < 119 ? [n + 1] : [])
  prefixGraph[0] = [1]; prefixGraph[1] = [2, 4]; prefixGraph[2] = [3]; prefixGraph[119] = [3]
  const prefix = rollingWindow(prefixGraph, [{ node: 0, goal: 3 }, { node: 2, goal: 2 }], 8, 1, 100)
  assert.equal(prefix.paths[0][1], 1, 'conserver le préfixe sûr si le guide ne termine pas')
  assert.ok(prefix.operations <= 200)
  // Un but partagé occupé reste une attente : aucun déplacement de son occupant.
  assert.deepEqual(rollingWindow([[1], [0]], [{ node: 0, goal: 1 }, { node: 1, goal: 1 }], 8, 1, 100000).paths, [[0, 0], [1, 1]])
})

test('RHCR entrepôt : détour guidé autour d’un robot arrêté, trajet engagé conservé', () => {
    const s = createSim(1, 2, regularLayout(16, 16, 2, 3, 2, 2), control)
    s.floor.fill('blocked'); s.occupied.fill(-1); s.reserved.fill(-1)
    const cells = [0, 1, 2, 3, 4, 5, 6, 16, 22, 32, 33, 34, 35, 36, 37, 38]
    for (const n of cells) s.floor[n] = 'lane'
    const [a, b] = s.robots
    Object.assign(a, { x: 0, z: 0, home: 2, goal: 2, legFrom: 0 })
    Object.assign(b, { x: 1, z: 0, home: 1, goal: 1, returns: 4 })
    s.occupied[0] = a.id; s.occupied[1] = b.id
    const moving = structuredClone(s)
    const beforeB = structuredClone(b)
    assert.equal(route(s, a, 2, 'home'), true)
    // Préfixe d'au moins une période (2 déplacements), coupé au premier sommet tenable.
    assert.equal(a.pathLength, 2); assert.deepEqual(a.path.slice(0, 2), [16, 32])
    assert.equal(s.reserved[16], a.id); assert.deepEqual(b, beforeB)
    assert.ok(s.controlStats.operations <= s.controlStats.searches * s.control.budget)
    const bounded = structuredClone(s)
    bounded.control.budget = 100
    bounded.robots[0].pathLength = 0; bounded.reserved.fill(-1)
    const operations = bounded.controlStats.operations
    assert.equal(route(bounded, bounded.robots[0], 2, 'home'), false)
    assert.equal(bounded.controlStats.operations - operations, 100)
    assert.ok(bounded.reserved.every((id) => id === -1))
    moving.floor[17] = 'lane'
    moving.robots[1].path[0] = 17; moving.robots[1].pathLength = 1
    moving.reserved[17] = b.id
    assert.equal(route(moving, moving.robots[0], 2, 'home'), true)
    assert.equal(moving.robots[0].path[0], 0, 'attendre la libération prévue plutôt que contourner le trajet engagé')
    const copy = structuredClone(s)
    for (let t = 0; t < 200 && nodeOf(s, a) !== 2; t++) {
      step(s); step(copy); safety(s)
      assert.deepEqual(s, copy)
      assert.equal(nodeOf(s, b), 1)
    }
    assert.equal(nodeOf(s, a), 2)
    assert.equal(a.legMoved, 0, 'le trajet est clôturé à l’arrivée')
})

test('RHCR ascenseurs : sortie occupée, attente au pied, traversée entière et libération', () => {
  const layout = withProfile(regularLayout(16, 16, 2, 3, 2, 2), 'lifts', [{ x: 0, z: 0 }], 20)
  const s = createSim(1, 2, layout, control), cells = s.width * s.depth
  s.floor.fill('blocked'); s.occupied.fill(-1); s.reserved.fill(-1)
  s.floor[0] = s.floor[cells] = 'lift'
  s.floor[1] = s.floor[cells + 1] = 'lane'
  const [a, b] = s.robots, lift = s.lifts[0], goal = cells + 1
  Object.assign(a, { x: 1, z: 0, home: goal, goal: 1, legFrom: 1 })
  Object.assign(b, { x: 1, z: 0, level: 1, home: goal, goal, returns: 4 })
  s.occupied[1] = a.id; s.occupied[goal] = b.id
  assert.equal(route(s, a, goal, 'home'), true)
  assert.deepEqual(lift.queue, [a.id])
  assert.equal(lift.owner, -1)
  assert.equal(a.pathLength, 0, 'sortie occupée : le robot reste au pied')
  s.floor[goal + 1] = 'lane'
  b.x++; b.goal = b.home = goal + 1; s.occupied[goal] = -1; s.occupied[b.goal] = b.id
  assert.equal(route(s, a, goal, 'home'), true)
  assert.deepEqual(lift.queue, [])
  assert.deepEqual(a.path.slice(0, a.pathLength), [0, cells, goal])
  const copy = structuredClone(s)
  for (let t = 1; t <= 2 * STEPS_PER_CELL + 20; t++) {
    step(s); step(copy); safety(s); assert.deepEqual(s, copy)
    if (t < 2 * STEPS_PER_CELL + 20) assert.equal(lift.owner, a.id)
    if (t >= STEPS_PER_CELL && t < STEPS_PER_CELL + 20) assert.equal(nodeOf(s, a), 0)
    if (t === STEPS_PER_CELL + 20) assert.equal(nodeOf(s, a), cells)
  }
  assert.equal(nodeOf(s, a), goal)
  assert.equal(lift.owner, -1)
})

test('RHCR warehouse: tail discarded, goal retained, exhausted budget safe', () => {
  const s = createSim(3, 1, regularLayout(16, 16, 2, 3, 2, 2), control), r = s.robots[0]
  const goal = s.columns[0].cell
  assert.equal(route(s, r, goal, 'toRack'), true)
  assert.ok(r.pathLength * STEPS_PER_CELL >= PERIOD, 'préfixe d’au moins une période'); assert.equal(r.goal, goal)
  const small = createSim(3, 20, DEFAULT_LAYOUT, { ...control, budget: 100 })
  for (let i = 0; i < 100; i++) { step(small); safety(small) }
  assert.ok(small.controlStats.exhausted > 0)
})

for (const profile of ['skypod', 'lifts', 'autostore'] as const) test(`RHCR ${profile}: cycles, conservation, determinism, JSON resume, campaign`, () => {
  const layout = withProfile(regularLayout(16, 16, 2, 3, 2, 2), profile)
  const s = createSim(3, 4, layout, control), copy = structuredClone(s)
  for (let t = 0; t < 20000 && !s.robots.every((r) => r.returns >= 2); t++) {
    step(s); step(copy); safety(s)
    if (t % 100 === 0) assert.deepEqual(s, copy)
  }
  assert.ok(s.robots.every((r) => r.returns >= 2), JSON.stringify(s.robots.map((r) => [r.phase, r.returns])))
  const a: State = JSON.parse(JSON.stringify(s))
  for (let t = 0; t < 200; t++) { step(s); step(a); safety(a) }
  assert.deepEqual(s, a)
  const rep = runReplication(layout, 4, 3, 400, 0, control), node = createSim(3, 4, layout, control)
  for (let t = 0; t < 4000; t++) step(node)
  assert.equal(rep.served.reduce((a, b) => a + b, 0), node.robots.reduce((a, r) => a + r.visits, 0))
  assert.deepEqual(rep.controlStats, node.controlStats)
})

test('RHCR: 300 robots safe across profiles; slow lift cannot be cut mid-edge', () => {
  for (const profile of ['skypod', 'lifts', 'autostore'] as const) {
    const layout = withProfile(DEFAULT_LAYOUT, profile)
    const s = createSim(1, 300, layout, control)
    for (let t = 0; t < 300; t++) { step(s); safety(s) }
  }
  const layout = { ...withProfile(DEFAULT_LAYOUT, 'lifts'), liftSteps: 100 }
  assert.throws(() => createSim(1, 1, layout, control), /Horizon/)
  const s = createSim(1, 1, layout, { ...control, horizon: 32 })
  for (let t = 0; t < 8000 && !s.robots[0].returns; t++) { step(s); safety(s) }
  assert.ok(s.robots[0].returns)
})
