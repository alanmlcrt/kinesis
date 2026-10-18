import { BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GEOMETRY } from '../sim/geometry.ts'
import { ARTICLES } from '../sim/articles.ts'
import type { FlowPort } from '../sim/flow.ts'

// Assets locaux : aucune requête réseau, et une géométrie partagée par matériau.
export const PALETTE = {
  shell: '#e2e5e7', rubber: '#20262c', steel: '#a8b3be', rack: '#65717c',
  bin: '#7395a7', rim: '#a0bac7', accent: '#235f8c', floor: '#d5dde2',
  background: '#f1f4f6', sky: '#f6f8fa', ground: '#7d8b97', cell: '#aebbc5', section: '#8597a5',
  carton: '#caa366', contents: '#ffffff',
  site: {
    grass: '#b1bca3', asphalt: '#818c90', paving: '#d9dcd5', curb: '#c4cbc5',
    paint: '#eeeeda', car: '#627c8b', carLight: '#dce0dd', rubber: '#303b40',
    glass: '#506771', metal: '#526268', lamp: '#fff0c9', tail: '#a97667',
    wood: '#a08e71', leaves: '#799373', soil: '#8d8e78',
  },
}

function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, radius = 0) {
  // Les très petits détails n'ont pas besoin de centaines de triangles de chanfrein.
  const g = radius >= .012 ? new RoundedBoxGeometry(w, h, d, radius >= .04 ? 2 : 1, radius)
    : new BoxGeometry(w, h, d).toNonIndexed()
  return g.translate(x, y, z)
}

function cylinder(radius: number, length: number, x: number, y: number, z: number, axis: 'x' | 'y' = 'y') {
  const g = new CylinderGeometry(radius, radius, length, 16).toNonIndexed()
  if (axis === 'x') g.rotateZ(Math.PI / 2)
  return g.translate(x, y, z)
}

function merge(parts: BufferGeometry[]) {
  const g = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  g.computeBoundingSphere()
  return g
}

function part(geometry: BufferGeometry, color: string, roughness: number, metalness = 0) {
  return { geometry, material: new MeshStandardMaterial({ color, roughness, metalness }) }
}

function identification(label: string, barcode = true) {
  const canvas = document.createElement('canvas')
  canvas.width = 512; canvas.height = 128
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = PALETTE.shell; ctx.fillRect(0, 0, 512, 128)
  ctx.fillStyle = PALETTE.rubber
  ctx.font = `bold ${barcode ? 30 : 64}px system-ui`; ctx.fillText(label, 20, barcode ? 42 : 88)
  // Motif d'identification décoratif, sans identifiant métier fictif.
  for (let x = 20, i = 0; barcode && x < 480; i++) {
    const width = 2 + (i * 7 % 5)
    ctx.fillRect(x, 58, width, 50); x += width + 3 + i % 3
  }
  const map = new CanvasTexture(canvas); map.colorSpace = SRGBColorSpace; map.anisotropy = 4
  return new MeshStandardMaterial({ map, roughness: .72 })
}

export const robotParts = (() => {
  const shell = [box(.64, .24, .65, 0, .035, 0, .055)]
  const dark = [box(.67, .10, .68, 0, -.115, 0, .025), box(.46, .025, .46, 0, .166, 0, .012)]
  const metal = [box(.06, .035, .51, -.19, .21), box(.06, .035, .51, .19, .21)]
  const light = [box(.27, .018, .009, 0, .048, .327, .004)]
  // Roues motrices, moyeux, capteurs, pare-chocs et guides de préhension.
  for (const x of [-.305, .305]) for (const z of [-.22, .22]) {
    dark.push(cylinder(.094, .065, x, -.10, z, 'x'))
    metal.push(cylinder(.042, .069, x, -.10, z, 'x'))
    shell.push(box(.055, .14, .13, x, .01, z, .015))
  }
  for (const z of [-.332, .332]) {
    dark.push(box(.34, .036, .02, 0, -.057, z, .01))
    dark.push(box(.075, .038, .014, -.22, .07, z, .009), box(.075, .038, .014, .22, .07, z, .009))
  }
  for (const x of [-.322, .322]) for (let z = -.10; z <= .10; z += .04) {
    dark.push(box(.008, .012, .026, x, .025, z))
  }
  metal.push(cylinder(.055, .018, 0, .194, -.10))
  dark.push(cylinder(.037, .028, 0, .205, -.10))
  const label = new PlaneGeometry(.20, .05).rotateX(-Math.PI / 2).translate(0, .183, .16)
  return [part(merge(shell), PALETTE.shell, .32), part(merge(dark), PALETTE.rubber, .72),
    part(merge(metal), PALETTE.steel, .29, .75), part(merge(light), PALETTE.accent, .28),
    { geometry: label, material: identification('KINESIS') }]
})()

export const binParts = (() => {
  // Bac réellement creux : fond, parois, poignées traversantes et lèvre empilable.
  const walls = [box(.62, .035, .67, 0, -.205, 0, .009)]
  const ribs: BufferGeometry[] = []
  for (const x of [-.305, .305]) walls.push(box(.035, .40, .65, x, .012, 0, .009))
  for (const z of [-.332, .332]) {
    walls.push(box(.59, .235, .035, 0, -.07, z, .008))
    walls.push(box(.59, .055, .035, 0, .193, z, .009))
    for (const x of [-.21, .21]) walls.push(box(.17, .10, .035, x, .115, z, .007))
    ribs.push(box(.65, .028, .055, 0, .218, z, .008))
    for (const x of [-.25, -.13, .13, .25]) ribs.push(box(.018, .32, .018, x, -.025, z * 1.055, .004))
    ribs.push(box(.13, .045, .003, 0, -.095, z * 1.06))
  }
  for (const x of [-.305, .305]) {
    ribs.push(box(.055, .028, .65, x, .218, 0, .008))
    for (const z of [-.24, -.12, 0, .12, .24]) ribs.push(box(.018, .32, .018, x * 1.07, -.025, z, .004))
  }
  const labels = [new PlaneGeometry(.15, .045).toNonIndexed().translate(0, -.095, .354),
    new PlaneGeometry(.15, .045).toNonIndexed().rotateY(Math.PI).translate(0, -.095, -.354)]
  return [part(merge(walls), PALETTE.bin, .58), part(merge(ribs), PALETTE.rim, .43),
    { geometry: merge(labels), material: identification('BAC / BIN') }]
})()

export const articleParts = ARTICLES.map((article, i) => {
  const items: BufferGeometry[] = []
  for (const [x, z] of [[-.14, -.13], [.14, -.13], [0, .16]]) {
    if (article.shape === 'cylinder') items.push(cylinder(.095, .38, x, .0025, z))
    else if (article.shape === 'bottle') items.push(cylinder(.085, .28, x, -.0475, z), cylinder(.04, .09, x, .1375, z))
    else if (article.shape === 'pack') items.push(box(.23, .35, .24, x, -.0125, z, .025))
    else items.push(box(.22, .38, .24, x, .0025, z, .012))
  }
  // Blanc : la couleur de la référence (rang de popularité) est posée par instance.
  return part(merge(items), PALETTE.contents, .75)
})

export const transferLiftParts = [part(box(.64, .025, .66), PALETTE.steel, .35, .65),
  part(box(.08, 1, .08, 0, .5), PALETTE.steel, .35, .65)]

export function rackParts(height: number, levels: number, spacing: number) {
  const uprights: BufferGeometry[] = [], shelves: BufferGeometry[] = [], fittings: BufferGeometry[] = []
  // Profils pliés en C, pieds ancrés et dents des rails : pas de piliers pleins.
  // Montants : guides de l'allée de grimpe, puis bords extérieurs des deux rayonnages face à face.
  const outer = GEOMETRY.stockOffsetX + GEOMETRY.guideOffset
  for (const x of [-outer, -GEOMETRY.guideOffset, GEOMETRY.guideOffset, outer]) for (const z of [-GEOMETRY.guideOffset, GEOMETRY.guideOffset]) {
    uprights.push(box(.075, height, .024, x, height / 2, z))
    for (const dx of [-.032, .032]) uprights.push(box(.012, height, .07, x + dx, height / 2, z + .028))
    fittings.push(box(.18, .035, .17, x, .02, z, .008))
    for (const dz of [-.055, .055]) fittings.push(cylinder(.014, .015, x, .045, z + dz))
    if (Math.abs(x) < 1) for (let y = .22; y < height; y += .14) fittings.push(box(.055, .025, .025, x, y, z - .026))
  }
  for (let level = 1; level <= levels; level++) {
    const y = level * spacing + GEOMETRY.shelfOffsetY
    for (const side of [-1, 1]) {
      const cx = side * GEOMETRY.stockOffsetX
      shelves.push(box(.86, .045, .9, cx, y, 0))
      for (const z of [-.43, .43]) shelves.push(box(.86, .12, .035, cx, y - .05, z))
      for (const z of [-.25, .25]) fittings.push(box(.82, .025, .045, cx, y + .035, z))
    }
    for (const z of [-.47, .47]) uprights.push(box(2 * outer, .09, .06, 0, y - .11, z))
  }
  for (const z of [-.47, .47]) uprights.push(box(2 * outer + .06, .10, .07, 0, height, z))
  return [part(merge(uprights), PALETTE.rack, .42, .65), part(merge(shelves), PALETTE.rack, .57, .5),
    part(merge(fittings), PALETTE.steel, .35, .78)]
}

export const stationParts = (() => {
  // Le pad reste sous les roues ; les rouleaux sont latéraux, hors de l'enveloppe du robot.
  const body = [box(.92, .003, .92, 0, .0015, 0)]
  const rollers: BufferGeometry[] = []
  for (const x of [-.43, .43]) body.push(box(.035, .09, .88, x, .075, 0, .008))
  for (const x of [-.395, .395]) for (let z = -.35; z <= .35; z += .1) rollers.push(cylinder(.023, .05, x, .055, z, 'x'))
  return [part(merge(body), PALETTE.accent, .4, .35), part(merge(rollers), PALETTE.steel, .3, .8)]
})()

// Stations compactes : poteaux aux coins, équipements au-dessus du robot chargé.
// Leur emprise reste dans la cellule de station ; les quatre approches restent libres.
export const receivingParts = (() => {
  const frame: BufferGeometry[] = [], rollers: BufferGeometry[] = []
  for (const x of [-.435, .435]) for (const z of [-.435, .435]) {
    frame.push(box(.07, 1.6, .07, x, .8, z), box(.12, .025, .12, x, .0125, z))
  }
  for (const x of [-.435, .435]) frame.push(box(.065, .12, .94, x, 1.08))
  for (const z of [-.435, .435]) frame.push(box(.94, .065, .065, 0, 1.57, z))
  for (const x of [-.435, .435]) for (let z = -.35; z <= .35; z += .1) rollers.push(cylinder(.024, .08, x, 1.08, z, 'x'))
  frame.push(box(.84, .045, .38, 0, 1.635, -.12))
  const feed = [box(.33, .27, .30, -.205, 1.7925, -.12, .015),
    box(.33, .21, .30, .205, 1.7625, -.12, .015)]
  const sign = new PlaneGeometry(.76, .19).toNonIndexed().translate(0, 1.55, .472)
  return [part(merge(frame), PALETTE.rack, .45, .65), part(merge(rollers), PALETTE.steel, .32, .75),
    part(merge(feed), PALETTE.carton, .8), { geometry: sign, material: identification('ENTRÉE', false) }]
})()

export const dispatchParts = (() => {
  const frame: BufferGeometry[] = [], worktop: BufferGeometry[] = []
  for (const x of [-.435, .435]) for (const z of [-.435, .435]) {
    frame.push(box(.07, 1.1, .07, x, .55, z), box(.12, .025, .12, x, .0125, z))
  }
  // Ouverture centrale : la caisse peut monter sur le plateau élévateur du robot.
  for (const x of [-.44, .44]) worktop.push(box(.10, .065, .94, x, 1.065, 0, .012))
  for (const z of [-.435, .435]) worktop.push(box(.78, .065, .10, 0, 1.065, z, .012))
  frame.push(box(.07, .76, .07, .435, 1.48, -.28), box(.07, .76, .07, -.435, 1.48, -.28))
  frame.push(box(.94, .045, .07, 0, 1.82, -.28))
  // Carton ouvert de collecte et petit terminal de prélèvement.
  const carton = [box(.46, .025, .40, -.16, 1.115, .05)]
  for (const x of [-.375, .055]) carton.push(box(.025, .21, .40, x, 1.23, .05))
  for (const z of [-.14, .24]) carton.push(box(.46, .21, .025, -.16, 1.23, z))
  frame.push(box(.08, .26, .07, .425, 1.31, -.28, .012))
  const screen = box(.06, .20, .009, .425, 1.31, -.239)
  const sign = new PlaneGeometry(.76, .19).toNonIndexed().translate(0, 1.77, -.238)
  return [part(merge(frame), PALETTE.rack, .45, .65), part(merge(worktop), PALETTE.shell, .55),
    part(merge(carton).scale(.2, 1, 1).translate(.44, 0, 0), PALETTE.carton, .8), part(screen, PALETTE.accent, .4),
    { geometry: sign, material: identification('SORTIE', false) }]
})()

export function conveyorParts(ports: FlowPort[], width: number, depth: number, surface: number) {
  const frames: BufferGeometry[] = [], rollers: BufferGeometry[] = [], arrows: BufferGeometry[] = []
  const bed = GEOMETRY.stationBinY + GEOMETRY.binBottomY
  for (const p of ports) {
    const angle = Math.atan2(p.dx, p.dz)
    const place = (g: BufferGeometry) => g.rotateY(angle).translate(p.cell % width - width / 2 + .5, surface, Math.floor(p.cell / width) - depth / 2 + .5)
    const length = p.length - .42, center = (p.length + .42) / 2
    for (const x of [-.42, .42]) frames.push(place(box(.055, .12, length, x, bed - .06, center)))
    frames.push(place(box(.78, .035, length, 0, bed - .08, center)))
    for (let z = .52; z <= p.length - .05; z += .18) rollers.push(place(cylinder(.027, .76, 0, bed - .027, z, 'x')))
    // Les pieds sont hors de l’entrepôt : le tapis surplombe les approches sans les bloquer.
    for (const z of [p.length - 1, p.length - .2]) for (const x of [-.34, .34]) {
      const height = surface + bed - .08
      frames.push(place(box(.065, height, .065, x, height / 2 - surface, z)))
    }
    const direction = p.kind === 'inbound' ? -1 : 1
    for (const z of [1.1, p.length - .7]) for (const side of [-1, 1]) {
      const mark = box(.025, .008, .24).rotateY(-side * direction * Math.PI / 4).translate(side * .08, bed + .005, z)
      arrows.push(place(mark))
    }
  }
  return [part(merge(frames), PALETTE.rack, .5, .65), part(merge(rollers), PALETTE.steel, .3, .75), part(merge(arrows), PALETTE.accent, .5)]
}
