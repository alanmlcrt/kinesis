import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { resetPlan, usePlan } from './plans.mjs'

export async function checkSurroundings({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const errors = []
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  try {
    await page.goto(PAGE)
    await page.waitForFunction(() => !!window.kinesis).catch((error) => { throw new Error(`${error.message}; ${errors.join('; ')}`) })
    await resetPlan(page)
    const inspect = () => page.evaluate(() => {
      const { scene, gl } = window.kinesisView, { sim } = window.kinesis
      const groups = []
      scene.traverse((o) => { if (o.name === 'surroundings') groups.push(o) })
      if (groups.length !== 1) throw new Error('Abords absents ou dupliqués')
      const group = groups[0]
      if (group.userData.width !== sim.width || group.userData.depth !== sim.depth) throw new Error('Abords non redimensionnés')
      let triangles = 0
      for (const mesh of group.children) {
        const points = mesh.geometry.attributes.position
        for (let i = 0; i < points.count; i++) {
          const x = points.getX(i), y = points.getY(i), z = points.getZ(i)
          if (![x, y, z].every(Number.isFinite)) throw new Error('Sommet invalide dans les abords')
        }
        // Les AABB des triangles couvrent aussi les faces sans sommet dans le plateau.
        if (mesh.name !== 'site-grass') for (let i = 0; i < points.count; i += 3) {
          const xs = [0, 1, 2].map((j) => points.getX(i + j)), zs = [0, 1, 2].map((j) => points.getZ(i + j))
          if (Math.max(...xs) > -sim.width / 2 - 2.99 && Math.min(...xs) < sim.width / 2 + 2.99 &&
            Math.max(...zs) > -sim.depth / 2 - 2.99 && Math.min(...zs) < sim.depth / 2 + 2.99)
            throw new Error(`Décor dans le dégagement des convoyeurs : ${mesh.name}`)
          triangles++
        }
      }
      return { pieces: group.children.length, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, triangles }
    })
    const initial = await inspect()
    assert.equal(initial.pieces, 15)
    await page.locator('.congestion summary').click()
    await page.screenshot({ path: fileURLToPath(new URL('./surroundings-desktop.png', import.meta.url)) })
    // Une vue rapprochée inspecte les assemblages réels des voitures et lampadaires.
    await page.evaluate(() => {
      const view = window.kinesisView.get(), front = window.kinesis.sim.depth / 2 + 3
      view.controls.target.set(8, 1, front + 5)
      view.camera.position.set(19, 12, front + 19)
      view.controls.update()
    })
    await page.waitForTimeout(350)
    await page.screenshot({ path: fileURLToPath(new URL('./surroundings-detail.png', import.meta.url)) })
    const resourceSamples = []
    for (const [width, depth] of [[16, 16], [80, 64], [16, 16], [80, 64], [16, 16]]) {
      await page.locator('#tab-concevoir').click()
      await usePlan(page, 'skypod-flow', width, depth)
      await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
      await page.waitForFunction(([w, d]) => window.kinesis.sim.width === w && window.kinesis.sim.depth === d, [width, depth])
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const snapshot = await inspect()
      if (width === 16) resourceSamples.push(snapshot)
    }
    for (const snapshot of resourceSamples) assert.deepEqual(snapshot, resourceSamples[0], 'Ressources GPU non stables après redimensionnement')
    await resetPlan(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.reload()
    await page.waitForFunction(() => !!window.kinesis)
    assert.equal(await page.locator('.congestion').getAttribute('open'), null)
    await page.waitForTimeout(250)
    await inspect()
    await page.screenshot({ path: fileURLToPath(new URL('./surroundings-mobile.png', import.meta.url)) })
    assert.deepEqual(errors, [])
    return { ...initial, replacements: 5, errors }
  } finally { await page.close() }
}
