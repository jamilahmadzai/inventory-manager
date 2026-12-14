import { overlap, palette, shortlist, type Match } from './matching.ts'
import { ImageEmbedder } from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import { focusedImage, locate } from './focus.ts'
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

async function features(url: string, signal: AbortSignal) {
  const image = new Image()
  image.src = url
  await image.decode()
  signal.throwIfAborted()
  const region = locate(image)
  const frame = focusedImage(image, region, 0.035, 1)
  const engine = await model()
  signal.throwIfAborted()
  const embedding = engine.embed(frame).embeddings[0]
  const pixels = frame.getContext('2d')!.getImageData(0, 0, frame.width, frame.height).data
  return { embedding, colours: palette(pixels, 16) }
}

type Features = Awaited<ReturnType<typeof features>>
// Keys include the reference version. Keep vectors in memory only, never raw sale photos.
const refs = new Map<string, Features>()
export async function compare(photo: string, items: Product[], visual: Match[], signal: AbortSignal) {
  const query = await features(photo, signal)
  const scores = new Map<string, number>()
  const selected = shortlist(items, visual, query.colours)
  for (let i = 0; i < selected.length; i += 3) {
    await Promise.all(
      selected.slice(i, i + 3).map(async (item) => {
        signal.throwIfAborted()
        const url = item.photo
        if (!url) return
        let ref = refs.get(url)
        if (!ref) {
          ref = await features(url, signal).catch(() => undefined)
          if (!ref) return
          if (refs.size >= 128) refs.delete(refs.keys().next().value!)
          refs.set(url, ref)
        }
        const similarity = ImageEmbedder.cosineSimilarity(query.embedding, ref.embedding)
        const colour = overlap(query.colours, ref.colours)
        // A similar shape or logo cannot override a conflicting wrapper colour.
        const score = colour === null ? similarity : 0.72 * similarity + 0.28 * colour
        scores.set(item.id, similarity >= 0.48 && (colour === null || colour >= 0.42) ? score : 0)
      }),
    )
  }
  return scores
}
