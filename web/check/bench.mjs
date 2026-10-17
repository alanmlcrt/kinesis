// Analyser : banc d'essai un paramètre à la fois. Export recalculé ici (Node) avec les mêmes modules purs.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { runReplication } from '../src/sim/campaign.ts'
import { templateLayout } from '../src/sim/layout.ts'
import { analyzeStudy } from '../src/sim/study.ts'
import { setFleet } from './plans.mjs'

export async function checkBench({ page, measure }) {
  const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) })
  await page.setViewportSize({ width: 1280, height: 800 })
  // Référence explicite : le test précédent peut laisser RHCR sur un plan classique,
  // cas de non-progrès déjà couvert par les contrôles du solveur et très coûteux à rejouer.
  await page.locator('#tab-concevoir').click()
  await setFleet(page, 10)
  await page.getByRole('radio', { name: 'Trajet entier', exact: true }).check()
  await page.getByRole('button', { name: 'Appliquer le plan' }).click()
  const before = await page.evaluate(() => ({ layout: JSON.stringify(window.kinesis.sim.layout), fleet: window.kinesis.sim.robots.length, method: window.kinesis.sim.control.method }))
  // Plans enregistrés : Dense et Aéré (Concevoir, même sol) ; un plan d'un autre sol est proposé mais refusé.
  // Les plans laissés par les contrôles précédents (Classique, 2025+) sont écartés : étude courte.
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('kinesis.plans.v1')))
  assert.ok(['Dense', 'Aéré'].every((n) => saved.some((p) => p.name === n)))
  await page.evaluate((large) => localStorage.setItem('kinesis.plans.v1', JSON.stringify([...JSON.parse(localStorage.getItem('kinesis.plans.v1')).filter((p) => ['Dense', 'Aéré'].includes(p.name)), { name: 'Large', layout: large }])),
    templateLayout('skypod-balanced', 64, 40, 4, 4))
  await page.locator('#tab-analyser').click()
  const bench = page.locator('section[aria-labelledby="analysis-title"]')
  const launch = bench.getByRole('button', { name: 'Lancer', exact: true })
  const factor = (name) => bench.getByRole('checkbox', { name, exact: true })
  // Retiré le 17 octobre : rangement par référence/ABC sans effet sur les missions, son effet affiché était du bruit.
  assert.equal(await factor('Rangement').count(), 0)
  const values = (name) => bench.getByRole('group', { name: `Valeurs de ${name}` })
  const value = (group, name) => values(group).getByRole('checkbox', { name: group === 'Robots' && name === String(before.fleet) ? `${name} (référence)` : name, exact: true })
  const fill = async (fields) => { for (const [name, v] of Object.entries(fields)) await bench.locator(`input[name="${name}"]`).fill(v) }
  const foot = bench.locator('.bench-foot > span')

  await launch.click()
  await bench.getByRole('alert').filter({ hasText: 'au moins un paramètre' }).waitFor()
  await factor('Robots').check()
  assert.equal(await value('Robots', `${before.fleet} (référence)`).isChecked(), true, 'référence non proposée')
  const checkedFleets = await values('Robots').locator('input:checked').evaluateAll((list) => list.length)
  assert.equal(checkedFleets, 3, 'valeurs de départ : la référence et ses voisines')
  // Flotte au-delà des baies du plan : valeur grisée, raison en infobulle.
  const capacity = Number((await bench.locator('.ref-facts div', { hasText: 'Robots' }).locator('dd').innerText()).split('/')[1])
  assert.equal(await value('Robots', '300').isDisabled(), capacity < 300, 'flotte impossible proposée')
  if (capacity < 300) assert.match(await values('Robots').locator('label', { hasText: '300' }).getAttribute('title'), /baies/)
  await value('Robots', '5').check(); await value('Robots', '10').uncheck(); await value('Robots', '40').uncheck()
  // Une seule valeur restante : refus avant calcul.
  await value('Robots', '5').uncheck()
  await foot.filter({ hasText: 'deux valeurs' }).waitFor()
  await launch.click(); await bench.getByRole('alert').filter({ hasText: 'deux valeurs' }).waitFor()
  await value('Robots', '10').check()
  assert.equal(await bench.getByRole('alert').count(), 0, 'erreur périmée après correction')
  await factor('Pilotage').check()
  const refName = { whole: 'Entier', window: 'Fenêtre', rhcr: 'RHCR', yield: 'Cession' }[before.method]
  const keep = [refName, refName === 'Entier' ? 'RHCR' : 'Entier']
  for (const name of ['Entier', 'Fenêtre', 'RHCR', 'Cession']) if (!keep.includes(name)) await value('Pilotage', name).uncheck()
  assert.equal(await values('Pilotage').locator('input:checked').count(), 2)
  await factor('Technologie').check()
  await factor('Plan enregistré').check()
  assert.ok(await value('Plan enregistré', 'Large').isDisabled(), 'plan d’un autre sol accepté')
  assert.match(await values('Plan enregistré').locator('label', { hasText: 'Large' }).getAttribute('title'), /Sol différent/)
  // Clavier : un paramètre s'active et se désactive à la barre d'espace.
  await factor('Niveaux').focus(); await page.keyboard.press('Space')
  await values('Niveaux').waitFor()
  await page.keyboard.press('Tab'); assert.equal(await page.evaluate(() => document.activeElement.closest('fieldset')?.querySelector('legend')?.textContent), 'Valeurs de Niveaux')
  await factor('Niveaux').focus(); await page.keyboard.press('Space')
  assert.equal(await values('Niveaux').count(), 0)
  await shot('bench-settings')

  // Calcul long : interface fluide, puis annulation sans résultat ni Worker restant.
  // La notification CDP peut attendre la fin d'un gros calcul synchrone dans le Worker.
  // Observer la construction/terminaison côté page permet de vérifier l'annulation immédiatement.
  await page.evaluate(() => {
    window.benchWorkers = new Set()
    window.benchWorkerBase = window.Worker
    window.Worker = class extends window.Worker {
      constructor(...args) { super(...args); window.benchWorkers.add(this) }
      terminate() { window.benchWorkers.delete(this); return super.terminate() }
    }
  })
  const stopped = async () => {
    await page.waitForFunction(() => !document.querySelector('.bench progress'))
    assert.equal(await page.evaluate(() => window.benchWorkers.size), 0, 'Worker non terminé')
  }
  await fill({ replications: '2', seconds: '86400', seed: '7' })
  await launch.click()
  await bench.locator('progress').waitFor()
  assert.ok(await page.evaluate(() => window.benchWorkers.size >= 1))
  const during = await measure(.5)
  assert.ok(during.p95 < 100, 'interface gelée pendant le calcul')
  await bench.getByRole('button', { name: 'Annuler', exact: true }).click()
  await stopped()
  assert.equal(await bench.getByRole('button', { name: 'Exporter' }).count(), 0, 'résultat après annulation')
  // Erreur d'un Worker : message, arrêt de tous les Workers, reprise possible.
  await page.evaluate(() => {
    window.originalWorker = window.Worker
    window.Worker = class extends window.originalWorker {
      constructor(...args) { super(...args); setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: 'Erreur simulée' })), 50) }
    }
  })
  await launch.click()
  await bench.getByRole('alert').filter({ hasText: 'Erreur simulée' }).waitFor()
  await stopped()
  await page.evaluate(() => { window.Worker = window.originalWorker; delete window.originalWorker })

  // Étude réelle ; changer d'onglet pendant le calcul ne l'interrompt pas.
  await fill({ seconds: '400' })
  const simulations = Number((await foot.innerText()).match(/\d+/)[0])
  await launch.click()
  await page.locator('#tab-simulation').click(); await page.locator('#tab-analyser').click()
  await bench.getByRole('button', { name: 'Exporter' }).waitFor({ timeout: 120000 })
  await stopped()
  const text = await bench.innerText()
  for (const label of ['R = 2', 'IC 95 %', 'démarrage inclus', 'emprise égale', 'solveur non validé', 'Référence']) assert.ok(text.includes(label), `mention absente : ${label}`)
  const [download] = await Promise.all([page.waitForEvent('download'), bench.getByRole('button', { name: 'Exporter' }).click()])
  const data = JSON.parse(await readFile(await download.path(), 'utf8')), m = data.manifeste, p = m.parametres
  assert.match(m.code, /^[0-9a-f]{7,}/); assert.ok(m.solveur.includes('non validé')); assert.ok(m.baseNormalisation.includes('emprise'))
  assert.equal(data.replications.length, simulations, 'nombre de simulations annoncé différent')
  assert.equal(p.reference.layout && JSON.stringify(p.reference.layout), before.layout)
  assert.deepEqual(p.factors.map((f) => f.factor), ['fleet', 'method', 'technology', 'plan'])
  for (const r of data.replications) {
    const s = m.simulations[r.configuration]
    assert.deepEqual(r, runReplication(s.plan, s.flotte, r.seed, p.seconds, r.configuration, s.pilotage), 'Worker différent du moteur Node')
    assert.ok(s.regleChoixBac.includes(s.plan.profile === 'autostore' ? 'bacs au-dessus' : 'niveau du bac'), 'règle de choix du bac absente de l’export')
  }
  const again = analyzeStudy(p, data.replications)
  assert.equal(p.measurement, 'horizon')
  assert.ok(again.results.every((r) => r.detected && r.warmupSeconds === 0))
  assert.deepEqual(m.diagnostics, again.diagnostics)
  assert.equal(await bench.locator('select[name="measurement"]').isEnabled(), true)
  await bench.locator('select[name="measurement"]').selectOption('steady')
  assert.ok((await bench.locator('.board').innerText()).includes('durée complète 400'), 'résultat relabellé avec le prochain protocole')
  await bench.locator('select[name="measurement"]').selectOption('horizon')
  assert.deepEqual(data.resultats, JSON.parse(JSON.stringify(again.results)), 'export non recalculable') // NaN exporté en null
  assert.deepEqual(m.effets, again.effects.map((e) => ({ parametre: e.factor, ecartBacsHeure: e.range, net: e.clear })))
  // Cartes dans l'ordre des effets, tableau conforme à l'export.
  const headings = await bench.locator('.effect h2').allInnerTexts()
  assert.deepEqual(headings, again.effects.map((e) => ({ fleet: 'Robots', method: 'Pilotage', technology: 'Technologie', plan: 'Plan enregistré' })[e.factor]))
  assert.equal(await bench.locator('details').getAttribute('open'), '')
  const rows = bench.locator('details tbody tr')
  assert.equal(await rows.count(), again.points.length)
  const ref = again.reference
  if (ref.detected) assert.ok((await rows.first().innerText()).includes(`${Math.round(ref.meanThroughput.mean).toLocaleString('fr-FR')} ±`), 'tableau différent de l’export')
  await bench.locator('.table-scroll').scrollIntoViewIfNeeded()
  await shot('bench-values-desktop')
  await bench.locator('summary', { hasText: 'Valeurs' }).click()
  await bench.locator('.board').evaluate((e) => { e.scrollTop = 0 })
  await shot('bench-results')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await bench.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), 'Analyser déborde sur mobile')
  await bench.evaluate((e) => { e.scrollTop = 0 })
  await shot('bench-mobile')
  await bench.locator('.board-head').scrollIntoViewIfNeeded()
  await shot('bench-mobile-summary')
  await bench.locator('.effects').scrollIntoViewIfNeeded()
  await shot('bench-mobile-results')
  await bench.locator('summary', { hasText: 'Valeurs' }).click()
  await bench.locator('.table-scroll').scrollIntoViewIfNeeded()
  await shot('bench-values-mobile')
  await page.setViewportSize({ width: 1280, height: 800 })
  // Le mode historique reste exécutable ; les données exportées utilisent la même chauffe que Node.
  await bench.locator('select[name="measurement"]').selectOption('steady')
  await launch.click()
  await bench.locator('progress').waitFor()
  await bench.getByRole('button', { name: 'Exporter' }).waitFor({ timeout: 120000 })
  await stopped()
  assert.ok((await bench.locator('.board').innerText()).includes('chauffe écartée'))
  const [steadyDownload] = await Promise.all([page.waitForEvent('download'), bench.getByRole('button', { name: 'Exporter' }).click()])
  const steadyData = JSON.parse(await readFile(await steadyDownload.path(), 'utf8'))
  assert.equal(steadyData.manifeste.parametres.measurement, 'steady')
  assert.deepEqual(steadyData.resultats, JSON.parse(JSON.stringify(analyzeStudy(steadyData.manifeste.parametres, steadyData.replications).results)))
  await shot('bench-steady')
  await page.evaluate(() => { window.Worker = window.benchWorkerBase; delete window.benchWorkerBase; delete window.benchWorkers })
  await page.evaluate(() => localStorage.setItem('kinesis.plans.v1', '[]'))
  await page.locator('#tab-simulation').click()
  assert.equal(await page.evaluate(() => JSON.stringify(window.kinesis.sim.layout)), before.layout, 'Analyser a modifié le plan')
  console.log(`Banc d'essai vérifié : ${simulations} réplications identiques à Node, effets recalculés, annulation/erreur/onglets/clavier/mobile ; interface p95 ${during.p95.toFixed(1)} ms pendant le calcul ; ` +
    again.effects.map((e) => `${e.factor} Δ ${e.range === null ? '—' : Math.round(e.range)} bacs/h${e.clear ? ' (net)' : ''}`).join(', ') + ` ; référence ${ref.detected ? `${Math.round(ref.meanThroughput.mean)} ± ${Math.round(ref.meanThroughput.half)}` : 'chauffe non détectée'} bacs/h, un seul lot R = 2, 400 s`)
  return { during, simulations, effects: m.effets, reference: ref }
}
