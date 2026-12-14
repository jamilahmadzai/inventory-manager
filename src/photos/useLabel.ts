import { useEffect, useState } from 'react'
import { focusedImage, locate, photoFrame } from './focus.ts'

type Reading = { text?: string; name?: string }

// Bind all results to the exact image so a retake cannot inherit a previous name.
export function useLabel(url?: string, attempt = 0) {
  const [result, setResult] = useState<Reading & { url: string; attempt: number }>()
  const done = result?.url === url && result?.attempt === attempt
  useEffect(() => {
    if (!url) setResult(undefined)
    if (!url || done) return
    let worker: Worker | undefined
    let stopped = false
    const timeout = window.setTimeout(() => finish({}), 6500)
    function stop() {
      stopped = true
      window.clearTimeout(timeout)
      worker?.terminate()
    }
    function finish(reading: Reading) {
      if (!stopped && url) setResult({ url, attempt, ...reading })
      stop()
    }
    photoFrame(url)
      .then((image) => {
        if (stopped) return
        const area = locate(image, 'label')
        const pixels = (canvas: HTMLCanvasElement) =>
          canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
        const original = pixels(image)
        const focused = pixels(focusedImage(image, area, 0.04, 2))
        worker = new Worker(new URL('./labelReader.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => finish(data)
        worker.onerror = () => finish({})
        worker.postMessage({ original, focused, area }, [original.data.buffer, focused.data.buffer])
      })
      .catch(() => finish({}))
    return stop
  }, [url, done, attempt])
  return {
    reading: !!url && !done,
    // A completed read with no legible words returns an empty string.
    unavailable: done && result.text === undefined,
    label: done ? result?.text : undefined,
    name: done ? result?.name : undefined,
  }
}
