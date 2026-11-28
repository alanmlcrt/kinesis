import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { ARTICLES } from '../src/sim/articles.ts'
import { referenceColor } from '../src/colors.ts'
import { setFleet } from './plans.mjs'

export async function checkArticles({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) })
  try {
    await page.goto(PAGE.replace('#simulation', '#concevoir'))
    const fleetSlider = page.getByRole('slider', { name: 'Nombre de robots', exact: true })
    const initialRobots = await fleetSlider.inputValue()
    assert.equal(await page.locator('#edit-robots').count(), 0)
    const robotValue = page.locator('#fleet-value')
    await fleetSlider.focus()
    await page.keyboard.press('Home')
    assert.equal(await robotValue.innerText(), '1 robot')
    await page.keyboard.press('ArrowRight')
    assert.equal(await robotValue.innerText(), '2 robots')
    await page.keyboard.press('End')
    assert.equal(await fleetSlider.inputValue(), await fleetSlider.getAttribute('max'))
    await fleetSlider.press('ArrowRight')
    assert.equal(await fleetSlider.inputValue(), await fleetSlider.getAttribute('max'))
    await setFleet(page, 17)
    assert.equal(await fleetSlider.inputValue(), '17')
    assert.equal(await robotValue.innerText(), '17 robots')
    await fleetSlider.click()
    assert.equal(await robotValue.innerText(), `${await fleetSlider.inputValue()} robots`)
    await fleetSlider.press('End')
    await page.locator('[data-preset="skypod-dense"]').click()
    assert.equal(await robotValue.innerText(), `${await fleetSlider.inputValue()} robots`, 'flotte non ramenée à la capacité du nouveau plan')
    assert.equal(await fleetSlider.inputValue(), await fleetSlider.getAttribute('max'))
    await page.reload()
    await setFleet(page, Number(initialRobots))
    await page.locator('.fleet-card').screenshot({ path: fileURLToPath(new URL('./fleet-slider-desktop.png', import.meta.url)) })
    const rangement = page.getByRole('group', { name: 'Rangement', exact: true })
    assert.equal(await rangement.getByRole('radio').count(), 4)
    assert.equal(await page.getByText('Rangement initial', { exact: true }).count(), 0)
    // Schémas : référence 1 à 4, couleur = rang de popularité (même échelle que la scène), plus de lettres A-D.
    const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`
    const cells = await page.locator('.storage-cell:not(.empty)').evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.style.backgroundColor]))
    for (const [ref, color] of cells) assert.equal(color, rgb(referenceColor(Number(ref) - 1, 4)), `couleur du schéma, référence ${ref}`)
    assert.equal(await page.locator('.storage-card .article-swatch').count(), 0)
    assert.equal(await page.locator('.storage-option').filter({ has: page.locator('[value="abc"]') }).locator('.storage-grid').innerText().then((text) => text.replace(/\s/g, '')), '4444333322221111')
    assert.equal(/\b[ABCD]\b|Boîtes|Flacons/.test(await page.locator('.storage-card').innerText()), false, 'lettres A-D ou noms fixes encore affichés')
    await page.getByText(/référence 1 = la plus demandée/).waitFor()
    assert.deepEqual(await page.locator('#storage-key .scale > span').allTextContents(), ['Réf. 1', '', 'Réf. 20'])
    await rangement.getByRole('radio', { name: 'Aléatoire', exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('[name="storage"][value="near-station"]').isChecked(), true)
    await page.locator('.storage-help summary').click()
    await page.getByText(/une caisse entrante reprend la référence et l’emplacement/).waitFor()
    await page.setViewportSize({ width: 1280, height: 1600 })
    await page.locator('.storage-card').scrollIntoViewIfNeeded()
    await page.locator('.storage-card').screenshot({ path: fileURLToPath(new URL('./storage-desktop.png', import.meta.url)) })
    await page.locator('.storage-help summary').click()
    await page.setViewportSize({ width: 1280, height: 800 })
    const layouts = []
    for (const storage of ['random', 'by-article', 'abc']) {
      await page.locator('#tab-concevoir').click()
      await page.locator(`[name="storage"][value="${storage}"]`).check()
      await page.getByRole('button', { name: 'Appliquer le plan' }).click()
      await page.waitForFunction((storage) => window.kinesis?.sim.layout.storage === storage, storage)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const articles = await page.evaluate(() => {
        const { sim, articleMeshes, articleBins, bins } = window.kinesis
        for (const [type, mesh] of articleMeshes.entries()) {
          if (mesh.count !== articleBins[type].length) throw new Error('Groupe d’articles incomplet')
          for (const [slot, id] of articleBins[type].entries()) {
            if (sim.bins[id].article % articleMeshes.length !== type) throw new Error('Bac non conforme à sa référence')
            for (let j = 0; j < 16; j++) if (mesh.instanceMatrix.array[slot * 16 + j] !== bins.instanceMatrix.array[id * 16 + j]) throw new Error('Article désynchronisé')
          }
        }
        return sim.bins.map((b) => b.article)
      })
      layouts.push(articles)
      await shot(`articles-${storage}`)
      if (storage === 'random') {
        const distance = () => page.evaluate(() => {
          const { camera, controls } = window.kinesisView.get()
          return camera.position.distanceTo(controls.target)
        })
        const overview = await distance()
        await page.getByRole('button', { name: 'Voir un bac' }).click()
        await page.locator('.panel [role="status"]').filter({ hasText: /Réf\. \d+/ }).waitFor()
        assert.ok(await distance() < overview / 2)
        await shot('articles-detail')
        await page.setViewportSize({ width: 390, height: 844 })
        await shot('articles-detail-mobile')
        await page.setViewportSize({ width: 1280, height: 800 })
        await page.getByRole('button', { name: 'Vue générale' }).click()
        await page.waitForFunction((d) => {
          const { camera, controls } = window.kinesisView.get()
          return Math.abs(camera.position.distanceTo(controls.target) - d) < .01
        }, overview)
      }
    }
    assert.ok(layouts[1].every((a, i) => !i || a >= layouts[1][i - 1]))
    assert.notDeepEqual(layouts[0], layouts[1])
    assert.notDeepEqual(layouts[1], layouts[2])
    await page.reload()
    await page.waitForFunction(() => window.kinesis?.sim.layout.storage === 'abc')
    assert.deepEqual(await page.evaluate(() => window.kinesis.sim.bins.map((b) => b.article)), layouts[2])
    if (await page.getByRole('button', { name: 'Pause', exact: true }).count()) await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.getByRole('button', { name: '10×', exact: true }).click()
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(() => {
      const r = window.kinesis.sim.robots.find((r) => r.phase === 'service' && r.progress < 5)
      if (!r) return false
      window.articleTransferRobot = r.id
      const pause = [...document.querySelectorAll('.panel button')].find((b) => b.textContent === 'Pause')
      if (!pause) return false
      pause.click()
      return true
    }, null, { timeout: 30000, polling: 'raf' })
    await page.getByRole('button', { name: '1×', exact: true }).click()
    const id = await page.evaluate(() => window.articleTransferRobot)
    const inspector = page.locator('.robot-inspector > summary')
    if (!await inspector.evaluate((s) => s.parentElement.open)) await inspector.click()
    await page.locator('[name="inspect-robot"]').selectOption(String(id))
    await page.evaluate((id) => {
      const r = window.kinesis.sim.robots[id], { camera, controls } = window.kinesisView.get()
      const x = r.x - window.kinesis.sim.width / 2 + .5, z = r.z - window.kinesis.sim.depth / 2 + .5
      controls.minDistance = .5
      camera.position.set(x + 2, 2.4, z + 2.6); controls.target.set(x, .8, z); controls.update()
    }, id)
    const heights = []
    for (const progress of [3, 8, 13]) {
      await page.getByRole('button', { name: 'Lecture', exact: true }).click()
      await page.waitForFunction(([id, progress]) => {
        const r = window.kinesis.sim.robots[id]
        if (r.phase !== 'service' || r.progress < progress || r.progress > progress + 2) return false
        const pause = [...document.querySelectorAll('.panel button')].find((b) => b.textContent === 'Pause')
        if (!pause) return false
        pause.click(); return true
      }, [id, progress], { timeout: 30000, polling: 'raf' })
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const pose = await page.evaluate((id) => {
        const { sim, bins } = window.kinesis, r = sim.robots[id], b = sim.bins[r.bin]
        const platform = window.kinesisView.scene.getObjectByName('transfer-lift-0')
        const y = bins.instanceMatrix.array[b.id * 16 + 13]
        if (Math.abs(platform.instanceMatrix.array[id * 16 + 13] + .0125 - (y + window.kinesis.geometry.binBottomY)) > 1e-5) throw new Error('Plateau détaché de la caisse')
        return { y, article: b.article, progress: r.progress }
      }, id)
      heights.push(pose)
      await page.getByText(`Référence ${pose.article + 1}`, { exact: true }).waitFor()
      const matrix = await page.evaluate(() => Array.from(window.kinesis.bins.instanceMatrix.array))
      await page.waitForTimeout(200)
      assert.deepEqual(await page.evaluate(() => Array.from(window.kinesis.bins.instanceMatrix.array)), matrix, 'transfert bouge en pause')
      await shot(`station-transfer-${progress}`)
    }
    assert.ok(heights[1].y > heights[0].y && heights[1].y > heights[2].y)
    await page.setViewportSize({ width: 390, height: 844 })
    for (const selector of ['.robot-inspector > summary', '.live-instruments > summary', '.congestion > summary']) {
      const summary = page.locator(selector)
      if (await summary.count() && await summary.evaluate((s) => s.parentElement.open)) await summary.click()
    }
    await page.evaluate((id) => {
      const { sim } = window.kinesis, r = sim.robots[id], { camera, controls } = window.kinesisView.get()
      const x = r.x - sim.width / 2 + .5, z = r.z - sim.depth / 2 + .5
      camera.position.set(x + 3.6, 3.7, z + 4.5); controls.target.set(x, 1, z); controls.update()
    }, id)
    await page.waitForTimeout(100)
    await shot('articles-transfer-mobile')
    await page.locator('#tab-concevoir').click()
    await page.locator('[name="storage"][value="abc"]').scrollIntoViewIfNeeded()
    await shot('articles-editor-mobile')
    await page.locator('.storage-card').scrollIntoViewIfNeeded()
    await page.locator('.storage-card').screenshot({ path: fileURLToPath(new URL('./storage-mobile.png', import.meta.url)) })
    await page.locator('.fleet-card').screenshot({ path: fileURLToPath(new URL('./fleet-slider-mobile.png', import.meta.url)) })
    assert.deepEqual(errors, [])
    return { references: ARTICLES.map((a) => a.id), heights }
  } finally { await page.close() }
}
