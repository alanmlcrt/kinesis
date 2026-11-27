// Vérification dans le navigateur : erreurs console, cadence mesurée, capture.
// Sert le build (`npm run build` d'abord) avec `vite preview`, l'ouvre dans Chromium.
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { checkRemaining } from './remaining.mjs'
import { checkClassic } from './classic.mjs'
import { checkTheme } from './theme.mjs'
import { checkExploration } from './exploration.mjs'
import { checkControl } from './control.mjs'
import { checkProfiles } from './profiles.mjs'
import { checkRhcr } from './rhcr.mjs'
import { checkLab } from './lab.mjs'
import { checkSweep } from './sweep.mjs'
import { checkBrush } from './brush.mjs'
import { expected, openBench, resetPlan, usePlan } from './plans.mjs'
import { calibrate, cadenceMeasurable, checkCadence, frames, mode, ORIGIN, REFERENCE_LIMIT, serve, unverifiedVerdict } from './serve.mjs'
import { DEFAULT_LAYOUT, PRESETS, storageSlots } from '../src/sim/layout.ts'

const SECONDS = 5

// Processus Node possédé par ce check, port attribué par l'OS : aucun serveur existant testé par erreur.
const server = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)),
  'preview', '--host', '127.0.0.1', '--port', '0', '--strictPort'], { windowsHide: true })
let browser
try {
  let PAGE = await new Promise((resolve, reject) => {
    let output = ''
    const timeout = setTimeout(() => reject(new Error('vite preview ne répond pas')), 15000)
    server.stdout.on('data', (chunk) => {
      output += chunk.toString()
      // Vite colore sa sortie sous Windows même vers un tube : codes ANSI retirés avant lecture du port.
      const url = output.replace(/\x1b\[[0-9;]*m/g, '').match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
      if (url) { clearTimeout(timeout); resolve(`${url}#simulation`) }
    })
    server.stderr.on('data', (chunk) => { output += chunk.toString() })
    server.once('error', (error) => { clearTimeout(timeout); reject(error) })
    server.once('exit', (code) => { clearTimeout(timeout); reject(new Error(`Vite arrêté (${code}) : ${output.slice(-2000)}`)) })
  })
  try {
    assert.equal((await fetch(PAGE)).status, 200)
    const icon = await fetch(new URL('favicon.svg', PAGE))
    assert.equal(icon.status, 200, 'icône du navigateur absente du build')
    assert.match(icon.headers.get('content-type') ?? '', /image\/svg\+xml/)
  } catch (error) {
    if (error.cause?.code !== 'EPERM') throw error
    // Connexion locale interdite par l'environnement : build servi par interception (serve.mjs).
    mode.routed = true; PAGE = `${ORIGIN}#simulation`
    await readFile(fileURLToPath(new URL('../dist/favicon.svg', import.meta.url)))
    console.log('Connexion locale refusée (EPERM) : dist/ servi par interception Playwright, vite preview non joignable.')
  }

  // GPU réel si possible ; le moteur de rendu effectivement utilisé est relevé plus bas.
  browser = serve(await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu'] }))
  const blank = await calibrate(browser)
  console.log(`rAF sur page vide : p95 ${blank.toFixed(1)} ms${cadenceMeasurable() ? '' : ` — ≥ ${REFERENCE_LIMIT} ms, cadence limitée par l’environnement : contrôles de cadence non vérifiés, images/s rapportées non représentatives`}`)
  await checkSweep({ browser, PAGE })
  const lab = await checkLab({ browser, PAGE })
  const brush = await checkBrush({ browser, PAGE })
  console.log(`Pinceau vérifié : trait rapide sans trou, travée centrée, clic droit = gomme, zone jusqu’au bord droit ; survol 80 × 64 : ${brush.hoverMs} ms par déplacement`)
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('requestfailed', (request) => errors.push(`requête échouée : ${request.url()} (${request.failure()?.errorText})`))

  const assertRenderedPlan = async () => {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    await page.evaluate(() => {
      const { sim, robotMeshes, binMeshes, geometry } = window.kinesis
      const { scene } = window.kinesisView
      const checkInstances = (meshes, count) => {
        for (const mesh of meshes) {
          if (mesh.count !== count) throw new Error('Nombre d’instances différent du moteur')
          for (let i = 0; i < count * 16; i++) {
            if (!Number.isFinite(mesh.instanceMatrix.array[i])) throw new Error('Matrice d’instance non finie')
          }
        }
      }
      checkInstances(robotMeshes, sim.robots.length); checkInstances(binMeshes, sim.bins.length)
      for (const parts of [robotMeshes, binMeshes]) for (const mesh of parts.slice(1)) {
        const expected = parts[0].instanceMatrix.array, actual = mesh.instanceMatrix.array
        for (let i = 0; i < expected.length; i++) {
          if (actual[i] !== expected[i]) throw new Error('Pièces d’un robot/bac désynchronisées')
        }
      }
      for (const [name, cells] of [['rack', sim.columns.map((c) => c.cell)], ['station', sim.stations]]) {
        const meshes = []
        scene.traverse((object) => { if (object.name.startsWith(`${name}-`)) meshes.push(object) })
        if (meshes.length !== (name === 'rack' ? 3 : 2)) throw new Error('Équipement absent ou dupliqué')
        checkInstances(meshes, cells.length)
        for (const mesh of meshes) for (const [i, cell] of cells.entries()) {
          const a = mesh.instanceMatrix.array, offset = i * 16
          if (Math.abs(a[offset + 12] - (cell % sim.width - sim.width / 2 + .5)) > 1e-5 ||
              a[offset + 13] !== 0 || Math.abs(a[offset + 14] - (Math.floor(cell / sim.width) - sim.depth / 2 + .5)) > 1e-5) {
            throw new Error('Position de rack/station différente du plan')
          }
        }
      }
      for (const r of sim.robots) {
        const a = robotMeshes[0].instanceMatrix.array, offset = r.id * 16
        // Jusqu’à une case depuis la position discrète pendant le transit, plus 0,2 d’interpolation.
        if (Math.abs(a[offset + 12] - (r.x - sim.width / 2 + .5)) > 1.2 ||
            Math.abs(a[offset + 14] - (r.z - sim.depth / 2 + .5)) > 1.2 ||
            a[offset + 13] < geometry.robotCenterY - 1e-5) throw new Error('Robot affiché hors de sa position simulée')
      }
    })
  }

  await page.goto(PAGE)
  await page.waitForSelector('canvas')
  await page.waitForTimeout(1000) // laisse passer le premier rendu
  await assertRenderedPlan()
  const theme = await checkTheme(page)
  const geometry = await page.evaluate(() => {
    const { geometry: g, robotMeshes, binMeshes } = window.kinesis
    const bounds = (meshes) => meshes.map((m) => { m.geometry.computeBoundingBox(); return m.geometry.boundingBox })
    const robots = bounds(robotMeshes), bins = bounds(binMeshes), eps = 1e-5
    for (const b of robots) {
      if (b.min.x < -g.robotHalfWidth - eps || b.max.x > g.robotHalfWidth + eps ||
          b.min.z < -g.robotHalfDepth - eps || b.max.z > g.robotHalfDepth + eps) throw new Error('Asset robot hors enveloppe')
    }
    const robotFloor = g.robotCenterY + Math.min(...robots.map((b) => b.min.y))
    const supportTop = g.robotCenterY + Math.max(...robots.map((b) => b.max.y))
    const binBottom = g.robotCenterY + g.carriedBinOffsetY + Math.min(...bins.map((b) => b.min.y))
    if (robotFloor < -eps || Math.abs(supportTop - binBottom) > eps) throw new Error('Support du bac ou contact au sol incohérent')
    for (const b of bins) {
      if (b.min.x < -g.binHalfWidth - eps || b.max.x > g.binHalfWidth + eps ||
          b.min.z < -g.binHalfDepth - eps || b.max.z > g.binHalfDepth + eps ||
          b.min.y < g.binBottomY - eps || b.max.y > g.binTopY + eps) throw new Error('Asset bac hors enveloppe')
    }
    for (const name of ['station-0', 'station-1']) {
      const p = window.kinesisView.scene.getObjectByName(name).geometry.attributes.position
      for (let i = 0; i < p.count; i += 3) {
        const minX = Math.min(p.getX(i), p.getX(i + 1), p.getX(i + 2)), maxX = Math.max(p.getX(i), p.getX(i + 1), p.getX(i + 2))
        const minZ = Math.min(p.getZ(i), p.getZ(i + 1), p.getZ(i + 2)), maxZ = Math.max(p.getZ(i), p.getZ(i + 1), p.getZ(i + 2))
        const maxY = Math.max(p.getY(i), p.getY(i + 1), p.getY(i + 2))
        if (maxY > robotFloor + eps && minX < g.robotHalfWidth && maxX > -g.robotHalfWidth &&
            minZ < g.robotHalfDepth && maxZ > -g.robotHalfDepth) throw new Error('Station intersectant l’enveloppe du robot')
      }
    }
    return { robotFloor, supportTop, binBottom, robotParts: robots.length, binParts: bins.length }
  })

  // Mesure image par image : cadence et déplacement de toutes les instances.
  const measure = (seconds) => page.evaluate((seconds) => new Promise((resolve) => {
    const mesh = window.kinesis?.mesh
    const matrices = mesh?.instanceMatrix.array
    const previous = matrices ? new Float32Array(matrices) : null
    const binMatrices = window.kinesis?.bins?.instanceMatrix.array
    const previousBins = binMatrices ? new Float32Array(binMatrices) : null
    const dts = [], moves = []
    let last, maxMove = 0, binMove = 0
    const end = performance.now() + seconds * 1000
    const tick = (t) => {
      if (last !== undefined) dts.push(t - last)
      if (matrices && last !== undefined) {
        let total = 0
        for (let i = 0; i < mesh.count; i++) {
          const offset = i * 16
          const move = Math.hypot(matrices[offset + 12] - previous[offset + 12],
            matrices[offset + 13] - previous[offset + 13], matrices[offset + 14] - previous[offset + 14])
          total += move
          maxMove = Math.max(maxMove, move)
        }
        moves.push(total)
      }
      if (binMatrices && last !== undefined) {
        for (let i = 0; i < binMatrices.length; i++) binMove += Math.abs(binMatrices[i] - previousBins[i])
      }
      if (matrices) previous.set(matrices)
      if (binMatrices) previousBins.set(binMatrices)
      last = t
      if (t < end) return requestAnimationFrame(tick)
      const mean = dts.reduce((a, d) => a + d, 0) / dts.length
      const sorted = [...dts].sort((a, b) => a - b)
      resolve({
        frames: dts.length, fps: 1000 / mean, p95: sorted[Math.floor(dts.length * 0.95)], max: sorted.at(-1),
        robot: !!mesh, count: mesh?.count, instanced: mesh?.isInstancedMesh,
        still: moves.filter((m) => m === 0).length, maxMove,
        totalMove: moves.reduce((a, m) => a + m, 0), binMove, meanDt: mean,
        drawCalls: window.kinesisView.gl.info.render.calls,
        triangles: window.kinesisView.gl.info.render.triangles,
      })
    }
    requestAnimationFrame(tick)
  }), seconds)

  const renderer = await page.evaluate(() => {
    const gl = document.querySelector('canvas').getContext('webgl2')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'inconnu'
  })
  const results = []
  console.log(`rendu WebGL : ${renderer}; 1280×800; graine 1; vitesse 1×; un seul run par flotte, solveur non validé`)
  for (const count of [20, 100]) {
    await page.getByLabel('Robots', { exact: true }).fill(String(count))
    await page.waitForFunction((n) => window.kinesis?.mesh?.count === n, count)
    await page.getByRole('button', { name: '10×', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.bins.some((b) => b.carrier !== -1), null, { timeout: 30000 })
    await page.getByRole('button', { name: '1×', exact: true }).click()
    // La mesure inclut un cycle 3D actif ; aucun protocole de débit scientifique ici.
    const stats = await measure(SECONDS)
    assert.equal(stats.count, count)
    assert.equal(stats.instanced, true)
    assert.ok(stats.totalMove > 0, 'flotte bloquée')
    assert.ok(stats.binMove > 0, 'aucun bac en mouvement pendant la mesure')
    // Tolérance 3× à 2 cases/s : useFrame et la sonde rAF ne s'exécutent pas au même instant.
    assert.ok(stats.maxMove <= 6 * stats.max / 1000 + 0.01, `saut dans le rendu interpolé : ${JSON.stringify(stats)}`)
    await page.screenshot({ path: fileURLToPath(new URL(`./scene-${count}.png`, import.meta.url)) })
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    const paused = await measure(1)
    assert.equal(paused.totalMove, 0, 'la flotte bouge en pause')
    assert.equal(paused.binMove, 0, 'les bacs bougent en pause')
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    results.push(stats)
    console.log(`flotte : ${count} robots`)
    console.log(`cadence         : ${stats.fps.toFixed(1)} images/s sur ${SECONDS} s (${stats.frames} images)`)
    console.log(`durée d'image   : p95 ${stats.p95.toFixed(1)} ms, max ${stats.max.toFixed(1)} ms`)
    console.log(`flotte (1×)     : déplacement individuel max ${stats.maxMove.toFixed(3)} case/image`)
    console.log(`flotte en pause : déplacement total ${paused.totalMove.toFixed(3)} case sur 1 s`)
  }
  await page.getByRole('button', { name: '10×', exact: true }).click()
  assert.equal(await page.getByRole('button', { name: '10×', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.ok((await measure(1)).totalMove > 0)
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.getByLabel('Robots', { exact: true }).fill('20')
  await page.waitForFunction(() => window.kinesis?.mesh?.count === 20)
  assert.equal((await measure(0.5)).totalMove, 0, 'changement de flotte en pause')
  // Cycle 3D réel via les commandes de lecture ; aucun step injecté dans la page.
  await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  await page.waitForFunction(() => window.kinesis.sim.robots.some((r) => r.phase === 'upTake'), null, { timeout: 30000, polling: 'raf' })
  await page.screenshot({ path: fileURLToPath(new URL('./climbing.png', import.meta.url)) })
  // À 10×, la prise ne dure que 80 ms : observer et cliquer dans le même tour du navigateur.
  await page.waitForFunction(() => {
    if (!window.kinesis.sim.robots.some((r) => r.phase === 'take' && r.progress > 0)) return false
    const pause = Array.from(document.querySelectorAll('.panel button')).find((button) => button.textContent === 'Pause')
    if (!pause) return false
    pause.click()
    return true
  }, null, { timeout: 30000, polling: 'raf' })
  await page.getByRole('button', { name: 'Lecture', exact: true }).waitFor()
  const transfer = await page.evaluate(() => {
    const { sim, bins, mesh } = window.kinesis
    const r = sim.robots.find((r) => r.phase === 'take')
    if (!r) return null
    return { robot: r.id, bin: r.bin, level: r.level, progress: r.progress,
      robotY: mesh.instanceMatrix.array[r.id * 16 + 13], binY: bins.instanceMatrix.array[r.bin * 16 + 13],
      columns: sim.columns.length, bins: bins.count }
  })
  assert.ok(transfer && transfer.level > 0 && transfer.robotY > 0.2 && transfer.binY > transfer.robotY)
  assert.equal(transfer.columns, DEFAULT_LAYOUT.racks.length)
  assert.equal(transfer.bins, storageSlots(DEFAULT_LAYOUT), 'deux bacs par niveau et par travée')
  await page.evaluate((robotId) => {
    const { sim } = window.kinesis, r = sim.robots[robotId]
    const { camera, controls } = window.kinesisView.get()
    window.kinesisSavedView = { position: camera.position.toArray(), target: controls.target.toArray() }
    const x = r.x - sim.width / 2 + 0.5, z = r.z - sim.depth / 2 + 0.5
    camera.position.set(x - 5, 8, z + 8)
    controls.target.set(x + 0.5, 3, z)
    controls.update()
  }, transfer.robot)
  await page.waitForTimeout(100)
  await page.screenshot({ path: fileURLToPath(new URL('./transfer.png', import.meta.url)) })
  const transferPause = await measure(0.5)
  assert.equal(transferPause.totalMove + transferPause.binMove, 0, 'transfert non figé en pause')
  // Vues rapprochées des vrais assets du run, pour contrôler les détails et les intersections.
  await page.evaluate((robotId) => {
    const { camera, controls } = window.kinesisView.get(), { mesh, bins, sim } = window.kinesis
    const r = sim.robots[robotId], a = bins.instanceMatrix.array, offset = r.bin * 16
    const x = a[offset + 12], y = a[offset + 13], z = a[offset + 14]
    camera.position.set(x - 1.6, y + 1.1, z + 1.7)
    controls.target.set(x, y, z); controls.update()
    const floorRobot = sim.robots.find((r) => r.level === 0 && r.bin === -1)
    window.kinesisFloorRobot = floorRobot?.id ?? robotId
  }, transfer.robot)
  await page.waitForTimeout(100)
  await page.screenshot({ path: fileURLToPath(new URL('./bin-detail.png', import.meta.url)) })
  await page.evaluate(() => {
    const { camera, controls } = window.kinesisView.get(), { mesh } = window.kinesis
    const a = mesh.instanceMatrix.array, offset = window.kinesisFloorRobot * 16
    const x = a[offset + 12], y = a[offset + 13], z = a[offset + 14]
    camera.position.set(x - 1.2, y + .85, z + 1.3)
    controls.target.set(x, y + .05, z); controls.update()
  })
  await page.waitForTimeout(100)
  await page.screenshot({ path: fileURLToPath(new URL('./robot-detail.png', import.meta.url)) })
  await page.evaluate(() => {
    const { camera, controls } = window.kinesisView.get(), saved = window.kinesisSavedView
    camera.position.fromArray(saved.position)
    controls.target.fromArray(saved.target)
    controls.update()
  })
  await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  await page.waitForFunction(() => window.kinesis.sim.robots.some((r) => r.returns > 0), null, { timeout: 30000 })
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  const completed = await page.evaluate(() => window.kinesis.sim.robots.filter((r) => r.returns > 0).length)
  assert.ok(completed > 0)
  console.log('Cycle 3D vérifié : montée, transfert latéral figé en pause, station et remise en stock')
  const layouts = []
  for (const [preset, width, depth, levels] of [['skypod-dense', 48, 32, 4], ['skypod-balanced', 64, 40, 6]]) {
    const { columns } = expected(preset, width, depth, levels), stations = 4
    await page.locator('#tab-concevoir').click()
    await page.getByLabel('Niveaux', { exact: true }).fill(String(levels))
    await usePlan(page, preset, width, depth)
    await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
    await page.waitForFunction(({ columns, levels }) => window.kinesis.sim.columns.length === columns && window.kinesis.sim.levels === levels, { columns, levels })
    assert.equal(await page.evaluate(() => window.kinesis.sim.stations.length), stations)
    assert.equal(await page.getByRole('button', { name: 'Lecture', exact: true }).count(), 1, 'appliquer conserve la pause')
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(() => window.kinesis.sim.bins.some((b) => b.carrier !== -1), null, { timeout: 30000 })
    await page.getByRole('button', { name: '1×', exact: true }).click()
    const stats = await measure(SECONDS)
    assert.ok(stats.totalMove > 0 && stats.binMove > 0)
    layouts.push({ preset, columns, levels, stations, ...stats })
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await page.screenshot({ path: fileURLToPath(new URL(`./layout-${preset}.png`, import.meta.url)) })
    console.log(`plan ${preset} : ${columns} travées, ${levels} niveaux, ${stats.fps.toFixed(1)} images/s, p95 ${stats.p95.toFixed(1)} ms, max ${stats.max.toFixed(1)} ms`)
    await page.getByRole('button', { name: '10×', exact: true }).click()
  }
  // Brouillon, erreur récupérable, génération et placement clavier puis application réelle.
  await resetPlan(page)
  await page.locator('#tab-concevoir').click()
  // Dimensions modifiées directement sur la matrice : le brouillon change, pas le run.
  await page.getByLabel('Largeur (cellules)').fill('50')
  await page.locator('svg.plan[aria-label^="Plan 50 par 32"]').waitFor()
  await page.getByRole('button', { name: 'Largeur : plus' }).click()
  await page.locator('svg.plan[aria-label^="Plan 52 par 32"]').waitFor()
  assert.equal(await page.evaluate(() => window.kinesis.sim.columns.length), DEFAULT_LAYOUT.racks.length)
  // Poignée tirée à la souris, puis peinture d'une rangée annulée en un seul geste (régression : historique figé au début du geste).
  const handle = await page.locator('[data-handle=x]').boundingBox()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down()
  await page.mouse.move(handle.x + 80, handle.y + handle.height / 2, { steps: 6 }); await page.mouse.up()
  assert.ok(Number(await page.getByLabel('Largeur (cellules)').inputValue()) > 52, 'poignée de largeur sans effet')
  const racksBefore = await page.locator('.plan-rack').count()
  const [from, to] = await Promise.all(['48,2', '48,20'].map((c) => page.locator(`[data-cell="${c}"]`).boundingBox()))
  await page.mouse.move(from.x + 2, from.y + 2); await page.mouse.down()
  await page.mouse.move(to.x + 2, to.y + 2, { steps: 20 }); await page.mouse.up()
  assert.equal(await page.locator('.plan-rack').count(), racksBefore + 19, 'rangée continue peinte incomplète (lignes 2 à 20)')
  await page.getByRole('button', { name: 'Annuler la modification', exact: true }).click()
  assert.equal(await page.locator('.plan-rack').count(), racksBefore, 'un geste de peinture doit s’annuler en une fois')
  await page.locator('[data-preset="skypod-balanced"]').click() // un modèle s'applique sur le sol courant
  await page.getByLabel('Largeur (cellules)').fill('16')
  await page.locator('.regular-settings summary').click()
  await page.getByLabel('Rangées', { exact: true }).fill('12')
  await page.getByRole('button', { name: 'Générer le plan' }).click()
  await page.getByRole('alert').filter({ hasText: 'trop petit' }).waitFor()
  assert.equal(await page.evaluate(() => window.kinesis.sim.columns.length), DEFAULT_LAYOUT.racks.length, 'un brouillon a modifié le run')
  await page.getByLabel('Largeur (cellules)').fill('32')
  await page.getByLabel('Profondeur (cellules)').fill('24')
  await page.getByLabel('Rangées', { exact: true }).fill('3')
  await page.getByLabel('Travées / rangée').fill('5')
  await page.getByLabel('Stations', { exact: true }).fill('2')
  await page.getByLabel('Niveaux', { exact: true }).fill('3')
  await page.getByLabel('Remplissage (%)').fill('50')
  await page.locator(`[name=\"storage\"][value=\"${'near-station'}\"]`).check()
  await page.getByLabel('Robots', { exact: true }).last().fill('17')
  await page.getByRole('button', { name: 'Générer le plan' }).click()
  await page.getByRole('button', { name: 'Gomme', exact: true }).click()
  const plan = page.locator('svg.plan')
  await plan.focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter') // enlève la travée (4, 2) : première allée en x = 4
  await page.getByRole('button', { name: 'Station', exact: true }).click()
  await plan.focus()
  await page.keyboard.press('Enter') // station au même emplacement libéré
  await page.getByRole('button', { name: 'Travée', exact: true }).click()
  await plan.focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter') // chevauchement avec la travée suivante
  await page.getByRole('alert').filter({ hasText: 'chevauchent' }).waitFor()
  await page.locator('[data-cell="6,14"]').click()
  // Pointer sur une case du plan : ajouter puis retirer une travée sans changer le run.
  await page.locator('.plan-cell').nth(7 * 16 + 5).click()
  await page.getByRole('button', { name: 'Gomme', exact: true }).click()
  await page.locator('.plan-cell').nth(7 * 16 + 5).click()
  await page.getByRole('button', { name: 'Annuler la modification', exact: true }).click()
  await page.locator('.plan-cell').nth(7 * 16 + 5).click() // effacer à nouveau, après annulation
  await page.screenshot({ path: fileURLToPath(new URL('./editor.png', import.meta.url)) })
  await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
  await page.waitForFunction(() => window.kinesis.sim.width === 32 && window.kinesis.mesh.count === 17)
  await assertRenderedPlan()
  assert.equal(await page.evaluate(() => window.kinesis.sim.columns.length), 15)
  assert.equal(await page.evaluate(() => window.kinesis.sim.stations.length), 3)
  assert.equal(await page.evaluate(() => window.kinesis.sim.bins.length), 45)
  assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0)
  assert.equal(await page.getByLabel('Robots', { exact: true }).inputValue(), '17')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await page.waitForFunction(() => window.kinesis?.mesh.count === 17)
  assert.equal(await page.evaluate(() => window.kinesis.sim.width), 32)
  assert.equal(await page.evaluate(() => window.kinesis.sim.bins.length), 45)
  assert.equal(await page.evaluate(() => window.kinesis.sim.tick), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: '10×', exact: true }).click()
  await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  await page.waitForFunction(() => window.kinesis.sim.robots.some((r) => r.returns > 0), null, { timeout: 30000 })
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.locator('#tab-concevoir').click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.locator('.editor').evaluate((p) => {
    const r = p.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
  }))
  await page.screenshot({ path: fileURLToPath(new URL('./editor-mobile.png', import.meta.url)) })
  await page.locator('svg.plan').scrollIntoViewIfNeeded()
  await page.getByRole('button', { name: 'Station', exact: true }).click()
  await page.locator('[data-cell="0,0"]').click()
  assert.equal(await page.evaluate(() => window.kinesis.sim.stations.length), 3, 'édition mobile appliquée sans validation')
  await page.screenshot({ path: fileURLToPath(new URL('./editor-mobile-plan.png', import.meta.url)) })
  await page.locator('#tab-simulation').click()
  await page.setViewportSize({ width: 1280, height: 800 })
  await resetPlan(page)
  console.log('Éditeur vérifié : presets, génération, placement/effacement clavier, erreurs, brouillon isolé, niveaux, rangement, flotte personnalisée et cycle complet')
  await page.locator('.dock-info-wrap button').focus()
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.dock-info-wrap button').getAttribute('aria-expanded'), 'true')
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('.dock-info-wrap button').getAttribute('aria-expanded'), 'false')
  await page.getByLabel('Robots', { exact: true }).focus()
  // Champ numérique natif : flèche haut fonctionne au clavier sur tous les OS (y compris macOS).
  await page.keyboard.press('ArrowUp')
  await page.waitForFunction(() => window.kinesis?.mesh?.count === 21)
  // Régression : changer la flotte au clavier laisse le focus sur le choix de flotte, l'éditeur reste fermé.
  assert.equal(await page.evaluate(() => document.activeElement.id), 'fleet', 'focus déplacé par le choix de flotte')
  assert.equal(await page.locator('.editor').count(), 0, 'éditeur ouvert par le choix de flotte')
  await page.getByLabel('Robots', { exact: true }).fill('100')
  await page.waitForFunction(() => window.kinesis?.mesh?.count === 100)
  // Étape 4 : temps perdu calculé par le moteur, carte 3D et coupe 2D identiques au moteur.
  const wasPaused = await page.getByRole('button', { name: 'Lecture', exact: true }).count() === 1
  if (wasPaused) await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  await page.getByRole('button', { name: '10×', exact: true }).click()
  // 30 s : plancher de vitesse quand la cadence est mesurable. Sinon (rAF limité à 5–15 images/s par l'environnement),
  // 1 500 pas à 10× prennent 30 s à plus d'une minute : 240 s, et le plancher de vitesse est déclaré non vérifié.
  const fast = cadenceMeasurable()
  await page.waitForFunction(() => window.kinesis.sim.lostSteps > 0 && window.kinesis.sim.tick > 1500, null, { timeout: fast ? 30000 : 240000 })
  if (!fast) frames.unverified.push('vitesse 10× : 1 500 pas en moins de 30 s (attente portée à 240 s, cadence limitée par l’environnement)')
  await page.getByRole('button', { name: 'Pause', exact: true }).click()
  await page.getByRole('button', { name: '1×', exact: true }).click()
  await page.locator('#inspector-tab-congestion').click()
  await page.locator('.cut').waitFor()
  await page.waitForTimeout(600) // deux rafraîchissements à 4 Hz
  const congestion = await page.evaluate(() => {
    const { sim } = window.kinesis, cells = sim.width * sim.depth
    const layer = window.kinesisView.scene.getObjectByName('lost-time'), data = layer.material.map.image.data
    const ctx = document.querySelector('.cut').getContext('2d'), cut = ctx.getImageData(0, 0, sim.width, sim.depth).data
    let max = 0, top = 0, nonzero = 0
    for (let c = 0; c < cells; c++) {
      const v = sim.lost[c]
      if (v > max) { max = v; top = c }
      const o = ((sim.depth - 1 - Math.floor(c / sim.width)) * sim.width + c % sim.width) * 4
      if ((data[o + 3] > 0) !== (v > 0)) throw new Error('Texture 3D différente du moteur')
      if (v > 0) nonzero++
    }
    const o3 = ((sim.depth - 1 - Math.floor(top / sim.width)) * sim.width + top % sim.width) * 4
    const rgb = (a, o) => Array.from(a.slice(o, o + 3))
    if (sim.lost.reduce((a, v) => a + v, 0) !== sim.lostSteps) throw new Error('Cumul par case différent du total')
    return { tick: sim.tick, robots: sim.robots.length, lostSteps: sim.lostSteps, freeSteps: sim.freeSteps, nonzero, max, top,
      layerY: layer.position.y, top3d: rgb(data, o3), top2d: rgb(cut, top * 4),
      text: document.querySelector('.congestion').innerText, statusText: document.querySelector('.sim-status-strip').innerText }
  })
  assert.deepEqual(congestion.top3d, [253, 231, 37], 'case maximale non jaune (viridis) en 3D')
  assert.deepEqual(congestion.top2d, [253, 231, 37], 'case maximale non jaune (viridis) dans la coupe')
  assert.ok(congestion.nonzero > 0 && Math.abs(congestion.layerY) < .01)
  for (const label of ['Un seul run', 'solveur non validé', 'chauffe incluse']) {
    assert.ok(congestion.statusText.includes(label), `mention absente : ${label}`)
  }
  for (const label of ['bacs/h', '% du trajet libre']) {
    assert.ok(congestion.text.includes(label), `mention absente : ${label}`)
  }
  assert.ok(congestion.text.toUpperCase().includes('TEMPS PERDU, SOL'), 'titre coupe absent')
  const maxText = `${(congestion.max * .1).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} s`
  assert.ok(congestion.text.includes(`case (${congestion.top % 48}, ${Math.floor(congestion.top / 48)}), ${maxText}`), 'maximum affiché différent du moteur')
  const cut = await page.locator('.cut').boundingBox()
  await page.mouse.move(cut.x + (congestion.top % 48 + .5) * cut.width / 48, cut.y + (Math.floor(congestion.top / 48) + .5) * cut.height / 32)
  await page.locator('.congestion').getByText(`Case (${congestion.top % 48}, ${Math.floor(congestion.top / 48)}) : ${maxText}`).waitFor()
  await page.screenshot({ path: fileURLToPath(new URL('./congestion.png', import.meta.url)) })
  await page.getByRole('button', { name: 'N2', exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.locator('.congestion h2').getByText('Temps perdu, niveau 2').waitFor()
  await page.locator('.congestion').getByText('Aucun temps perdu à ce niveau : la colonne est réservée avant la montée.').waitFor()
  assert.ok(Math.abs(await page.evaluate(() => window.kinesisView.scene.getObjectByName('lost-time').position.y) - 2 * 1.4) < .01, 'coupe 3D au mauvais niveau')
  await page.screenshot({ path: fileURLToPath(new URL('./congestion-level.png', import.meta.url)) })
  await page.getByRole('button', { name: 'Sol', exact: true }).click()
  const pausedLost = await page.evaluate(() => window.kinesis.sim.lostSteps)
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.kinesis.sim.lostSteps), pausedLost, 'temps perdu modifié en pause')
  if (!wasPaused && await page.getByRole('button', { name: 'Lecture', exact: true }).count()) await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  console.log(`Temps perdu vérifié : ${congestion.robots} robots, ${congestion.tick} pas, ${congestion.lostSteps} pas perdus / ${congestion.freeSteps} pas libres, ${congestion.nonzero} cases`)
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.locator('.panel').evaluate((p) => {
    const r = p.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight
  }), 'panneau hors écran sur mobile')
  await page.locator('.inspector-close').click()
  await page.screenshot({ path: fileURLToPath(new URL('./mobile.png', import.meta.url)) })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await page.waitForFunction(() => window.kinesis?.mesh?.count === 100)
  assert.equal((await measure(0.5)).totalMove, 0, 'lecture automatique malgré mouvement réduit')
  assert.equal(await page.locator('.sim-inspector').count(), 0, 'inspecteur déplié par défaut sur téléphone')
  await page.locator('.sim-inspector-toggle').focus()
  await page.keyboard.press('Enter')
  await page.locator('#inspector-tab-congestion').click()
  assert.ok(await page.evaluate(() => {
    const a = document.querySelector('.panel').getBoundingClientRect(), b = document.querySelector('.sim-inspector').getBoundingClientRect()
    return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= a.top
  }), 'inspecteur hors écran ou superposé aux commandes sur mobile')
  await page.screenshot({ path: fileURLToPath(new URL('./congestion-mobile.png', import.meta.url)) })
  await page.locator('.inspector-close').click()
  const resourceCounts = []
  const textureCounts = []
  for (const preset of ['skypod-dense', 'skypod-flow', 'skypod-balanced', 'skypod-flow', 'skypod-balanced']) {
    await page.locator('#tab-concevoir').click()
    await page.locator(`[data-preset="${preset}"]`).click()
    await page.getByLabel('Robots', { exact: true }).last().fill('20')
    await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
    await page.waitForTimeout(100)
    await assertRenderedPlan()
    resourceCounts.push(await page.evaluate(() => window.kinesisView.gl.info.memory.geometries))
    textureCounts.push(await page.evaluate(() => window.kinesisView.gl.info.memory.textures))
    assert.equal(await page.evaluate(() => {
      let racks = 0
      window.kinesisView.scene.traverse((object) => { if (object.name === 'rack-0') racks++ })
      return racks
    }), 1, 'anciens racks encore présents après remplacement du plan')
  }
  assert.equal(resourceCounts[1], resourceCounts[3], 'géométries accumulées à chaque modification')
  assert.equal(resourceCounts[2], resourceCounts[4], 'géométries accumulées sur retour au plan initial')
  assert.equal(textureCounts[1], textureCounts[3], 'textures accumulées à chaque modification')
  assert.equal(textureCounts[2], textureCounts[4], 'textures accumulées sur retour au plan initial')
  await resetPlan(page)
  await page.locator('#tab-concevoir').click()
  await page.locator('[data-preset="skypod-dense"]').click()
  const saved = await page.evaluate(() => localStorage.getItem('kinesis.configuration.v1'))
  await page.getByLabel('Robots', { exact: true }).last().fill('301')
  await page.getByRole('button', { name: 'Appliquer le plan →' }).click()
  await page.getByRole('alert').filter({ hasText: '1 à 300 robots' }).waitFor()
  assert.equal(await page.evaluate(() => window.kinesis.sim.columns.length), DEFAULT_LAYOUT.racks.length, 'plan invalide appliqué')
  assert.equal(await page.evaluate(() => localStorage.getItem('kinesis.configuration.v1')), saved, 'sauvegarde écrasée par un plan invalide')
  await page.locator('#tab-simulation').click()
  await page.locator('.panel').waitFor({ state: 'visible' })
  assert.equal(await page.evaluate(() => window.kinesis.sim.columns.length), DEFAULT_LAYOUT.racks.length, 'brouillon abandonné appliqué')
  // Données invalides ou stockage refusé : l'app doit continuer à fonctionner et prévenir l'utilisateur.
  for (const failure of ['corrupt', 'unsupported', 'read-denied', 'denied']) {
    const probe = await browser.newPage()
    probe.on('pageerror', (error) => errors.push(error.message))
    probe.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
    await probe.addInitScript((failure) => {
      if (failure === 'corrupt') localStorage.setItem('kinesis.configuration.v1', '{invalid-json')
      else if (failure === 'unsupported') localStorage.setItem('kinesis.configuration.v1', '{"version":2}')
      else if (failure === 'read-denied') Object.defineProperty(Storage.prototype, 'getItem', { value() { throw new Error('Storage disabled') } })
      else Object.defineProperty(Storage.prototype, 'setItem', { value() { throw new Error('Storage disabled') } })
    }, failure)
    await probe.goto(PAGE)
    await probe.waitForFunction(() => window.kinesis?.mesh?.count === 20)
    if (failure !== 'denied') {
      await probe.getByRole('alert').filter({ hasText: 'illisible' }).waitFor()
      if (failure !== 'read-denied') assert.equal(await probe.evaluate(() => localStorage.getItem('kinesis.configuration.v1')),
        failure === 'corrupt' ? '{invalid-json' : '{"version":2}', 'sauvegarde invalide écrasée au chargement')
    }
    else {
      await probe.locator('#tab-concevoir').click()
      await probe.locator('[data-preset="skypod-dense"]').click()
      await probe.getByRole('button', { name: 'Appliquer le plan →' }).click()
      await probe.waitForFunction((n) => window.kinesis.sim.columns.length === n, expected('skypod-dense').columns)
      await probe.getByRole('alert').filter({ hasText: 'sauvegarde locale a échoué' }).waitFor()
    }
    await probe.close()
  }
  // Étape 6 : campagne dans un Worker, export recalculé ici (Node) avec le même module pur.
  await page.setViewportSize({ width: 1280, height: 800 })
  await openBench(page)
  assert.equal(await page.evaluate(() => document.activeElement.id), 'campaign-title')
  const dialog = page.locator('section[aria-labelledby="campaign-title"]')
  // Banc d'essai : chaque carte garde son pilotage ; campagnes longues de ce contrôle en trajet entier (RHCR ≈ 50 × plus lent).
  const pilot = (name, method) => dialog.getByRole('combobox', { name: `Pilotage · ${name}`, exact: true }).selectOption(method)
  await pilot('Plan appliqué', 'whole')
  const fill = async (values) => { for (const [name, value] of Object.entries(values)) await dialog.locator(`input[name="${name}"]`).fill(value) }
  for (const [values, message] of [[{ fleets: '0' }, 'robot'], [{ fleets: '20, 20' }, 'double'], [{ fleets: '20', replications: '1' }, '2 à 30'],
    [{ replications: '3', seconds: '10' }, 'durée'], [{ seconds: '1200', seed: '-4' }, 'raine']]) {
    await fill(values)
    await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
    await dialog.getByRole('alert').filter({ hasText: message }).waitFor()
  }
  // Annulation : aucun résultat partiel affiché.
  await fill({ fleets: '100', replications: '30', seconds: '86400', seed: '5' })
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await dialog.getByRole('status').filter({ hasText: 'réplications' }).waitFor()
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  assert.equal(await dialog.locator('table').count(), 0, 'résultat affiché après annulation')
  // Fluidité de la scène pendant un calcul long (le Worker ne bloque pas le fil d'affichage).
  await fill({ fleets: '20, 100', replications: '30', seconds: '1200' })
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  const progressed = () => dialog.locator('progress').evaluate((p) => p.value)
  await dialog.locator('progress').waitFor()
  const before = await progressed()
  const during = await measure(2)
  // Le calcul doit réellement avancer pendant la mesure : sinon la fluidité ne prouve rien.
  assert.ok(await dialog.getByRole('status').count() === 1, 'campagne terminée avant la mesure de fluidité')
  if (cadenceMeasurable()) assert.ok(await progressed() > before, 'aucune réplication calculée pendant la mesure de fluidité')
  // Cadence non mesurable : la fluidité reste « non vérifiée » ; on prouve au moins que le Worker avance.
  else await page.waitForFunction((b) => document.querySelector('section[aria-labelledby="campaign-title"] progress')?.value > b, before, { timeout: 120000 })
  checkCadence(during.p95 < 34, 'scène gelée pendant la campagne', `p95 ${during.p95} ms, seuil 34 ms`)
  await dialog.getByRole('button', { name: 'Annuler' }).click()
  await fill({ fleets: '2, 4, 8', replications: '3', seconds: '800', seed: '5' })
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  const campaignRows = dialog.locator('table').nth(1).locator('tbody tr')
  await campaignRows.nth(2).waitFor({ timeout: 60000 })
  for (const label of ['R = 3 réplications', 'IC 95 %', 'MSER-5', 'solveur non validé', 'une seule configuration, aucune comparaison']) {
    assert.ok((await dialog.innerText()).includes(label), `mention absente : ${label}`)
  }
  await page.screenshot({ path: fileURLToPath(new URL('./campaign.png', import.meta.url)) })
  const [download] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Exporter/ }).click()])
  const exported = JSON.parse(await readFile(await download.path(), 'utf8'))
  const { analyzeFleet, pareto, peak, replicationSeeds, runReplication } = await import('../src/sim/campaign.ts')
  const m = exported.manifeste
  assert.match(m.code, /^[0-9a-f]{7,}/, 'commit absent du manifeste')
  assert.deepEqual(m.grainesReplications, replicationSeeds(5, 3))
  assert.deepEqual(m.parametres.fleets, [2, 4, 8])
  assert.equal(exported.replications.length, 9)
  assert.deepEqual(exported.replications[4], runReplication(m.parametres.configurations[0].layout, 4, m.grainesReplications[1], 800), 'Worker et Node divergent')
  assert.deepEqual(exported.resultats, [2, 4, 8].map((n) => analyzeFleet(exported.replications.filter((r) => r.fleet === n))), 'export non recalculable')
  for (const [i, r] of exported.resultats.entries()) assert.equal(m.chauffe.retenueSecondes[i].secondes, r.warmupSeconds)
  for (const key of ['solveur', 'baseNormalisation', 'confiance', 'date']) assert.ok(m[key], `manifeste sans ${key}`)
  const table = await campaignRows.allInnerTexts()
  const middle = exported.resultats[1]
  if (middle.detected) assert.ok(table[1].includes(`${Math.round(middle.meanThroughput.mean).toLocaleString('fr-FR')} ±`), 'tableau différent de l’export')
  // Étape 7a : comparaison de configurations, base obligatoire et vérifiée, plans nommés enregistrés.
  const planBox = (name) => dialog.getByRole('checkbox', { name, exact: true })
  await dialog.locator('input[name="plan-name"]').fill('Plan appliqué')
  await dialog.getByRole('button', { name: 'Enregistrer le plan appliqué' }).click()
  await dialog.getByRole('status').filter({ hasText: 'différent des plans existants' }).waitFor()
  await dialog.locator('input[name="plan-name"]').fill('Ma démo')
  await dialog.getByRole('button', { name: 'Enregistrer le plan appliqué' }).click()
  await dialog.getByRole('status').filter({ hasText: 'Ma démo' }).waitFor()
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('kinesis.plans.v1')))[0].name, 'Ma démo')
  await planBox('Densité maximale · 48 × 32').check()
  await fill({ fleets: '2, 4', replications: '2', seconds: '800', seed: '9' })
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await dialog.getByRole('alert').filter({ hasText: 'Choisir une base de normalisation' }).waitFor()
  await dialog.getByRole('radio', { name: 'Capacité de stockage égale' }).check()
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await dialog.getByRole('alert').filter({ hasText: `Plan appliqué ${storageSlots(DEFAULT_LAYOUT)}, Densité maximale · 48 × 32 ${storageSlots(PRESETS.dense)}` }).waitFor()
  await planBox('Étendu · 64 × 40').check()
  assert.ok(await planBox('Ma démo').isDisabled(), 'quatrième configuration sélectionnable')
  await dialog.getByRole('radio', { name: 'Emprise au sol égale' }).check()
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await dialog.getByRole('alert').filter({ hasText: 'Emprises différentes' }).waitFor()
  await dialog.getByRole('radio', { name: /Front de Pareto/ }).check()
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await campaignRows.nth(5).waitFor({ timeout: 60000 })
  assert.equal(await dialog.locator('.chart.total g.s2:not(.saturation)').count(), 1, 'troisième série absente du graphique')
  assert.equal(await dialog.locator('.legend-list li').count(), 3)
  assert.ok((await dialog.innerText()).includes('base : Front de Pareto'))
  await dialog.locator('.legend-list').scrollIntoViewIfNeeded()
  await page.screenshot({ path: fileURLToPath(new URL('./campaign-compare.png', import.meta.url)) })
  const [compareDownload] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Exporter/ }).click()])
  const compared = JSON.parse(await readFile(await compareDownload.path(), 'utf8'))
  const mc = compared.manifeste
  assert.deepEqual(mc.configurations.map((c) => [c.nom, c.emplacements, c.empriseCases]),
    [['Plan appliqué', storageSlots(DEFAULT_LAYOUT), 1536], ['Densité maximale · 48 × 32', storageSlots(PRESETS.dense), 1536], ['Étendu · 64 × 40', storageSlots(PRESETS.large), 2560]])
  assert.equal(compared.replications.length, 3 * 2 * 2)
  const recomputed = [0, 1, 2].flatMap((c) => [2, 4].map((n) => analyzeFleet(compared.replications.filter((r) => r.configuration === c && r.fleet === n))))
  assert.deepEqual(compared.resultats, recomputed, 'comparaison non recalculable')
  const peaks = [0, 1, 2].map((c) => peak(recomputed.filter((r) => r.configuration === c)))
  assert.deepEqual(mc.configurations.map((c) => c.surLeFront), pareto(mc.configurations.map((c, i) => ({ slots: c.emplacements, area: c.empriseCases, throughput: peaks[i]?.meanThroughput.mean ?? NaN }))))
  // Mêmes graines pour toutes les configurations (nombres aléatoires communs).
  assert.deepEqual(new Set(compared.replications.map((r) => r.seed)), new Set(mc.grainesReplications))
  // Étape A, banc d'essai : cartes, ce qui varie, même protocole, front capacité/débit, valeurs du moteur.
  await planBox('Densité maximale · 48 × 32').uncheck(); await planBox('Étendu · 64 × 40').uncheck(); await planBox('Ma démo').check()
  await pilot('Ma démo', 'whole')
  assert.equal(await dialog.locator('.varies').getAttribute('data-varies'), '')
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await dialog.getByRole('alert').filter({ hasText: 'rien ne varie' }).waitFor()
  await pilot('Ma démo', 'rhcr')
  assert.equal(await dialog.locator('.varies').getAttribute('data-varies'), 'pilotage')
  assert.ok((await dialog.locator('.varies').innerText()).includes('Trajet entier / RHCR priorisé'))
  await dialog.getByRole('radio', { name: 'Capacité de stockage égale' }).check()
  await fill({ fleets: '2, 4', replications: '2', seconds: '400', seed: '3' })
  assert.ok((await dialog.locator('.varies').innerText()).includes('2, 4 robots · R = 2 · 400 s simulées · graine 3'))
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await dialog.getByRole('button', { name: /Exporter/ }).waitFor({ timeout: 120000 })
  const [benchDownload] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Exporter/ }).click()])
  const bench = JSON.parse(await readFile(await benchDownload.path(), 'utf8')), bp = bench.manifeste.parametres
  assert.deepEqual([bench.manifeste.ceQuiVarie.plan, bench.manifeste.ceQuiVarie.control], [false, true])
  assert.deepEqual(bench.manifeste.configurations.map((c) => [c.nom, c.pilotage]), [['Plan appliqué', 'Trajet entier'], ['Ma démo', 'RHCR priorisé']])
  assert.deepEqual(bp.configurations.map((c) => c.control?.method), [undefined, 'rhcr'])
  assert.equal(bench.replications.length, 2 * 2 * 2)
  for (const r of bench.replications) assert.deepEqual(r, runReplication(bp.configurations[r.configuration].layout, r.fleet, r.seed, 400, r.configuration, bp.configurations[r.configuration].control), 'banc : Worker différent du moteur Node')
  assert.deepEqual(bench.resultats, [0, 1].flatMap((c) => [2, 4].map((n) => analyzeFleet(bench.replications.filter((r) => r.configuration === c && r.fleet === n)))), 'banc non recalculable')
  assert.deepEqual(new Set(bench.replications.map((r) => r.seed)), new Set(replicationSeeds(3, 2)))
  assert.equal(await dialog.locator('.bench-front svg').count(), bench.resultats.some((r) => r.detected) ? 1 : 0, 'front capacité/débit absent')
  await dialog.evaluate((e) => { e.querySelector('.wb-main').scrollTop = 0; e.querySelector('.wb-sidebar-scroll').scrollTop = 0 })
  await page.screenshot({ path: fileURLToPath(new URL('./bench.png', import.meta.url)) })
  await dialog.evaluate((e) => {
    const main = e.querySelector('.wb-main'), front = e.querySelector('.bench-front')
    if (main && front) main.scrollTop += front.getBoundingClientRect().top - main.getBoundingClientRect().top - 16
  })
  await page.screenshot({ path: fileURLToPath(new URL('./bench-results.png', import.meta.url)) })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), 'banc débordant sur mobile')
  await dialog.evaluate((e) => { e.querySelector('.wb-body').scrollTop = 0 })
  await page.screenshot({ path: fileURLToPath(new URL('./bench-mobile.png', import.meta.url)) })
  await dialog.locator('.bench-front').scrollIntoViewIfNeeded()
  await page.screenshot({ path: fileURLToPath(new URL('./bench-results-mobile.png', import.meta.url)) })
  await page.setViewportSize({ width: 1280, height: 800 })
  console.log(`Banc d’essai vérifié : cartes, ce qui varie (pilotage), refus sans variation, même protocole et graines, 8 réplications identiques à Node, front ${bench.manifeste.configurations.map((c) => c.surLeFrontCapaciteDebit).join('/')}`)
  await dialog.getByRole('button', { name: 'Supprimer Ma démo' }).click()
  assert.equal(await page.evaluate(() => localStorage.getItem('kinesis.plans.v1')), '[]')
  assert.equal(await page.evaluate(() => document.activeElement.name), 'plan-name', 'focus perdu après suppression d’un plan')
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1), 'campagne débordante sur mobile')
  await dialog.locator('.legend-list').scrollIntoViewIfNeeded()
  await page.screenshot({ path: fileURLToPath(new URL('./campaign-mobile.png', import.meta.url)) })
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tab-simulation', 'focus non restauré après la campagne')
  console.log(`Campagne vérifiée : erreurs, annulation, fluidité pendant le calcul (p95 ${during.p95} ms), export recalculé ; ` +
    exported.resultats.map((r) => `${r.fleet} robots ${Math.round(r.meanThroughput.mean)} ± ${Math.round(r.meanThroughput.half)} bacs/h (chauffe ${r.warmupSeconds} s${r.detected ? '' : ', non détectée'})`).join(', '))
  await page.setViewportSize({ width: 1280, height: 800 })
  // Plans nommés : mesures du plan, enregistrement, doublon refusé, comparaison à emprise égale.
  await page.locator('#tab-concevoir').click()
  const editor = page.locator('section[aria-labelledby="editor-title"]')
  const dense = expected('skypod-dense'), airy = expected('skypod-flow')
  await editor.locator('[data-preset="skypod-dense"]').click()
  await editor.locator('.plan-metrics').filter({ hasText: `${dense.slots} emplacements · occupé ${Math.round((1 - dense.freeShare) * 100)} % · sol libre ${Math.round(dense.freeShare * 100)} % · ${dense.fleet} robots au plus` }).waitFor()
  await page.screenshot({ path: fileURLToPath(new URL('./editor-aisles.png', import.meta.url)) })
  await editor.locator('[name="plan-save-name"]').fill('Dense')
  await editor.getByRole('button', { name: 'Enregistrer pour comparer' }).click()
  await editor.getByRole('status').filter({ hasText: 'Plan « Dense » enregistré' }).waitFor()
  await editor.locator('[name="plan-save-name"]').fill('Dense')
  await editor.getByRole('button', { name: 'Enregistrer pour comparer' }).click()
  await editor.getByRole('alert').filter({ hasText: 'différent des plans enregistrés' }).waitFor()
  await editor.locator('[data-preset="skypod-flow"]').click()
  await editor.locator('.plan-metrics').filter({ hasText: `${airy.slots} emplacements` }).waitFor()
  await editor.locator('[name="plan-save-name"]').fill('Aéré')
  await editor.getByRole('button', { name: 'Enregistrer pour comparer' }).click()
  await editor.getByRole('status').filter({ hasText: 'Aéré' }).waitFor()
  await editor.locator('[data-preset="skypod-dense"]').click()
  await editor.getByLabel('Robots', { exact: true }).last().fill('72')
  await editor.getByRole('button', { name: 'Appliquer le plan →' }).click()
  await page.waitForFunction((n) => window.kinesis.sim.columns.length === n && window.kinesis.mesh.count === 72, dense.columns)
  await assertRenderedPlan()
  const densePaused = await page.getByRole('button', { name: 'Lecture', exact: true }).count() === 1
  if (densePaused) await page.getByRole('button', { name: 'Lecture', exact: true }).click()
  const denseStats = await measure(SECONDS)
  if (densePaused) await page.getByRole('button', { name: 'Pause', exact: true }).click() // état attendu par la suite du check
  assert.ok(denseStats.totalMove > 0, 'flotte immobile sur le plan dense')
  await page.screenshot({ path: fileURLToPath(new URL('./layout-aisles.png', import.meta.url)) })
  await openBench(page)
  await planBox('Plan appliqué').uncheck()
  await planBox('Dense').check(); await planBox('Aéré').check()
  await pilot('Dense', 'whole'); await pilot('Aéré', 'whole')
  await dialog.getByRole('radio', { name: 'Emprise au sol égale' }).check()
  await fill({ fleets: '2, 4', replications: '2', seconds: '800', seed: '3' })
  await dialog.getByRole('button', { name: 'Lancer la campagne' }).click()
  await campaignRows.nth(3).waitFor({ timeout: 60000 })
  const [aisleDownload] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /Exporter/ }).click()])
  const aisleExport = JSON.parse(await readFile(await aisleDownload.path(), 'utf8'))
  assert.deepEqual(aisleExport.manifeste.configurations.map((c) => [c.nom, c.emplacements, c.empriseCases]), [['Dense', dense.slots, 1536], ['Aéré', airy.slots, 1536]])
  assert.deepEqual(aisleExport.resultats, [0, 1].flatMap((c) => [2, 4].map((n) => analyzeFleet(aisleExport.replications.filter((r) => r.configuration === c && r.fleet === n)))))
  for (const name of ['Dense', 'Aéré']) await dialog.getByRole('button', { name: `Supprimer ${name}` }).click()
  await page.keyboard.press('Escape')
  await resetPlan(page)
  console.log(`plan dense : ${dense.columns} travées, 72 robots, ${denseStats.fps.toFixed(1)} images/s, p95 ${denseStats.p95.toFixed(1)} ms, max ${denseStats.max.toFixed(1)} ms`)
  console.log('Plans nommés vérifiés : mesures du modèle « Densité maximale » conformes au moteur, enregistrement, doublon refusé, plan dense appliqué, comparaison Dense/Aéré recalculée')
  const classic = await checkClassic({ page, measure, assertRenderedPlan })
  const exploration = await checkExploration({ page, measure })
  const control = await checkControl({ page, measure })
  const profiles = await checkProfiles({ page, measure })
  const rhcr = await checkRhcr({ page, measure })
  const additional = await checkRemaining({ browser, page, PAGE, measure, assertRenderedPlan, errors })
  assert.deepEqual(errors, [], 'erreurs console')
  await writeFile(fileURLToPath(new URL('./results.json', import.meta.url)), JSON.stringify({
    date: new Date().toISOString(), renderer, viewport: { width: 1280, height: 800 }, seed: 1,
    speed: 1, seconds: SECONDS, status: 'un seul run par flotte, solveur non validé',
    environment: { serving: mode.routed ? 'interception Playwright (connexion locale refusée)' : 'vite preview',
      rafBlankP95: frames.blankP95, cadenceVerified: cadenceMeasurable(), unverified: frames.unverified }, results, layouts, geometry, resourceCounts, textureCounts, additional, classic, theme, lab, brush, exploration, control, profiles, rhcr, scenario: { transfer, completed }, campaign: { during, resultats: exported.resultats.map(({ fleet, warmupSeconds, detected, meanThroughput, meanLostRatio }) => ({ fleet, warmupSeconds, detected, meanThroughput, meanLostRatio })) }, congestion: { ...congestion, text: undefined }, errors,
  }, null, 2))
  console.log(`erreurs console : ${errors.length}`)
  const browsersUnverified = additional.browsers.filter((b) => b.verified === false).map((b) => `régression ${b.name} (${b.reason})`)
  const unverified = [...frames.unverified, ...browsersUnverified]
  console.log(`service : ${mode.routed ? 'interception Playwright' : 'vite preview'} ; rAF page vide p95 ${frames.blankP95.toFixed(1)} ms`)
  const verdict = unverifiedVerdict(unverified)
  console.log(verdict.message)
  process.exitCode = verdict.exitCode
  console.log('captures : web/check/scene-{20,100}.png, stress-maximum.png, sweep*.png, climbing.png, transfer.png, robot-detail.png, bin-detail.png, layout-{dense,large}.png, editor*.png (dont editor-aisles), congestion*.png, campaign*.png (dont campaign-compare), mobile.png; résultats : web/check/results.json')
} finally {
  await browser?.close()
  if (server.exitCode === null) await new Promise((resolve) => {
    server.once('close', resolve)
    server.kill()
  })
}
