import { useEffect, useState } from 'react'
import { focusedImage, locate } from './focus.ts'
import type { Input } from './photos.ts'

// Keep suggestions tied to one photo, even if the user retakes it or starts a search.
export function useLabel(input?: Input) {
  const [result, setResult] = useState<{ input: Input; text: string }>()
  const done = result?.input === input
  useEffect(() => {
    if (!input?.photo || done) return
    const image = new Image()
    let worker: Worker | undefined
    let stopped = false
    const timeout = window.setTimeout(() => finish(''), 12000)
    function stop() {
      stopped = true
      window.clearTimeout(timeout)
      worker?.terminate()
    }
    function finish(text: string) {
      if (!stopped && input) setResult({ input, text })
      stop()
    }
    image.src = input.photo
    image
      .decode()
      .then(() => {
        if (stopped) return
        const canvas = focusedImage(image, locate(image), 0.04, 2)
        const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
        worker = new Worker(new URL('./labelReader.ts', import.meta.url), { type: 'module' })
        worker.onmessage = ({ data }) => finish(data)
        worker.onerror = () => finish('')
        worker.postMessage(pixels, [pixels.data.buffer])
      })
      .catch(() => finish(''))
    return stop
  }, [input, done])
  return { reading: !!input && !done, label: done ? result?.text : undefined }
}
