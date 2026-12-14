// Pick a connected object near the middle of the viewfinder. Work at low
// resolution so small gaps in the print don't split a label into separate items.
const side = 48
const cells = side * side
export type Region = { x: number; y: number; w: number; h: number }

type Focus = 'package' | 'label'

export function subject(data: Uint8ClampedArray, focus: Focus = 'package'): Region | undefined {
  const mask = new Uint8Array(cells)
  const hue = new Float32Array(cells)
  let coloured = 0
  const rows = new Uint8Array(side)
  const cols = new Uint8Array(side)
  const edge: number[] = []
  for (let i = 0; i < cells; i++) {
    const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]
    const x = i % side,
      y = Math.floor(i / side)
    if (!x || !y || x === side - 1 || y === side - 1) edge.push((r + g + b) / 3)
    const high = Math.max(r, g, b)
    if (high - Math.min(r, g, b) > Math.max(34, high * 0.26)) {
      coloured++
      hue[i] = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b)
      mask[i] = 1
      rows[y]++
      cols[x]++
    }
  }
  // When the background is also colourful, separate patches by hue.
  const colourfulScene = coloured > cells / 2
  // A hand can join two packets. Cut a narrow bridge only between two
  // broad bands, preserving narrow objects such as bottle necks.
  function bridges(counts: Uint8Array) {
    const broad = (count: number) => count >= side / 3
    const start = counts.findIndex(broad)
    const end = counts.reduce((last, n, i) => (broad(n) ? i : last), -1)
    return counts.map((n, i) => Number(i > start && i < end && n < 4))
  }
  const horizontal = bridges(rows)
  const vertical = bridges(cols)
  // With neutral packaging use brightness contrast against the background.
  const background = edge.sort((a, b) => a - b)[Math.floor(edge.length / 2)]
  for (let i = 0; i < cells; i++) {
    if (mask[i] && (horizontal[Math.floor(i / side)] || vertical[i % side])) {
      mask[i] = 0
      continue
    }
    const lum = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3
    if (!mask[i] && Math.abs(lum - background) > 55) mask[i] = 2
  }
  let best = 0
  let result: Region | undefined
  for (let i = 0; i < cells; i++) {
    const kind = mask[i]
    if (!kind) continue
    const queue = [i]
    mask[i] = 0
    let left = side,
      top = side,
      right = 0,
      bottom = 0
    let nearest = 1
    let perimeter = 0
    for (const cell of queue) {
      const x = cell % side,
        y = Math.floor(cell / side)
      if (!x || !y || x === side - 1 || y === side - 1) perimeter++
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x + 1)
      bottom = Math.max(bottom, y + 1)
      nearest = Math.min(nearest, ((x + 0.5) / side - 0.5) ** 2 + ((y + 0.5) / side - 0.5) ** 2)
      for (let row = Math.max(0, y - 1); row <= Math.min(side - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 1); col <= Math.min(side - 1, x + 1); col++) {
          const j = row * side + col
          if (mask[j] !== kind) continue
          if (colourfulScene && kind === 1 && Math.cos(hue[j] - hue[cell]) <= 0.5) continue
          mask[j] = 0
          queue.push(j)
        }
      }
    }
    // Trim narrow attachments for the colour comparison only. Text can extend
    // onto a neck or a tapered label outside the main colour band.
    if (focus === 'package' && kind === 1 && queue.length >= cells * 0.025) {
      const across = new Uint8Array(side),
        down = new Uint8Array(side)
      for (const cell of queue) {
        across[Math.floor(cell / side)]++
        down[cell % side]++
      }
      const trim = (counts: Uint8Array) => {
        const min = Math.max(...counts) * 0.55
        const start = counts.findIndex((n) => n >= min)
        const end = counts.reduce((last, n, i) => (n >= min ? i + 1 : last), 0)
        return [start, end]
      }
      if (bottom - top > right - left) [left, right] = trim(down)
      else [top, bottom] = trim(across)
    }
    const w = right - left,
      h = bottom - top
    if (queue.length < cells * 0.025 || w < 4 || h < 4 || nearest > 0.08 || w * h > cells * 0.9) continue
    const dx = (left + right) / 2 / side - 0.5,
      dy = (top + bottom) / 2 / side - 0.5
    // A counter surrounding a smaller packet can have more pixels and
    // still reach the centre where the hand overlaps the product.
    const weight = colourfulScene ? 1 - perimeter / edge.length : 1
    const score =
      (weight * Math.sqrt(queue.length) * (kind === 1 ? 1.5 : 1)) /
      (1 + 80 * nearest + 10 * (dx * dx + dy * dy))
    if (score > best) {
      best = score
      result = { x: left / side, y: top / side, w: w / side, h: h / side }
    }
  }
  return result
}

// A WebKit image shared with the visible preview can report decoded while
// drawing transparent pixels. Read one opaque JPEG frame for the whole analysis.
export async function photoFrame(url: string) {
  const image = new Image()
  image.decoding = 'sync'
  image.src = url
  await image.decode()
  const frame = document.createElement('canvas')
  frame.width = image.naturalWidth
  frame.height = image.naturalHeight
  const ctx = frame.getContext('2d', { willReadFrequently: true })!
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    ctx.drawImage(image, 0, 0)
    if (ctx.getImageData(0, 0, 1, 1).data[3] === 255) return frame
  }
  throw Error('Empty image frame')
}

export function locate(image: HTMLCanvasElement, focus: Focus = 'package') {
  const thumbnail = document.createElement('canvas')
  thumbnail.width = thumbnail.height = side
  const ctx = thumbnail.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, side, side)
  return subject(ctx.getImageData(0, 0, side, side).data, focus)
}

export function focusedImage(
  image: HTMLCanvasElement,
  area: Region | undefined,
  margin: number,
  scale: number,
) {
  const { x, y, w, h } = area ?? { x: 0, y: 0, w: 1, h: 1 }
  const left = Math.max(0, x - margin),
    top = Math.max(0, y - margin)
  const width = (Math.min(1, x + w + margin) - left) * image.width
  const height = (Math.min(1, y + h + margin) - top) * image.height
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas
    .getContext('2d')!
    .drawImage(
      image,
      left * image.width,
      top * image.height,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    )
  return canvas
}
