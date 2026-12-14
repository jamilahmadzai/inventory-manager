import { landmarks, agreement, thumbnail } from './landmarks.ts'
import {
  surface,
  commonPrint,
  missingColour,
  hueDistance,
  foreground,
  tone,
  overlap,
  palette,
} from './colour.ts'
import { shortlist, type Match } from './matching.ts'
import { ImageEmbedder } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import { focusedImage, locate, photoFrame } from './focus.ts'
import type { Product } from '../inventory.ts'

let loading: Promise<ImageEmbedder> | undefined
function model() {
  loading ??= ImageEmbedder.createFromOptions(
    { wasmLoaderPath, wasmBinaryPath },
    {
      baseOptions: { modelAssetPath: '/assets/mobilenet-v3-small-bbbb4c51.tflite', delegate: 'CPU' },
      runningMode: 'IMAGE',
      l2Normalize: true,
    },
  ).catch((error) => {
    loading = undefined
    throw error
  })
  return loading
}

// A stalled download must not discard the checks that finished on the phone.
async function within<T>(request: Promise<T>, ms: number) {
  let timer: number | undefined
  const deadline = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(resolve, ms)
  })
  try {
    return await Promise.race([request, deadline])
  } catch {
    return undefined
  } finally {
    window.clearTimeout(timer)
  }
}

function embed(engine: ImageEmbedder | undefined, image: HTMLCanvasElement) {
  try {
    return engine?.embed(image).embeddings[0]
  } catch {
    return undefined
  }
}

function features(image: HTMLCanvasElement, engine?: ImageEmbedder) {
  const sample = document.createElement('canvas')
  sample.width = sample.height = 32
  const ctx = sample.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, 32, 32)
  const colour = foreground(ctx.getImageData(0, 0, 32, 32).data, 32, 4)
  const points = landmarks(image)
  // A flat surface or a large expanse of neutral material carries little print.
  // Keep the centre crop for bright packaging and multi-object scenes.
  const isolated = colour && Math.max(...colour) - Math.min(...colour) < 48 ? colour : undefined
  const region = locate(image)
  const frame = isolated ? image : focusedImage(image, region, 0.035, 1)
  const embedding = embed(engine, frame)
  // Exclude the model's surrounding margin from the colour comparison.
  const crop = region ? focusedImage(image, region, 0, 1) : image
  const pixels = crop.getContext('2d')!.getImageData(0, 0, crop.width, crop.height).data
  return {
    pack: {
      ...surface(pixels, crop.width, crop.height),
      // A label at the edge may occupy only part of its reference view.
      clipped:
        !region || Math.min(region.x, region.y, 1 - region.x - region.w, 1 - region.y - region.h) < 0.03,
    },
    colour: isolated,
    aspect: crop.width / crop.height,
    thumb: thumbnail(image),
    points,
    embedding,
    colours: palette(pixels, 16),
  }
}

type Features = ReturnType<typeof features>

function visualScore(query: Features, ref: Features) {
  const difference = hueDistance(query.pack.hue, ref.pack.hue)
  const colour = overlap(query.colours, ref.colours)
  const aspect = query.aspect / ref.aspect
  const printed =
    colour !== null &&
    colour >= 0.6 &&
    (query.pack.clipped ? aspect >= 1 / 3 && aspect <= 3 : aspect >= 0.45 && aspect <= 2.2) &&
    commonPrint(query.pack, ref.pack, ref.colours)
  // Distinguish a conflicting wrapper from a picture with too little evidence.
  // The text reader must not resurrect a rejected variant from a fragment.
  if (
    !printed &&
    ((difference !== undefined && difference >= 35) || missingColour(query.pack, ref.colours))
  )
    return null
  // An unavailable model can still leave a strong coarse lead.
  const partialPrint = printed ? Math.min(0.7, 0.4 + 0.32 * colour) : undefined
  if (!query.embedding || !ref.embedding) return partialPrint
  const similarity = ImageEmbedder.cosineSimilarity(query.embedding, ref.embedding)
  // White space around a coloured design can make its average look grey.
  // Only use the plain-object comparison when there is no shared print.
  if (query.colour && ref.colour && !printed) {
    const close = tone(query.colour, ref.colour)
    const shape = 0.75 * similarity + 0.25 * close
    return similarity >= 0.54 && close >= 0.28 && shape >= 0.65 ? shape : 0
  }
  const score = colour === null ? similarity : 0.72 * similarity + 0.28 * colour
  const seen = query.colours,
    saved = ref.colours
  const common =
    seen && saved && seen.some((n, k) => n >= 0.3 && n >= Math.max(...seen) * 0.9 && saved[k] >= 0.35)
  const detailed = query.points.length >= 100 && ref.points.length >= 100
  const supported =
    (!detailed || (colour !== null && colour >= 0.9)) &&
    common &&
    colour !== null &&
    colour >= 0.7 &&
    similarity >= 0.6 &&
    aspect > 0.55 &&
    aspect < 1.82
  if (supported || (score >= 0.8 && similarity >= 0.7 && (colour === null || colour >= 0.67)))
    return score
  // A matching print and wrapper can survive a crop that hides the name.
  // Keep this and other partial matches under the "less certain" heading.
  if (partialPrint !== undefined) return partialPrint
  if (
    !detailed &&
    difference !== undefined &&
    difference <= 28 &&
    colour !== null &&
    colour >= 0.63 &&
    similarity >= 0.55 &&
    aspect >= 0.68 &&
    aspect <= 1.47
  )
    return Math.min(0.7, similarity * 0.5 + colour * 0.3 + 0.2 * (1 - difference / 90))
  return 0
}

export type Comparison = { scores: Map<string, number>; conflicts: Set<string>; incomplete: boolean }
// Keys include the reference version. Only reference features are cached in memory.
const refs = new Map<string, Features>()
export async function compare(
  photo: string,
  items: Product[],
  visual: Match[],
  signal: AbortSignal,
  started = performance.now(),
) {
  const deadline = started + 10500
  const photoTimeout = 3500
  signal.throwIfAborted()
  const image = await photoFrame(photo)
  signal.throwIfAborted()
  // Even on a slow first load, leave time to fetch the saved pictures.
  const engine = await within(model(), Math.min(6500, deadline - performance.now() - photoTimeout))
  signal.throwIfAborted()
  const query = features(image, engine)
  let incomplete = !query.embedding
  const scores = new Map<string, number>()
  const conflicts = new Set<string>()
  const selected = shortlist(items, visual, query.colours, image, query.colour, query.pack)
  const points = [...query.points, ...landmarks(image, 1.5)]
  const evidence = new Map<string, number>()
  const compared = new Map<string, Features>()
  for (let i = 0; i < selected.length; i += 3) {
    if (performance.now() >= deadline) {
      incomplete = true
      break
    }
    await Promise.all(
      selected.slice(i, i + 3).map(async (item) => {
        signal.throwIfAborted()
        const url = item.photo
        if (!url) return
        let ref = refs.get(url)
        if (!ref || (engine && !ref.embedding)) {
          const frame = await within(
            photoFrame(url),
            Math.min(photoTimeout, deadline - performance.now()),
          )
          signal.throwIfAborted()
          if (frame) {
            ref = features(frame, engine)
            if (!refs.has(url) && refs.size >= 128) refs.delete(refs.keys().next().value!)
            refs.set(url, ref)
          }
        }
        if (!ref?.embedding) incomplete = true
        if (!ref) return
        compared.set(item.id, ref)
        evidence.set(item.id, agreement(points, ref.points, query.thumb, ref.thumb))
        const score = visualScore(query, ref)
        if (score === null) conflicts.add(item.id)
        if (score !== undefined) scores.set(item.id, score ?? 0)
      }),
    )
  }
  // Label fragments can come from products outside the sixteen detailed
  // comparisons. Check their stored grids without downloading more photos.
  if (query.pack.fields.size)
    for (const item of items) {
      if (compared.has(item.id) || !item.signature) continue
      if (missingColour(query.pack, palette(item.signature, 3))) conflicts.add(item.id)
    }
  // Check tilt, then a smaller version of the query when only part of
  // a reference is visible. Reuse the same decoded references throughout.
  function align(extra: ReturnType<typeof landmarks>, close = false) {
    for (const [id, ref] of compared) {
      const support = agreement(extra, ref.points, query.thumb, ref.thumb, close)
      evidence.set(id, Math.max(evidence.get(id) ?? 0, support))
    }
  }
  if (Math.max(0, ...evidence.values()) < 6) align(landmarks(image, 1.35, true))
  if (Math.max(0, ...evidence.values()) < 4)
    align([...landmarks(image, 0.5), ...landmarks(image, 0.72)], true)
  const best = Math.max(0, ...evidence.values())
  // A verified alignment takes precedence over a rough colour match.
  // Leave near ties for staff to check before confirming the sale.
  // A few shared corners on plain objects are weaker than a matching silhouette.
  if (best >= 1.8 && (!query.colour || best >= 6 || query.points.length >= 100))
    for (const [id, n] of evidence) scores.set(id, n >= best * 0.6 && n >= 1.8 ? 1 - 2 / (n + 4) : 0)
  return { scores, conflicts, incomplete }
}
