import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_LAYOUT, TEMPLATES, templateLayout, parseLayout, validateLayout, type Layout } from './layout.ts'
import { binPosition, completedServices, createSim, onGround, step, type State } from './sim.ts'
import { binVisible, CONVEYOR_STEPS, advanceFlow } from './flow.ts'

test('convoyeurs : tous les plans prêts ont entrée et sortie ; validation et import du flux', () => {
  validateLayout({ ...DEFAULT_LAYOUT, flow: 'through' })
  assert.throws(() => validateLayout({ ...DEFAULT_LAYOUT, flow: 'through', stations: [...DEFAULT_LAYOUT.stations, null] } as unknown as Layout), RangeError)
  for (const t of TEMPLATES) {
    const layout = { ...templateLayout(t.id, 24, 20, 2, 1), flow: 'through' as const }
    assert.ok(layout.stations.some((p) => p.kind === 'inbound'))
    assert.ok(layout.stations.some((p) => p.kind === 'outbound'))
    validateLayout(layout)
    assert.deepEqual(parseLayout(layout), layout)
    assert.throws(() => validateLayout({ ...layout, stations: layout.stations.map((p) => ({ ...p, kind: 'outbound' })) }), /entrée/i)
  }
})

test('convoyeurs : sortie finie invisible, entrée neuve, port occupé jusqu’à prise', () => {
  const s = createSim(1, 1, { ...templateLayout('skypod-dense', 16, 16, 1, 2), flow: 'through' })
  const b = s.bins[0], oldSerial = b.serial, out = s.outlets[0]
  b.status = 'outgoing'; b.flowPort = out; s.ports[out].bin = b.id
  for (let i = 0; i < CONVEYOR_STEPS - 1; i++) advanceFlow(s)
  assert.ok(binVisible(b)); assert.equal(s.shipped, 0)
  advanceFlow(s)
  assert.equal(binVisible(b), false); assert.equal(s.shipped, 1); assert.equal(s.ports[out].bin, -1)
  for (let i = 0; i < 10; i++) advanceFlow(s)
  assert.equal(b.status, 'incoming'); assert.notEqual(b.serial, oldSerial); assert.equal(s.created, 1)
  for (let i = 0; i < CONVEYOR_STEPS + 10; i++) advanceFlow(s)
  assert.equal(b.status, 'ready'); assert.equal(s.ports[b.flowPort].bin, b.id); assert.equal(s.created, 1)
})

for (const id of ['skypod-dense', 'classic-back', 'lifts-balanced', 'autostore-grid']) {
  test(`flux réel : conservation, occupation, continuité, reprise et réapprovisionnement ${id}`, () => {
    const s = createSim(1, 4, { ...templateLayout(id, 16, 16, 2, 2), flow: 'through', fill: 25 })
    const initial = s.bins.length, articles = s.bins.map((b) => b.article)
    const poses = s.bins.map((b) => { const p = { x: 0, y: 0, z: 0 }; binPosition(s, b, p); return p })
    const visible = s.bins.map(binVisible), serials = s.bins.map((b) => b.serial)
    for (let tick = 0; tick < 10000; tick++) {
      step(s)
      assert.equal(s.bins.filter(binVisible).length, initial + s.created - s.shipped)
      assert.equal(new Set(s.bins.filter(binVisible).map((b) => b.serial)).size, s.bins.filter(binVisible).length)
      const occupied = new Set<number>()
      for (const r of s.robots) if (onGround(s, r)) {
        const cell = r.z * s.width + r.x + (s.layout.profile === 'lifts' ? r.level * s.width * s.depth : 0)
        assert.ok(!occupied.has(cell), 'collision'); occupied.add(cell); assert.equal(s.occupied[cell], r.id)
      }
      for (const [port, p] of s.ports.entries()) if (p.bin !== -1) {
        const b = s.bins[p.bin]
        assert.equal(b.flowPort, port)
        assert.ok(['incoming', 'ready', 'outgoing'].includes(b.status))
      }
      for (const b of s.bins) {
        assert.equal(b.article, articles[b.id])
        if (b.carrier !== -1) {
          assert.equal(b.status, 'carried'); assert.equal(s.robots[b.carrier].bin, b.id)
        }
        const p = { x: 0, y: 0, z: 0 }; binPosition(s, b, p)
        if (visible[b.id] && binVisible(b) && serials[b.id] === b.serial) {
          assert.ok(Math.hypot(p.x - poses[b.id].x, p.y - poses[b.id].y, p.z - poses[b.id].z) <= .25 + 1e-9, `saut bac ${b.id} à ${tick}`)
        }
        poses[b.id] = p; visible[b.id] = binVisible(b); serials[b.id] = b.serial
      }
    }
    assert.ok(s.shipped > 1); assert.ok(s.received > 1); assert.equal(completedServices(s), s.shipped)
    const copy = JSON.parse(JSON.stringify(s)) as State
    for (let i = 0; i < 100; i++) { step(s); step(copy) }
    assert.deepEqual(s, copy)
    const repeat = createSim(1, 4, s.layout)
    for (let i = 0; i < 10100; i++) step(repeat)
    assert.deepEqual(s, repeat)
  })
}
