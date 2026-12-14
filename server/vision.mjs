// Download once at build time. The deployed browser never contacts a model CDN.
import { createHash } from 'node:crypto'
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises'
const filename = 'mobilenet-v3-small-bbbb4c51.tflite'
const path = '.cache/' + filename
const digest = 'bbbb4c51a55a53905af1daec995ca1aae355046f8839bb8c9f5ce9271394bc40'
const url =
  'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite'
await mkdir('.cache', { recursive: true })
let model = await readFile(path).catch(() => undefined)
if (!model) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!response.ok) throw new Error('Cannot fetch MobileNet model')
  model = Buffer.from(await response.arrayBuffer())
}
if (createHash('sha256').update(model).digest('hex') !== digest)
  throw new Error('Invalid MobileNet model')
await writeFile(path, model)
await writeFile('dist/assets/' + filename, model)
await appendFile(
  'dist/reader-notices.txt',
  '\nMobileNet V3 Small (Google, Apache License 2.0)\n' +
    url +
    '\nMediaPipe Tasks Vision 1.4.0\n' +
    (await readFile('node_modules/@mediapipe/tasks-vision/NOTICE', 'utf8')),
)
