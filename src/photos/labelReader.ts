import { createOCREngine, supportsFastBuild, type OCREngine } from 'tesseract-wasm'
import fast from '../../node_modules/tesseract-wasm/dist/tesseract-core.wasm?url'
import core from '../../node_modules/tesseract-wasm/dist/tesseract-core-fallback.wasm?url'
import model from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import { lines, lineImage } from './lettering.ts'
import { limits } from '../limits.ts'
import type { Region } from './focus.ts'

async function read(url: string) {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error('Reader unavailable')
  return response.body
}

function recognize(engine: OCREngine, original: ImageData, focused: ImageData, area?: Region) {
  engine.setVariable('tessedit_pageseg_mode', '11')
  engine.loadImage(focused)
  const words = engine.getTextBoxes('word')
  const good = words.filter((w) => w.confidence >= 0.8 && /^[\p{L}\d][\p{L}\d'’-]*$/u.test(w.text))
  const height = Math.max(0, ...good.map((w) => w.rect.bottom - w.rect.top))
  const prominent = good.filter((w) => w.rect.bottom - w.rect.top >= height * 0.48).map((w) => w.text)
  // Prefer prominent lines close to the same subject as the visual matcher.
  const groups = [false, true]
    .flatMap((invert) =>
      lines(original, invert).map((group) => {
        const first = group[0],
          last = group[group.length - 1]
        const x = (first.l + last.r) / 2 / original.width,
          y = (first.t + last.b) / 2 / original.height
        const inside =
          !area || (x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h)
        const priority = (last.r - first.l) / (1 + 16 * ((x - 0.5) ** 2 + (y - 0.5) ** 2))
        return { group, invert, x, y, inside, priority }
      }),
    )
    .filter((a) => a.inside && Math.abs(a.x - 0.5) < 0.31 && Math.abs(a.y - 0.5) < 0.32)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 5)
    .sort((a, b) => a.y - b.y)
  const name = new Set<string>()
  const fragments: string[] = []
  for (const { group, invert } of groups) {
    const line = lineImage(original, group, invert)
    if (!line) continue
    engine.loadImage(line)
    const reading = engine.getTextBoxes('word')
    for (const word of reading) {
      if (word.confidence >= 0.78 && /^\p{L}{3,}$/u.test(word.text)) name.add(word.text.toUpperCase())
    }
    // A neighbouring line or a finger can obstruct a partly visible word.
    // Retry within the detected letter bounds for matching only.
    if (group.length >= 4 && !reading.some((w) => w.confidence >= 0.78)) {
      const tight = lineImage(original, group, invert, true)
      if (!tight) continue
      engine.loadImage(tight)
      for (const w of engine.getTextBoxes('word')) {
        if (w.confidence >= 0.8 && /^\p{L}{4,}$/u.test(w.text)) fragments.push(w.text)
      }
    }
  }
  for (const word of prominent) name.add(word.toUpperCase())
  const label = Array.from(name).slice(0, 6).join(' ')
  // Keep the full reading transient. Only a short, legible name can be stored.
  return {
    text: [label, ...fragments, ...words.map((w) => w.text)].join(' '),
    name: /\p{L}{4}/u.test(label) && label.length <= limits.productName ? label : undefined,
  }
}
self.onmessage = async ({ data }) => {
  try {
    const [binary, compressed] = await Promise.all([
      read(supportsFastBuild() ? fast : core),
      read(model),
    ])
    const engine = await createOCREngine({ wasmBinary: await new Response(binary).arrayBuffer() })
    engine.loadModel(
      await new Response(compressed.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
    )
    self.postMessage(recognize(engine, data.original, data.focused, data.area))
  } catch {
    self.postMessage({})
  }
}
