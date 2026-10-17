// Une réplication hors du fil d'affichage ; plusieurs Workers se partagent les tâches du banc d'essai.
import { runReplication } from './sim/campaign.ts'
import type { studyJobs } from './sim/study.ts'

self.onmessage = (e: MessageEvent<ReturnType<typeof studyJobs>[number]>) => {
  try {
    const j = e.data, start = performance.now()
    const replication = runReplication(j.layout, j.fleet, j.seed, j.seconds, j.run, j.control)
    self.postMessage({ type: 'done', replication, seconds: (performance.now() - start) / 1000 })
  } catch (e) { self.postMessage({ type: 'error', message: (e as Error).message }) }
}
