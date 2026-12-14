// Exercise the compiled Pages Worker using the release's static files and no external services.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import worker from '../.cache/pages-build/worker.mjs'

const origin = 'https://inventory.example'
const env = {
  APP_ORIGIN: origin,
  SUPABASE_URL: 'https://mock.supabase.co',
  SUPABASE_SECRET_KEY: 'sb_secret_' + randomUUID(),
  ASSETS: {
    fetch(request) {
      const path = new URL(request.url).pathname
      return new Response(readFileSync('dist' + (path === '/' ? '/index.html' : path)))
    },
  },
}
const context = { waitUntil() {}, passThroughOnException() {} }
async function check(path, status, init) {
  const response = await worker.fetch(new Request(origin + path, init), env, context)
  assert.equal(response.status, status, path)
  const reader = /\.(wasm|gz|tflite)$/.test(path)
  assert.match(response.headers.get('Cache-Control') ?? '', reader ? /immutable/ : /no-store/)
  return response
}
const html = await (await check('/', 200)).text()
assert.match(html, /<title>Pamir Inventory<\/title>/)
const assets = readdirSync('dist/assets')
for (const part of ['index-', 'main-', 'esm-', 'labelReader-', 'vision-', 'vision_wasm_internal-'])
  assert(assets.some((file) => file.startsWith(part) && file.endsWith('.js')))
assert(assets.some((file) => file.startsWith('index-') && file.endsWith('.css')))
for (const [, file] of html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) assert(assets.includes(file))
const readerScript = readFileSync(
  'dist/assets/' + assets.find((file) => file.startsWith('labelReader-')),
  'utf8',
)
for (const pattern of [
  /^tesseract-core-(?!fallback-)[\w-]+\.wasm$/,
  /^tesseract-core-fallback-[\w-]+\.wasm$/,
  /^eng\.traineddata-[\w-]+\.gz$/,
]) {
  const match = assets.find((file) => pattern.test(file))
  assert(match && readerScript.includes('/assets/' + match))
}
assert(assets.includes('mobilenet-v3-small-bbbb4c51.tflite'))
assert(assets.some((file) => file.startsWith('vision_wasm_internal-') && file.endsWith('.wasm')))
await check('/reader-notices.txt', 401)
await check('/api/backup/2026-03-29', 401)
for (const file of assets) {
  if (file.startsWith('tesseract-worker-')) continue
  const path = '/assets/' + file
  const publicFile = file.startsWith('index-')
  if (publicFile) assert(html.includes('"' + path + '"'))
  await check(path, publicFile || /\.(wasm|gz|tflite)$/.test(file) ? 200 : 401)
}
assert.deepEqual(await (await check('/api/session', 200)).json(), { setup: false })
for (const path of [
  '/manifest.webmanifest',
  '/inventory.svg',
  '/api/backup',
  '/api/inventory',
  '/api/team',
  '/api/photo/' + randomUUID(),
  '/api/history/' + randomUUID(),
])
  await check(path, 401)
await check('/api/setup', 403, {
  method: 'POST',
  headers: { Origin: origin, 'Content-Type': 'application/json' },
  body: '{}',
})
await check('/api/session', 403, { headers: { Origin: 'https://other.example' } })
writeSync(1, 'Compiled Worker passed signed-out access and origin checks.\n')
