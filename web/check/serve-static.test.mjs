// Serveur statique du build, sans socket (les bacs à sable refusent parfois toute connexion locale).
// Nécessite web/dist (npm run build) pour les cas de fichiers : sinon le test le signale.
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import test from 'node:test'
import { handle, options } from '../serve-static.mjs'

async function get(url, method = 'GET') {
  const res = { status: 0, headers: {}, body: null, headersSent: false,
    writeHead(status, headers = {}) { this.status = status; this.headers = headers; this.headersSent = true },
    end(body) { this.body = body ?? null } }
  await handle({ method, url }, res)
  return res
}

test('options : port en argument ou PORT, hôtes nommés, jamais toutes les interfaces', () => {
  assert.deepEqual(options(['8795'], {}), { port: 8795, hosts: ['127.0.0.1'] })
  assert.deepEqual(options([], { PORT: '9000', HOSTS: '127.0.0.1, 100.122.34.33' }), { port: 9000, hosts: ['127.0.0.1', '100.122.34.33'] })
  for (const env of [{ HOSTS: '0.0.0.0' }, { HOSTS: '127.0.0.1,::' }, { HOSTS: ' , ' }]) assert.throws(() => options(['8795'], env), /toutes les interfaces/)
  for (const port of ['80', 'abc', '70000']) assert.throws(() => options([port], {}), /Port invalide/)
})

test('fichiers, repli index.html, types MIME, 404, sortie de dist refusée, méthodes', { skip: !existsSync(new URL('../dist/index.html', import.meta.url)) && 'web/dist absent : npm run build' }, async () => {
  const index = await get('/')
  assert.equal(index.status, 200); assert.match(index.headers['content-type'], /^text\/html/); assert.equal(index.headers['cache-control'], 'no-cache')
  const spa = await get('/analyser/plan?x=1')
  assert.equal(spa.status, 200); assert.ok(spa.body.equals(index.body), 'repli index.html')
  const script = readdirSync(new URL('../dist/assets/', import.meta.url)).find((f) => f.endsWith('.js'))
  const js = await get(`/assets/${script}`)
  assert.equal(js.status, 200); assert.match(js.headers['content-type'], /^text\/javascript/); assert.match(js.headers['cache-control'], /immutable/)
  assert.equal((await get('/favicon.svg')).headers['content-type'], 'image/svg+xml')
  assert.equal((await get('/absent.js')).status, 404)
  assert.equal((await get('/%2e%2e/package.json')).status, 404) // URL normalisée : reste dans dist
  assert.equal((await get('/..%2fpackage.json')).status, 403)
  assert.equal((await get('/', 'POST')).status, 405)
  const head = await get('/', 'HEAD')
  assert.equal(head.status, 200); assert.equal(head.body, null)
})
