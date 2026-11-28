// Serveur statique du build (web/dist), sans dépendance : module http de Node.
// Port : premier argument, sinon PORT, sinon 4174. Hôtes : HOSTS (liste séparée par des virgules),
// 127.0.0.1 par défaut ; une socket par hôte, jamais 0.0.0.0 (refusé). Chemin inconnu sans extension :
// index.html (application d'une seule page) ; fichier absent avec extension : 404.
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('./dist/', import.meta.url))
export function options(argv = process.argv.slice(2), env = process.env) {
  const port = Number(argv[0] ?? env.PORT ?? 4174)
  const hosts = (env.HOSTS ?? '127.0.0.1').split(',').map((h) => h.trim()).filter(Boolean)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new RangeError(`Port invalide : ${argv[0] ?? env.PORT}`)
  if (!hosts.length || hosts.some((h) => h === '0.0.0.0' || h === '::')) throw new RangeError('Écoute sur toutes les interfaces refusée : nommer chaque hôte.')
  return { port, hosts }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.wasm': 'application/wasm', '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2',
}

async function file(path) {
  try { if ((await stat(path)).isFile()) return await readFile(path) } catch {}
  return null
}

export async function handle(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { allow: 'GET, HEAD' }); return res.end() }
  let pathname
  try { pathname = decodeURIComponent(new URL(req.url, 'http://local').pathname) } catch { res.writeHead(400); return res.end() }
  const target = normalize(join(root, pathname))
  if (!target.startsWith(root)) { res.writeHead(403); return res.end() } // root se termine par le séparateur
  let body = pathname.endsWith('/') ? null : await file(target), type = TYPES[extname(target).toLowerCase()]
  if (!body) {
    if (extname(pathname) && !pathname.endsWith('/')) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Introuvable') }
    body = await file(join(root, 'index.html')); type = TYPES['.html']
    if (!body) { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Build absent : npm run build dans web/') }
  }
  // Fichiers à empreinte de Vite : cache long ; index.html : toujours revalidé.
  const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
  res.writeHead(200, { 'content-type': type ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': cache, 'x-content-type-options': 'nosniff' })
  res.end(req.method === 'HEAD' ? undefined : body)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { port, hosts } = options()
  for (const host of hosts) {
    const server = createServer((req, res) => handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.writeHead(500); res.end() }))
    server.on('error', (e) => { console.error(`Écoute impossible sur ${host}:${port} : ${e.message}`); process.exit(1) })
    server.listen(port, host, () => console.log(`Kinesis servi depuis ${root} sur http://${host.includes(':') ? `[${host}]` : host}:${port}/`))
  }
}
