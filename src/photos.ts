import { gridSide, signatureLength } from './limits.ts'
import type { Product } from './inventory.ts'

export type Input = { code?: string; photo?: string; signature?: number[] }

async function decoder() {
  const { BrowserMultiFormatReader, BarcodeFormat: format } = await import('@zxing/browser')
  // EAN-13 includes the UPC-A bars with a leading zero. Preserve that digit.
  const reader = new BrowserMultiFormatReader(new Map())
  reader.possibleFormats = [format.QR_CODE, format.EAN_13, format.EAN_8, format.CODE_128]
  return reader
}

export async function openCamera(
  video: HTMLVideoElement,
  signal: AbortSignal,
  deviceId: string | undefined,
  interrupted: () => void,
) {
  if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No camera', 'NotFoundError')
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
    audio: false,
  })
  const stop = () => {
    stream.getTracks().forEach((track) => track.stop())
    if (video.srcObject === stream) video.srcObject = null
  }
  if (signal.aborted) return stop()
  signal.addEventListener('abort', stop, { once: true })
  try {
    const track = stream.getVideoTracks()[0]
    if (!track || track.readyState === 'ended') throw new DOMException('Ended', 'NotReadableError')
    track.addEventListener('ended', interrupted, { signal })
    video.srcObject = stream
    await video.play()
    if (!signal.aborted) return track
  } catch (error) {
    stop()
    throw error
  }
}

export async function scan(
  video: HTMLVideoElement,
  found: (code: string) => void,
  signal: AbortSignal,
  previousCode?: string,
) {
  const reader = await decoder()
  if (signal.aborted) return
  let timer: number | undefined
  signal.addEventListener('abort', () => window.clearTimeout(timer), { once: true })
  const frame = document.createElement('canvas')
  let attempt = 0
  let missed = 0
  function poll() {
    if (signal.aborted) return
    if (video.readyState >= 2 && video.videoWidth) {
      // Try one orientation or scale per frame so missed reads remain responsive.
      const variant = attempt++ % 3
      const code = decode(reader, frame, video, variant)
      // Ignore the label still in view after confirming the previous sale.
      // Three misses cover all decoding variants before allowing the same label again.
      if (!code && ++missed >= 3) previousCode = undefined
      if (code) missed = 0
      if (code && code !== previousCode) {
        found(code)
        return
      }
    }
    timer = window.setTimeout(poll, 180)
  }
  poll()
}

function draw(
  canvas: HTMLCanvasElement,
  source: HTMLImageElement | HTMLVideoElement,
  max: number,
  rotate = false,
) {
  const [width, height] =
    source instanceof HTMLImageElement
      ? [source.naturalWidth, source.naturalHeight]
      : [source.videoWidth, source.videoHeight]
  const ratio = Math.min(1, max / Math.max(width, height))
  const w = Math.max(1, Math.round(width * ratio))
  const h = Math.max(1, Math.round(height * ratio))
  canvas.width = rotate ? h : w
  canvas.height = rotate ? w : h
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  if (rotate) {
    context.translate(h, 0)
    context.rotate(Math.PI / 2)
  }
  context.drawImage(source, 0, 0, w, h)
}

function decode(
  reader: Awaited<ReturnType<typeof decoder>>,
  canvas: HTMLCanvasElement,
  source: HTMLImageElement | HTMLVideoElement,
  variant: number,
) {
  const side =
    source instanceof HTMLImageElement
      ? Math.max(source.naturalWidth, source.naturalHeight)
      : Math.max(source.videoWidth, source.videoHeight)
  // Try resampling sharp QR edges and quarter-turning vertical linear barcodes.
  try {
    draw(canvas, source, Math.min(side, 1600) * (variant === 1 ? 5 / 6 : 1), variant === 2)
    return reader.decodeFromCanvas(canvas).getText().trim() || undefined
  } catch {
    return undefined
  }
}

// A coarse colour grid is useful for ranking similar product shots in a small catalogue.
// No result from this comparison can identify an item without human confirmation.
function signature(image: HTMLCanvasElement): number[] {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = gridSide
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, gridSide, gridSide)
  return Array.from(ctx.getImageData(0, 0, gridSide, gridSide).data).filter((_, i) => i % 4 !== 3)
}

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

export function candidates(items: Product[], query: number[]) {
  const view = normalizedGrid(query)
  if (!view) return []
  const views = [view]
  while (views.length < 4) views.push(rotateGrid(views[views.length - 1]))
  return items
    .flatMap((p) => {
      const ref = p.signature && normalizedGrid(p.signature)
      if (!ref) return []
      const score = Math.max(...views.map((v) => ref.reduce((sum, n, i) => sum + n * v[i], 0)))
      return score >= 0.72 ? [{ p, score }] : []
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
}

export function captureFrame(video: HTMLVideoElement): Promise<Blob> {
  const frame = document.createElement('canvas')
  draw(frame, video, 1600)
  return new Promise((resolve, reject) =>
    frame.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('capture'))), 'image/jpeg', 0.94),
  )
}

export async function readImage(source: Blob): Promise<Input> {
  const image = new Image()
  if (source.size > 16000000) throw new Error('size')
  if (!/^image\/(png|jpeg|webp|heic|heif)$/.test(source.type)) throw new Error('format')
  image.src = URL.createObjectURL(source)
  try {
    await image.decode()
    const canvas = document.createElement('canvas')
    const reader = await decoder()
    for (let variant = 0; variant < 3; variant++) {
      const code = decode(reader, canvas, image, variant)
      if (code) return { code }
    }
    // Store only re-encoded pixels without the original photo's metadata.
    draw(canvas, image, 640)
    return { photo: canvas.toDataURL('image/jpeg', 0.84), signature: signature(canvas) }
  } finally {
    URL.revokeObjectURL(image.src)
  }
}
