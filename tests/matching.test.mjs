import { test } from 'node:test'
import assert from 'node:assert/strict'
import { candidates } from '../src/photos.ts'

test('flat colours cannot identify a product, even when the reference is the same colour', () => {
  const red = Array.from({ length: 100 }, () => [240, 15, 20]).flat()
  assert.deepEqual(candidates([{ signature: red }], red), [])
})

test('same-shape labels are ranked by colour and retain their order in dim light', () => {
  const pattern = (rgb) =>
    Array.from({ length: 100 }, (_, i) => (i % 10 < 5 ? rgb : [235, 235, 235])).flat()
  const red = { signature: pattern([215, 30, 30]) }
  const green = { signature: pattern([30, 215, 30]) }
  const matches = candidates(
    [red, green],
    green.signature.map((x) => Math.round(x * 0.55)),
  )
  assert.equal(matches[0].p, green)
  assert.ok(matches[0].score > 0.99)
})
