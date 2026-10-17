import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { TEMPLATES } from '../src/sim/layout.ts'
import { resetPlan, setFleet } from './plans.mjs'

export async function checkFlow({ browser, PAGE }) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  const shot = (name) => page.screenshot({ path: fileURLToPath(new URL(`./${name}.png`, import.meta.url)) })
  const advanceTo = async (status, id = -1) => {
    await page.getByRole('button', { name: 'Lecture', exact: true }).click()
    await page.waitForFunction(([status, id]) => {
      const s = window.kinesis?.sim
      const b = s?.bins.find((b) => (id === -1 || b.id === id) && b.status === status)
      if (!b) return false
      window.flowBin = b.id
      ;[...document.querySelectorAll('.panel button')].find((b) => b.textContent === 'Pause')?.click()
      return true
    }, [status, id], { polling: 'raf', timeout: 45000 })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    return page.evaluate(() => ({ ...window.kinesis.sim.bins[window.flowBin] }))
  }
  try {
    await page.goto(PAGE.replace('#simulation', '#concevoir'))
    for (const t of TEMPLATES) {
      await resetPlan(page)
      await page.locator('#tab-concevoir').click()
      await page.getByLabel('Largeur (cellules)').fill('16')
      await page.getByLabel('Profondeur (cellules)').fill('16')
      await page.locator(`[name="architecture"][value="${t.architecture}"]`).check()
      await page.locator(`[data-preset="${t.id}"]`).click()
      await setFleet(page, 4)
      assert.ok(await page.getByLabel('Flux entrée → stock → sortie', { exact: true }).isChecked())
      await page.getByRole('button', { name: 'Appliquer le plan' }).click()
      await page.waitForFunction(() => window.kinesis?.sim.layout.flow === 'through' && window.kinesis.sim.robots.length === 4)
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const counts = await page.evaluate(() => {
        const { sim } = window.kinesis, { scene } = window.kinesisView
        for (let i = 0; i < 3; i++) if (!scene.getObjectByName(`conveyor-${i}`)) throw new Error('Convoyeur absent')
        return [sim.inlets.length, sim.outlets.length]
      })
      assert.ok(counts.every((n) => n >= 1), `${t.id} sans entrée/sortie`)
    }
    await resetPlan(page)
    await page.locator('#tab-concevoir').click()
    await page.getByLabel('Largeur (cellules)').fill('16')
    await page.getByLabel('Profondeur (cellules)').fill('16')
    await page.locator('[name="architecture"][value="skypod"]').check()
    await page.locator('[data-preset="skypod-dense"]').click()
    await setFleet(page, 4)
    await page.getByRole('button', { name: 'Appliquer le plan' }).click()
    await shot('flow-overview')
    await page.getByRole('button', { name: '10×', exact: true }).click()
    const outgoing = await advanceTo('outgoing')
    await page.evaluate((id) => {
      const s = window.kinesis.sim, b = s.bins[id], p = s.ports[b.flowPort]
      const { camera, controls } = window.kinesisView.get()
      const x = p.cell % s.width - s.width / 2 + .5, z = Math.floor(p.cell / s.width) - s.depth / 2 + .5
      controls.minDistance = .5; camera.position.set(x + 3, 3, z + 4)
      controls.target.set(x + p.dx, 1, z + p.dz); controls.update()
    }, outgoing.id)
    await shot('flow-outgoing')
    const tick = await page.evaluate(() => window.kinesis.sim.tick)
    await page.waitForTimeout(250)
    assert.equal(await page.evaluate(() => window.kinesis.sim.tick), tick, 'convoyeur avance en pause')
    await advanceTo('absent', outgoing.id)
    assert.equal(await page.evaluate((id) => window.kinesis.bins.instanceMatrix.array[id * 16], outgoing.id), 0, 'bac expédié encore visible')
    const incoming = await advanceTo('incoming', outgoing.id)
    assert.notEqual(incoming.serial, outgoing.serial)
    assert.equal(incoming.article, outgoing.article)
    await page.evaluate((id) => {
      const s = window.kinesis.sim, p = s.ports[s.bins[id].flowPort], { camera, controls } = window.kinesisView.get()
      const x = p.cell % s.width - s.width / 2 + .5, z = Math.floor(p.cell / s.width) - s.depth / 2 + .5
      camera.position.set(x + 3, 3, z + 4); controls.target.set(x + p.dx, 1, z + p.dz); controls.update()
    }, incoming.id)
    await shot('flow-incoming')
    await page.setViewportSize({ width: 390, height: 844 })
    await shot('flow-mobile')
    await page.setViewportSize({ width: 1280, height: 800 })
    await advanceTo('stored', incoming.id)
    const report = await page.evaluate(() => {
      const s = window.kinesis.sim
      return { shipped: s.shipped, created: s.created, received: s.received, tick: s.tick }
    })
    assert.ok(report.shipped > 0 && report.created > 0 && report.received > 0)
    await page.reload()
    await page.waitForFunction(() => window.kinesis?.sim.layout.flow === 'through' && window.kinesis.sim.inlets.length > 0)
    assert.deepEqual(errors, [])
    return { templates: TEMPLATES.length, ...report, errors }
  } finally { await page.close() }
}
