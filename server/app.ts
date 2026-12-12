import { createServer, type IncomingMessage } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { z } from 'zod'
import type { Pool } from 'pg'
import { InventoryError } from '../src/inventory.ts'
import { transaction } from './database.ts'
import { login, hash, team, requireAdmin, changePassword, session, provisioned } from './auth.ts'
import { backup } from './backup.ts'
import { snapshot, writeStock, prepare, recovery, commit } from './stock.ts'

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
  if (process.env.NODE_ENV === 'production') throw new Error('Local trial only')
  const index = await readFile('dist/index.html', 'utf8')
  const publicPaths = new Set([
    '/index.html',
    ...Array.from(index.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g), (m) => m[1]),
  ])
  let attempts: number[] = []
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
        if (post || !/^\/(?:assets\/|samples\/)?[\w-]+\.(?:html|css|js|png|svg|webmanifest)$/.test(path))
          return json({}, 404)
        if (!publicPaths.has(path) && !(await transaction(db, (c) => session(c, token))))
          return json({ error: 'login' }, 401)
        const file = await readFile('dist' + path)
        res.writeHead(200, { 'Content-Type': types[extname(path)] })
        return res.end(file)
      }
      const body = post ? await payload(req) : undefined
      const result = await transaction(db, async (c) => {
        // Serialize mutations for the small trial. Auth, write, history and revision commit together.
        if (post) await c.query('SELECT pg_advisory_xact_lock(27311)')
        if (post && (path === '/api/setup' || path === '/api/login')) {
          attempts = attempts.filter((at) => at > Date.now() - 60000)
          if (attempts.length >= 10) throw new InventoryError('locked')
          attempts.push(Date.now())
          const next = await login(c, body, path === '/api/setup', token)
          attempts.pop()
          return { cookie: next, data: { ok: true } }
        }
        const user = await session(c, token)
        const expected = req.headers['x-expected-member']
        if (expected && user?.id !== expected) return { data: { error: 'login' }, status: 401 }
        if (post && path === '/api/logout') {
          await c.query('DELETE FROM sessions WHERE digest=$1', [hash(token)])
          return { cookie: '', data: { ok: true } }
        }
        if (path === '/api/session' && !post)
          return { data: { user, setup: !(await provisioned(c)), recovered } }
        if (!user) return { data: { error: 'login' }, status: 401 }
        if (path === '/api/backup') {
          requireAdmin(user)
          return { data: await backup(c, body) }
        }
        if (path === '/api/team') return { data: await team(c, user, body) }
        if (path === '/api/password' && post) {
          await changePassword(c, user, body, token)
          return { data: { ok: true } }
        }
        await c.query("SELECT set_config('inventory.actor',$1,true)", [user.id])
        await c.query('SET LOCAL ROLE inventory_member')
        if (!post && path.startsWith('/api/photo/')) {
          const id = z.uuid().parse(path.slice('/api/photo/'.length))
          const image = (await c.query('SELECT photo FROM products WHERE id=$1', [id])).rows[0]?.photo
          return image ? { image } : { status: 404, data: {} }
        }
        if (post && path === '/api/prepare') return { data: await prepare(c, user, body) }
        if (post && path === '/api/recovery') return { data: await recovery(c, user, body) }
        if (post && path === '/api/commit') {
          const error = await commit(c, user, body)
          if (error)
            return {
              data: { error },
              status: error === 'forbidden' ? 403 : error === 'invalid' ? 400 : 409,
            }
        } else if (post && path === '/api/settings') {
          requireAdmin(user)
          const { name } = z.strictObject({ name: z.string().trim().min(1).max(64) }).parse(body)
          await c.query('UPDATE shop SET name=$1,revision=revision+1', [name])
        } else if (post && ['/api/stock', '/api/reference', '/api/adjust'].includes(path)) {
          await writeStock(c, user, path, body)
        } else if (post || path !== '/api/inventory') return { data: {}, status: 404 }
        const shop = (await c.query('SELECT name,revision FROM shop FOR SHARE')).rows[0]
        // The shop lock holds this revision steady until all requested rows are read.
        const since = req.headers['x-inventory-revision']
        if (
          typeof since === 'string' &&
          /^\d{1,19}$/.test(since) &&
          BigInt(since) <= BigInt(shop.revision)
        ) {
          if (!post && since === shop.revision) return { data: { user, ...shop } }
          return { data: { user, ...shop, updates: await snapshot(c, since) } }
        }
        const unchanged = !post && url.searchParams.get('since') === shop.revision
        return { data: { user, ...shop, items: unchanged ? undefined : await snapshot(c) } }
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
      const code = (error as { code?: string }).code
      const reason =
        error instanceof InventoryError
          ? error.message
          : error instanceof z.ZodError || error instanceof SyntaxError
            ? 'invalid'
            : code === '23505'
              ? 'duplicate'
              : code === '42501'
                ? 'forbidden'
                : code === 'ENOENT'
                  ? 'missing'
                  : 'offline'
      const statuses: Record<string, number> = {
        forbidden: 403,
        invalid: 400,
        locked: 429,
        missing: 404,
        offline: 503,
        login: 401,
      }
      json({ error: reason }, statuses[reason] ?? 409)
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
