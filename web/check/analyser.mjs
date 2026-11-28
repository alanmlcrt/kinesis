// Analyser : « Explorer un plan » (un seul paramètre varie, robots et commandes compris ; le reste fixé) et « Comparer des
// plans » (grilles réglées côte à côte), sur deux petits plans enregistrés (lancements réels courts) ; réplications rejouées
// sous Node, infobulles conformes au moteur, export CSV, historique après rechargement, refus, annulation, mobile.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { runReplication } from '../src/sim/campaign.ts'
import { defaultMethod } from '../src/sim/candidates.ts'
import { templateLayout } from '../src/sim/layout.ts'
import { verdict } from '../src/sim/launch.ts'

export async function checkAnalyser({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(`./analyser-${name}.png`, import.meta.url)) })
  try {
    // Deux petits plans enregistrés (sol 24 × 16, 2 niveaux, 2 stations) : lancements courts.
    const plans = [['Petit équilibré', 'skypod-balanced'], ['Petit dos à dos', 'classic-back']].map(([name, id]) => { const layout = templateLayout(id, 24, 16, 2, 2); return { name, layout, method: defaultMethod(layout) } })
    await page.goto(`${PAGE.split('#')[0]}#analyser`)
    await page.evaluate((p) => { localStorage.setItem('kinesis.plans.v1', JSON.stringify(p)); localStorage.removeItem('kinesis.trials.v1') }, plans)
    await page.reload()
    const lab = page.locator('section[aria-labelledby="analysis-title"]')
    await lab.waitFor()
    const launch = lab.getByRole('button', { name: 'Lancer', exact: true })
    const factor = (name) => lab.getByRole('radiogroup', { name: 'Paramètre qui varie' }).getByRole('radio', { name, exact: true })
    const value = (f, v) => lab.getByRole('group', { name: `${f} : valeurs testées` }).getByRole('button', { name: v, exact: true })
    const fixedRows = () => lab.locator('section[aria-labelledby="step-fixed"] .an-row > :first-child').allInnerTexts()
    const range = async (from, to, count) => { await lab.locator('[name=robots-from]').fill(String(from)); await lab.locator('[name=robots-to]').fill(String(to)); await lab.locator('[name=robots-count]').selectOption(String(count)) }
    const finished = async () => { await lab.getByRole('status').filter({ hasText: 'points mesurés' }).waitFor(); await launch.waitFor({ timeout: 120000 }) }
    const trials = () => page.evaluate(() => JSON.parse(localStorage.getItem('kinesis.trials.v1') ?? '[]'))
    const tip = lab.locator('.an-tip')
    const hover = async (selector) => { const b = await lab.locator(selector).first().boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + 1); await tip.waitFor() }
    let replayed = 0
    const replay = (trial) => {
      const sims = trial.candidates.filter((c) => 'layout' in c)
      for (const r of trial.launch.results.slice(0, 2)) {
        const n = runReplication(sims[r.configuration].layout, r.fleet, r.seed, trial.protocol.seconds, r.configuration, sims[r.configuration].control)
        assert.deepEqual([n.lines, n.served, n.lost, n.free], [r.lines, r.served, r.lost, r.free], 'réplication non rejouée à l’identique')
        replayed++
      }
    }

    // Explorer : 8 grilles prêtes + 2 enregistrées ; le facteur choisi disparaît de « Ce qui reste fixé ».
    assert.equal(await lab.getByRole('radio', { name: 'Explorer un plan' }).getAttribute('aria-checked'), 'true')
    assert.equal(await lab.locator('.an-plan').count(), 8 + plans.length)
    assert.equal(await factor('Rangement').getAttribute('aria-checked'), 'true')
    assert.ok(!(await fixedRows()).includes('Rangement') && (await fixedRows()).includes('Robots') && (await fixedRows()).includes('Commandes'))
    await shot('empty')
    // AutoStore : technologie non choisissable (une seule valeur) ; classique : pilotage non choisissable.
    await lab.locator('.an-plan', { hasText: 'Grille pleine' }).click()
    assert.equal(await factor('Technologie').isDisabled(), true)
    await lab.locator('.an-plan', { hasText: 'Petit dos à dos' }).click()
    assert.deepEqual(await lab.locator('select[name=fixed-technology] option').allInnerTexts(), ['Skypod 2025+', 'Skypod classique', 'Ascenseurs'])
    assert.equal(await factor('Pilotage').isDisabled(), true, 'classique : trajet entier seul')

    // Un paramètre (niveaux), robots fixés : une barre par valeur ; refus avec une seule valeur.
    await lab.locator('.an-plan', { hasText: 'Petit équilibré' }).click()
    await factor('Niveaux').click()
    assert.deepEqual(await lab.getByRole('group', { name: 'Niveaux : valeurs testées' }).locator('[aria-pressed=true]').allInnerTexts(), ['1 niveau', '2 niveaux'])
    await value('Niveaux', '1 niveau').click()
    await launch.click()
    await lab.getByRole('alert').filter({ hasText: 'Choisir 2 à 9 valeurs à tester.' }).waitFor()
    await value('Niveaux', '3 niveaux').click()
    await lab.locator('[name=fixed-robots]').fill('1000')
    await launch.click()
    await lab.getByRole('alert').filter({ hasText: 'Robots : entier de 1 à' }).waitFor()
    await lab.locator('[name=fixed-robots]').fill('2')
    await launch.click()
    await finished()
    const [levels] = await trials()
    assert.deepEqual([levels.candidates.map((c) => c.name), levels.launch.fleet], [['2 niveaux', '3 niveaux'], 2])
    replay(levels)
    await lab.locator('.an-chart .recharts-bar-rectangle').first().waitFor()
    assert.equal(await lab.locator('.an-chart .recharts-bar-rectangle').count(), 2)
    await hover('.an-chart .recharts-bar-rectangle')
    const d = verdict(levels.launch).candidates[0].points[0].decision
    if (d.state === 'converged') assert.ok((await tip.innerText()).includes(Math.round(d.mean).toLocaleString('fr-FR')), await tip.innerText())
    await shot('explore')

    // Commandes qui varient : profil propre à chaque candidat.
    await factor('Commandes').click()
    assert.ok(!(await fixedRows()).includes('Commandes'))
    await launch.click()
    await finished()
    const profile = (await trials())[1]
    assert.deepEqual(profile.candidates.map((c) => c.layout.demand.profile), ['concentrated', 'uniform'])
    replay(profile)

    // Robots qui varient : une courbe selon le nombre de robots ; « Robots » absent du fixé.
    await factor('Robots').click()
    assert.ok(!(await fixedRows()).includes('Robots'))
    await range(1, 3, 3)
    await launch.click()
    await finished()
    await lab.locator('.an-chart .recharts-line').first().waitFor()
    assert.equal(await lab.locator('.an-chart .recharts-line').count(), 1)
    replay((await trials())[2])
    await shot('robots')

    // Un paramètre sur une plage de robots : une courbe par valeur ; plus de 3 valeurs refusé.
    await factor('Niveaux').click()
    await lab.getByRole('radio', { name: 'Une plage', exact: true }).click()
    await value('Niveaux', '4 niveaux').click(); await value('Niveaux', '5 niveaux').click()
    await range(1, 3, 3)
    await launch.click()
    await lab.getByRole('alert').filter({ hasText: '3 valeurs au plus' }).waitFor()
    await value('Niveaux', '4 niveaux').click(); await value('Niveaux', '5 niveaux').click()
    await launch.click()
    await finished()
    const curves = (await trials())[3]
    assert.deepEqual([curves.candidates.map((c) => c.name), curves.launch.fleetSizes], [['1 niveau', '2 niveaux'], [1, 2, 3]])
    replay(curves)
    await lab.locator('.an-chart .recharts-line').first().waitFor()
    assert.equal(await lab.locator('.an-chart .recharts-line').count(), 2)
    await shot('range')

    // Comparer : deux grilles réglées ; refus au-delà de la capacité ; lancement réel.
    await lab.getByRole('radio', { name: 'Comparer des plans' }).click()
    await lab.locator('[name=slot-0-grid]').selectOption({ label: 'Petit équilibré (mon plan)' })
    await lab.locator('[name=slot-1-grid]').selectOption({ label: 'Petit dos à dos (mon plan)' })
    assert.equal(await lab.locator('[name=slot-1-technology]').inputValue(), 'classic')
    await lab.locator('[name=slot-0-storage]').selectOption('abc')
    await lab.locator('[name=common-profile]').selectOption('uniform')
    await range(1, 1000, 3)
    await launch.click()
    await lab.getByRole('alert').filter({ hasText: 'capacité de chaque plan' }).waitFor()
    await range(1, 3, 3)
    const t0 = Date.now()
    await launch.click()
    await finished()
    const wall = (Date.now() - t0) / 1000
    const compare = (await trials())[4]
    assert.deepEqual(compare.candidates.map((c) => [c.name, c.layout.demand.profile]), [['A · Petit équilibré', 'uniform'], ['B · Petit dos à dos', 'uniform']])
    assert.equal(compare.candidates[0].layout.storage, 'abc')
    replay(compare)
    await lab.locator('.an-chart .recharts-line').first().waitFor()
    assert.equal(await lab.locator('.an-chart .recharts-line').count(), 2, 'une courbe par plan')
    await hover('.an-chart .recharts-cartesian-grid')
    assert.match(await tip.innerText(), /2 robots/)
    const point = verdict(compare.launch).candidates[0].points.find((p) => p.fleet === 2).decision
    if (point.state === 'converged') assert.ok((await tip.innerText()).includes(Math.round(point.mean).toLocaleString('fr-FR')))
    await shot('desktop')
    await lab.getByRole('radio', { name: 'Temps perdu', exact: true }).click()
    await hover('.an-chart .recharts-cartesian-grid')
    assert.match(await tip.innerText(), /% du trajet libre/)

    // Export CSV : une ligne par plan et par flotte.
    const download = (await Promise.all([page.waitForEvent('download'), lab.getByRole('button', { name: 'Exporter CSV', exact: true }).click()]))[0]
    assert.equal((await readFile(await download.path(), 'utf8')).trim().split('\r\n').length, 1 + 2 * 3, 'lignes du CSV')

    // Rechargement : les cinq essais restent dans l'historique ; l'essai à robots fixés se rouvre en barres.
    await page.reload()
    await lab.locator('.an-chart .recharts-line').first().waitFor()
    const history = lab.getByRole('combobox', { name: 'Essais précédents' })
    assert.equal(await history.locator('option').count(), 5)
    await history.selectOption({ index: 4 })
    await lab.locator('.an-chart .recharts-bar-rectangle').first().waitFor()

    // Annulation : aucun essai ajouté.
    await lab.getByRole('radio', { name: 'Comparer des plans' }).click()
    await range(1, 4, 4)
    await launch.click()
    await lab.getByRole('status').filter({ hasText: 'points mesurés' }).waitFor()
    await lab.getByRole('button', { name: 'Arrêter', exact: true }).click()
    await launch.waitFor()
    assert.equal((await trials()).length, 5, 'essai annulé enregistré')

    // Import d'un rapport de la ligne de commande (experiment.mjs --out) : ajouté à l'historique, verdict recalculé.
    const report = { code: 'cli', options: { grid: 'petit', vary: 'robots' }, protocol: compare.protocol, candidates: compare.candidates, launch: compare.launch }
    await lab.locator('.an-import input').setInputFiles({ name: 'cli.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(report)) })
    await lab.getByRole('status').filter({ hasText: 'Essai importé : cli.json.' }).waitFor()
    assert.equal((await trials()).length, 6)
    assert.deepEqual((await trials())[5].verdict, verdict(compare.launch))
    await lab.locator('.an-chart .recharts-line').first().waitFor()
    await lab.locator('.an-import input').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"launch": 1}') })
    await lab.getByRole('status').filter({ hasText: 'Import impossible' }).waitFor()
    assert.equal((await trials()).length, 6, 'fichier invalide importé')

    // Mobile : aucune largeur au-delà de l'écran.
    await page.setViewportSize({ width: 390, height: 844 })
    await lab.getByRole('radio', { name: 'Explorer un plan' }).click()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'page plus large que l’écran')
    await lab.locator('.an-vary').scrollIntoViewIfNeeded()
    await shot('mobile')
    await lab.locator('.an-board').scrollIntoViewIfNeeded()
    await shot('mobile-chart')
    await page.setViewportSize({ width: 1280, height: 800 })

    assert.deepEqual(errors, [], 'erreurs console')
    const all = await trials()
    const summary = { wallSeconds: Math.round(wall), workers: compare.protocol.workers, replications: all.reduce((a, t) => a + t.launch.results.length, 0), replayed }
    console.log(`Analyser vérifié (un seul run, petits plans 24 × 16, ${summary.workers} Workers) : niveaux et commandes à 2 robots fixés (barres), robots de 1 à 3 (courbe), 2 plans comparés ; ${summary.replications} réplications, ${replayed} rejouées identiques sous Node, infobulles conformes au moteur, CSV, historique, refus, annulation, mobile`)
    return summary
  } finally { await page.close() }
}
