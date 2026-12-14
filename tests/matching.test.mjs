import { test } from 'node:test'
import assert from 'node:assert/strict'
import { candidates, withLabel, strongMatch } from '../src/matching.ts'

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

test('printed names require whole words and the correct size, without duplicate rows', () => {
  const small = { name: 'Café Royal 1 L' }
  const large = { name: 'Café Royal 1,5 L' }
  const items = [small, large, { name: 'Café Royale 1 L' }]
  assert.deepEqual(withLabel(items, [], 'CAFE'), [])
  assert.deepEqual(
    withLabel(items, [], 'CAFE ROYAL 1.5L').map((m) => m.p),
    [large],
  )
  const matches = withLabel(
    items,
    [
      { p: large, score: 0.92 },
      { p: small, score: 0.8 },
    ],
    'CAFE ROYAL 1L',
  )
  assert.deepEqual(
    matches.map((m) => m.p),
    [small, large],
  )
  assert.equal(matches[0].label, true)
})

test('a shifted wrapper can still match without its background, while unrelated colours stay out', () => {
  function wrapper(y, background, colour) {
    return Array.from({ length: 100 }, (_, i) => {
      const x = i % 10
      const row = Math.floor(i / 10) - y
      if (row < 0 || row >= 3) return [background, background, background]
      if (x < 2 && row === 1) return [195, 30, 30]
      return colour
    }).flat()
  }
  const green = [110, 198, 62]
  const target = { signature: wrapper(2, 56, green) }
  const other = { signature: wrapper(2, 56, [48, 75, 210]) }
  const matches = candidates([other, target], wrapper(5, 225, green))
  assert.deepEqual(
    matches.map((m) => m.p),
    [target],
  )
  assert.ok(matches[0].score >= strongMatch)
})

test('a shadow and a second edge object do not hide a small wrapper or confuse its colour', () => {
  // A wrapper high in the reference, with a different object just inside the top edge.
  const stored = (green) =>
    Array.from({ length: 100 }, (_, i) => {
      const y = Math.floor(i / 10)
      if (i < 4) return [116, 111, 42]
      if (y >= 2 && y <= 4) {
        if (i === 22 || i === 23) return [187, 67, 48]
        const tint = green ? [108, 207, 110] : [211, 199, 45]
        return tint.map((c) => Math.round(c * [0.92, 1, 0.54][y - 2]))
      }
      const shade = 100 - 3 * y
      return [shade, shade - 2, shade - 8]
    }).flat()
  const green = { signature: stored(true) }
  const yellow = { signature: stored(false) }
  const shot = Array.from({ length: 100 }, (_, i) => {
    const y = Math.floor(i / 10)
    const x = i % 10
    const light = x < 6 ? 1 : 0.6
    if (i === 45) return [190, 188, 180] // Glare hides part of the narrow band.
    if ((y === 4 || y === 5) && x < 9) {
      const tint = y === 4 ? [94, 167, 61] : [87, 194, 105]
      return tint.map((c) => Math.round(c * light))
    }
    const grey = Math.round(Math.max(22, 105 - 10 * y) * light)
    return [grey, grey - 2, grey - 7]
  }).flat()
  assert.deepEqual(
    candidates([yellow, green], shot).map((m) => m.p),
    [green],
  )
})
