import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

// Le pilotage se choisit dans Concevoir (carte « Pilotage des robots ») puis s'applique avec le plan.
async function pilot(page, method) {
  await page.locator('#tab-concevoir').click()
  await page.locator(`[name="method"][value="${method}"]`).check()
  await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
  await page.waitForFunction((m) => window.kinesis.sim.control.method === m && window.kinesis.sim.tick === 0, method)
}

export async function checkRhcr({ page, measure }) {
  const wasPaused = await page.getByRole('button', { name: 'Lecture', exact: true }).count() === 1
  if (!wasPaused) await page.getByRole('button', { name: 'Pause', exact: true }).click()
  // RHCR + cession : choisi dans Concevoir, appliqué, la flotte avance.
  await pilot(page, 'yield')
  await page.locator('#tab-concevoir').click()
  await page.screenshot({ path: fileURLToPath(new URL('./yield-editor.png', import.meta.url)) })
  await page.locator('#tab-simulation').click()
  if (await page.getByRole('button', { name: 'Lecture', exact: true }).count()) await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  assert.ok((await measure(1)).totalMove > 0)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await pilot(page, 'whole') // part d'un autre pilotage pour vérifier le changement
  await pilot(page, 'rhcr')
  if (await page.getByRole('button', { name: 'Pause', exact: true }).count()) await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const snapshot = await page.evaluate(() => JSON.stringify(window.kinesis.sim))
  await page.waitForTimeout(150)
  assert.equal(await page.evaluate(() => JSON.stringify(window.kinesis.sim)), snapshot)
  await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  const live = await measure(2)
  assert.ok(live.totalMove > 0)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.screenshot({ path: fileURLToPath(new URL('./rhcr-live.png', import.meta.url)) })
  const fleets = []
  for (const fleet of [100, 300]) {
    await page.getByLabel('Robots', { exact: true }).first().selectOption(String(fleet))
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    const stats = await measure(2)
    assert.ok(stats.totalMove > 0)
    fleets.push({ fleet, ...stats })
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
  }
  await page.getByLabel('Robots', { exact: true }).first().selectOption('20')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: fileURLToPath(new URL('./rhcr-live-mobile.png', import.meta.url)) })
  await page.setViewportSize({ width: 1280, height: 800 })
  await pilot(page, 'whole')
  await page.reload()
  await page.waitForFunction(() => window.kinesis?.sim.control.method === 'whole') // pilotage conservé au rechargement
  if (!wasPaused && await page.getByRole('button', { name: 'Lecture', exact: true }).count()) await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  console.log(`RHCR navigateur : ${live.fps.toFixed(1)} images/s, p95 ${live.p95.toFixed(1)} ms`)
  return { live, fleets }
}
