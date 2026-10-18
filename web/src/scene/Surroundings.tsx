import { useLayoutEffect, useMemo } from 'react'
import { BoxGeometry, BufferGeometry, CylinderGeometry, MeshStandardMaterial, SphereGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { PALETTE } from './assets.ts'

// Décor seulement : le dégagement de trois cellules laisse libres tous les convoyeurs.
function grounds(width: number, depth: number) {
  const colors = PALETTE.site
  const batches = new Map<keyof typeof colors, BufferGeometry[]>()
  const put = (tone: keyof typeof colors, geometry: BufferGeometry, x: number, y: number, z: number) => {
    if (!batches.has(tone)) batches.set(tone, [])
    batches.get(tone)!.push(geometry.index ? geometry.toNonIndexed().translate(x, y, z) : geometry.translate(x, y, z))
    if (geometry.index) geometry.dispose()
  }
  const box = (tone: keyof typeof colors, x: number, y: number, z: number, w: number, h: number, d: number, rounded = false) =>
    put(tone, rounded ? new RoundedBoxGeometry(w, h, d, 2, Math.min(.12, h / 3, w / 3, d / 3)) : new BoxGeometry(w, h, d), x, y, z)
  const cylinder = (tone: keyof typeof colors, x: number, y: number, z: number, radius: number, h: number, wheel = false) => {
    const g = new CylinderGeometry(radius, radius, h, 12)
    if (wheel) g.rotateZ(Math.PI / 2)
    put(tone, g, x, y, z)
  }
  const half = Math.max(width / 2 + 3, 12), front = depth / 2 + 3
  // Un socle fin, sous le plateau ; tout objet en relief reste à l’extérieur.
  box('grass', 0, -.34, 5.75, half * 2 + 12, .48, depth + 31.5, true)
  box('asphalt', 0, -.075, front + 8.1, half * 2 + 3, .05, 12.6, true)
  box('paving', 0, -.01, front + .85, half * 2 + 3, .18, 1.7)
  box('curb', 0, .035, front + 1.75, half * 2 + 3, .25, .16)
  box('curb', 0, -.015, front + 14.5, half * 2 + 3, .15, .18)
  for (const sign of [-1, 1]) {
    box('paving', sign * (half + 1.3), -.035, -1, 1.6, .13, depth + 8)
    box('curb', sign * (half + 2.15), -.015, -1, .15, .17, depth + 8)
  }
  const slots = Math.floor((half * 2 - 8) / 2.7)
  const start = -(slots * 2.7) / 2
  for (let i = 0; i <= slots; i++) {
    const x = start + i * 2.7
    // Le chemin piéton est conservé au milieu du parking.
    if (Math.abs(x) < 2.8) continue
    box('paint', x, -.04, front + 4.8, .075, .012, 5)
    if (i < slots && Math.abs(x + 1.35) > 2.8) {
      box('curb', x + 1.35, .005, front + 2.5, 1.6, .12, .18, true)
      if (i % 3 === 0 || i === slots - 1) car(x + 1.35, front + 4.75, i % 2 === 0 ? 'car' : 'carLight')
    }
  }
  // L’axe central relie réellement le trottoir à l’îlot planté de l’autre côté.
  for (let z = front + 2.2; z < front + 14; z += 1) box('paint', 0, -.039, z, 2.4, .014, .48)
  for (let x = -half; x < half; x += 4) {
    if (Math.abs(x) > 3) box('paint', x, -.04, front + 10.8, 1.8, .012, .09)
  }
  for (const x of [-half + 1, half - 1]) {
    for (const z of [front + 1, -depth / 2 - 5]) lamp(x, z)
    for (const z of [-depth / 2, 0, depth / 2]) tree(Math.sign(x) * (half + 3.9), z, 1)
    tree(x, front + 16.8, 1.15)
  }
  for (const x of [-5.6, 5.6]) {
    box('curb', x, -.005, front + 16.7, 5.3, .19, 2.1, true)
    box('soil', x, .1, front + 16.7, 4.9, .025, 1.7, true)
    for (const dx of [-1.7, 0, 1.7]) crown(x + dx, .42, front + 16.7, .75, .45)
    bench(x, front + .75)
  }
  for (const x of [-1.7, 1.7]) {
    cylinder('metal', x, .4, front + 1, .09, .64)
    cylinder('lamp', x, .67, front + 1, .095, .075)
  }

  function car(x: number, z: number, tone: 'car' | 'carLight') {
    const first = new Map([...batches].map(([color, pieces]) => [color, pieces.length]))
    box('rubber', x, .35, z, 1.55, .21, 3.5, true)
    box(tone, x, .65, z, 1.72, .53, 3.7, true)
    box('glass', x, 1.02, z - .12, 1.41, .61, 1.91, true)
    box(tone, x, 1.34, z - .12, 1.43, .08, 1.73, true)
    box(tone, x, 1.02, z - .14, 1.47, .62, .09)
    for (const side of [-1, 1]) {
      box('metal', x, .47, z + side * 1.84, 1.4, .1, .08, true)
      for (const dx of [-.56, .56]) box(side === 1 ? 'lamp' : 'tail', x + dx, .73, z + side * 1.854, .31, .11, .035)
      for (const wheel of [-1.12, 1.12]) {
        cylinder('rubber', x + side * .82, .27, z + wheel, .27, .18, true)
        cylinder('metal', x + side * .92, .27, z + wheel, .14, .025, true)
      }
      box(tone, x + side * .9, 1.04, z + .55, .18, .12, .25, true)
    }
    // Même translation pour toute la voiture : le bas des pneus repose sur l’asphalte.
    for (const [color, pieces] of batches) for (let i = first.get(color) ?? 0; i < pieces.length; i++) pieces[i].translate(0, -.05, 0)
  }
  function lamp(x: number, z: number) {
    const rear = z < 0
    box('curb', x, rear ? .07 : .12, z, .58, rear ? .35 : .25, .58, true)
    box('metal', x, .27, z, .36, .06, .36)
    for (const dx of [-.12, .12]) for (const dz of [-.12, .12]) cylinder('metal', x + dx, .32, z + dz, .025, .04)
    cylinder('metal', x, 2.55, z, .075, 4.5)
    box('metal', x, 4.77, z + .55, .12, .12, 1.2, true)
    box('metal', x, 4.73, z + 1.12, .43, .14, .83, true)
    box('lamp', x, 4.65, z + 1.12, .34, .025, .68, true)
  }
  function crown(x: number, y: number, z: number, r: number, tall: number) {
    put('leaves', new SphereGeometry(r, 10, 7).scale(1, tall, .9), x, y, z)
  }
  function tree(x: number, z: number, scale: number) {
    cylinder('curb', x, -.015, z, 1.25, .17)
    cylinder('soil', x, .075, z, 1.12, .02)
    cylinder('wood', x, 1.25 * scale, z, .14, 2.4 * scale)
    crown(x, 3.25 * scale, z, 1.45 * scale, 1.2)
    crown(x - .6, 2.9 * scale, z + .3, .9 * scale, 1)
    crown(x + .55, 3.3 * scale, z - .25, .85 * scale, 1)
  }
  function bench(x: number, z: number) {
    for (const dx of [-.85, .85]) {
      box('metal', x + dx, .32, z, .09, .46, .52)
      box('metal', x + dx, .65, z - .25, .09, .72, .07)
    }
    for (const dz of [-.2, 0, .2]) box('wood', x, .58, z + dz, 2.2, .075, .16, true)
    for (const y of [.8, 1]) box('wood', x, y, z - .25, 2.2, .14, .065, true)
  }
  return [...batches].map(([tone, pieces]) => {
    const geometry = mergeGeometries(pieces)!
    for (const p of pieces) p.dispose()
    const material = new MeshStandardMaterial({ color: colors[tone], roughness: tone === 'glass' ? .28 : .85,
      metalness: tone === 'metal' ? .45 : 0, emissive: tone === 'lamp' ? colors.lamp : '#000000', emissiveIntensity: .25 })
    return { tone, geometry, material }
  })
}

export function Surroundings({ width, depth }: { width: number; depth: number }) {
  const parts = useMemo(() => grounds(width, depth), [width, depth])
  useLayoutEffect(() => () => {
    for (const p of parts) { p.geometry.dispose(); p.material.dispose() }
  }, [parts])
  return <group name="surroundings" userData={{ width, depth }}>
    {parts.map((p) => <mesh key={p.tone} name={`site-${p.tone}`} geometry={p.geometry} material={p.material} receiveShadow />)}
  </group>
}
