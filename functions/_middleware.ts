import { Pool } from 'pg'
import { api, failure } from '../server/api.ts'
import { transaction } from '../server/transaction.ts'
import { supabase } from '../server/supabase.ts'
import { session, hash } from '../server/auth.ts'
import { InventoryError } from '../src/inventory.ts'

type Context = {
  request: Request
  env: { APP_ORIGIN: string; DATABASE_URL: string; SUPABASE_URL: string; SUPABASE_SECRET_KEY: string }
  next: () => Promise<Response>
}

const cookie = '__Host-inventory'
const headers = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}
function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers })
}

async function payload(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) throw new InventoryError('invalid')
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) return JSON.parse(text + decoder.decode())
    bytes += value.length
    if (bytes > 1_300_000) throw new InventoryError('invalid')
    text += decoder.decode(value, { stream: true })
  }
}

function database(connection: string) {
  const url = new URL(connection)
  if (!url.hostname.endsWith('.pooler.supabase.com') || url.port !== '6543' || !url.password)
    throw new InventoryError('offline')
  return new Pool({
    host: url.hostname,
    port: 6543,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: 'postgres',
    ssl: { rejectUnauthorized: true },
    connectionTimeoutMillis: 6000,
    max: 1,
  })
}

export async function onRequest({ request, env, next }: Context) {
  const url = new URL(request.url)
  const path = url.pathname
  const post = request.method === 'POST'
  const origin = request.headers.get('Origin')
  if (
    url.protocol !== 'https:' ||
    env.APP_ORIGIN !== url.origin ||
    (origin && origin !== url.origin) ||
    (!post && request.method !== 'GET') ||
    (post && (origin !== url.origin || request.headers.get('Content-Type') !== 'application/json')) ||
    path === '/api/setup'
  )
    return json({ error: 'forbidden' }, 403)

  const token =
    request.headers
      .get('Cookie')
      ?.split(/;\s*/)
      .find((part) => part.startsWith(cookie + '='))
      ?.slice(cookie.length + 1) ?? ''
  const signed = /^[a-f0-9]{64}$/.test(token)
  const isApi = path.startsWith('/api/')
  if (
    !isApi &&
    (post || !/^\/(?:assets\/[\w-]+\.(?:js|css)|[\w-]+\.(?:png|svg|webmanifest))?$/.test(path))
  )
    return json({}, 404)
  const entry = path === '/' || /^\/assets\/index-[\w-]+\.(?:css|js)$/.test(path)
  if (!signed && !post && path === '/api/session') return json({ setup: false })
  if (!signed && !entry && !(post && path === '/api/login')) return json({ error: 'login' }, 401)
  let db: Pool | undefined
  try {
    const cloud = supabase(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
    if (!isApi) {
      if (!entry) {
        db = database(env.DATABASE_URL)
        if (!(await transaction(db, (c) => session(c, token)))) return json({ error: 'login' }, 401)
      }
      const file = await next()
      const response = new Response(file.body, file)
      for (const [k, v] of Object.entries(headers)) response.headers.set(k, v)
      return response
    }
    const body = post ? await payload(request) : undefined
    db = database(env.DATABASE_URL)
    if (post && path === '/api/login') {
      const bucket = hash(request.headers.get('CF-Connecting-IP') ?? 'unknown')
      const limit = await db.query(
        `WITH cleared AS (DELETE FROM login_attempts WHERE started < now()-interval '1 hour' AND bucket<>$1)
        INSERT INTO login_attempts AS t(bucket) VALUES($1)
        ON CONFLICT(bucket) DO UPDATE SET
          attempts=CASE WHEN t.started < now()-interval '1 minute' THEN 1 ELSE t.attempts+1 END,
          started=CASE WHEN t.started < now()-interval '1 minute' THEN now() ELSE t.started END
        RETURNING attempts`,
        [bucket],
      )
      if (limit.rows[0].attempts > 10) throw new InventoryError('locked')
    }
    const result = await transaction(db, (c) =>
      api(
        c,
        url,
        post,
        token,
        body,
        request.headers.get('X-Expected-Member') ?? undefined,
        request.headers.get('X-Inventory-Revision') ?? undefined,
        false,
        cloud,
      ),
    )
    if (result.image)
      return new Response(new Uint8Array(result.image), {
        headers: { ...headers, 'Content-Type': 'image/jpeg' },
      })
    const response = json(result.data, result.status)
    if (result.cookie !== undefined)
      response.headers.set(
        'Set-Cookie',
        cookie +
          '=' +
          result.cookie +
          '; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=' +
          (result.cookie ? 43200 : 0),
      )
    return response
  } catch (error) {
    const result = failure(error)
    return json({ error: result.error }, result.status)
  } finally {
    await db?.end()
  }
}
