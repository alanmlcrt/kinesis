import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { referenceColor } from '../src/colors.ts'
import { DT } from '../src/sim/sim.ts'

// Étape Demande, CAP-5 : carte Demande de Concevoir, lignes/h de Simuler (valeur du moteur), couleurs des références.
export async function checkDemand({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) })
  const apply = () => page.getByRole('button', { name: 'Appliquer le plan →' }).click()
  const alert = page.locator('.side-foot [role=alert]')
  const card = page.locator('.demand-card')
  try {
    await page.goto(PAGE.replace('#simulation', '#concevoir'))
    await page.waitForFunction(() => !!window.kinesis)
    // Carte jamais touchée : aucun champ demand, valeurs par défaut affichées.
    assert.equal(await page.locator('#demand-references').inputValue(), '20')
    assert.equal(await page.locator('#demand-queue').inputValue(), '50')
    assert.equal(await page.locator('#demand-hot').inputValue(), '20')
    assert.equal(await page.locator('#demand-share').inputValue(), '80')
    await card.getByText(/Hypothèse illustrative/).waitFor()
    assert.equal(await page.getByLabel('Une ligne par visite', { exact: true }).isChecked(), true)
    assert.equal(await page.locator('.demand-caps').count(), 0)
    await apply()
    await page.locator('#tab-simulation[aria-selected=true]').waitFor()
    assert.equal(await page.evaluate(() => 'demand' in window.kinesis.sim.layout), false, 'demand créé sans réglage')

    // Réglage de la matrice : concentré 30/70, 12 réf., file 80, batch, plafond réf. 2 = 1.
    await page.locator('#tab-concevoir').click()
    await page.locator('#demand-hot').fill('30')
    await page.locator('#demand-share').fill('70')
    await page.locator('#demand-references').fill('12')
    await page.locator('#demand-queue').fill('80')
    await page.getByLabel('Batch par référence', { exact: true }).check()
    assert.equal(await page.locator('.demand-caps tbody tr').count(), 12)
    await page.getByLabel('Réf. 2 · plafond', { exact: true }).fill('1')
    // Annuler la modification : la carte revient à l'état précédent, puis on refait le réglage.
    await page.locator('#demand-queue').fill('90')
    await page.getByRole('button', { name: 'Annuler la modification' }).click()
    assert.equal(await page.locator('#demand-queue').inputValue(), '80', 'annulation sans effet sur la carte')
    const caps = Array.from({ length: 12 }, (_, i) => i === 1 ? 1 : 3)
    const wanted = { profile: 'concentrated', references: 12, hot: 30, share: 70, queue: 80, grouping: 'batch', caps }
    await page.setViewportSize({ width: 1280, height: 1600 })
    await card.scrollIntoViewIfNeeded()
    await card.screenshot({ path: fileURLToPath(new URL('./demand-desktop.png', import.meta.url)) })
    await page.setViewportSize({ width: 1280, height: 800 })
    // Brouillon isolé : le run en cours garde son plan jusqu'à l'application.
    assert.equal(await page.evaluate(() => 'demand' in window.kinesis.sim.layout), false, 'brouillon appliqué sans action')
    await apply()
    await page.locator('#tab-simulation[aria-selected=true]').waitFor()
    assert.deepEqual(await page.evaluate(() => window.kinesis.sim.layout.demand), wanted)

    // Début de run : 0 ligne/h, en attente = taille de file.
    const live = page.locator('.congestion > p[aria-live]')
    await page.waitForTimeout(400)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0)
    assert.match(await live.innerText(), /^t = 0 s · 0 lignes\/h \(0 servies, 80 en attente\) · débit 0 bacs\/h/)
    if (!await page.locator('.live-instruments').last().evaluate((d) => d.open)) await page.locator('.live-instruments > summary').last().click()
    assert.equal(await page.locator('[data-metric=pending]').innerText(), '80')
    assert.equal(await page.locator('[data-metric=lines]').innerText(), '0 lignes/h')

    // Run : valeurs affichées = moteur (linesPerHour arrondi, pendingLines).
    await page.getByRole('button', { name: '10×', exact: true }).click()
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.demand.served >= 6, undefined, { timeout: 60000 })
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.waitForTimeout(700)
    const engine = await page.evaluate((DT) => {
      const s = window.kinesis.sim
      return { lines: s.demand.served * 3600 / (s.tick * DT), served: s.demand.served, pending: s.demand.generated - s.demand.served, tick: s.tick }
    }, DT)
    const fr = (n, digits = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: digits })
    const text = await live.innerText()
    assert.ok(text.includes(`${fr(Math.round(engine.lines))} lignes/h (${fr(engine.served)} servies, ${fr(engine.pending)} en attente)`), `lignes/h affichées différentes du moteur : ${text}`)
    assert.ok(text.indexOf('lignes/h') < text.indexOf('bacs/h'), 'lignes/h non affichées avant bacs/h')
    assert.ok(engine.pending >= 80, 'file non pleine')
    assert.equal(await page.locator('[data-metric=lines]').innerText(), `${fr(engine.lines, 1)} lignes/h`)
    assert.equal(await page.locator('[data-metric=pending]').innerText(), fr(engine.pending))
    for (const label of ['Un seul run', 'chauffe incluse']) assert.ok((await page.locator('.live-instruments').last().innerText()).includes(label))
    // Fiche du robot : référence 1-indexée et lignes portées.
    const robot = await page.evaluate(() => { const r = window.kinesis.sim.robots.find((r) => r.lines.length) ?? window.kinesis.sim.robots[0]; return { id: r.id, lines: r.lines.length, article: r.bin < 0 ? null : window.kinesis.sim.bins[r.bin].article } })
    const inspector = page.locator('.robot-inspector > summary')
    if (!await inspector.evaluate((s) => s.parentElement.open)) await inspector.click()
    await page.locator('[name="inspect-robot"]').selectOption(String(robot.id))
    const stats = page.locator('.robot-stats').first()
    assert.equal(await stats.locator('div', { hasText: 'Lignes portées' }).locator('dd').innerText(), String(robot.lines))
    if (robot.article !== null) assert.equal(await stats.locator('div', { hasText: /^Référence/ }).locator('dd').innerText(), `Référence ${robot.article + 1}`)
    await page.getByRole('button', { name: 'Désélectionner' }).click()
    // Scène : couleur du bac et de son contenu = rang de popularité de sa référence.
    const colors = await page.evaluate(() => {
      const { sim, binMeshes, articleMeshes, articleBins } = window.kinesis, c = binMeshes[0].material.color.clone()
      return sim.bins.map((b) => {
        binMeshes[1].getColorAt(b.id, c); const tub = c.getHexString()
        const type = b.article % articleMeshes.length
        articleMeshes[type].getColorAt(articleBins[type].indexOf(b.id), c)
        return [b.article, tub, c.getHexString(), articleMeshes[type].material.color.getHexString()]
      })
    })
    for (const [article, tub, content, material] of colors) {
      assert.equal(`#${tub}`, referenceColor(article, 12)); assert.equal(`#${content}`, referenceColor(article, 12)); assert.equal(material, 'ffffff')
    }

    // Rechargement : mêmes valeurs dans la carte.
    await page.reload()
    await page.waitForFunction(() => !!window.kinesis)
    assert.deepEqual(await page.evaluate(() => window.kinesis.sim.layout.demand), wanted)
    await page.locator('#tab-concevoir').click()
    assert.deepEqual(await Promise.all(['#demand-hot', '#demand-share', '#demand-references', '#demand-queue', '#demand-cap-1', '#demand-cap-0'].map((s) => page.locator(s).inputValue())), ['30', '70', '12', '80', '1', '3'])
    assert.equal(await page.getByLabel('Batch par référence', { exact: true }).isChecked(), true)
    assert.equal(await page.getByLabel('Concentré', { exact: true }).isChecked(), true)
    // Légende du rangement : référence 1 à la dernière (12), sans lettres A-D.
    assert.deepEqual(await page.locator('#storage-key .scale > span').allTextContents(), ['Réf. 1', '', 'Réf. 12'])

    // Plan enregistré : relu avec la même demande.
    await page.getByLabel('Fenêtre glissante', { exact: true }).check()
    await page.locator('#plan-save-name').fill('Demande')
    await page.getByRole('button', { name: 'Enregistrer pour comparer' }).click()
    await page.getByText('Plan « Demande » enregistré pour les comparaisons.').waitFor()
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('kinesis.plans.v1')).find((p) => p.name === 'Demande').method), 'window')
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kinesis.plans.v1')).find((p) => p.name === 'Demande').layout.demand), wanted)

    // Hors bornes : plan non appliqué, message d'erreur visible.
    await page.evaluate(() => { window.demandBefore = window.kinesis.sim })
    await page.locator('#plan-save-name').fill('Hors bornes')
    for (const [selector, bad, good, message] of [
      ['#demand-references', '0', '12', /Choisir 1 à \d+ références/],
      ['#demand-references', '600', '12', /Choisir 1 à \d+ références/],
      ['#demand-hot', '70', '30', /1 ≤ X < Y ≤ 99/],
      ['#demand-queue', '1001', '80', /1 à 1 000 lignes/],
      ['#demand-cap-1', '0', '1', /Plafonds par référence/],
    ]) {
      await page.locator(selector).fill(bad)
      await apply()
      await alert.waitFor()
      assert.match(await alert.innerText(), message)
      assert.equal(await page.locator('#tab-concevoir[aria-selected=true]').count(), 1, `plan appliqué hors bornes (${selector} = ${bad})`)
      assert.equal(await page.evaluate(() => window.kinesis.sim === window.demandBefore), true)
      await page.getByRole('button', { name: 'Enregistrer pour comparer' }).click()
      assert.match(await alert.innerText(), message, 'plan hors bornes enregistré')
      await page.locator(selector).fill(good)
    }

    // Modèle puis « Générer le plan » : la demande réglée suit le nouveau plan.
    await page.locator('[data-preset="skypod-dense"]').click()
    await apply()
    await page.locator('#tab-simulation[aria-selected=true]').waitFor()
    assert.deepEqual(await page.evaluate(() => window.kinesis.sim.layout.demand), wanted, 'demande perdue par le modèle')
    await page.locator('#tab-concevoir').click()
    await page.locator('.regular-settings > summary').click()
    await page.getByRole('button', { name: 'Générer le plan', exact: true }).click()
    await page.locator('.regular-settings > summary').click()
    await apply()
    await page.locator('#tab-simulation[aria-selected=true]').waitFor()
    assert.deepEqual(await page.evaluate(() => window.kinesis.sim.layout.demand), wanted, 'demande perdue par la génération')
    // Profil uniforme : X et Y masqués ne bloquent pas l'application.
    await page.locator('#tab-concevoir').click()
    await page.locator('#demand-hot').fill('75')
    await page.getByLabel('Uniforme', { exact: true }).check()
    assert.equal(await page.locator('#demand-hot').count(), 0)
    await page.getByText(/Profil uniforme : toutes les références/).waitFor()
    await apply()
    await page.locator('#tab-simulation[aria-selected=true]').waitFor()
    assert.equal(await page.evaluate(() => window.kinesis.sim.layout.demand.profile), 'uniform')
    await page.locator('#tab-concevoir').click()

    // Mobile : carte utilisable, tableau défilant, sans débordement horizontal.
    await page.setViewportSize({ width: 390, height: 844 })
    await card.scrollIntoViewIfNeeded()
    const layout = await page.evaluate(() => {
      const studio = document.querySelector('.studio'), table = document.querySelector('.demand-caps'), box = document.querySelector('.demand-card').getBoundingClientRect()
      return { studio: studio.scrollWidth <= studio.clientWidth, doc: document.documentElement.scrollWidth <= innerWidth, tableX: table.scrollWidth <= table.clientWidth, tableY: table.scrollHeight > table.clientHeight, left: box.left, right: box.right }
    })
    assert.deepEqual([layout.studio, layout.doc, layout.tableX, layout.tableY], [true, true, true, true], `mise en page mobile : ${JSON.stringify(layout)}`)
    assert.ok(layout.left >= 0 && layout.right <= 390)
    await page.locator('.demand-caps').focus()
    await page.keyboard.press('End')
    await page.waitForFunction(() => { const t = document.querySelector('.demand-caps'); return t.scrollTop > 0 })
    await page.waitForTimeout(300)
    await page.locator('.demand-caps').evaluate((t) => { t.scrollTop = 0 })
    await card.scrollIntoViewIfNeeded()
    await shot('demand-mobile')
    assert.deepEqual(errors, [])
    return { engine, wanted, errors }
  } finally { await page.close() }
}
