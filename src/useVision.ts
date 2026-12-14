import { useEffect, useState } from 'react'
import type { Product } from './inventory.ts'
import type { Input } from './photos.ts'
import type { Match } from './matching.ts'

export function useVision(photo: Input | undefined, items: Product[], visual: Match[]) {
  const [result, setResult] = useState<{ photo: Input; scores: Map<string, number> }>()
  const pending = photo && result?.photo !== photo
  const needed = !!(pending && items.some((p) => p.photo) && (!visual.length || visual[0].score < 0.96))
  useEffect(() => {
    if (!needed || !photo?.photo) return
    const controller = new AbortController()
    const stop = () => {
      controller.abort()
      window.clearTimeout(timer)
    }
    const finish = (scores = new Map<string, number>()) => {
      if (!controller.signal.aborted) setResult({ photo, scores })
      stop()
    }
    const timer = window.setTimeout(() => finish(), 12000)
    const url = photo.photo
    import('./vision.ts')
      .then(({ compare }) => compare(url, items, visual, controller.signal))
      .then(finish, () => finish())
    return stop
  }, [needed, photo, items, visual])
  return { checking: needed, scores: photo && result?.photo === photo ? result.scores : undefined }
}
