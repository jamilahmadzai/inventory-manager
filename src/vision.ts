import { landmarks, agreement, thumbnail } from './landmarks.ts'
import {
  surfaceHue,
  hueDistance,
  foreground,
  tone,
  overlap,
  palette,
  shortlist,
  type Match,
} from './matching.ts'
import { ImageEmbedder } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import { focusedImage, locate, photoFrame } from './focus.ts'
import type { Product } from './inventory.ts'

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

async function features(image: HTMLCanvasElement, signal: AbortSignal) {
  signal.throwIfAborted()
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
  const engine = await model()
  signal.throwIfAborted()
  const embedding = engine.embed(frame).embeddings[0]
  // Exclude the model's surrounding margin from the colour comparison.
  const crop = region ? focusedImage(image, region, 0, 1) : image
  const pixels = crop.getContext('2d')!.getImageData(0, 0, crop.width, crop.height).data
  return {
    hue: region && surfaceHue(pixels, crop.width, crop.height),
    colour: isolated,
    aspect: crop.width / crop.height,
    thumb: thumbnail(image),
    points,
    embedding,
    colours: palette(pixels, 16),
  }
}

type Features = Awaited<ReturnType<typeof features>>
// Keys include the reference version. Only reference features are cached in memory.
const refs = new Map<string, Features>()
export async function compare(photo: string, items: Product[], visual: Match[], signal: AbortSignal) {
  const image = await photoFrame(photo)
  const query = await features(image, signal)
  const scores = new Map<string, number>()
  const selected = shortlist(items, visual, query.colours, image, query.colour)
  const points = [...query.points, ...landmarks(image, 1.5)]
  const evidence = new Map<string, number>()
  for (let i = 0; i < selected.length; i += 3) {
    await Promise.all(
      selected.slice(i, i + 3).map(async (item) => {
        signal.throwIfAborted()
        const url = item.photo
        if (!url) return
        let ref = refs.get(url)
        if (!ref) {
          ref = await photoFrame(url)
            .then((frame) => features(frame, signal))
            .catch(() => undefined)
          if (!ref) return
          if (refs.size >= 128) refs.delete(refs.keys().next().value!)
          refs.set(url, ref)
        }
        const support = agreement(points, ref.points, query.thumb, ref.thumb)
        evidence.set(item.id, support)
        const difference = hueDistance(query.hue, ref.hue)
        // Do not let shared artwork or a similar shape identify another variant.
        if (difference !== undefined && difference >= 35) {
          scores.set(item.id, 0)
          return
        }
        const similarity = ImageEmbedder.cosineSimilarity(query.embedding, ref.embedding)
        if (query.colour && ref.colour) {
          const close = tone(query.colour, ref.colour)
          const shape = 0.75 * similarity + 0.25 * close
          scores.set(item.id, similarity >= 0.54 && close >= 0.28 && shape >= 0.65 ? shape : 0)
          return
        }
        const colour = overlap(query.colours, ref.colours)
        // A similar shape or logo cannot override a conflicting wrapper colour.
        const score = colour === null ? similarity : 0.72 * similarity + 0.28 * colour
        const seen = query.colours,
          saved = ref.colours
        const common =
          seen &&
          saved &&
          seen.some((n, k) => n >= 0.3 && n >= Math.max(...seen) * 0.9 && saved[k] >= 0.35)
        const aspect = query.aspect / ref.aspect
        // Shared colours alone are weak evidence on detailed labels.
        const detailed = query.points.length >= 100 && ref.points.length >= 100
        const supported =
          (!detailed || (colour !== null && colour >= 0.9)) &&
          common &&
          colour !== null &&
          colour >= 0.7 &&
          similarity >= 0.55 &&
          aspect > 0.55 &&
          aspect < 1.82
        // Covered lettering can leave a matching colour field, proportions
        // and a partial visual match. Keep these suggestions tentative.
        const partial =
          !detailed &&
          difference !== undefined &&
          difference <= 28 &&
          colour !== null &&
          colour >= 0.63 &&
          similarity >= 0.46 &&
          aspect >= 0.68 &&
          aspect <= 1.47
        scores.set(
          item.id,
          supported || (score >= 0.8 && similarity >= 0.7 && (colour === null || colour >= 0.67))
            ? score
            : partial
              ? Math.min(0.7, similarity * 0.5 + colour * 0.3 + 0.2 * (1 - difference / 90))
              : 0,
        )
      }),
    )
  }
  // Try tilted descriptors only if the initial alignment is weak.
  if (Math.max(0, ...evidence.values()) < 6) {
    const tilted = landmarks(image, 1.35, true)
    for (const item of selected) {
      if (!item.photo) continue
      const ref = refs.get(item.photo)
      if (ref)
        evidence.set(
          item.id,
          Math.max(evidence.get(item.id) ?? 0, agreement(tilted, ref.points, query.thumb, ref.thumb)),
        )
    }
  }
  const best = Math.max(0, ...evidence.values())
  // A verified alignment takes precedence over a rough colour match.
  // Leave near ties for staff to check before confirming the sale.
  // A few shared corners on plain objects are weaker than a matching silhouette.
  if (best >= 1.8 && (!query.colour || best >= 6 || query.points.length >= 100))
    for (const [id, n] of evidence) scores.set(id, n >= best * 0.6 && n >= 1.8 ? 1 - 2 / (n + 4) : 0)
  return scores
}
