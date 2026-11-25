// Repli pour les bacs à sable qui refusent toute connexion locale (connect EPERM, même sur 127.0.0.1) :
// le build `dist/` est servi par interception Playwright sur une origine fictive, sans serveur.
// Hors de ce cas, check.mjs garde `vite preview` et ce module ne fait rien.
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ORIGIN = 'http://kinesis.check/'
export const mode = { routed: false }
const dist = new URL('../dist/', import.meta.url)
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' }

async function fulfill(route) {
  const path = new URL(route.request().url()).pathname.slice(1) || 'index.html'
  const file = new URL(path, dist)
  if (!fileURLToPath(file).startsWith(fileURLToPath(dist))) return route.fulfill({ status: 403 })
  try { await route.fulfill({ body: await readFile(file), contentType: TYPES[extname(path)] ?? 'application/octet-stream' }) }
  catch { await route.fulfill({ status: 404 }) }
}

// Chaque nouveau contexte (et chaque page créée directement sur le navigateur) reçoit la route.
export function serve(browser) {
  if (!mode.routed) return browser
  const newContext = browser.newContext.bind(browser)
  browser.newContext = async (options) => { const context = await newContext(options); await context.route(`${ORIGIN}**`, fulfill); return context }
  browser.newPage = async (options) => {
    const context = await browser.newContext(options), page = await context.newPage()
    page.once('close', () => context.close().catch(() => {}))
    return page
  }
  return browser
}

// Cadence de référence : intervalle p95 de requestAnimationFrame sur une page vide. Certains environnements
// (Chromium sans interface sur un Mac à écran éteint) limitent rAF à ~5–15 images/s quoi que fasse la page.
// Référence < 20 ms : seuils absolus appliqués tels quels. Au-delà : la mesure de cadence ne prouve rien,
// elle est marquée « non vérifiée » (jamais comptée comme réussie) et listée dans le résumé final.
export const REFERENCE_LIMIT = 20
export const frames = { blankP95: 0, unverified: [] }
export async function calibrate(browser) {
  const page = await browser.newPage()
  try {
    await page.setContent('<p>calibrage</p>')
    frames.blankP95 = await page.evaluate(() => new Promise((resolve) => {
      const t = []; let last; const end = performance.now() + 2000
      const frame = (now) => { if (last !== undefined) t.push(now - last); last = now
        if (now < end) requestAnimationFrame(frame); else { t.sort((a, b) => a - b); resolve(t[Math.floor(t.length * .95)]) } }
      requestAnimationFrame(frame)
    }))
  } finally { await page.close() }
  return frames.blankP95
}
export const cadenceMeasurable = () => frames.blankP95 < REFERENCE_LIMIT
// Assertion de cadence : appliquée si la référence le permet, sinon enregistrée comme non vérifiée.
export function checkCadence(ok, label, detail) {
  if (cadenceMeasurable()) { if (!ok) throw new Error(`${label} : ${detail}`); return true }
  frames.unverified.push(`${label} (${detail})`)
  return false
}

// Navigateurs dont l'absence est tolérée, seulement sur demande explicite : KINESIS_SKIP_BROWSERS=edge,firefox.
export const skippedBrowsers = (process.env.KINESIS_SKIP_BROWSERS ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean)
