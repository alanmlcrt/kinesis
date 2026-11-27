import { runReplication, type CampaignJob } from './sim/campaign.ts'

self.onmessage = (e: MessageEvent<CampaignJob>) => {
  try {
    const j = e.data
    const start = performance.now()
    const replication = runReplication(j.layout, j.fleet, j.seed, j.seconds, j.configuration, j.control)
    const seconds = (performance.now() - start) / 1000
    self.postMessage({ type: 'done', replication, seconds })
  } catch (e) { self.postMessage({ type: 'error', message: (e as Error).message }) }
}
