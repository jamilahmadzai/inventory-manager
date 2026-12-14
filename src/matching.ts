import { gridSide, signatureLength } from './limits.ts'
import { searchName, type Product } from './inventory.ts'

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

// Estimate the background from the perimeter. Work from the stored grid so existing
// reference photos benefit without fetching every image or changing backup formats.
export function packageArea(rgb: number[]) {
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
function focus(rgb: number[], box: NonNullable<ReturnType<typeof packageArea>>, angle: number) {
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

function rotations(rgb: number[]) {
  const view = normalizedGrid(rgb)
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
function aspect(box: NonNullable<ReturnType<typeof packageArea>>) {
  return Math.min(box.w, box.h) / Math.max(box.w, box.h)
}

export const strongMatch = 0.72
export type Match = { p: Product; score: number; label?: boolean }

export function candidates(items: Product[], query: number[]): Match[] {
  const views = rotations(query)
  if (!views.length) return []
  const area = packageArea(query)
  const focused = area ? [0, -0.16, 0.16].flatMap((a) => rotations(focus(query, area, a))) : []
  return items
    .flatMap((p) => {
      if (!p.signature) return []
      const ref = normalizedGrid(p.signature)
      if (!ref) return []
      const full = best(views, ref)
      const box = focused.length && packageArea(p.signature)
      // A tight crop can make unrelated objects look alike. Only relax the normal
      // threshold when the package proportions also agree.
      const detail =
        box && area && Math.abs(aspect(area) - aspect(box)) < 0.18
          ? best(focused, normalizedGrid(focus(p.signature, box, 0)))
          : 0
      const score = Math.max(full, detail * 0.96)
      return score >= strongMatch || detail >= 0.63 ? [{ p, score }] : []
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}

// Require complete words. A shared brand or a unit alone cannot pick a flavour or pack size.
export function withLabel(items: Product[], visual: Match[], label?: string): Match[] {
  if (!label) return visual
  const words = (s: string) =>
    searchName(s)
      .replace(/(\d),(\d)/g, '$1.$2')
      .replace(/(\d)\s+(kg|g|l|ml|cl)\b/g, '$1$2')
      .match(/\d+(?:\.\d+)?(?:kg|g|l|ml|cl)?|\p{L}+/gu) ?? []
  const seen = new Set(words(label))
  const found = items.filter((p) => {
    const tokens = words(p.name)
    return tokens.some((s) => /^\p{L}{4,}$/u.test(s)) && tokens.every((s) => seen.has(s))
  })
  const named = found.map((p) => ({ p, score: visual.find((v) => v.p === p)?.score ?? 0, label: true }))
  return [...named, ...visual.filter((m) => !found.includes(m.p))].slice(0, 3)
}
