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
  assert.match(response.headers.get('Cache-Control') ?? '', /no-store/)
  return response
}
const html = await (await check('/', 200)).text()
assert.match(html, /<title>Pamir Inventory<\/title>/)
const assets = readdirSync('dist/assets')
for (const part of ['index-', 'main-', 'esm-'])
  assert(assets.some((file) => file.startsWith(part) && file.endsWith('.js')))
assert(assets.some((file) => file.startsWith('index-') && file.endsWith('.css')))
for (const [, file] of html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) assert(assets.includes(file))
for (const file of assets) {
  const path = '/assets/' + file
  const publicFile = file.startsWith('index-')
  if (publicFile) assert(html.includes('"' + path + '"'))
  await check(path, publicFile ? 200 : 401)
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
