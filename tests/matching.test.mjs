import { test } from 'node:test'
import assert from 'node:assert/strict'
import { subject } from '../src/photos/focus.ts'
import {
  surface,
  commonPrint,
  missingColour,
  hueDistance,
  foreground,
  tone,
  palette,
} from '../src/photos/colour.ts'
import { shortlist, refine, candidates, withLabel, strongMatch } from '../src/photos/matching.ts'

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

test('label spelling tolerates misread letters and transpositions but requires the right size and flavour', () => {
  const green = { name: 'Brand pestachio 200 g' }
  const other = { name: 'Brand cashew 200 g' }
  const bigger = { name: 'Brand pestachio 250 g' }
  const products = [other, bigger, green]
  for (const label of ['BRAND PISTACHIO 200G', 'Brand pesatchio 200 g', 'Brand pestchio 200 g']) {
    assert.deepEqual(
      withLabel(products, [], label).map((m) => m.p),
      [green],
    )
  }
  assert.deepEqual(withLabel(products, [], 'Brand 200 g'), [])
})

test('centre colours put a late reference in the shortlist and weak matches need model support', () => {
  const yellow = Array(100).fill([220, 200, 40]).flat()
  const green = Array(100).fill([90, 180, 83]).flat()
  const products = Array.from({ length: 40 }, (_, i) => ({
    id: String(i),
    photo: '/photo/' + i,
    signature: yellow,
  }))
  const wanted = { id: '41', photo: '/photo/41', signature: green }
  const weak = [{ p: products[0], score: 0.61 }]
  const items = [...products, wanted]
  const refs = shortlist(items, weak, palette(green, 3))
  assert.equal(refs.length, 16)
  assert.ok(refs.includes(wanted))
  assert.deepEqual(refine(items, weak, new Map()), [])
  assert.deepEqual(
    refine(
      items,
      weak,
      new Map([
        ['0', 0],
        ['41', 0.71],
      ]),
    ).map((m) => m.p),
    [wanted],
  )
})

test('a narrow strip on one side does not join the central packet to the one above it', () => {
  const pixels = new Uint8ClampedArray(48 * 48 * 4)
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const colour =
        y < 14 || y > 34
          ? [220, 200, 40]
          : y >= 17 && y < 28
            ? [90, 180, 83]
            : x < 2 && y < 17
              ? [180, 110, 80]
              : [124, 124, 124]
      pixels.set([...colour, 255], (y * 48 + x) * 4)
    }
  }
  assert.deepEqual(subject(pixels), { x: 0, y: 17 / 48, w: 1, h: 11 / 48 })
})

test('staff and printed names both identify a product without duplicating it or skipping a size', () => {
  const item = { name: 'House coffe', labelName: 'ROAST GOLD' }
  for (const label of ['ROAST GOLD', 'HOUSE COFFEE', 'HOUSE COFFE ROAST GOLD']) {
    assert.deepEqual(withLabel([item], [{ p: item, score: 0.7 }], label), [
      { p: item, score: 0.7, label: true },
    ])
  }
  assert.deepEqual(withLabel([{ ...item, name: 'Small 200 g' }], [], 'ROAST GOLD 500g'), [])
})

test('a full printed name outranks a brand shared across variants', () => {
  const plain = { name: 'House blend', labelName: 'BRAND' }
  const special = { name: 'Special blend', labelName: 'BRAND EXTRA' }
  assert.deepEqual(
    withLabel([plain, special], [], 'BRAND EXTRA').map((m) => m.p),
    [special],
  )
  assert.deepEqual(
    withLabel([{ name: 'Morning jar', labelName: 'BRAND EXTRA 50 g' }], [], 'Morning jar 100 g'),
    [],
  )
})

test('fragments respect conflicting colours and a shared brand preserves the visual lead', () => {
  const pear = { id: 'a', name: 'Orchard pear', labelName: 'ORCHARD' }
  const plum = { id: 'b', name: 'Orchard plum' }
  const rejected = new Set([pear.id])
  const visual = [{ p: plum, score: 0.68 }]
  assert.deepEqual(withLabel([pear], [], 'CHARD', rejected), [])
  assert.equal(withLabel([pear], [], 'CHARD')[0].label, 'partial')
  assert.deepEqual(withLabel([pear, plum], visual, 'ORCHARD', rejected), visual)
  assert.equal(withLabel([pear, plum], visual, 'ORCHARD PEAR', rejected)[0].p, pear)
})

test('a packet stays separate from a coloured counter even with a hand across the label', () => {
  const pixels = new Uint8ClampedArray(48 * 48 * 4)
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const packet = x >= 10 && x < 36 && y >= 17 && y < 31
      const hand = x < 24 && y >= 24 && y < 28
      const background = y < 33 ? [183, 118, 63] : [80, 80, 80]
      const colour = hand ? [201, 140, 110] : packet ? [50, 100, 185] : background
      pixels.set([...colour, 255], (y * 48 + x) * 4)
    }
  }
  assert.deepEqual(subject(pixels), { x: 10 / 48, y: 17 / 48, w: 26 / 48, h: 14 / 48 })
})

test('whole words win over typos and partly covered labels use both saved names', () => {
  const sugar = { name: 'Zucker', labelName: 'RAFFINADE' }
  const crackers = { name: 'Cracker' }
  const typo = { name: 'Zuckre' }
  assert.deepEqual(
    withLabel([typo, sugar], [], 'Zucker').map((m) => m.p),
    [sugar],
  )
  assert.deepEqual(withLabel([sugar], [], 'Zuckre')[0].label, true)
  assert.deepEqual(withLabel([sugar], [], 'CKER'), [{ p: sugar, score: 0, label: 'partial' }])
  assert.deepEqual(withLabel([sugar, crackers], [], 'CKER'), [])
  assert.deepEqual(
    withLabel([sugar, crackers], [], 'FINADE CKER').map((m) => m.p),
    [sugar],
  )
  assert.deepEqual(withLabel([sugar], [], 'FINA'), [])
  assert.deepEqual(withLabel([sugar], [], 'KER'), [])
  assert.deepEqual(withLabel([{ name: 'Zucker 1kg' }], [], 'CKER 2kg'), [])
  const other = [{ p: crackers, score: 0.9 }]
  assert.deepEqual(withLabel([sugar, crackers], other, 'FINADE'), other)
})

test('a narrow attachment does not stretch a wide or tall product toward the frame edge', () => {
  for (const transpose of [true, false]) {
    const pixels = new Uint8ClampedArray(48 * 48 * 4)
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++) {
        const centre = x >= 4 && x < 44 && y >= 19 && y < 29
        const extra = x >= 4 && x < 12 && y >= 12 && y < 36
        pixels.set(
          [...(centre ? [60, 160, 190] : extra ? [185, 118, 86] : [105, 105, 105]), 255],
          4 * (transpose ? x * 48 + y : y * 48 + x),
        )
      }
    const wide = { x: 4 / 48, y: 19 / 48, w: 40 / 48, h: 10 / 48 }
    assert.deepEqual(subject(pixels), transpose ? { x: wide.y, y: wide.x, w: wide.h, h: wide.w } : wide)
  }
})

test('coarse grid order cannot override the verified alignment, including near ties', () => {
  const first = { id: 'a' },
    second = { id: 'b' }
  const rough = [{ p: first, score: 0.95 }]
  for (const order of [
    [first, second],
    [second, first],
  ]) {
    const ranked = refine(
      order,
      rough,
      new Map([
        ['a', 0.86],
        ['b', 0.92],
      ]),
    )
    assert.deepEqual(
      ranked.map((m) => m.p),
      [second, first],
    )
  }
})

test('foreground tone ignores a plain background and rejects a blank or cluttered frame', () => {
  const block = (bg) =>
    Array.from({ length: 100 }, (_, i) =>
      i % 10 >= 2 && i % 10 < 8 && i >= 20 && i < 80 ? [65, 73, 81] : [bg, bg, bg],
    ).flat()
  const dark = foreground(block(8), 10, 3)
  assert.deepEqual(dark, [65, 73, 81])
  assert.equal(tone(dark, foreground(block(250), 10, 3)), 1)
  assert.ok(tone(dark, [195, 195, 182]) < 0.2)
  assert.equal(foreground(Array(300).fill(50), 10, 3), undefined)
  assert.equal(
    foreground(
      Array.from({ length: 300 }, (_, i) => (i % 2) * 255),
      10,
      3,
    ),
    undefined,
  )
})

test('a surface colour needs broad coverage and is circular across red', () => {
  function hue(base, accent) {
    const pixels = new Uint8ClampedArray(48 * 48 * 4)
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++) {
        const badge = x >= 12 && x < 36 && y >= 12 && y < 36
        pixels.set([...(badge ? accent : base), 255], 4 * (y * 48 + x))
      }
    return surface(pixels, 48, 48).hue
  }
  const logo = [247, 175, 29]
  assert.equal(hue([210, 210, 210], logo), undefined)
  const blue = hue([50, 78, 196], logo)
  const dark = hue([25, 39, 98], logo)
  const purple = hue([152, 60, 170], logo)
  assert.ok(hueDistance(blue, dark) < 1)
  assert.ok(hueDistance(blue, purple) > 40)
  assert.ok(hueDistance(hue([220, 32, 34], logo), hue([220, 34, 32], logo)) < 3)
  assert.equal(hueDistance(0, undefined), undefined)
})

test('a shifted, enlarged badge needs both its printed colours and its surrounding material', () => {
  const blue = [30, 80, 190]
  const orange = [235, 119, 26]
  function pack(base, close = false, twoColours = true) {
    const data = new Uint8ClampedArray(48 * 48 * 4)
    for (let y = 0; y < 48; y++)
      for (let x = 0; x < 48; x++) {
        const inside = close
          ? x >= 10 && x < 38 && y >= 7 && y < 41
          : x >= 2 && x < 14 && y >= 12 && y < 30
        const ink = y < 20 && twoColours ? [239, 226, 31] : [188, 23, 28]
        data.set([...(inside ? ink : base), 255], 4 * (y * 48 + x))
      }
    return { material: surface(data, 48, 48), colours: palette(data, 4) }
  }
  const ref = pack(blue)
  const crop = pack(
    blue.map((v) => v * 0.6),
    true,
  )
  const other = pack(orange)
  assert.equal(commonPrint(crop.material, ref.material, ref.colours), true)
  assert.equal(commonPrint(crop.material, other.material, other.colours), false)
  assert.equal(commonPrint(pack(blue, true, false).material, ref.material, ref.colours), false)
  assert.equal(missingColour(crop.material, other.colours), true)
  assert.equal(commonPrint(undefined, ref.material, ref.colours), false)
})
