// Logique d'issue de `npm run check`, sans navigateur : étalonnage, cadence, navigateurs tolérés, verdict.
import assert from 'node:assert/strict'
import test from 'node:test'
import { calibrate, cadenceMeasurable, checkCadence, frames, parseSkippedBrowsers, unverifiedVerdict } from './serve.mjs'

test('étalonnage refait une fois au-delà de 20 ms, le second fait foi', async () => {
  const values = [200, 12], measure = async () => values.shift()
  assert.equal(await calibrate(null, measure), 12)
  assert.equal(values.length, 0)
  assert.equal(cadenceMeasurable(), true)
  const slow = [200, 150, 1]
  assert.equal(await calibrate(null, async () => slow.shift()), 150)
  assert.deepEqual(slow, [1], 'un seul nouvel essai')
  assert.equal(cadenceMeasurable(), false)
  const fast = [5, 99]
  assert.equal(await calibrate(null, async () => fast.shift()), 5)
  assert.deepEqual(fast, [99], 'pas de second essai sous la limite')
})

test('checkCadence : assertion stricte si mesurable, sinon « non vérifié » listé et jamais réussi', () => {
  frames.blankP95 = 10; frames.unverified = []
  assert.equal(checkCadence(true, 'a', 'x'), true)
  assert.throws(() => checkCadence(false, 'gel', '120 ms'), /gel : 120 ms/)
  assert.deepEqual(frames.unverified, [])
  frames.blankP95 = 20
  assert.equal(checkCadence(true, 'gel', '12 ms'), false)
  assert.equal(checkCadence(false, 'vitesse', '3 pas'), false)
  assert.deepEqual(frames.unverified, ['gel (12 ms)', 'vitesse (3 pas)'])
  frames.unverified = []
})

test('KINESIS_SKIP_BROWSERS : liste explicite, vide par défaut', () => {
  assert.deepEqual(parseSkippedBrowsers(undefined), [])
  assert.deepEqual(parseSkippedBrowsers(''), [])
  assert.deepEqual(parseSkippedBrowsers('Edge, firefox'), ['edge', 'firefox'])
})

test('verdict : non vérifié ⇒ code 1, sauf KINESIS_ALLOW_UNVERIFIED=1 explicite', () => {
  assert.deepEqual(unverifiedVerdict([], {}).exitCode, 0)
  const failed = unverifiedVerdict(['gel (120 ms)', 'régression Edge (absent)'], {})
  assert.equal(failed.exitCode, 1)
  assert.match(failed.message, /NON VÉRIFIÉ dans cet environnement \(2\) :\n- gel \(120 ms\)\n- régression Edge \(absent\)/)
  for (const value of [undefined, '', '0', 'true', 'yes']) assert.equal(unverifiedVerdict(['x'], { KINESIS_ALLOW_UNVERIFIED: value }).exitCode, 1, String(value))
  const allowed = unverifiedVerdict(['x'], { KINESIS_ALLOW_UNVERIFIED: '1' })
  assert.equal(allowed.exitCode, 0)
  assert.match(allowed.message, /- x\n.*NON concluant/)
})
