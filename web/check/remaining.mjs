import assert from 'node:assert/strict'
import { chromium, firefox } from 'playwright'
import { fileURLToPath } from 'node:url'
import { regularLayout } from '../src/sim/layout.ts'
import { expected, resetPlan } from './plans.mjs'
import { frames, serve } from './serve.mjs'

export async function checkRemaining({ browser, page, PAGE, measure, assertRenderedPlan, errors }) {
  const report = { editor: [], speeds: [], stress: [], touch: [], browsers: [], camera: false }
  const open = () => page.getByRole('button', { name: 'Construire', exact: true }).click()
  const editor = page.locator('.editor')
  const apply = () => editor.getByRole('button', { name: 'Appliquer le plan →' }).click()
  // Quitter Concevoir sans appliquer abandonne le brouillon ; un clic sur une case utilise l'outil courant.
  const close = () => page.locator('#tab-simulation').click()
  const use = (x, z, target = editor) => target.locator(`[data-cell="${x},${z}"]`).click()
  const fields = async (values, target = editor) => {
    if ('Rangées' in values && await target.locator('.regular-settings:not([open])').count()) await target.locator('.regular-settings summary').click()
    for (const [label, value] of Object.entries(values)) await target.getByLabel(label, { exact: true }).fill(String(value))
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await open()
  for (const [label, invalid, valid] of [['Niveaux', '', 4], ['Remplissage (%)', 101, 100], ['Robots', 1.5, 20]]) {
    await fields({ [label]: invalid }); await apply()
    await editor.getByRole('alert').waitFor()
    assert.equal(await page.evaluate(() => window.kinesis.sim.columns.length), 64)
    await fields({ [label]: valid })
  }
  await close(); report.editor.push('champs vides/hors limite/fractionnaires refusés')

  await open()
  const undo = editor.getByRole('button', { name: 'Annuler la modification', exact: true })
  assert.equal(await undo.isDisabled(), true)
  for (let i = 0; i < 55; i++) {
    await editor.getByRole('button', { name: i % 2 === 0 ? 'Station' : 'Gomme', exact: true }).click()
    await use(0, 0)
    assert.equal(await editor.locator('.plan-station').count(), i % 2 === 0 ? 5 : 4)
  }
  for (let i = 0; i < 50; i++) {
    await undo.click()
    assert.equal(await editor.locator('.plan-station').count(), i % 2 === 0 ? 4 : 5)
  }
  assert.equal(await undo.isDisabled(), true)
  assert.equal(await page.evaluate(() => window.kinesis.sim.stations.length), 4)
  await close(); report.editor.push('50 annulations avec assertions du brouillon après chaque action')

  await open()
  await fields({ 'Largeur (cellules)': 16, 'Profondeur (cellules)': 16, Rangées: 1,
    'Travées / rangée': 1, Stations: 1, Niveaux: 1, 'Remplissage (%)': 100, Robots: 1 })
  await editor.getByRole('button', { name: 'Générer le plan' }).click()
  await editor.getByRole('button', { name: 'Gomme', exact: true }).click()
  await use(4, 2) // la seule travée : première allée en x = 4
  await editor.getByRole('alert').filter({ hasText: '1 à 2 500' }).waitFor()
  assert.equal(await editor.locator('.plan-rack').count(), 1)
  await use(0, 14)
  await editor.getByRole('alert').filter({ hasText: '1 à 12' }).waitFor()
  assert.equal(await editor.locator('.plan-station').count(), 1)
  await editor.getByRole('button', { name: 'Station', exact: true }).click()
  await editor.locator('svg.plan').focus()
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowUp')
  await editor.locator('svg.plan[aria-label*="Emplacement x 14, z 0."]').waitFor()
  await page.keyboard.press('Space')
  assert.equal(await editor.locator('.plan-station').count(), 2)
  await close(); report.editor.push('dernier rack/station protégés, bornes du curseur et placement Espace')

  await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  for (const speed of [1, 2, 5, 10]) {
    await page.getByRole('button', { name: `${speed}×`, exact: true }).click()
    const sample = await page.evaluate(async () => {
      const tick = window.kinesis.sim.tick, start = performance.now()
      await new Promise((resolve) => setTimeout(resolve, 500))
      return { ticks: window.kinesis.sim.tick - tick, seconds: (performance.now() - start) / 1000 }
    })
    // Plafond de 20 ms de calcul par image : sous charge, la simulation ralentit un peu au lieu de geler.
    const wanted = speed * sample.seconds / .1
    // Une image de la cadence de référence (serve.mjs) en plus : à 60 Hz ≤ 1,7 pas, sans effet ; à 10 Hz, 5 pas à 5×.
    const frame = speed * frames.blankP95 / 1000 / .1
    assert.ok(Math.abs(sample.ticks - wanted) <= Math.max(2, wanted * .05, frame), `vitesse ${speed}× : ${JSON.stringify(sample)}`)
    report.speeds.push({ speed, ...sample })
  }
  await open(); await editor.locator('[data-preset="skypod-dense"]').click()
  await fields({ Robots: 20 }); await apply()
  await page.waitForFunction((n) => window.kinesis.sim.columns.length === n, expected('skypod-dense').columns)
  assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0)
  assert.equal(await page.getByRole('button', { name: 'Lecture', exact: true }).count(), 1)
  await assertRenderedPlan(); report.editor.push('passer par Concevoir met en pause ; plan appliqué prêt à lancer à t = 0')

  // Plans 2025+ jointifs (12 octobre) : 107 et 228 baies au plus sur ces deux modèles.
  for (const [preset, count, width, depth, levels] of [['skypod-dense', 100, 48, 32, 4], ['skypod-balanced', 220, 64, 40, 6], ['maximum', 300]]) {
    await open()
    if (preset !== 'maximum') {
      await fields({ 'Largeur (cellules)': width, 'Profondeur (cellules)': depth, Niveaux: levels })
      await editor.locator(`[data-preset="${preset}"]`).click()
    }
    else {
      await fields({ 'Largeur (cellules)': 80, 'Profondeur (cellules)': 64, Rangées: 12,
        'Travées / rangée': 20, Stations: 12, Niveaux: 8, 'Remplissage (%)': 100 })
      await editor.getByRole('button', { name: 'Générer le plan' }).click()
    }
    await fields({ Robots: count }); await apply()
    await page.getByRole('button', { name: '10×', exact: true }).click()
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.bins.some((b) => b.carrier !== -1), null, { timeout: 30000 })
    await page.getByRole('button', { name: '1×', exact: true }).click()
    const stats = await measure(5)
    assert.equal(stats.count, count); assert.ok(stats.totalMove > 0 && stats.binMove > 0)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await assertRenderedPlan()
    report.stress.push({ preset, bins: await page.evaluate(() => window.kinesis.sim.bins.length), ...stats })
    await page.screenshot({ path: fileURLToPath(new URL(`./stress-${preset}.png`, import.meta.url)) })
    console.log(`stress ${preset}/${count} robots : ${stats.fps.toFixed(1)} images/s, p95 ${stats.p95.toFixed(1)} ms, max ${stats.max.toFixed(1)} ms`)
  }

  const camera = await page.evaluate(() => ({ position: window.kinesisView.camera.position.toArray(), tick: window.kinesis.sim.tick }))
  await page.mouse.move(560, 310); await page.mouse.down()
  await page.mouse.move(700, 370, { steps: 8 }); await page.mouse.up()
  await page.waitForFunction((position) => window.kinesisView.camera.position.toArray().some((value, i) => Math.abs(value - position[i]) > .1), camera.position)
  const distance = await page.evaluate(() => { const view = window.kinesisView.get(); return view.camera.position.distanceTo(view.controls.target) })
  await page.mouse.wheel(0, -200)
  await page.waitForFunction((distance) => { const view = window.kinesisView.get(); return view.camera.position.distanceTo(view.controls.target) < distance - .1 }, distance)
  await page.setViewportSize({ width: 900, height: 600 })
  await page.waitForFunction(() => { const view = window.kinesisView.get(); return view.size.width === 900 && view.size.height === 600 })
  await assertRenderedPlan()
  assert.equal(await page.evaluate(() => window.kinesis.sim.tick), camera.tick, 'caméra/redimensionnement ont avancé le moteur en pause')
  await page.setViewportSize({ width: 1280, height: 800 })
  report.camera = true

  const touch = await browser.newContext({ hasTouch: true, isMobile: true, reducedMotion: 'reduce', viewport: { width: 360, height: 640 } })
  const mobile = await touch.newPage()
  mobile.on('pageerror', (error) => errors.push(error.message))
  mobile.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  try {
    await mobile.goto(PAGE); await mobile.waitForFunction(() => window.kinesis?.mesh.count === 20)
    for (const viewport of [{ width: 360, height: 640 }, { width: 844, height: 390 }, { width: 768, height: 1024 }]) {
      await mobile.setViewportSize(viewport)
      await mobile.getByRole('button', { name: 'Construire', exact: true }).tap()
      const panel = mobile.locator('.editor')
      assert.equal(await mobile.evaluate(() => document.activeElement.id), 'editor-title')
      assert.ok(await panel.evaluate((element) => {
        const r = element.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight
      }))
      await panel.getByRole('button', { name: 'Station', exact: true }).tap()
      await panel.locator('[data-cell="0,0"]').tap()
      assert.equal(await panel.locator('.plan-station').count(), 5)
      await mobile.screenshot({ path: fileURLToPath(new URL(`./touch-${viewport.width}x${viewport.height}.png`, import.meta.url)) })
      await panel.getByRole('button', { name: 'Appliquer le plan →' }).tap()
      await mobile.waitForFunction(() => window.kinesis.sim.stations.length === 5)
      await mobile.reload(); await mobile.waitForFunction(() => window.kinesis?.sim.stations.length === 5)
      assert.equal(await mobile.getByRole('button', { name: 'Lecture', exact: true }).count(), 1)
      // Revenir au plan initial pour le prochain format d'écran.
      await resetPlan(mobile)
      report.touch.push(viewport)
    }
  } finally { await touch.close() }

  for (const [name, launch] of [['Edge', () => chromium.launch({ channel: 'msedge' })], ['Firefox', () => firefox.launch()]]) {
    let engine
    try { engine = serve(await launch()) } catch (error) {
      // Navigateur absent ou qui ne démarre pas sur cette machine (Edge hors Windows, Firefox bloqué par le bac à sable) :
      // indépendant de l'application, non vérifié et signalé, jamais compté comme réussi.
      const missing = /not found|doesn't exist|is not installed/i.test(error.message)
      if (!missing && !/Failed to launch the browser process/.test(error.message)) throw error
      const reason = missing ? 'non installé' : 'lancement impossible dans cet environnement'
      console.log(`${name} : ${reason} ; régression ${name} non vérifiée`)
      report.browsers.push({ name, skipped: reason }); continue
    }
    try {
      const probe = await engine.newPage({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } })
      probe.on('pageerror', (error) => errors.push(`${name}: ${error.message}`))
      probe.on('console', (message) => { if (message.type() === 'error') errors.push(`${name}: ${message.text()}`) })
      const configuration = { version: 1, seed: 0xffffffff, count: 1, layout: regularLayout(16, 16, 1, 1, 1, 1) }
      await probe.addInitScript((configuration) => {
        if (!localStorage.getItem('kinesis.configuration.v1')) localStorage.setItem('kinesis.configuration.v1', JSON.stringify(configuration))
      }, configuration)
      await probe.goto(PAGE); await probe.waitForFunction(() => window.kinesis?.mesh.count === 1)
      assert.equal(await probe.evaluate(() => window.kinesis.sim.seed), 0xffffffff)
      await probe.getByRole('button', { name: '10×', exact: true }).click()
      await probe.getByRole('button', { name: 'Lecture', exact: true }).click()
      await probe.waitForFunction(() => window.kinesis.sim.robots[0].returns > 0, null, { timeout: 30000 })
      await probe.getByRole('button', { name: 'Pause', exact: true }).click()
      const tick = await probe.evaluate(() => window.kinesis.sim.tick)
      await probe.waitForTimeout(150)
      assert.equal(await probe.evaluate(() => window.kinesis.sim.tick), tick)
      await probe.getByRole('button', { name: 'Construire', exact: true }).click()
      await fields({ Niveaux: 3, 'Remplissage (%)': 50, Robots: 2 }, probe.locator('.editor'))
      await probe.getByRole('button', { name: 'Appliquer le plan →' }).click()
      await probe.waitForFunction(() => window.kinesis.mesh.count === 2)
      await probe.reload(); await probe.waitForFunction(() => window.kinesis?.mesh.count === 2)
      assert.equal(await probe.evaluate(() => window.kinesis.sim.seed), 0xffffffff)
      assert.equal(await probe.evaluate(() => window.kinesis.sim.levels), 3)
      assert.equal(await probe.evaluate(() => window.kinesis.sim.bins.length), 3, '1 travée × 3 niveaux × 2 côtés × 50 %')
      await probe.screenshot({ path: fileURLToPath(new URL(`./browser-${name.toLowerCase()}.png`, import.meta.url)) })
      report.browsers.push({ name, version: engine.version(), cycle: true, pause: true, seedAndPlanRestored: true })
    } finally { await engine.close() }
  }
  return report
}
