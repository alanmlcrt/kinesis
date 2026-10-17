// Échelle séquentielle viridis (perceptuellement uniforme, lisible par les daltoniens) : temps perdu (coupe, scène).
export const VIRIDIS = ['#440154', '#472d7b', '#3b528b', '#2c728e', '#21918c', '#28ae80', '#5ec962', '#addc30', '#fde725']
// Rang de popularité des références (schémas, scène) : teinte unique, de foncé (référence 1, la plus demandée)
// à clair (la dernière) ; luminance monotone, lisible par les daltoniens, distincte de viridis présent dans la même scène.
export const POPULARITY = ['#6b3d1c', '#8f5a2c', '#b07a43', '#cc9d66', '#e2c193', '#f1e2c8']
const stops = (hex: readonly string[]) => hex.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)))
const VIRIDIS_STOPS = stops(VIRIDIS), POPULARITY_STOPS = stops(POPULARITY)

function ramp(s: number[][], t: number, out: Uint8Array | Uint8ClampedArray | number[], o: number): void {
  const f = Math.max(0, Math.min(1, t)) * (s.length - 1), i = Math.min(s.length - 2, Math.floor(f)), k = f - i
  for (let c = 0; c < 3; c++) out[o + c] = s[i][c] + (s[i + 1][c] - s[i][c]) * k
}
export const viridis = (t: number, out: Uint8Array | Uint8ClampedArray | number[], o: number) => ramp(VIRIDIS_STOPS, t, out, o)

// Couleur d'une référence (0 = la plus demandée). Calculée au montage, jamais par image.
export function referenceColor(reference: number, references: number): string {
  const rgb = [0, 0, 0]
  ramp(POPULARITY_STOPS, references > 1 ? reference / (references - 1) : 0, rgb, 0)
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
}
