import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { cycleAlert, fleetStats, hotspots, soloCycleSeconds } from '../src/sim/metrics.ts'
import { resultsCsv } from '../src/sim/campaign.ts'

export async function checkLab({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const capture = (name) => page.screenshot({ path: fileURLToPath(new URL(`./lab-${name}.png`, import.meta.url)) })
  try {
    await page.goto(PAGE.split('#')[0])
    await page.getByRole('heading', { name: 'Concevoir l’entrepôt' }).waitFor()
    await page.waitForFunction(() => !!window.kinesis)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0)
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0, 'atelier lancé sans action')
    await capture('workshop')
    // Concevoir est un écran : appliquer mène à Simuler en pause à t = 0, puis lancement explicite.
    await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
    await page.locator('#tab-simulation[aria-selected=true]').waitFor()
    assert.equal(await page.evaluate(() => [document.activeElement.id, window.kinesis.sim.tick].join()), 'tab-simulation,0')
    // Mention unique d'honnêteté scientifique dans le bandeau HUD, pas répétée 4 fois.
    assert.equal(await page.locator('.sim-status-strip').count(), 1)
    assert.ok((await page.locator('.sim-status-strip').innerText()).includes('Un seul run · solveur non validé · chauffe incluse'))
    // Toggle thermique 3D dans le dock.
    await page.getByRole('button', { name: 'Thermique 3D', exact: true }).click()
    assert.equal(await page.evaluate(() => window.kinesisView.scene.getObjectByName('lost-time').visible), false)
    await page.getByRole('button', { name: 'Thermique 3D', exact: true }).click()
    assert.equal(await page.evaluate(() => window.kinesisView.scene.getObjectByName('lost-time').visible), true)
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.tick > 5)
    // Bouton Réinitialiser : revient à t = 0 en pause.
    await page.getByRole('button', { name: 'Réinitialiser', exact: true }).click()
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0, 'Reset ne remet pas à t = 0')
    assert.equal(await page.getByRole('button', { name: 'Lecture', exact: true }).count(), 1, 'Reset ne met pas en pause')
    // Changement de graine dans le dock puis retour à 1.
    await page.getByLabel('Graine', { exact: true }).fill('7')
    await page.waitForFunction(() => window.kinesis.sim.seed === 7)
    await page.getByLabel('Graine', { exact: true }).fill('1')
    await page.waitForFunction(() => window.kinesis.sim.seed === 1)
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.tick > 5)
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    const paused = await page.evaluate(() => window.kinesis.sim.tick)
    // Onglet Courbes de l'inspecteur unifié.
    await page.locator('#inspector-tab-charts').click()
    for (const label of ['Temps perdu / trajet libre', 'Cycle moyen terminé', 'Bacs servis']) await page.getByLabel(label, { exact: true }).check()
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), paused)
    assert.equal(await page.locator('.live-chart').count(), 5)
    assert.equal(await page.locator('[data-metric=cycle]').textContent(), '— s')
    // Débit glissant avant 60 s simulées : absence de donnée affichée, jamais une valeur sur fenêtre tronquée.
    assert.ok(paused * .1 < 60, `pause trop tardive pour ce contrôle (${paused} pas)`)
    assert.equal(await page.locator('[data-metric=recent]').textContent(), '— bacs/h')
    await page.getByText('En attente de 60 s simulées d’historique.').waitFor()
    await page.getByLabel('Débit sur 60 s', { exact: true }).uncheck()
    // Onglet Robot : sélection au clavier puis clic réel sur une instance 3D.
    await page.locator('#inspector-tab-robot').click()
    await page.locator('[name=inspect-robot]').selectOption('0')
    await page.getByText('Position moteur', { exact: true }).waitFor()
    const expectedPosition = await page.evaluate(() => { const r = window.kinesis.sim.robots[0]; return `(${r.x}, ${r.z}) · N${r.level}` })
    assert.equal(await page.locator('.robot-stats dd').first().textContent(), expectedPosition)
    await page.getByRole('button', { name: 'Désélectionner' }).click()
    await page.locator('#inspector-tab-fleet').click()
    const point = await page.evaluate(() => {
      const { mesh } = window.kinesis, camera = window.kinesisView.camera
      const matrix = camera.matrixWorld.clone(), pos = camera.position.clone()
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix); pos.setFromMatrixPosition(matrix); pos.y += .3; pos.project(camera)
        const box = document.querySelector('.simulation-space canvas').getBoundingClientRect()
        const x = box.x + (pos.x + 1) * box.width / 2, y = box.y + (1 - pos.y) * box.height / 2
        if (x > 80 && x < box.width - 360 && y > 130 && y < box.height - 120) return { x, y }
      }
      throw new Error('aucun robot dans la zone visible')
    })
    await page.mouse.click(point.x, point.y)
    await page.waitForFunction(() => document.querySelector('#inspector-tab-robot')?.getAttribute('aria-selected') === 'true' && document.querySelector('#inspector-tab-robot').textContent.startsWith('R'))
    await capture('robot')
    await page.locator('#inspector-tab-charts').click()
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.getByRole('button', { name: '10×', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.robots.some((r) => r.returns > 0), undefined, { timeout: 30000 })
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.waitForTimeout(400)
    // Traînée du robot sélectionné : historique non vide, un repère par nœud engagé restant.
    const trail = await page.evaluate(() => {
      const id = Number(document.querySelector('#inspector-tab-robot').textContent.match(/R(\d+)/)[1]) - 1
      const r = window.kinesis.sim.robots[id], scene = window.kinesisView.scene
      return { dots: scene.getObjectByName('trail').count, marks: scene.getObjectByName('trail-ahead').count, ahead: Math.min(r.pathLength - r.pathIndex, 256) }
    })
    assert.ok(trail.dots > 1, `traînée vide (${trail.dots})`)
    assert.equal(trail.marks, trail.ahead)
    const stats = await page.evaluate(() => {
      const s = window.kinesis.sim, returns = s.robots.reduce((n, r) => n + r.returns, 0)
      return { mean: s.robots.reduce((n, r) => n + r.cycleSteps, 0) * .1 / returns, served: s.robots.reduce((n, r) => n + r.visits, 0), time: s.tick * .1 }
    })
    const fmt = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 })
    assert.equal(await page.locator('[data-metric=cycle]').textContent(), `${fmt(stats.mean)} s`)
    assert.equal(await page.locator('[data-metric=served]').textContent(), `${fmt(stats.served)} bacs`)
    // Débit glissant : affiché dès que l'historique couvre 60 s simulées.
    await page.getByLabel('Débit sur 60 s', { exact: true }).check()
    await page.waitForTimeout(400)
    const recent = await page.locator('[data-metric=recent]').textContent()
    if (stats.time >= 60) assert.match(recent, /^[\d\s\u202f,]+ bacs\/h$/, `débit glissant absent après ${stats.time} s`)
    await capture('live')
    await page.getByLabel('Débit sur 60 s', { exact: true }).uncheck()
    // Onglet Flotte : chiffres affichés = fleetStats/hotspots recalculés dans Node sur l'état copié du moteur.
    await page.locator('#inspector-tab-fleet').click()
    await page.waitForTimeout(400)
    const state = await page.evaluate(() => JSON.parse(JSON.stringify(window.kinesis.sim)))
    const fleet = fleetStats(state), hot = hotspots(state, 5)
    const pct = (v) => `${fmt(v * 100)} %`
    assert.equal(state.robots.reduce((n, r) => n + r.lostSteps, 0), state.lostSteps, 'temps perdu par robot ≠ total du moteur')
    assert.equal(await page.locator('[data-fleet=cycles]').textContent(), `${fleet.cycles.min} · ${fmt(fleet.cycles.median)} · ${fleet.cycles.max}`)
    for (const key of ['work', 'lost', 'idle']) assert.equal(await page.locator(`[data-fleet=${key}]`).textContent(), pct(fleet[`${key}Share`]), `part ${key}`)
    // Alerte « sans cycle » : seuil recalculé dans Node (robot seul, même plan/pilotage/graine), rouge seulement au-delà.
    const alert = cycleAlert(fleet, soloCycleSeconds(state.seed, state.layout, state.control))
    assert.equal(await page.locator('[data-fleet=without-cycle] > div').first().textContent(), fleet.withoutCycle
      ? `${fleet.withoutCycle} robot${fleet.withoutCycle > 1 ? 's' : ''} sur ${fleet.robots} sans cycle terminé${alert ? '' : ' pour l’instant'}` : `Les ${fleet.robots} robots ont terminé au moins un cycle`)
    assert.equal(await page.locator('[data-fleet=without-cycle]').getAttribute('data-alert'), String(alert))
    const hotRows = await page.locator('[data-fleet=hotspots] li').evaluateAll((rows) => rows.map((li) => [...li.querySelectorAll('span')].map((e) => e.textContent)))
    assert.deepEqual(hotRows, hot.map((h) => [`(${h.x}, ${h.z}) · ${h.level ? `N${h.level}` : 'sol'}`, `${fmt(h.seconds)} s · ${pct(h.share)}`]))
    await capture('fleet')
    // Robot le plus gêné : un clic l'ouvre dans l'onglet Robot, temps perdu conforme au moteur.
    const worst = fleet.mostLost[0]
    await page.locator('.fleet-reading .rank button').first().click()
    await page.waitForFunction((id) => document.querySelector('#inspector-tab-robot')?.textContent === `R${String(id + 1).padStart(3, '0')}`, worst.id)
    assert.ok((await page.locator('[data-robot=lost]').textContent()).startsWith(`${fmt(worst.lostSeconds)} s`))
    // Export du run : recalculable depuis l'état, un seul run déclaré.
    await page.locator('#inspector-tab-fleet').click()
    const [runDownload] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exporter ce run (JSON)' }).click()])
    const run = JSON.parse(await readFile(await runDownload.path(), 'utf8'))
    assert.equal(run.format, 'kinesis-run-1')
    assert.match(run.statut, /un seul run/)
    assert.deepEqual(run.flotte, fleet)
    assert.deepEqual(run.pointsChauds, hot)
    assert.equal(run.robots.length, state.robots.length)
    assert.deepEqual(run.robots.map((r) => r.tempsPerduSecondes), state.robots.map((r) => r.lostSteps * .1))
    await page.locator('#inspector-tab-robot').click()
    await page.getByRole('button', { name: 'Désélectionner' }).click()
    await page.locator('#inspector-tab-charts').click()
    await page.getByRole('button', { name: '1×', exact: true }).click()
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    const frames = await page.evaluate(() => new Promise((resolve) => {
      const times = [], start = performance.now(); let previous = start
      const frame = (now) => {
        times.push(now - previous); previous = now
        if (now - start < 2000) requestAnimationFrame(frame)
        else { times.sort((a, b) => a - b); resolve({ fps: times.length * 1000 / (now - start), p95: times[Math.floor(times.length * .95)], max: times.at(-1) }) }
      }
      requestAnimationFrame(frame)
    }))
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    for (const label of ['Débit cumulé', 'Temps perdu / trajet libre', 'Cycle moyen terminé', 'Bacs servis']) await page.getByLabel(label, { exact: true }).uncheck()
    assert.equal(await page.locator('.live-chart').count(), 0)
    await page.getByText('Activez un instrument pour suivre son évolution.').waitFor()
    await page.getByRole('tab', { name: '01 · Concevoir' }).click()
    const tick = await page.evaluate(() => window.kinesis.sim.tick)
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), tick)
    await page.getByRole('tab', { name: '01 · Concevoir' }).press('End')
    await page.locator('.workbench').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('#tab-concevoir').click()
    await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
    await page.waitForTimeout(500)
    assert.equal(await page.locator('#inspector-tab-robot').textContent(), 'Robot')
    await page.locator('#inspector-tab-charts').click()
    await page.getByLabel('Cycle moyen terminé', { exact: true }).check()
    assert.equal(await page.locator('[data-metric=cycle]').textContent(), '— s')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.getByRole('tab', { name: '01 · Concevoir' }).click()
    await capture('mobile-workshop')
    assert.equal(await page.locator('.studio').evaluate((e) => e.scrollWidth <= e.clientWidth), true)
    await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    // Sur mobile l'inspecteur démarre replié : l'ouvrir pour les captures.
    await page.locator('.sim-inspector-toggle').click()
    await page.locator('#inspector-tab-robot').click()
    await page.locator('[name=inspect-robot]').selectOption('0')
    await capture('mobile-robot')
    await page.getByRole('button', { name: 'Désélectionner' }).click()
    await page.locator('#inspector-tab-charts').click()
    await capture('mobile-live')
    await page.locator('#inspector-tab-fleet').click()
    await capture('mobile-fleet')
    assert.ok((await page.locator('.sim-inspector').boundingBox()).width <= 390)
    const box = await page.locator('.sim-inspector-wrap').boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 390)
    // Lecture puis Pause peut laisser passer une image : comparer au tick relevé, pas à 0.
    const before = await page.evaluate(() => window.kinesis.sim.tick)
    await page.goto(`${PAGE.split('#')[0]}#analyser`)
    await page.locator('#campaign-title').waitFor()
    await page.waitForFunction(() => !!window.kinesis)
    await page.waitForTimeout(300)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), before, 'Analyser a fait avancer le moteur')
    // Analyser : seuil de saturation, productivité par robot, colonnes ajoutées et CSV identique au calcul du moteur.
    await page.setViewportSize({ width: 1280, height: 800 })
    const dialog = page.locator('section[aria-labelledby="campaign-title"]')
    await dialog.getByRole('combobox', { name: 'Pilotage · Plan appliqué', exact: true }).selectOption('whole')
    for (const [name, value] of Object.entries({ fleets: '2, 4, 8, 16, 32', replications: '2', seconds: '400', seed: '3' })) await dialog.locator(`input[name="${name}"]`).fill(value)
    await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
    await dialog.getByRole('button', { name: /Exporter/ }).waitFor({ timeout: 120000 })
    await page.waitForFunction(() => document.activeElement?.id === 'campaign-results')
    assert.equal(await dialog.locator('svg.chart:is(.total, .per-robot, .robot-time)').count(), 3, 'graphiques débit, débit par robot et temps-robot')
    const header = await dialog.locator('table').nth(1).locator('thead').innerText()
    for (const label of ['DÉBIT PAR ROBOT', 'GAIN MARGINAL', 'CYCLE MOYEN', 'TEMPS-ROBOT PERDU', 'TEMPS-ROBOT SANS TÂCHE', 'TEMPS-ROBOT TRAVAIL', 'OCCUPATION DES STATIONS']) assert.ok(header.toUpperCase().includes(label), `colonne absente : ${label}`)
    const [jsonDownload] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Exporter/ }).click()])
    const exported = JSON.parse(await readFile(await jsonDownload.path(), 'utf8'))
    const [csvDownload] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: 'Télécharger le tableau (CSV)' }).click()])
    assert.equal(await readFile(await csvDownload.path(), 'utf8'), resultsCsv(['Plan appliqué'], exported.resultats, 2, { includeDetails: true }), 'CSV non conforme aux résultats exportés')
    const threshold = exported.manifeste.configurations[0].seuilSaturationObserve
    const note = await dialog.locator('.saturation-note').innerText()
    assert.ok(threshold === null ? note.includes('saturation non identifiée') : note.includes(`dès ${threshold} robots`), `seuil affiché ≠ export (${threshold})`)
    assert.equal(await dialog.locator('svg.chart.total [data-saturation]').count(), threshold === null ? 0 : 1)
    // Message de saturation : chauffe non détectée en priorité, puis seuil, puis baisse décrite sans cause affirmée.
    const undetected = exported.resultats.filter((r) => !r.detected).map((r) => r.fleet), decline = exported.manifeste.configurations[0].chuteApresPic
    if (undetected.length) assert.ok(note.includes(`chauffe non détectée à ${undetected.join(', ')} robots`) && note.includes('Allonger la durée'), note)
    else if (threshold === null && decline !== null) assert.ok(note.includes('le débit moyen baisse au-delà du pic') && note.includes(`à ${decline} robots`), note)
    assert.ok(!/congestion fait perdre|contre-productif/.test(note), 'causalité affirmée dans le message de saturation')
    await capture('analyser')
    await page.setViewportSize({ width: 390, height: 844 })
    await dialog.locator('#campaign-results').scrollIntoViewIfNeeded()
    await capture('mobile-analyser')
    await page.setViewportSize({ width: 1280, height: 800 })
    assert.deepEqual(errors, [])
    console.log('Laboratoire : HUD KPI, Reset, Graine, Thermique 3D, clic 3D, inspecteur unifié (4 onglets), navigation clavier, redémarrage et mobile vérifiés')
    console.log(`Lecture de la flotte conforme au moteur (${fleet.robots} robots, t = ${fmt(fleet.seconds)} s : ${fleet.withoutCycle} sans cycle, travail ${pct(fleet.workShare)}, perdu ${pct(fleet.lostShare)}, sans tâche ${pct(fleet.idleShare)}) ; export du run, débit glissant, saturation (${threshold ?? 'non identifiée'}) et CSV d’Analyser vérifiés`)
    console.log(`Courbes actives, 20 robots, 1×, 2 s, un seul run : ${frames.fps.toFixed(1)} images/s, p95 ${frames.p95.toFixed(1)} ms, max ${frames.max.toFixed(1)} ms`)
    return { stats, frames, errors, fleet, saturation: threshold }
  } finally { await page.close() }
}
