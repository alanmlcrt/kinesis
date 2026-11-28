// Pilotage des trajets : le moteur conserve tâches, colonnes, bacs et durées.
import type { State, Robot, Phase } from './sim.ts'
import { PERIOD, STEPS_PER_CELL, onGround } from './sim.ts'
import { floorNeighbors } from './layout.ts'
import { windowSearch } from './rhcr.ts'

// lead : cycles d'avance permis sur le robot le plus lent (anti-famine) ; 0 = toute la flotte attend le dernier.
// stationQueue : robots servis ou en route par station (défaut STATION_QUEUE dans sim.ts).
export type Control = { method: 'whole' | 'window' | 'rhcr' | 'yield'; horizon: number; budget: number; lead?: number; stationQueue?: number }
export const DEFAULT_CONTROL: Control = { method: 'whole', horizon: 8, budget: 100000 }
export type ControlStats = { operations: number; searches: number; exhausted: number; yields?: number }
export function validateControl(c: Control): void {
  if (!c || !['whole', 'window', 'rhcr', 'yield'].includes(c.method) || !Number.isInteger(c.horizon) || c.horizon < 2 || c.horizon > 32 ||
      !Number.isInteger(c.budget) || c.budget < 100 || c.budget > 1000000 || c.lead !== undefined && (!Number.isInteger(c.lead) || c.lead < 0 || c.lead > 10) ||
      c.stationQueue !== undefined && !(Number.isInteger(c.stationQueue) && c.stationQueue >= 1)) {
    throw new RangeError('Pilotage : méthode entière ou fenêtre, horizon de 2 à 32 déplacements, budget de 100 à 1000000 opérations par recherche, avance de 0 à 10 cycles, file de station d’au moins 1 robot.')
  }
}

// Caches de calcul portés par l'état, non énumérables : absents des copies JSON ou structuredClone (reconstruits
// à la demande), sans effet sur le résultat. Les opérations qu'ils évitent restent comptées dans le budget.
// Supposent le sol et le plan constants pendant la vie de l'état, et aucun robot déplacé hors de `retrace`
// entre deux `route` d'un même pas (vrai dans `step` : on planifie avant de déplacer).
// counts : table des réservations de la période (pas tick), nombre de robots par (instant, case) ; stamps : marques du robot qui planifie.
type Cache = { neighbors: number[][]; distances: Map<string, { distances: Int32Array; operations: number }>; stamps: Int32Array; stamp: number; counts: Int16Array; tick: number }
function cache(s: State): Cache {
  let c = (s as State & { cache?: Cache }).cache
  if (!c) {
    c = { neighbors: Array.from({ length: s.floor.length }, (_, n) => floorNeighbors(s.layout, n)), distances: new Map(), stamps: new Int32Array(0), stamp: 0, counts: new Int16Array(0), tick: -1 }
    Object.defineProperty(s, 'cache', { value: c, enumerable: false })
  }
  return c
}

// Tableau partagé : ne jamais le modifier.
export function neighbors(s: State, c: number): number[] {
  return cache(s).neighbors[c]
}
export const nodeOf = (s: State, r: Robot) => r.z * s.width + r.x + (s.layout.profile === 'lifts' ? r.level * s.width * s.depth : 0)
export const moveSteps = (s: State, from: number, to: number) => s.layout.profile === 'lifts' && Math.abs(to - from) === s.width * s.depth ? s.layout.liftSteps! : STEPS_PER_CELL
// Skypod : l'allée de grimpe se traverse au sol, même pendant qu'un robot grimpe au-dessus.
const transit = (s: State, n: number) => s.floor[n] === 'lane' || s.floor[n] === 'lift' || s.floor[n] === 'column' && s.layout.profile !== 'lifts'
// « yield » : RHCR plus cession de place (voir clear).
const rolling = (s: State) => s.control.method === 'rhcr' || s.control.method === 'yield'
const shaftFree = (s: State, n: number, id: number) => !s.lifts.some((l) => l.cell === n % (s.width * s.depth) && l.owner !== id)

// BFS libre également utilisé par le moteur pour mesurer les détours.
export function search(s: State, from: number, to: number, robots: boolean, spend = () => true): boolean {
  if (s.layout.profile === 'lifts') return weightedSearch(s, from, to, robots, spend)
  s.parent.fill(-1); s.parent[from] = from; s.queue[0] = from
  let length = 1
  for (let i = 0; i < length && s.parent[to] === -1; i++) {
    const c = s.queue[i]
    for (const n of neighbors(s, c)) {
      if (!spend()) return false
      if (n < 0 || s.parent[n] !== -1 || s.floor[n] === 'blocked' ||
          (n !== to && !transit(s, n)) || robots && (s.occupied[n] !== -1 || s.reserved[n] !== -1)) continue
      s.parent[n] = c; s.queue[length++] = n
    }
  }
  return s.parent[to] !== -1
}

// A* à poids entiers : distance Manhattan 3D, même coût vertical que dans le moteur.
function weightedSearch(s: State, from: number, to: number, robots: boolean, spend: () => boolean): boolean {
  const cells = s.width * s.depth
  const id = s.occupied[from]
  // Aucun parcours horizontal ne peut remplacer une transition verticale verrouillée.
  // Évite de parcourir tous les étages à chaque essai d'une grande flotte en attente.
  if (robots && Math.floor(from / cells) !== Math.floor(to / cells) && !s.lifts.some((l) => l.owner === -1 || l.owner === id)) return false
  const heuristic = (n: number) => (Math.abs(n % s.width - to % s.width) + Math.abs(Math.floor(n % cells / s.width) - Math.floor(to % cells / s.width))) * STEPS_PER_CELL + Math.abs(Math.floor(n / cells) - Math.floor(to / cells)) * s.layout.liftSteps!
  const distances = new Float64Array(s.floor.length).fill(Infinity), buckets: number[][] = []
  buckets[heuristic(from)] = [from]
  s.parent.fill(-1); s.parent[from] = from; distances[from] = 0
  for (let cost = 0; cost < buckets.length; cost++) {
    const bucket = buckets[cost]
    if (!bucket) continue
    for (const c of bucket) {
      if (distances[c] + heuristic(c) !== cost) continue
      if (c === to) return true
      for (const n of neighbors(s, c)) {
        if (!spend()) return false
        if (n < 0 || s.floor[n] === 'blocked' || n !== to && !transit(s, n) ||
            robots && (s.occupied[n] !== -1 && s.occupied[n] !== id || s.reserved[n] !== -1 && s.reserved[n] !== id || !shaftFree(s, n, id))) continue
        const next = distances[c] + moveSteps(s, c, n)
        if (next >= distances[n]) continue
        distances[n] = next; s.parent[n] = c
        ;(buckets[next + heuristic(n)] ??= []).push(n)
      }
    }
  }
  return false
}

// Instants × cases tenus par un robot au sol sur la fenêtre : sa case, et la suivante pendant la transition.
function marks(s: State, r: Robot, ticks: number, f: (key: number) => void): void {
  if (!onGround(s, r)) return
  const cells = s.floor.length
  let cell = nodeOf(s, r), index = r.pathIndex, progress = r.progress
  const exit = index < r.pathLength && s.lifts.some((l) => l.owner === r.id) ? r.path[r.pathLength - 1] : -1
  for (let t = 0; t <= ticks; t++) {
    if (exit !== -1 && exit !== cell && (index >= r.pathLength || exit !== r.path[index])) f(t * cells + exit)
    f(t * cells + cell)
    if (index < r.pathLength) {
      if (r.path[index] !== cell) f(t * cells + r.path[index])
      if (++progress === moveSteps(s, cell, r.path[index])) { cell = r.path[index++]; progress = 0 }
    }
  }
}

// Table partagée de la planification en cours (un seul pas : les robots ne bougent pas pendant qu'on planifie),
// reconstruite au premier appel d'un nouveau pas, puis tenue à jour à chaque trajet engagé ou cédé.
function table(s: State): Int16Array {
  const memo = cache(s), ticks = s.control.horizon * STEPS_PER_CELL
  if (memo.tick !== s.tick || memo.counts.length !== (ticks + 1) * s.floor.length) {
    memo.counts = new Int16Array((ticks + 1) * s.floor.length)
    for (const r of s.robots) marks(s, r, ticks, (k) => memo.counts[k]++)
    memo.tick = s.tick
  }
  return memo.counts
}

// Change le trajet de r en gardant la table du pas à jour (si elle est en service pour ce pas).
function retrace(s: State, r: Robot, change: () => void): void {
  const memo = cache(s), ticks = s.control.horizon * STEPS_PER_CELL, live = memo.tick === s.tick
  if (live) marks(s, r, ticks, (k) => memo.counts[k]--)
  change()
  if (live) marks(s, r, ticks, (k) => memo.counts[k]++)
}

// Réservations espace-temps des préfixes engagés. Source ET destination restent occupées
// pendant le transit : pas de croisement d'arêtes, ni de suivi à distance nulle.
function windowPath(s: State, r: Robot, goal: number, spend: (count?: number) => boolean): number[] | null {
  const cells = s.floor.length, horizon = s.control.horizon, ticks = horizon * STEPS_PER_CELL, memo = cache(s)
  const from = nodeOf(s, r)
  // Un robot arrêté à son but est déjà réservé immobile sur toute la fenêtre.
  // Le contourner dans l'heuristique évite de viser sans fin le raccourci occupé.
  const blocked = rolling(s) ? new Set(s.robots.filter((other) => other.id !== r.id && onGround(s, other) && other.pathIndex >= other.pathLength && nodeOf(s, other) === other.goal).map((other) => nodeOf(s, other))) : new Set<number>()
  if (blocked.has(goal)) return null
  // La carte ne dépend que du but, des robots arrêtés (RHCR) et du départ s'il est hors voie (seul passage permis).
  // ponytail: cache vidé en entier au-delà de 512 cartes, une éviction plus fine si la mémoire compte.
  const key = `${goal} ${transit(s, from) ? -1 : from} ${[...blocked].sort((a, b) => a - b).join(',')}`
  let map = memo.distances.get(key)
  if (!map) {
    const distances = new Int32Array(cells).fill(-1), open = [goal]
    let operations = 0
    distances[goal] = 0
    if (rolling(s)) {
      const buckets: number[][] = [[goal]]
      for (let cost = 0; cost < buckets.length; cost++) for (const c of buckets[cost] ?? []) {
        if (distances[c] !== cost) continue
        for (const n of neighbors(s, c)) {
          operations++
          if (n < 0 || blocked.has(n) || n !== from && !transit(s, n)) continue
          const next = cost + moveSteps(s, c, n) / STEPS_PER_CELL
          if (distances[n] !== -1 && distances[n] <= next) continue
          distances[n] = next; (buckets[next] ??= []).push(n)
        }
      }
    } else for (let i = 0; i < open.length; i++) for (const n of neighbors(s, open[i])) {
        operations++
        if (n < 0 || distances[n] !== -1 || (n !== from && !transit(s, n))) continue
        distances[n] = distances[open[i]] + 1; open.push(n)
    }
    if (memo.distances.size >= 512) memo.distances.clear()
    memo.distances.set(key, map = { distances, operations })
  }
  if (!spend(map.operations)) return null
  const distances = map.distances
  // Réservations des autres : table partagée moins les marques de r lui-même.
  const counts = table(s)
  if (memo.stamps.length !== counts.length) memo.stamps = new Int32Array(counts.length)
  const stamps = memo.stamps, stamp = ++memo.stamp
  marks(s, r, ticks, (k) => { stamps[k] = stamp })
  const reserved = (t: number, c: number) => counts[t * cells + c] - (stamps[t * cells + c] === stamp ? 1 : 0) > 0
  const parents = new Map<number, number>([[from, -1]]), queue = [from]
  const distance = (c: number) => distances[c % cells] < 0 ? Infinity : distances[c % cells]
  // Ne jamais s'arrêter sur un accès de grimpe traversé : le robot au-dessus doit pouvoir redescendre.
  // AutoStore : toute la grille est « colonne » et les robots roulent au sommet, rien à libérer.
  // Lifts (R7) : jamais d'arrêt dans une cabine hors but, la gaine doit rester libre pour les autres.
  const terminalSafe = (key: number) => {
    const c = key % cells
    if (c !== goal && (s.floor[c] === 'column' && s.layout.profile !== 'autostore' || s.floor[c] === 'lift')) return false
    for (let t = Math.floor(key / cells) * STEPS_PER_CELL; t <= ticks; t++) {
      if (!spend() || reserved(t, key % cells)) return false
    }
    return true
  }
  if (rolling(s)) {
    const path = windowSearch({ from, goal, nodes: cells, horizon,
      neighbors: (c) => neighbors(s, c).filter((n) => n >= 0 && s.floor[n] !== 'blocked' && (n === goal || n === from || transit(s, n)) && shaftFree(s, n, r.id)).map((n) => ({ to: n, duration: moveSteps(s, c, n) / STEPS_PER_CELL })),
      distance: (c) => distances[c] < 0 ? Infinity : distances[c], spend,
      terminal: (c, t) => terminalSafe(t * cells + c),
      safe: (c, n, begin, end) => {
        for (let t = begin * STEPS_PER_CELL; t <= end * STEPS_PER_CELL; t++) {
          if (!spend() || reserved(t, c) || reserved(t, n)) return false
        }
        return true
      } })
    if (!path) return null
    // Adaptive execution period: discard the tail at the first safely holdable node.
    // An elevator edge is indivisible. Never stop in the way of a committed path.
    // Never cut on a wait at the start cell: the kept prefix must leave it (no endless waiting).
    let time = 0, previous = from
    for (let i = 0; i < path.length; i++) {
      time += moveSteps(s, previous, path[i]) / STEPS_PER_CELL; previous = path[i]
      // Au moins une période de planification de déplacement : le robot ne replanifie qu'à la suivante.
      if (previous !== from && time * STEPS_PER_CELL >= PERIOD && terminalSafe(time * cells + previous)) return path.slice(0, i + 1)
    }
    return path
  }
  let best = from
  planning: for (let i = 0; i < queue.length; i++) {
    const key = queue[i], c = key % cells, time = Math.floor(key / cells)
    if (c === goal && best % cells === goal) break
    if (time === horizon) continue
    for (const n of [...neighbors(s, c), c]) {
      if (!spend()) break planning
      if (n < 0 || s.floor[n] === 'blocked' || (n !== goal && n !== from && !transit(s, n)) || !shaftFree(s, n, r.id)) continue
      const duration = moveSteps(s, c, n) / STEPS_PER_CELL
      if (time + duration > horizon) continue
      const next = (time + duration) * cells + n
      if (parents.has(next)) continue
      let safe = true
      for (let t = time * STEPS_PER_CELL; t <= (time + duration) * STEPS_PER_CELL; t++) {
        if (!spend()) break planning
        if (reserved(t, c) || reserved(t, n)) { safe = false; break }
      }
      if (!safe) continue
      parents.set(next, key); queue.push(next)
      if (distance(next) < distance(best) && terminalSafe(next)) best = next
    }
  }
  // Le dernier sommet est tenu indéfiniment, comme une baie : les autres plans peuvent
  // dépendre du préfixe, jamais d'un départ futur encore inconnu.
  if (best === from) return null
  const path: number[] = []
  for (let k = best; parents.get(k) !== -1; k = parents.get(k)!) path.push(k % cells)
  path.reverse()
  return path
}

// Ascenseurs : un trajet entre étages se fait en trois parties. (1) Rejoindre un accès libre
// au pied de la gaine la plus proche ; (2) y attendre dans la file de la gaine, servie dans
// l'ordre d'arrivée ; (3) traverser : la gaine est réservée de l'entrée à la sortie, sortie
// comprise. Les robots dont la sortie est occupée sont sautés, sans perdre leur rang.
const cellsOf = (s: State) => s.width * s.depth
const manhattan = (s: State, a: number, b: number) => {
  const cells = cellsOf(s), ca = a % cells, cb = b % cells
  return Math.abs(ca % s.width - cb % s.width) + Math.abs(Math.floor(ca / s.width) - Math.floor(cb / s.width))
}
const access = (s: State, n: number) => s.floor[n] === 'lane' || s.floor[n] === 'parking'
const sides = (s: State, cell: number, level: number) => neighbors(s, level * cellsOf(s) + cell).filter((n) => n >= 0 && Math.floor(n / cellsOf(s)) === level)
const claimed = (s: State, n: number) => s.occupied[n] !== -1 || s.reserved[n] !== -1 || s.robots.some((o) => {
  for (let i = o.pathIndex; i < o.pathLength; i++) if (o.path[i] === n) return true
  return false
})
// Sortie au niveau du but : le but lui-même s'il touche la gaine, sinon l'accès libre le plus proche du but.
function shaftExit(s: State, cell: number, goal: number): number {
  let best = -1
  for (const n of sides(s, cell, Math.floor(goal / cellsOf(s)))) {
    if (n !== goal && !access(s, n) || claimed(s, n)) continue
    if (n === goal) return n
    if (best === -1 || manhattan(s, n, goal) < manhattan(s, best, goal)) best = n
  }
  return best
}
type Leg = { target: number } | { path: number[]; lift: State['lifts'][number] } | 'queued' | null
function shaftLeg(s: State, r: Robot, from: number, to: number): Leg {
  const cells = cellsOf(s), level = Math.floor(from / cells)
  let lift = s.lifts.find((l) => l.queue.includes(r.id))
  if (!lift) {
    // Gaine la plus proche (pied + sortie) parmi celles dont le pied peut accueillir le robot.
    const order = s.lifts.map((l, i) => ({ l, d: manhattan(s, from, l.cell) + manhattan(s, l.cell, to), i })).sort((a, b) => a.d - b.d || a.i - b.i)
    let target = -1
    for (const { l } of order) {
      const feet = sides(s, l.cell, level)
      if (feet.includes(from)) { lift = l; break }
      // Au plus (accès − 1) robots attendent au pied d'un même étage : un accès reste libre pour la sortie
      // (une gaine à accès unique accepte un robot ; la file des autres étages passe alors en premier).
      // Attendent : robots arrêtés sur un accès ou en route vers lui, pour un autre étage.
      const doors = feet.filter((n) => access(s, n)), free = doors.filter((n) => !claimed(s, n))
      const waiting = s.robots.filter((o) => o !== r && Math.floor(o.goal / cells) !== level &&
        doors.includes(o.pathIndex < o.pathLength ? o.path[o.pathLength - 1] : nodeOf(s, o))).length
      if (!free.length || waiting >= Math.max(1, doors.length - 1)) continue
      target = free.reduce((a, b) => manhattan(s, from, b) < manhattan(s, from, a) ? b : a)
      break
    }
    if (!lift) return target === -1 ? null : { target }
    lift.queue.push(r.id)
  }
  if (lift!.owner !== -1) return 'queued'
  for (const id of lift!.queue) {
    const exit = shaftExit(s, lift!.cell, id === r.id ? to : s.robots[id].goal)
    if (exit === -1) continue
    if (id !== r.id) return 'queued'
    const path: number[] = []
    const goalLevel = Math.floor(to / cells), dir = goalLevel > level ? 1 : -1
    for (let k = level; k !== goalLevel + dir; k += dir) path.push(k * cells + lift!.cell)
    path.push(exit)
    return { path, lift: lift! }
  }
  return 'queued'
}

export function route(s: State, r: Robot, to: number, phase: Phase): boolean {
  const from = nodeOf(s, r)
  if (from === to) return false
  let target = to, leg: Leg = null
  if (s.layout.profile === 'lifts' && Math.floor(from / cellsOf(s)) !== Math.floor(to / cellsOf(s))) {
    leg = shaftLeg(s, r, from, to)
    if (leg === null) return false
    // En file : le trajet est engagé (but et phase), l'attente compte comme temps perdu.
    if (leg === 'queued') { r.goal = to; r.phase = phase; r.progress = 0; r.pathIndex = r.pathLength = 0; r.blocked = true; return true }
    if ('target' in leg) target = leg.target
  }
  let used = 0, exhausted = false
  s.controlStats.searches++
  // count > 1 : opérations d'un calcul gardé en cache, comptées comme si elles étaient refaites une à une.
  const spend = (count = 1) => {
    if (used + count > s.control.budget) { used = s.control.budget; exhausted = true; return false }
    used += count; return true
  }
  let path: number[] | null = null
  if (leg && 'path' in leg) {
    path = leg.path; leg.lift.owner = r.id; leg.lift.queue.splice(leg.lift.queue.indexOf(r.id), 1)
  } else if (s.control.method === 'whole') {
    if ((s.occupied[target] === -1 || s.occupied[target] === r.id) && s.reserved[target] === -1 && search(s, from, target, true, spend)) {
      path = []
      for (let c = target; c !== from; c = s.parent[c]) path.push(c)
      path.reverse()
    }
  } else path = windowPath(s, r, target, spend)
  if (!path && s.control.method !== 'whole') path = clear(s, r, target, spend, s.control.method !== 'yield')
  s.controlStats.operations += used
  s.controlStats.exhausted += Number(exhausted)
  if (!path) return false
  commit(s, r, path)
  if (s.control.method === 'whole') for (const c of path) s.reserved[c] = r.id
  r.goal = to; r.phase = phase
  return true
}

function commit(s: State, r: Robot, path: number[]): void {
  retrace(s, r, () => {
    for (let i = 0; i < path.length; i++) r.path[i] = path[i]
    r.pathLength = path.length; r.pathIndex = 0; r.progress = 0
  })
  if (s.control.method !== 'whole' && path[0] !== nodeOf(s, r)) s.reserved[path[0]] = r.id
}

// Cession : le premier robot arrêté sur le trajet libre de r, en attente de son propre trajet
// (ni en service, ni en manutention), s'écarte vers une case voisine hors de ce trajet. Il garde
// but et phase, puis replanifie normalement. Le détour compte comme temps perdu.
// ponytail: un seul bloqueur par échec, un pas de côté, pas de chaîne de cessions.
// mutual (fenêtre, RHCR) : cession seulement si le trajet libre du bloqueur vers son but passe par r (blocage mutuel) ;
// cession : blocage mutuel ou ordre strict.
function clear(s: State, r: Robot, to: number, spend: (count?: number) => boolean, mutual = false): number[] | null {
  const from = nodeOf(s, r)
  if (!search(s, from, to, false, spend)) return null
  const way: number[] = []
  for (let c = to; c !== from; c = s.parent[c]) way.push(c)
  way.reverse()
  const c = way.find((n) => s.occupied[n] !== -1)
  if (c === undefined) return null
  const b = s.robots[s.occupied[c]]
  if (s.lifts.some((l) => l.queue.includes(b.id)) || b.pathIndex < b.pathLength || !onGround(s, b) || nodeOf(s, b) === b.goal) return null
  // Ordre strict (cycles terminés, puis identifiant) : deux robots ne se cèdent jamais la place tour à tour,
  // sauf blocage mutuel (R6) : le trajet libre du bloqueur vers son but passe par r, il cède quel que soit l'ordre.
  const ahead = b.returns > r.returns || b.returns === r.returns && b.id > r.id
  if (mutual || !ahead) {
    let through = false
    if (search(s, c, b.goal, false, spend)) for (let n = b.goal; n !== c; n = s.parent[n]) if (n === from) { through = true; break }
    if (!through) return null
  }
  for (const n of neighbors(s, c)) {
    if (n < 0 || n === from || way.includes(n) || !transit(s, n) || s.floor[n] === 'lift' || s.occupied[n] !== -1 || s.reserved[n] !== -1) continue
    const side = windowPath(s, b, n, spend)
    if (side?.at(-1) !== n) continue
    // Cession utile seulement si r obtient un trajet avec ce pas de côté ; engagé aussitôt,
    // il empêche le cédant de revenir sur la case (pas d'oscillation).
    retrace(s, b, () => { for (let i = 0; i < side.length; i++) b.path[i] = side[i]; b.pathIndex = 0; b.pathLength = side.length })
    const path = windowPath(s, r, to, spend)
    retrace(s, b, () => { b.pathIndex = b.pathLength = 0 })
    // Cession retenue seulement si r quitte sa case (une attente sur place ne débloque rien).
    if (!path || path.every((n) => n === from)) continue
    commit(s, b, side); s.controlStats.yields = (s.controlStats.yields ?? 0) + 1
    return path
  }
  return null
}
