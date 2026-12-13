import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import type { Pool } from 'pg'
import { InventoryError } from '../src/inventory.ts'
import { transaction } from './database.ts'
import { session } from './auth.ts'
import { api, failure } from './api.ts'

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}
async function payload(req: IncomingMessage) {
  let bytes = 0
  const chunks: Buffer[] = []
  for await (const part of req) {
    bytes += part.length
    if (bytes > 1_300_000) throw new InventoryError('invalid')
    chunks.push(part)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

export async function server(db: Pool, port = 0, recovered = false) {
  if (process.env.NODE_ENV === 'production') throw new Error('This command runs locally only')
  const index = await readFile('dist/index.html', 'utf8')
  const publicPaths = new Set([
    '/index.html',
    ...Array.from(index.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), (m) => m[1]),
  ])
  const app = createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort
    const origin = 'http://' + host
    const cookie = 'inventory_' + req.socket.localPort
    const token =
      req.headers.cookie
        ?.split('; ')
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1) ?? ''
    const post = req.method === 'POST'
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    function json(body: unknown, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    try {
      if (
        req.headers.host !== host ||
        (req.headers.origin && req.headers.origin !== origin) ||
        (post &&
          (req.headers.origin !== origin || req.headers['content-type'] !== 'application/json')) ||
        (!post && req.method !== 'GET')
      )
        return json({ error: 'forbidden' }, 403)
      const url = new URL(req.url!, origin)
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      if (!path.startsWith('/api/')) {
        if (post || !/^\/(?:assets\/)?[\w-]+\.(?:html|css|js|png|svg|webmanifest)$/.test(path))
          return json({}, 404)
        if (!publicPaths.has(path) && !(await transaction(db, (c) => session(c, token))))
          return json({ error: 'login' }, 401)
        const file = await readFile('dist' + path)
        res.writeHead(200, { 'Content-Type': types[extname(path)] })
        return res.end(file)
      }
      const body = post ? await payload(req) : undefined
      const result = await transaction(db, async (c) => {
        return api(
          c,
          url,
          post,
          token,
          body,
          req.headers['x-expected-member'],
          req.headers['x-inventory-revision'],
          recovered,
          undefined,
          req.headers['x-inventory-view'] === 'compact',
        )
      })
      if (result.cookie !== undefined)
        res.setHeader(
          'Set-Cookie',
          cookie +
            '=' +
            result.cookie +
            '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
            (result.cookie ? 43200 : 0),
        )
      if (result.image) {
        res.writeHead(200, { 'Content-Type': 'image/jpeg' })
        return res.end(result.image)
      }
      json(result.data, result.status)
    } catch (error) {
      const response = failure(error)
      json({ error: response.error }, response.status)
    }
  })
  await new Promise<void>((ok, fail) => {
    app.once('error', fail)
    app.listen(port, '127.0.0.1', ok)
  })
  const address = app.address()
  if (!address || typeof address === 'string') throw new Error('No local address')
  return {
    url: 'http://127.0.0.1:' + address.port,
    close: () =>
      new Promise<void>((resolve) => {
        app.close(() => resolve())
        app.closeAllConnections()
      }),
  }
}
