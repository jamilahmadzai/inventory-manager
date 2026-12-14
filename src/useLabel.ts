import { useEffect, useState } from 'react'
import { packageArea } from './matching.ts'
import { gridSide } from './limits.ts'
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
        const pixels = labelPixels(image, input.signature)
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

function labelPixels(image: HTMLImageElement, signature?: number[]) {
  // Leave one cell around the package for text close to the edges.
  const box = (signature && packageArea(signature)) ?? { x: 0, y: 0, w: gridSide, h: gridSide }
  const dx = (image.naturalWidth * 2) / gridSide
  const dy = (image.naturalHeight * 2) / gridSide
  const x = Math.max(0, box.x - 1) * dx
  const y = Math.max(0, box.y - 1) * dy
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(Math.min(gridSide, box.x + box.w + 1) * dx - x)
  canvas.height = Math.round(Math.min(gridSide, box.y + box.h + 1) * dy - y)
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(image, -x, -y, image.naturalWidth * 2, image.naturalHeight * 2)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}
