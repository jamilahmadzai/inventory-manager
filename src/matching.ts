import { gridSide, signatureLength } from './limits.ts'
import { productNames, searchName, type Product } from './inventory.ts'

// Normalized cross-correlation makes brightness changes less important than label layout.
function normalizedGrid(rgb: number[]) {
  if (rgb.length !== signatureLength) return null
  const channels = [0, 0, 0]
  rgb.forEach((value, i) => {
    channels[i % 3] += value / (gridSide * gridSide)
  })
  // A solid colour can have a large RGB spread without containing a visible label.
  const variation = rgb.reduce((sum, n, i) => sum + (n - channels[i % 3]) ** 2, 0)
  if (variation < 8 ** 2 * rgb.length) return null
  const mean = rgb.reduce((s, n) => s + n, 0) / rgb.length
  const centered = rgb.map((n) => n - mean)
  const length = Math.hypot(...centered)
  // Compare label colours separately so a similar outline alone has less influence.
  const colour = rgb.map((value, i) => {
    const j = i - (i % 3)
    return value - (rgb[j] + rgb[j + 1] + rgb[j + 2]) / 3
  })
  const colourLength = Math.hypot(...colour)
  if (colourLength < 5 * Math.sqrt(rgb.length)) return centered.map((n) => n / length)
  const combined = centered.map((n, i) => n / length + (0.25 * colour[i]) / colourLength)
  const norm = Math.hypot(...combined)
  return combined.map((n) => n / norm)
}

function rotateGrid(grid: number[]) {
  return grid.map((_, i) => {
    const x = Math.floor(i / 3) % gridSide
    const y = Math.floor(i / (gridSide * 3))
    return grid[((gridSide - 1 - x) * gridSide + y) * 3 + (i % 3)]
  })
}

type Box = { x: number; y: number; w: number; h: number }

// Look for a contiguous patch of colour against a muted background. A shadow
// changes brightness much more than it changes the spread of the RGB channels.
function colourArea(rgb: number[]): Box | undefined {
  const rows = Array<number>(gridSide).fill(0)
  const cols = Array<number>(gridSide).fill(0)
  let count = 0
  for (let i = 0; i < rgb.length; i += 3) {
    const r = rgb[i],
      g = rgb[i + 1],
      b = rgb[i + 2]
    if (Math.max(r, g, b) - Math.min(r, g, b) < 40) continue
    cols[(i / 3) % gridSide]++
    rows[Math.floor(i / 3 / gridSide)]++
    count++
  }
  // Drop isolated distractions and faint speckles from the edges.
  function band(counts: number[]) {
    const threshold = Math.max(1, Math.round(Math.max(...counts) * 0.4))
    let start = 0,
      end = 0,
      length = 0
    for (const [i, n] of counts.entries()) {
      if (n < threshold) start = i + 1
      if (i + 1 - start > length) {
        end = i + 1
        length = end - start
      }
    }
    return { start: end - length, length }
  }
  const { start: x, length: w } = band(cols)
  const { start: y, length: h } = band(rows)
  if (w < 2 || h < 2 || w * h < 10 || w * h > 60 || count > w * h * 1.5) return
  return { x, y, w, h }
}

// Estimate the background from the perimeter. Work from the stored grid so existing
// reference photos benefit without fetching every image or changing backup formats.
function packageArea(rgb: number[]): Box | undefined {
  const colour = colourArea(rgb)
  if (colour) return colour
  const edge = [0, 1, 2].map((channel) => {
    const values = rgb.filter((_, i) => {
      const x = Math.floor(i / 3) % gridSide
      const y = Math.floor(i / 3 / gridSide)
      return i % 3 === channel && (x === 0 || y === 0 || x === gridSide - 1 || y === gridSide - 1)
    })
    return values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
  })
  const rows = Array(gridSide).fill(0)
  const cols = Array(gridSide).fill(0)
  for (let i = 0; i < rgb.length; i += 3) {
    const diff = edge.map((v, j) => rgb[i + j] - v)
    if (Math.max(...diff) - Math.min(...diff) < 30 && Math.max(...diff.map(Math.abs)) < 48) continue
    cols[(i / 3) % gridSide]++
    rows[Math.floor(i / 3 / gridSide)]++
  }
  // Require two supporting cells so a stray edge or reflection doesn't set the bounds.
  const span = (counts: number[]) => counts.flatMap((n, i) => (n >= 2 ? [i] : []))
  const xs = span(cols)
  const ys = span(rows)
  if (xs.length < 2 || ys.length < 2) return
  const w = xs.at(-1)! - xs[0] + 1
  const h = ys.at(-1)! - ys[0] + 1
  if (w * h > gridSide ** 2 * 0.84) return
  return { x: xs[0], y: ys[0], w, h }
}

// Resample the package to the same size, allowing for a small camera tilt.
function focus(rgb: number[], box: Box, angle: number) {
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const clamp = (n: number) => Math.min(gridSide - 1, Math.max(0, Math.floor(n)))
  return rgb.map((_, i) => {
    const dx = (((Math.floor(i / 3) % gridSide) + 0.5) / gridSide - 0.5) * box.w
    const dy = ((Math.floor(i / 3 / gridSide) + 0.5) / gridSide - 0.5) * box.h
    const x = clamp(box.x + box.w / 2 + cos * dx - sin * dy)
    const y = clamp(box.y + box.h / 2 + sin * dx + cos * dy)
    return rgb[(y * gridSide + x) * 3 + (i % 3)]
  })
}

// Compare the layout of colours without letting a brightly lit corner dominate.
function chroma(rgb: number[]) {
  const values = rgb.map((v, i) => {
    const j = i - (i % 3)
    const r = rgb[j],
      g = rgb[j + 1],
      b = rgb[j + 2]
    return (v - (r + g + b) / 3) / Math.max(45, Math.max(r, g, b) - Math.min(r, g, b))
  })
  // Average small blocks so that individual print details can move between cells.
  const block = values.map((_, i) => {
    const x = Math.floor(i / 3) % gridSide
    const y = Math.floor(i / 3 / gridSide)
    const j = i - ((x % 2) + (y % 2) * gridSide) * 3
    return (values[j] + values[j + 3] + values[j + gridSide * 3] + values[j + gridSide * 3 + 3]) / 4
  })
  const norm = Math.hypot(...block)
  return norm >= 4 ? block.map((n) => n / norm) : null
}

function rotations(view: number[] | null) {
  if (!view) return []
  const views = [view]
  while (views.length < 4) views.push(rotateGrid(views[views.length - 1]))
  return views
}

function best(views: number[][], ref: number[] | null) {
  if (!ref) return 0
  return Math.max(0, ...views.map((v) => ref.reduce((sum, n, i) => sum + n * v[i], 0)))
}

// Compare the proportion of the frame occupied by each side, even after a quarter turn.
function aspect(box: Box) {
  return Math.min(box.w, box.h) / Math.max(box.w, box.h)
}

export const strongMatch = 0.72
export type Match = { p: Product; score: number; label?: true | 'partial' }

export function candidates(items: Product[], query: number[]): Match[] {
  const views = rotations(normalizedGrid(query))
  if (!views.length) return []
  const area = packageArea(query)
  const focused = area
    ? [0, -0.16, 0.16].flatMap((a) => rotations(normalizedGrid(focus(query, area, a))))
    : []
  const colours = area ? rotations(chroma(focus(query, area, 0))) : []
  return items
    .flatMap((p) => {
      if (!p.signature) return []
      const ref = normalizedGrid(p.signature)
      if (!ref) return []
      const full = best(views, ref)
      const box = area && packageArea(p.signature)
      // A tight crop can make unrelated objects look alike. Only relax the normal
      // threshold when the package proportions also agree.
      const crop =
        box && area && Math.abs(aspect(area) - aspect(box)) < 0.18
          ? focus(p.signature, box, 0)
          : undefined
      const detail = crop ? best(focused, normalizedGrid(crop)) : 0
      const colour = crop && colours.length ? best(colours, chroma(crop)) : 0
      // Colour can support a partial layout match but cannot identify an item
      // on its own. Prefer the whole photo when two sizes share the same design.
      const supported = colour >= 0.78 && detail >= 0.35 ? (colour + detail) / 2 : 0
      const focusedScore = Math.max(detail, supported)
      const score = Math.max(full, focusedScore * 0.96)
      return score >= strongMatch || focusedScore >= 0.63 ? [{ p, score }] : []
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}

// Hue is independent of brightness. Ignore grey and dark pixels such as shadows.
export function palette(pixels: ArrayLike<number>, stride: number) {
  const bins = new Float32Array(12)
  let weight = 0
  for (let i = 0; i < pixels.length; i += stride) {
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2]
    const high = Math.max(r, g, b),
      spread = high - Math.min(r, g, b)
    if (spread < Math.max(32, 0.25 * high)) continue
    const hue = (Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) * 6) / Math.PI + 12
    const bucket = Math.floor(hue),
      fraction = hue - bucket
    bins[bucket % 12] += spread * (1 - fraction)
    bins[(bucket + 1) % 12] += spread * fraction
    weight += spread
  }
  return weight > (pixels.length / stride) * 8 ? bins.map((n) => n / weight) : null
}

export function overlap(a: Float32Array | null, b: Float32Array | null) {
  return a && b ? a.reduce((sum, n, i) => sum + Math.sqrt(n * b[i]), 0) : null
}

// Rank the whole catalogue without downloading every saved photo. Reserve space
// for layout matches even when lighting has changed the apparent colour.
export function shortlist(items: Product[], visual: Match[], colours: Float32Array | null) {
  const photos = items.filter((p) => p.photo)
  if (photos.length <= 16) return photos
  const sorted = photos
    .map((p) => ({ p, score: p.signature ? (overlap(colours, palette(p.signature, 3)) ?? 0) : 0 }))
    .sort((a, b) => b.score - a.score)
  return [
    ...new Set([...visual.map((m) => m.p).filter((p) => p.photo), ...sorted.map((m) => m.p)]),
  ].slice(0, 16)
}

// When the model is unavailable keep only strong visual leads. If a detailed
// comparison rules out a product, never reintroduce it from the coarse grid.
export function refine(items: Product[], visual: Match[], scores?: Map<string, number>): Match[] {
  const fallback = 0.85
  if (!scores?.size) return visual.filter((m) => m.score >= fallback)
  const ranked = items
    .flatMap((p) => {
      const model = scores.get(p.id)
      const grid = visual.find((m) => m.p === p)?.score ?? 0
      if (model === undefined) return grid >= fallback ? [{ p, score: grid }] : []
      if (model < 0.58) return []
      const score = Math.max(model, Math.min(grid, model + 0.12))
      return [{ p, score }]
    })
    .sort((a, b) => b.score - a.score)
  return ranked.filter((m) => m.score >= ranked[0].score - 0.1).slice(0, 3)
}

// Tolerate one misread letter or a transposition in a long word. Sizes, short
// words and codes stay exact. Whole words prevent a brand-only match.
export function nearWord(a: string, b: string) {
  if (a === b) return true
  if (
    Math.min(a.length, b.length) < 5 ||
    Math.abs(a.length - b.length) > 1 ||
    !/^\p{L}+$/u.test(a) ||
    !/^\p{L}+$/u.test(b)
  )
    return false
  if (a.length < b.length) return nearWord(b, a)
  let first = 0
  while (a[first] === b[first]) first++
  if (a.length !== b.length)
    return (
      (b.length >= 6 || (first === b.length && (a.endsWith('s') || a[first] === b[first - 1]))) &&
      a.slice(first + 1) === b.slice(first)
    )
  if (a.slice(first + 1) === b.slice(first + 1)) return true
  return (
    a[first] === b[first + 1] && a[first + 1] === b[first] && a.slice(first + 2) === b.slice(first + 2)
  )
}

export function withLabel(items: Product[], visual: Match[], label?: string): Match[] {
  if (!label) return visual
  const words = (s: string): string[] =>
    searchName(s)
      .replace(/(\d),(\d)/g, '$1.$2')
      .replace(/(\d)\s+(kg|g|l|ml|cl)\b/g, '$1$2')
      .match(/\d+(?:\.\d+)?(?:kg|g|l|ml|cl)?|\p{L}+/gu) ?? []
  const seen = [...new Set(words(label))]
  const eligible = items.flatMap((p) => {
    const names = productNames(p).map(words)
    const sizes = names.flat().filter((word) => /^\d+(?:[.,]\d+)?(?:kg|g|l|ml|cl)$/.test(word))
    if (sizes.some((size) => !seen.includes(size))) return []
    return [{ p, names, score: visual.find((v) => v.p === p)?.score ?? 0 }]
  })
  // Try whole names first. An exact spelling beats a typo, then prefer more
  // specific names and use the photo to order equally plausible products.
  for (const exact of [true, false]) {
    const hits = eligible.flatMap(({ p, names, score }) => {
      const matched = names.filter(
        (tokens) =>
          tokens.some((s) => /^\p{L}{4,}$/u.test(s)) &&
          tokens.every((s) => (exact ? seen.includes(s) : seen.some((word) => nearWord(word, s)))),
      )
      if (!matched.length) return []
      return [{ p, score, specificity: Math.max(...matched.map((tokens) => tokens.length)) }]
    })
    if (!hits.length) continue
    const best = Math.max(...hits.map((h) => h.specificity))
    const named = hits
      .filter((h) => h.specificity === best)
      .sort((a, b) => b.score - a.score)
      .map(({ p, score }) => ({ p, score, label: true as const }))
    return [...named, ...visual.filter((m) => !named.some((n) => n.p === m.p))].slice(0, 3)
  }

  // A finger can hide the start or end of a word. Count each visible piece
  // once, even when both names contain it. Never infer digits or pack sizes.
  const letters = seen.filter((word) => /^\p{L}{4,}$/u.test(word))
  const partial = eligible
    .flatMap(({ p, names, score }) => {
      if (visual.length && !score) return []
      const tokens = names.flat()
      const pieces = letters.filter((piece) =>
        tokens.some((word) => word !== piece && word.includes(piece) && piece.length * 2 >= word.length),
      )
      if (!pieces.length) return []
      const support = letters.filter((piece) => tokens.includes(piece) || pieces.includes(piece)).length
      return [{ p, score, support }]
    })
    .sort((a, b) => b.support - a.support || b.score - a.score)
  const [first, second] = partial
  if (!first || (second && first.support === second.support && first.score === second.score))
    return visual
  // A fragment cannot displace a stronger visual match.
  if (visual.length && visual[0].p !== first.p) return visual
  return [{ p: first.p, score: first.score, label: 'partial' }, ...visual.slice(1)]
}
