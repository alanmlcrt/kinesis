// Analyser (Lab, lot 6) : cahier, refus, annulation, Worker en erreur, lancement court réel, export recalculé sous Node,
// réplications rejouées, rechargement, « à refaire », clavier, mouvement réduit, mobile ; capacité maximale sur deux variantes d'un plan.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { runReplication } from '../src/sim/campaign.ts'
import { defaultMethod } from '../src/sim/candidates.ts'
import { templateLayout } from '../src/sim/layout.ts'
import { verdict } from '../src/sim/launch.ts'

export async function checkAnalyser({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(`./analyser-${name}.png`, import.meta.url)) })
  try {
    // Deux petits plans enregistrés (sol 24 × 16, 2 niveaux, 2 stations) : lancement court.
    const plans = [['Équilibré', 'skypod-balanced'], ['Dos à dos', 'classic-back']].map(([name, id]) => { const layout = templateLayout(id, 24, 16, 2, 2); return { name, layout, method: defaultMethod(layout) } })
    await page.goto(`${PAGE.split('#')[0]}#analyser`)
    await page.evaluate((p) => localStorage.setItem('kinesis.plans.v1', JSON.stringify(p)), plans)
    await page.reload()
    const lab = page.locator('section[aria-labelledby="analysis-title"]')
    await lab.waitFor()
    assert.equal((await lab.locator('.honesty').innerText()).trim(), 'cible de convergence ±5 % · solveur non validé · modèles non calibrés · Détails')
    const field = (name) => lab.locator(`[name="${name}"]`)
    const launch = lab.getByRole('button', { name: 'Lancer', exact: true })
    const refused = async (text) => { await launch.click(); await lab.getByRole('alert').filter({ hasText: text }).waitFor({ timeout: 5000 }) }
    const rows = lab.locator('.trials tbody tr')

    // Champs invalides : Lancer refusé, message de sim/.
    await refused('Nommer le cahier')
    await field('brief-name').fill('Court')
    await refused('Choisir 1 à 3 candidats.')
    for (const p of plans) await lab.getByRole('checkbox', { name: p.name, exact: true }).check()
    const comparison = lab.getByRole('region', { name: 'Conditions de comparaison' })
    assert.match(await comparison.innerText(), /Plusieurs réglages peuvent changer ensemble/)
    assert.equal(await comparison.locator('tbody tr').count(), 2)
    await field('brief-references').fill('0'); await refused('références')
    await field('brief-references').fill('10')
    assert.equal(await lab.getByRole('radio', { name: 'Capacité maximale', exact: true }).isChecked(), true, 'question par défaut')
    assert.equal(await field('brief-target').count(), 0, 'champ cible en capacité maximale')
    await lab.getByRole('radio', { name: 'Objectif en lignes/h', exact: true }).check()
    await refused('Objectif en lignes/h positif.')
    await lab.getByRole('radio', { name: 'Robots fixés', exact: true }).check()
    await field('brief-target').fill('1000'); await refused('capacité de chaque candidat')
    await lab.getByRole('radio', { name: 'Objectif en lignes/h', exact: true }).check()
    await field('brief-target').fill('300')
    await field('brief-stock').fill('100000'); await refused('Tous les candidats sont éliminés')
    assert.ok((await lab.getByRole('alert').innerText()).includes('emplacements pour 100000 à loger'), 'motif d’élimination absent')
    await field('brief-stock').fill('')
    assert.equal(await rows.count(), 0, 'essai ajouté sans lancement')

    // Clavier : Lancer et Détails atteints à la tabulation ; Détails de la ligne d'honnêteté ouvre le Détails.
    await page.locator('#analysis-title').focus()
    const reached = new Set()
    for (let i = 0; i < 80 && reached.size < 2; i++) {
      await page.keyboard.press('Tab')
      const t = await page.evaluate(() => `${document.activeElement?.tagName}:${document.activeElement?.textContent?.trim()}`)
      if (t === 'SUMMARY:Détails' || t === 'BUTTON:Lancer') reached.add(t)
    }
    assert.equal(reached.size, 2, `clavier : ${[...reached]}`)
    await lab.locator('.honesty button').press('Enter')
    await page.waitForFunction(() => document.querySelector('.lab-more')?.open && document.activeElement?.tagName === 'SUMMARY')
    await field('lab-seconds').fill('300'); await field('lab-budget').fill('40'); await field('lab-seed').fill('1')

    // Workers suivis côté page : annulation et erreur ne laissent ni Worker ni essai.
    await page.evaluate(() => {
      window.labWorkers = new Set(); window.labWorkerBase = window.Worker
      window.Worker = class extends window.labWorkerBase {
        constructor(...args) { super(...args); window.labWorkers.add(this) }
        terminate() { window.labWorkers.delete(this); return super.terminate() }
      }
    })
    const stopped = async () => {
      await page.waitForFunction(() => !document.querySelector('.lab progress'))
      assert.equal(await page.evaluate(() => window.labWorkers.size), 0, 'Worker non terminé')
      assert.equal(await rows.count(), 0, 'essai ajouté')
    }
    await launch.click()
    await lab.locator('progress').waitFor()
    assert.ok(await page.evaluate(() => window.labWorkers.size >= 1))
    await lab.getByRole('button', { name: 'Annuler', exact: true }).click()
    await stopped()
    await page.evaluate(() => {
      window.labPlain = window.Worker
      window.Worker = class extends window.labPlain { constructor(...args) { super(...args); setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: 'Erreur simulée' })), 50) } }
    })
    await launch.click()
    await lab.getByRole('alert').filter({ hasText: 'Erreur simulée' }).waitFor()
    await stopped()
    await page.evaluate(() => { window.Worker = window.labPlain; delete window.labPlain })

    // Un navigateur peut refuser la création d'un Worker (politique locale, ressources).
    await page.evaluate(() => {
      window.labPlain = window.Worker
      window.Worker = class { constructor() { throw new Error('Création du Worker refusée') } }
    })
    await refused('Création du Worker refusée')
    await stopped()
    await page.evaluate(() => { window.Worker = window.labPlain; delete window.labPlain })

    // Lancement court réel : 300 s simulées, budget 40 s, objectif 300 lignes/h.
    const t0 = Date.now()
    await launch.click()
    await lab.locator('.lab-chart .mark').first().waitFor({ timeout: 60000 })
    await shot('running')
    // Interface fluide pendant le calcul (images de la page, 0,5 s), puis changement d'onglet : le lancement continue.
    const frames = await page.evaluate(() => new Promise((resolve) => {
      const dts = [], end = performance.now() + 500
      let last
      const tick = (t) => { if (last !== undefined) dts.push(t - last); last = t; if (t < end) requestAnimationFrame(tick); else resolve(dts.sort((a, b) => a - b)) }
      requestAnimationFrame(tick)
    }))
    const p95 = frames[Math.floor(frames.length * 0.95)] ?? 0
    assert.ok(await lab.locator('progress').count() === 1, 'lancement terminé avant la mesure de fluidité')
    assert.ok(p95 < 100, `interface gelée pendant le calcul : p95 ${p95.toFixed(1)} ms`)
    await page.locator('#tab-simulation').click(); await page.locator('#tab-analyser').click()
    await lab.locator('.verdict-sentence').waitFor({ timeout: 120000 })
    const wall = (Date.now() - t0) / 1000
    await page.waitForFunction(() => window.labWorkers.size === 0)
    const sentence = await lab.locator('.verdict-sentence').innerText()
    assert.equal(await rows.count(), 1)
    const [download] = await Promise.all([page.waitForEvent('download'), rows.first().getByRole('button', { name: 'Exporter', exact: true }).click()])
    const data = JSON.parse(await readFile(await download.path(), 'utf8')), m = data.manifeste
    assert.deepEqual(verdict(data.launch), data.verdict, 'verdict non recalculable depuis l’export')
    assert.match(m.code, /^[0-9a-f]{7,}/); assert.equal(m.protocole.secondesSimulees, 300); assert.equal(m.protocole.budgetSecondes, 40)
    assert.ok(m.protocole.equivalence.includes('chevauchants') && m.solveur.includes('non validé'))
    const [csvDownload] = await Promise.all([page.waitForEvent('download'), rows.first().getByRole('button', { name: 'Exporter le tableau CSV' }).click()])
    assert.match(csvDownload.suggestedFilename(), /\.csv$/)
    const csv = await readFile(await csvDownload.path(), 'utf8')
    for (const p of plans) assert.ok(csv.includes(p.name), `candidat absent du CSV : ${p.name}`)
    const cands = m.candidats.filter((c) => c.plan)
    assert.deepEqual(cands.map((c) => c.nom), plans.map((p) => p.name))
    assert.ok(cands.every((c) => c.regleChoixBac && c.pilotage.method && c.plan.demand.references === 10), 'candidat incomplet dans le manifeste')
    assert.equal(data.launch.secondsPerRobot.length, 2)
    // Réplications rejouées sous Node : les deux premières de chaque candidat, identiques champ à champ.
    let replayed = 0
    for (const [c, cand] of cands.entries()) for (const r of data.launch.results.filter((x) => x.configuration === c).slice(0, 2)) {
      const n = runReplication(cand.plan, r.fleet, r.seed, 300, c, cand.pilotage)
      assert.deepEqual(r, JSON.parse(JSON.stringify({ configuration: n.configuration, fleet: n.fleet, seed: n.seed, lines: n.lines, served: n.served, ...(n.frozenSince !== undefined ? { frozenSince: n.frozenSince } : {}) })), 'Worker différent du moteur Node')
      replayed++
    }
    // Phrase et courbes conformes au verdict recalculé.
    const v = verdict(data.launch)
    v.order.forEach((c, i) => assert.ok(sentence.includes(i === 0 ? `${cands[c].nom} tient 300 lignes/h avec ${v.candidates[c].retained} robots` : `${cands[c].nom} en demande ${v.candidates[c].retained}`), `phrase : ${sentence}`))
    cands.forEach((cand, c) => { if (!v.order.includes(c)) assert.ok(sentence.includes(`${cand.nom} : objectif de 300 lignes/h non démontré`), `phrase : ${sentence}`) })
    for (const [c, cv] of v.candidates.entries()) {
      const fleets = cv.points.filter((p) => p.decision.state === 'converged').map((p) => p.fleet)
      assert.deepEqual(await lab.locator(`.lab-chart .mark[data-candidate="${c}"]`).evaluateAll((l) => l.map((e) => Number(e.dataset.fleet))), fleets, 'courbe différente du verdict')
      assert.deepEqual(await lab.locator(`.lab-chart .retained[data-candidate="${c}"]`).evaluateAll((l) => l.map((e) => Number(e.dataset.fleet))), cv.retained === null ? [] : [cv.retained])
      assert.equal(await lab.locator(`.lab-candidate[aria-label="Détails de ${cands[c].nom}"] tbody tr`).count(), cv.points.length)
    }
    const details = await lab.locator('.lab-details').innerText()
    for (const label of ['Règle de choix du bac', 'Version du code', 'Graine du lancement', 'Bacs/h', 'Mode expert']) assert.ok(details.includes(label), `Détails : ${label} absent`)
    await lab.locator('.board').evaluate((e) => { e.scrollTop = 0 })
    await shot('desktop')
    await lab.locator('.lab-details').scrollIntoViewIfNeeded()
    await shot('details')

    // Animations : verdict en fondu, aucune sous prefers-reduced-motion.
    const motion = () => lab.evaluate((e) => [getComputedStyle(e.querySelector('.verdict-sentence')).animationName, getComputedStyle(e.querySelector('.lab-chart .band')).transitionDuration])
    assert.deepEqual(await motion(), ['lab-fade', '0.5s'])
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.deepEqual(await motion(), ['none', '0s'])
    await page.emulateMedia({ reducedMotion: 'no-preference' })

    // Rechargement : cahier identique, essai dans le tableau ; code modifié → « à refaire » ; entrée illisible signalée.
    const values = () => lab.locator('.brief input:not([type=radio]):not([type=checkbox])').evaluateAll((l) => l.map((e) => `${e.name}=${e.value}`))
    const checked = () => lab.locator('.brief input:checked').evaluateAll((l) => l.map((e) => `${e.name}:${e.parentElement.textContent}`))
    const before = [await values(), await checked()]
    await page.reload(); await lab.waitFor()
    assert.deepEqual([await values(), await checked()], before, 'cahier différent après rechargement')
    assert.equal(await field('brief-pick').inputValue(), 'Court')
    assert.equal(await rows.count(), 1)
    assert.equal(await lab.getByText('à refaire').count(), 0)
    assert.equal(await lab.locator('.verdict-sentence').innerText(), sentence)
    await page.evaluate(() => { const t = JSON.parse(localStorage.getItem('kinesis.trials.v1')); t[0].code = 'autre-version'; localStorage.setItem('kinesis.trials.v1', JSON.stringify([...t, { brief: 1 }])) })
    await page.reload(); await lab.waitFor()
    assert.equal(await rows.count(), 1)
    assert.ok((await rows.first().innerText()).includes('à refaire'), 'essai d’une autre version non marqué')
    await lab.getByRole('status').filter({ hasText: 'illisibles' }).waitFor()

    // Mobile : aucun débordement horizontal.
    await page.setViewportSize({ width: 390, height: 844 })
    const wide = await lab.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 ? [] : [...e.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > e.clientWidth + 1 && !x.closest('.table-scroll')).map((x) => `${x.tagName}.${x.className}`).slice(0, 8))
    assert.deepEqual(wide, [], 'Analyser déborde sur mobile')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'page plus large que l’écran')
    await lab.evaluate((e) => { e.scrollTop = 0 })
    await shot('mobile')
    await lab.locator('.board').scrollIntoViewIfNeeded()
    await shot('mobile-verdict')
    await lab.locator('.trials').scrollIntoViewIfNeeded()
    await shot('mobile-trials')
    await page.setViewportSize({ width: 1280, height: 800 })

    // Échéance atteinte : budget 30 s ; réplications en cours abandonnées, essai recalculable.
    await lab.locator('.lab-more summary').click()
    assert.equal(await field('lab-seconds').inputValue(), '1800', 'durée par défaut')
    await field('lab-budget').fill('30')
    // 10 800 s simulées : six fois le coût mesuré à 1 800 s, budget dépassé que le plan soit jugé grand ou non
    // (le grand plan dépend de la vitesse de la sonde, donc de la charge de la machine).
    await field('lab-seconds').fill('10800')
    await page.evaluate(() => {
      window.labWorkers = new Set(); window.labWorkerBase = window.Worker
      window.Worker = class extends window.labWorkerBase {
        constructor(...args) { super(...args); window.labWorkers.add(this) }
        terminate() { window.labWorkers.delete(this); return super.terminate() }
      }
    })
    await launch.click()
    await page.waitForFunction(() => document.querySelectorAll('.trials tbody tr').length === 2, null, { timeout: 90000 })
    assert.equal(await page.evaluate(() => window.labWorkers.size), 0, 'Worker restant après l’échéance')
    const [late] = await Promise.all([page.waitForEvent('download'), rows.first().getByRole('button', { name: 'Exporter', exact: true }).click()])
    const timed = JSON.parse(await readFile(await late.path(), 'utf8'))
    assert.match(timed.manifeste.protocole.horizon, /^lignes\/h sur les 10.800 premières secondes$/)
    assert.equal(timed.launch.exhausted, true, 'budget non atteint : échéance non exercée')
    assert.deepEqual(timed.launch.pending, [])
    assert.deepEqual(verdict(timed.launch), timed.verdict)
    const budgetSentence = await lab.locator('.verdict-sentence').innerText()

    // Robots fixés : 2 robots, 300 s, budget 40 s ; phrase conforme à verdict(export).
    await lab.getByRole('radio', { name: 'Robots fixés', exact: true }).check()
    assert.equal(await lab.locator('.verdict-sentence').count(), 0, 'ancien résultat associé aux nouveaux réglages')
    assert.equal(await field('brief-target').inputValue(), '', 'objectif repris comme taille de flotte')
    await field('brief-target').fill('2'); await field('lab-seconds').fill('300'); await field('lab-budget').fill('40')
    await launch.click()
    await page.waitForFunction(() => document.querySelectorAll('.trials tbody tr').length === 3, null, { timeout: 90000 })
    assert.equal(await page.evaluate(() => window.labWorkers.size), 0, 'Worker restant (robots fixés)')
    const [fixedFile] = await Promise.all([page.waitForEvent('download'), rows.first().getByRole('button', { name: 'Exporter', exact: true }).click()])
    const fixed = JSON.parse(await readFile(await fixedFile.path(), 'utf8')), fv = verdict(fixed.launch)
    assert.deepEqual(fv, fixed.verdict); assert.equal(fixed.launch.fleet, 2); assert.equal(fixed.launch.objective, undefined)
    const fixedSentence = await lab.locator('.verdict-sentence').innerText(), fmt = (x) => Math.round(x).toLocaleString('fr-FR')
    const fixedNames = fixed.manifeste.candidats.filter((c) => c.plan).map((c) => c.nom)
    fv.candidates.forEach((cv, c) => { const d = cv.points[0].decision
      assert.ok(fixedSentence.includes(fv.order.includes(c) ? `${fixedNames[c]} fait ${fmt(d.mean)} ± ${fmt(d.half)} lignes/h (IC 95 %, R = ${d.n})` : `${fixedNames[c]} incertain à 2 robots`), `phrase : ${fixedSentence}`) })
    assert.equal(fixedSentence.split('ont des IC 95 % chevauchants').length - 1, fv.equivalent.length, `équivalences : ${fixedSentence}`)
    for (const [a, b] of fv.equivalent) assert.ok(fixedSentence.includes(`${fixedNames[a]} et ${fixedNames[b]} ont des IC 95 % chevauchants`))

    page.once('dialog', (d) => d.dismiss())
    await rows.first().getByRole('button', { name: 'Supprimer' }).click()
    assert.equal(await rows.count(), 3, 'essai supprimé sans confirmation')
    for (const n of [2, 1, 0]) {
      page.once('dialog', (d) => d.accept())
      await rows.first().getByRole('button', { name: 'Supprimer' }).click()
      assert.equal(await rows.count(), n)
    }
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kinesis.trials.v1'))), [])

    // Plan du cahier supprimé dans Concevoir : pastille « (introuvable) » cochée, Lancer refusé, décochable.
    await page.evaluate(() => localStorage.setItem('kinesis.plans.v1', JSON.stringify(JSON.parse(localStorage.getItem('kinesis.plans.v1')).filter((p) => p.name !== 'Dos à dos'))))
    await page.reload(); await lab.waitFor()
    const lost = lab.getByRole('checkbox', { name: 'Dos à dos (introuvable)', exact: true })
    assert.equal(await lost.isChecked(), true)
    await refused('Plan enregistré introuvable : Dos à dos')
    await lost.click()
    assert.equal(await lost.count(), 0)
    // Cahier enregistré sans lancement, retrouvé au rechargement.
    await field('brief-name').fill('Brouillon')
    await lab.getByRole('button', { name: 'Enregistrer le cahier', exact: true }).click()
    await lab.getByRole('status').filter({ hasText: 'Cahier « Brouillon » enregistré.' }).waitFor()
    await page.reload(); await lab.waitFor()
    assert.equal(await field('brief-name').inputValue(), 'Brouillon')
    assert.deepEqual(await lab.locator('.brief input[name="brief-plan"]:checked').evaluateAll((l) => l.map((e) => e.parentElement.textContent)), ['Équilibré'])

    // Capacité maximale sur deux variantes d'Équilibré (1 et 2 niveaux), sans plan enregistré de plus : 300 s, budget 60 s.
    await field('brief-name').fill('Variantes')
    await lab.getByRole('radio', { name: 'Capacité maximale', exact: true }).check()
    await lab.getByRole('checkbox', { name: 'Faire varier un paramètre de Équilibré', exact: true }).check()
    await field('brief-vary-key').selectOption('levels')
    await field('brief-vary-0').fill('1'); await refused('2 ou 3 valeurs')
    await field('brief-vary-1').fill('9'); await refused('1 à 8 niveaux')
    await field('brief-vary-1').fill('2')
    assert.match(await comparison.innerText(), /Niveaux sur le plan Équilibré/)
    assert.deepEqual(await comparison.locator('tbody th').allTextContents(), ['Équilibré · 1 niveau', 'Équilibré · 2 niveaux'])
    await lab.locator('.brief').screenshot({ path: fileURLToPath(new URL('./analyser-variants.png', import.meta.url)) })
    await lab.locator('.lab-more summary').click()
    await field('lab-seconds').fill('300'); await field('lab-budget').fill('60')
    await launch.click()
    await page.waitForFunction(() => document.querySelectorAll('.trials tbody tr').length === 1, null, { timeout: 120000 })
    const [maxFile] = await Promise.all([page.waitForEvent('download'), rows.first().getByRole('button', { name: 'Exporter', exact: true }).click()])
    const maxData = JSON.parse(await readFile(await maxFile.path(), 'utf8')), mv = verdict(maxData.launch)
    assert.deepEqual(mv, maxData.verdict); assert.equal(maxData.launch.objective, undefined); assert.equal(maxData.launch.fleet, undefined)
    assert.deepEqual(maxData.manifeste.cahier.vary, { key: 'levels', values: ['1', '2'] })
    const variantNames = maxData.manifeste.candidats.map((c) => c.nom)
    assert.deepEqual(variantNames, ['Équilibré · 1 niveau', 'Équilibré · 2 niveaux'])
    assert.deepEqual(maxData.manifeste.candidats.map((c) => c.plan.levels), [1, 2])
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('kinesis.plans.v1')).map((p) => p.name)), ['Équilibré'], 'variante enregistrée comme plan')
    const maxSentence = await lab.locator('.verdict-sentence').innerText()
    mv.candidates.forEach((cv, c) => {
      const d = cv.points.find((p) => p.fleet === cv.peak)?.decision
      const said = mv.order.includes(c) ? (cv.retained !== null ? `${variantNames[c]} plafonne à ${fmt(d.mean)} ± ${fmt(d.half)} lignes/h` : `${variantNames[c]} : ${fmt(d.mean)} ± ${fmt(d.half)} lignes/h`)
        : d?.state === 'converged' ? `${variantNames[c]} : plafond non trouvé` : `${variantNames[c]} incertain`
      assert.ok(maxSentence.includes(said), `phrase : ${maxSentence}`)
      assert.deepEqual(cv.retained === null ? [] : [cv.retained], cv.retained === null ? [] : [cv.saturation])
    })
    await lab.locator('.board').evaluate((e) => { e.scrollTop = 0 })
    await shot('max')
    await page.setViewportSize({ width: 390, height: 844 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 390), 'page plus large que l’écran (variantes)')
    await lab.locator('.vary').scrollIntoViewIfNeeded()
    await shot('variants-mobile')
    await page.setViewportSize({ width: 1280, height: 800 })

    assert.deepEqual(errors, [], 'erreurs console')
    const summary = { max: maxSentence, wallSeconds: Math.round(wall), workers: m.protocole.workers, replications: data.launch.results.length, replayed, sentence, secondsPerRobot: data.launch.secondsPerRobot,
      budget30: { replications: timed.launch.results.length, sentence: budgetSentence }, fixed: fixedSentence, p95 }
    console.log(`Analyser vérifié (un seul run, 300 s simulées, budget 40 s, ${summary.workers} Workers) : ${summary.replications} réplications en ${summary.wallSeconds} s, ${replayed} rejouées identiques sous Node, verdict recalculé depuis l’export ; « ${sentence} » ; échéance de 30 s à 10 800 s simulées : ${timed.launch.results.length} réplications, « ${budgetSentence} » ; robots fixés : « ${fixedSentence} » ; interface p95 ${p95.toFixed(1)} ms pendant le calcul ; capacité maximale, variantes 1 et 2 niveaux, budget 60 s : ${maxData.launch.results.length} réplications, « ${maxSentence} »`)
    return summary
  } finally { await page.close() }
}
