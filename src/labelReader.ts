import { createOCREngine, supportsFastBuild } from 'tesseract-wasm'
import fast from '../node_modules/tesseract-wasm/dist/tesseract-core.wasm?url'
import core from '../node_modules/tesseract-wasm/dist/tesseract-core-fallback.wasm?url'
import model from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'

async function read(url: string) {
  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error('Reader unavailable')
  return response.body
}

self.onmessage = async ({ data }: MessageEvent<ImageData>) => {
  try {
    const [binary, compressed] = await Promise.all([
      read(supportsFastBuild() ? fast : core),
      read(model),
    ])
    const engine = await createOCREngine({ wasmBinary: await new Response(binary).arrayBuffer() })
    engine.loadModel(
      await new Response(compressed.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
    )
    engine.setVariable('tessedit_pageseg_mode', '11') // Sparse text on packaging
    engine.loadImage(data)
    self.postMessage(engine.getText())
  } catch {
    self.postMessage('')
  }
}
