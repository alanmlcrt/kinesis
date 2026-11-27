// Calcul de la campagne hors du fil d'affichage : l'interface et la scène restent fluides.
import { runCampaign, type CampaignParams } from './sim/campaign.ts'

self.onmessage = (e: MessageEvent<CampaignParams>) => {
  try {
    const timings: { configuration: number; fleet: number; seed: number; seconds: number }[] = []
    let start = performance.now()
    // Durée de chaque réplication : temps écoulé depuis la précédente (simulation + pilotage + collecte).
    const out = runCampaign(e.data, (r, done, total) => {
      const now = performance.now()
      timings.push({ configuration: r.configuration, fleet: r.fleet, seed: r.seed, seconds: (now - start) / 1000 })
      start = now
      self.postMessage({ type: 'progress', done, total, configuration: r.configuration, fleet: r.fleet, seed: r.seed })
    })
    self.postMessage({ type: 'done', ...out, timings })
  } catch (error) {
    self.postMessage({ type: 'error', message: (error as Error).message })
  }
}
