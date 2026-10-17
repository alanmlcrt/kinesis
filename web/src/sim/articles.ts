import type { Layout } from './layout.ts'

// Catalogue d’exemple : classes ABC illustratives, sans historique de demande calibré.
export const ARTICLES = [
  { id: 'BOX', name: 'Boîtes', shape: 'box', abc: 'A' },
  { id: 'CAN', name: 'Pièces cylindriques', shape: 'cylinder', abc: 'A' },
  { id: 'BOTTLE', name: 'Flacons', shape: 'bottle', abc: 'B' },
  { id: 'PACK', name: 'Paquets', shape: 'pack', abc: 'C' },
] as const

// Répartit les bacs sur les références de la demande (référence 0 = la plus demandée) ; ARTICLES ne donne que les formes.
export function assignArticles(layout: Layout, bins: { column: number; level: number }[], seed: number, references: number): number[] {
  const articles = bins.map((_, i) => Math.floor(i * references / bins.length))
  if (layout.storage === 'by-article') return articles
  if (layout.storage === 'random') {
    // Graine indépendante : le rangement des articles ne change ni la flotte ni ses missions.
    let rng = (seed ^ 0x9e3779b9) >>> 0
    for (let i = articles.length - 1; i > 0; i--) {
      rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5
      const j = (rng >>> 0) % (i + 1)
      ;[articles[i], articles[j]] = [articles[j], articles[i]]
    }
    return articles
  }
  const outputs = layout.stations.filter((s) => s.kind !== 'inbound')
  const stations = outputs.length ? outputs : layout.stations
  const costs = bins.map((b) => {
    const p = layout.racks[b.column]
    return Math.min(...stations.map((s) => Math.abs(p.x - s.x) + Math.abs(p.z - s.z))) +
      (layout.profile === 'autostore' ? layout.levels - b.level : b.level)
  })
  const ranked = bins.map((_, i) => i).sort((a, b) => costs[a] - costs[b] || a - b)
  const placed = [...articles]
  ranked.forEach((slot, i) => { placed[slot] = articles[i] })
  return placed
}
