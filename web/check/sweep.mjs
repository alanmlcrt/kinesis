import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { analyzeCampaign, runReplication } from '../src/sim/campaign.ts'
import { DEFAULT_LAYOUT, layoutMetrics, regularLayout, templateLayout } from '../src/sim/layout.ts'

export async function checkSweep({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  const capture = (name) => page.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) })
  try {
    await page.goto(PAGE.replace('#simulation', '#concevoir'))
    await page.locator('svg.plan').waitFor()
    await capture('design-dense')
    await page.setViewportSize({ width: 390, height: 844 })
    await capture('design-dense-mobile')
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.locator('[name="architecture"][value="autostore"]').check()
    await page.getByRole('status').filter({ hasText: 'Modèle dense chargé' }).waitFor()
    const grid = templateLayout('autostore-grid', 48, 32, 4, 4)
    assert.equal(await page.locator('.plan-rack').count(), grid.racks.length)
    await capture('design-autostore')
    await page.getByRole('button', { name: 'Annuler la modification' }).click()
    assert.equal(await page.locator('.plan-rack').count(), DEFAULT_LAYOUT.racks.length)
    const base = regularLayout(24, 20, 3, 10, 2, 2, 60)
    await page.evaluate((layout) => localStorage.setItem('kinesis.configuration.v1', JSON.stringify({
      version: 1, layout, count: 2, seed: 3, method: 'whole',
    })), base)
    await page.reload()
    await page.locator('#tab-analyser').click()
    const bench = page.locator('.workbench')
    await bench.getByRole('button', { name: 'Régler Plan appliqué' }).click()
    await bench.getByLabel('Paramètre', { exact: true }).selectOption('stationQueue')
    await bench.getByLabel('Valeur (robots)').fill('3')
    await bench.getByRole('button', { name: 'Appliquer le réglage' }).click()
    await bench.getByRole('button', { name: 'Réinitialiser le scénario' }).waitFor()
    await bench.getByRole('button', { name: 'Expérience paramétrique' }).click()
    const factor = bench.getByLabel('Paramètre', { exact: true })
    await factor.selectOption('liftSteps')
    await bench.getByText('La durée d’ascenseur ne s’applique qu’au profil Ascenseurs.', { exact: true }).first().waitFor()
    await factor.selectOption('serviceSteps')
    await bench.locator('[name="sweep-values"]').fill('8, 20, 40, 80')
    await bench.getByRole('heading', { name: 'Variantes · Temps de service en station' }).waitFor()
    assert.equal(await bench.locator('tbody tr').count(), 4)
    assert.ok((await bench.locator('tbody tr').first().innerText()).includes(String(layoutMetrics(base).slots)))
    await capture('sweep-preview')
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await bench.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
    await bench.getByRole('heading', { name: 'Variantes · Temps de service en station' }).scrollIntoViewIfNeeded()
    await capture('sweep-preview-mobile')
    await page.setViewportSize({ width: 1280, height: 800 })
    for (const [field, value] of Object.entries({ fleets: '1, 2', replications: '2', seconds: '800', seed: '3' })) {
      await bench.locator(`input[name="${field}"]`).fill(value)
    }
    const launch = bench.getByRole('button', { name: 'Lancer la campagne' })
    await launch.click()
    await bench.getByRole('alert').filter({ hasText: 'Choisir une base de normalisation' }).waitFor()
    await bench.getByRole('radio', { name: 'Emprise au sol égale' }).check()
    await bench.locator('[name="sweep-values"]').fill('8, 8')
    await launch.click()
    await bench.getByRole('alert').filter({ hasText: 'en double' }).waitFor()
    await bench.locator('[name="sweep-values"]').fill('8, 20, 40, 80')
    await bench.locator('[name="seconds"]').fill('86400')
    await launch.click()
    await bench.getByRole('button', { name: 'Annuler', exact: true }).click()
    assert.equal(await bench.getByRole('button', { name: /Exporter/ }).count(), 0)
    await bench.locator('[name="seconds"]').fill('800')
    await launch.click()
    await bench.getByRole('heading', { name: 'Effet du paramètre sur le débit' }).waitFor({ timeout: 60000 })
    assert.equal(await page.evaluate(() => document.activeElement.id), 'campaign-results')
    await bench.getByLabel('Flotte affichée').selectOption('2')
    await bench.locator('.chart.total').scrollIntoViewIfNeeded()
    await capture('sweep-results')
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await bench.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
    await bench.locator('.chart.total').scrollIntoViewIfNeeded()
    await capture('sweep-results-mobile')
    await page.setViewportSize({ width: 1280, height: 800 })
    const download = async (name) => {
      const [file] = await Promise.all([page.waitForEvent('download'), bench.getByRole('button', { name }).click()])
      return readFile(await file.path(), 'utf8')
    }
    const exported = JSON.parse(await download(/Exporter/))
    const params = exported.manifeste.parametres
    assert.equal(params.sweep.param, 'serviceSteps')
    assert.deepEqual(params.sweep.values, [8, 20, 40, 80])
    assert.equal(params.base, 'footprint')
    assert.ok(params.configurations.every((c) => c.control.stationQueue === 3))
    assert.deepEqual(params.configurations.map((c) => c.control.serviceSteps ?? 8), params.sweep.values)
    assert.deepEqual(exported.resultats, analyzeCampaign(params, exported.replications).results)
    const last = exported.replications.at(-1), scenario = params.configurations[last.configuration]
    assert.deepEqual(last, runReplication(scenario.layout, last.fleet, last.seed, 800, last.configuration, scenario.control))
    assert.match(await download(/Télécharger le tableau/), /(?:^|;)parametre;valeur\n/)
    await bench.getByRole('button', { name: 'Ouvrir dans Simuler' }).last().click()
    await page.waitForFunction(() => window.kinesis?.sim.control.serviceSteps === 80)
    const active = () => page.evaluate(() => {
      const { sim } = window.kinesis
      return { seed: sim.seed, count: sim.robots.length, queue: sim.control.stationQueue, service: sim.control.serviceSteps, tick: sim.tick }
    })
    const expected = { seed: exported.manifeste.grainesReplications[0], count: 2, queue: 3, service: 80, tick: 0 }
    assert.deepEqual(await active(), expected)
    await page.reload()
    await page.waitForFunction(() => window.kinesis?.sim.control.serviceSteps === 80)
    assert.deepEqual(await active(), expected)
    assert.deepEqual(errors, [])
    console.log('Expérience paramétrique : réglage par scénario, aperçu, erreurs, annulation, 16 réplications, exports et reprise exacte dans Simuler vérifiés')
  } finally { await page.close() }
}
