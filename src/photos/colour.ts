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

// Measure the colours spread across the package separately from the print.
// In close-ups a badge can cover more pixels than the surrounding wrapper.
export function surface(pixels: Uint8ClampedArray, width: number, height: number) {
  const regions = 16
  const bins = 36
  const votes = new Uint16Array(regions * bins)
  const offsets = new Float32Array(bins)
  const grid = new Int8Array(48 * 48).fill(-1)
  const print = new Uint16Array(12 * 12)
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const col = Math.floor(((x + 0.5) * width) / 48),
        row = Math.floor(((y + 0.5) * height) / 48)
      const i = 4 * (row * width + col)
      const r = pixels[i],
        g = pixels[i + 1],
        b = pixels[i + 2]
      const high = Math.max(r, g, b)
      if (high - Math.min(r, g, b) < Math.max(36, high * 0.28)) continue
      const angle = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)
      const position = (angle * bins) / (2 * Math.PI) + bins
      const bin = Math.round(position)
      // Count neighbouring contrasting colours at several distances. The same
      // print can move or change scale when the package turns in the hand.
      const cell = y * 48 + x
      const ink = Math.round(position / 3) % 12
      grid[cell] = ink
      for (const step of [1, 3, 6]) {
        if (x >= step) countPair(print, ink, grid[cell - step])
        if (y >= step) countPair(print, ink, grid[cell - 48 * step])
      }
      const tile = Math.floor(y / 12) * 4 + Math.floor(x / 12)
      for (let j = -1; j <= 1; j++) {
        const k = (bin + j) % bins
        votes[k * regions + tile]++
        offsets[k] += position - bin - j
      }
    }
  }
  let best = 0
  let hue: number | undefined
  const fields = new Set<number>()
  for (let bin = 0; bin < bins; bin++) {
    let area = 0,
      spread = 0
    for (let tile = 0; tile < regions; tile++) {
      const n = votes[bin * regions + tile]
      area += n
      spread += Math.min(n, 48)
    }
    const support = spread + 0.15 * area
    // Keep secondary fields when glare or shadows make the leading hue unstable.
    if (area >= 48 * 48 * 0.17 && spread >= 48 * 7) fields.add(Math.round(bin / 3) % 12)
    if (area >= 48 * 48 * 0.24 && spread >= 48 * 9 && support > best) {
      best = support
      hue = ((bin + offsets[bin] / area) * 10 + 360) % 360
    }
  }
  return { hue, fields, print }
}

function distinct(a: number, b: number) {
  const gap = Math.abs(a - b)
  return gap >= 2 && gap <= 10
}

function pairIndex(a: number, b: number) {
  return Math.min(a, b) * 12 + Math.max(a, b)
}

function countPair(print: Uint16Array, a: number, b: number) {
  if (b >= 0 && distinct(a, b)) print[pairIndex(a, b)]++
}

type Surface = ReturnType<typeof surface>

function containsColour(saved: Float32Array, field: number) {
  const adjacent = saved[(field + 11) % 12] + saved[(field + 1) % 12]
  return saved[field] + 0.25 * adjacent >= 0.075
}

// Two adjacent inks plus a separate, broadly visible wrapper colour.
// A shared logo or a large patch of the right colour alone is insufficient.
export function commonPrint(query: Surface | undefined, ref: Surface, saved: Float32Array | null) {
  if (query?.hue === undefined || ref?.hue === undefined) return false
  const field = Math.round(ref.hue / 30) % 12
  if (!query.fields.has(field)) return false
  // A prominent colour must also appear in the reference, even if it is
  // just one of the printed accents in the wider view.
  const primary = Math.round(query.hue / 30) % 12
  if (
    distinct(field, primary) &&
    (!saved || !containsColour(saved, primary) || ref.print[pairIndex(field, primary)] < 24)
  )
    return false
  for (let i = 0; i < ref.print.length; i++) {
    if (ref.print[i] < 24 || query.print[i] < 24 || Math.max(ref.print[i], query.print[i]) < 96) continue
    if (distinct(field, Math.floor(i / 12)) && distinct(field, i % 12)) return true
  }
  return false
}

export function missingColour(query: Surface | undefined, saved: Float32Array | null) {
  if (!query || !saved) return false
  for (const field of query.fields) if (!containsColour(saved, field)) return true
  return false
}

export function hueDistance(a?: number, b?: number) {
  if (a === undefined || b === undefined) return
  const distance = Math.abs(a - b)
  return Math.min(distance, 360 - distance)
}

// On a uniform background the foreground tone can distinguish objects
// with little or no print, even when the visible face has changed.
export function foreground(pixels: ArrayLike<number>, side: number, stride: number) {
  const edge: number[] = []
  for (let i = 0; i < side * side; i++) {
    const x = i % side,
      y = Math.floor(i / side)
    if (x && x < side - 1 && y && y < side - 1) continue
    edge.push((pixels[i * stride] + pixels[i * stride + 1] + pixels[i * stride + 2]) / 3)
  }
  const background = edge.sort((a, b) => a - b)[Math.floor(edge.length / 2)]
  if (edge.filter((n) => Math.abs(n - background) < 10).length < edge.length * 0.68) return
  const mean = [0, 0, 0]
  let count = 0
  for (let i = 0; i < pixels.length; i += stride) {
    if (Math.abs((pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3 - background) < 20) continue
    for (let k = 0; k < 3; k++) mean[k] += pixels[i + k]
    count++
  }
  if (count < side * side * 0.04 || count > side * side * 0.85) return
  return mean.map((n) => n / count)
}
export function tone(a: number[], b: number[]) {
  return Math.exp(-Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 75)
}
