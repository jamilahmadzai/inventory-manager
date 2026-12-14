import { useEffect, useState } from 'react'
import type { Product } from '../inventory.ts'
import type { Input } from './camera.ts'
import type { Match } from './matching.ts'
import type { Comparison } from './vision.ts'

export function useVision(photo: Input | undefined, items: Product[], visual: Match[], attempt: number) {
  const [result, setResult] = useState<Comparison & { photo: Input; attempt: number }>()
  const current = result && result.photo === photo && result.attempt === attempt ? result : undefined
  const pending = photo && !current
  const needed = !!(
    pending &&
    photo.photo &&
    items.some((p) => p.photo) &&
    (!visual.length || visual[0].score < 0.96)
  )
  useEffect(() => {
    if (!photo) setResult(undefined)
    if (!needed || !photo?.photo) return
    const controller = new AbortController()
    const stop = () => {
      controller.abort()
      window.clearTimeout(timer)
    }
    const finish = (
      comparison: Comparison = { scores: new Map(), conflicts: new Set(), incomplete: true },
    ) => {
      if (!controller.signal.aborted) setResult({ photo, attempt, ...comparison })
      stop()
    }
    // Include the first script download in the time budget. Reserve time
    // for the local comparison before the outer watchdog expires.
    const started = performance.now()
    const timer = window.setTimeout(() => finish(), 12000)
    const url = photo.photo
    import('./vision.ts')
      .then(({ compare }) => compare(url, items, visual, controller.signal, started))
      .then(finish, () => finish())
    return stop
  }, [needed, photo, items, visual, attempt])
  return {
    checking: needed,
    scores: current?.scores,
    conflicts: current?.conflicts,
    incomplete: current?.incomplete,
  }
}
