// Une réplication hors du fil d'affichage ; plusieurs Workers se partagent les réplications d'un lancement du Lab.
import { runReplication } from './sim/campaign.ts'
import type { Control } from './sim/control.ts'
import type { Layout } from './sim/layout.ts'

export type WorkerJob = { layout: Layout; fleet: number; seed: number; seconds: number; configuration: number; control: Control }

self.onmessage = (e: MessageEvent<WorkerJob>) => {
  try {
    const j = e.data, start = performance.now()
    const replication = runReplication(j.layout, j.fleet, j.seed, j.seconds, j.configuration, j.control)
    self.postMessage({ type: 'done', replication, seconds: (performance.now() - start) / 1000 })
  } catch (e) { self.postMessage({ type: 'error', message: (e as Error).message }) }
}
