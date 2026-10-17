import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

export async function checkStations({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  try {
    await page.goto(PAGE.replace('#simulation', '#concevoir'))
    const charge = page.getByRole('button', { name: 'Charger l’entrepôt', exact: true })
    const discharge = page.getByRole('button', { name: 'Décharger les articles', exact: true })
    assert.equal(await page.getByRole('button', { name: 'Travée', exact: true }).getAttribute('aria-pressed'), 'true')
    await charge.waitFor({ state: 'visible' })
    await discharge.waitFor({ state: 'visible' })
    await charge.click()
    assert.equal(await page.getByRole('button', { name: 'Station', exact: true }).getAttribute('aria-pressed'), 'true')
    await page.locator('[data-cell="0,0"]').click()
    assert.equal(await page.locator('.plan-station text').filter({ hasText: /^E$/ }).count(), 2)
    await page.getByRole('button', { name: 'Annuler la modification' }).click()
    assert.equal(await page.locator('.plan-station text').filter({ hasText: /^E$/ }).count(), 1)
    await charge.focus()
    await page.keyboard.press('Enter')
    await page.locator('[data-cell="0,0"]').click()
    await discharge.click()
    await page.locator('[data-cell="2,0"]').click()
    await page.screenshot({ path: fileURLToPath(new URL('./stations-editor.png', import.meta.url)), fullPage: true })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('group', { name: 'Type de station' }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: fileURLToPath(new URL('./stations-editor-mobile.png', import.meta.url)) })
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.getByRole('button', { name: 'Appliquer le plan' }).click()
    await page.waitForFunction(() => window.kinesis?.sim.stations.length === 6)
    await page.reload()
    await page.waitForFunction(() => window.kinesis?.sim.stations.length === 6)
    const report = await page.evaluate(() => {
      const { sim, geometry: g } = window.kinesis, { scene } = window.kinesisView
      const clearance = g.robotCenterY + g.carriedBinOffsetY + g.binTopY
      const counts = {}
      for (const [name, kind, parts] of [['receiving', 'inbound', 4], ['dispatch', 'outbound', 5]]) {
        const stations = sim.layout.stations.filter((p) => (p.kind ?? 'outbound') === kind)
        counts[kind] = stations.length
        for (let j = 0; j < parts; j++) {
          const mesh = scene.getObjectByName(`${name}-${j}`)
          if (!mesh || mesh.count !== stations.length) throw new Error('Modèle de station absent ou dupliqué')
          mesh.geometry.computeBoundingBox()
          const b = mesh.geometry.boundingBox
          if (b.min.x < -.50001 || b.max.x > .50001 || b.min.z < -.50001 || b.max.z > .50001) throw new Error('Station hors de sa cellule')
          const p = mesh.geometry.getAttribute('position')
          for (let i = 0; i < p.count; i += 3) {
            const min = (axis) => Math.min(p[axis](i), p[axis](i + 1), p[axis](i + 2))
            const max = (axis) => Math.max(p[axis](i), p[axis](i + 1), p[axis](i + 2))
            if (min('getY') < clearance && max('getY') > .03 &&
                min('getX') < g.robotHalfWidth && max('getX') > -g.robotHalfWidth &&
                min('getZ') < g.binHalfDepth && max('getZ') > -g.binHalfDepth) throw new Error('Station intersectant le robot chargé')
          }
          for (const [i, station] of stations.entries()) {
            const a = mesh.instanceMatrix.array, offset = i * 16
            if (Math.abs(a[offset + 12] - (station.x - sim.width / 2 + .5)) > 1e-5 ||
                Math.abs(a[offset + 14] - (station.z - sim.depth / 2 + .5)) > 1e-5) throw new Error('Modèle différent du plan')
          }
        }
      }
      return { counts, clearance }
    })
    assert.deepEqual(report.counts, { inbound: 2, outbound: 4 })
    const closeup = async (kind, path) => {
      await page.evaluate((kind) => {
        const { sim } = window.kinesis, p = sim.layout.stations.find((p) => p.z === 0 && (p.kind ?? 'outbound') === kind)
        const { camera, controls, size } = window.kinesisView.get()
        const x = p.x - sim.width / 2 + .5, z = p.z - sim.depth / 2 + .5
        controls.minDistance = .5
        const distance = size.width < 500 ? 1.8 : 1
        camera.position.set(x + 1.9 * distance, .8 + 1.5 * distance, z + 2.5 * distance); controls.target.set(x, .8, z); controls.update()
      }, kind)
      await page.waitForTimeout(100)
      await page.screenshot({ path: fileURLToPath(new URL(path, import.meta.url)) })
    }
    await closeup('inbound', './station-receiving.png')
    await closeup('outbound', './station-dispatch.png')
    await page.setViewportSize({ width: 390, height: 844 })
    for (const title of ['Inspecter un robot', 'Courbes en direct', 'Où ça bloque']) {
      const summary = page.locator('summary').filter({ hasText: title })
      if (await summary.count() && await summary.evaluate((s) => s.parentElement.open)) await summary.click()
    }
    await closeup('inbound', './station-receiving-mobile.png')
    await closeup('outbound', './station-dispatch-mobile.png')
    await page.setViewportSize({ width: 1280, height: 800 })
    const resources = []
    for (let i = 0; i < 3; i++) {
      await page.locator('#tab-concevoir').click()
      await page.locator('.regular-settings > summary').click()
      await page.getByLabel('Stations', { exact: true }).fill('4')
      await page.locator('[data-preset="skypod-dense"]').click()
      await page.getByRole('button', { name: 'Appliquer le plan' }).click()
      await page.waitForFunction(() => window.kinesis?.sim.stations.length === 4 && window.kinesisView.scene.getObjectByName('receiving-0')?.count === 1)
      await page.locator('#tab-concevoir').click()
      await page.getByRole('button', { name: 'Station', exact: true }).click()
      await charge.click()
      await page.locator('[data-cell="0,0"]').click()
      await page.getByRole('button', { name: 'Appliquer le plan' }).click()
      await page.waitForFunction(() => window.kinesis?.sim.stations.length === 5 && window.kinesisView.scene.getObjectByName('receiving-0')?.count === 2)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      resources.push(await page.evaluate(() => {
        const { geometries, textures } = window.kinesisView.gl.info.memory
        return [geometries, textures]
      }))
    }
    assert.deepEqual(resources[0], resources[1], 'Ressources de station accumulées')
    assert.deepEqual(resources[1], resources[2], 'Ressources de station accumulées')
    report.resources = resources[2]
    assert.deepEqual(errors, [])
    return report
  } finally { await page.close() }
}
