import type { Layout } from './layout.ts'
import type { Bin, Position, State } from './sim.ts'
import { GEOMETRY } from './geometry.ts'

export const CONVEYOR_STEPS = 40
export const SUPPLY_WAIT = 10
export const DOCK_DISTANCE = .8
export type FlowPort = { cell: number; kind: 'inbound' | 'outbound'; dx: number; dz: number; length: number; bin: number }

export function createPorts(layout: Layout): FlowPort[] {
  return layout.stations.map((p) => {
    const distances = [p.x + .5, layout.width - p.x - .5, p.z + .5, layout.depth - p.z - .5]
    const side = distances.indexOf(Math.min(...distances))
    return { cell: p.z * layout.width + p.x, kind: p.kind ?? 'outbound', dx: side === 0 ? -1 : side === 1 ? 1 : 0,
      dz: side === 2 ? -1 : side === 3 ? 1 : 0, length: distances[side] + 2.5, bin: -1 }
  })
}

export const binVisible = (b: Bin) => b.status !== 'absent'

export function advanceFlow(s: State): void {
  for (const b of s.bins) {
    if (b.status === 'incoming' || b.status === 'outgoing') {
      if (++b.flowProgress < CONVEYOR_STEPS) continue
      if (b.status === 'incoming') b.status = 'ready'
      else { s.ports[b.flowPort].bin = -1; b.status = 'absent'; b.flowProgress = 0; s.shipped++ }
    } else if (b.status === 'absent') b.flowProgress++
  }
  for (const port of s.inlets) {
    const p = s.ports[port]
    if (p.bin !== -1) continue
    let waiting: Bin | undefined
    for (const b of s.bins) if (b.status === 'absent' && b.flowProgress >= SUPPLY_WAIT && b.reservedBy === -1 &&
      (!waiting || b.flowProgress > waiting.flowProgress)) waiting = b
    if (!waiting) continue
    p.bin = waiting.id; waiting.flowPort = port; waiting.flowProgress = 0; waiting.status = 'incoming'
    waiting.serial = s.nextSerial++; s.created++
  }
}

export function conveyorPosition(s: State, b: Bin, out: Position): boolean {
  if (b.status !== 'incoming' && b.status !== 'outgoing' && b.status !== 'ready' && b.status !== 'absent') return false
  const p = s.ports[b.flowPort], f = Math.min(1, b.flowProgress / CONVEYOR_STEPS)
  const distance = b.status === 'ready' ? DOCK_DISTANCE : b.status === 'absent' ? p.length :
    b.status === 'incoming' ? p.length + (DOCK_DISTANCE - p.length) * f : DOCK_DISTANCE + (p.length - DOCK_DISTANCE) * f
  out.x = p.cell % s.width + p.dx * distance
  out.z = Math.floor(p.cell / s.width) + p.dz * distance
  out.y = GEOMETRY.stationBinY + (s.layout.profile === 'autostore' ? s.levels * .5 : 0)
  return true
}
