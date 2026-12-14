import {
  assetHeaders,
  readerAsset,
  headers,
  maxRequestBytes,
  readCookie,
  sessionSeconds,
} from '../server/http.ts'
import { Pool } from 'pg'
import { api, failure } from '../server/api.ts'
import { transaction } from '../server/transaction.ts'
import { supabase } from '../server/supabase.ts'
import { session, hash } from '../server/auth.ts'
import { InventoryError } from '../src/inventory.ts'

type Context = {
  request: Request
  env: {
    APP_ORIGIN: string
    HYPERDRIVE: { connectionString: string }
    SUPABASE_URL: string
    SUPABASE_SECRET_KEY: string
  }
  next: () => Promise<Response>
}

const cookie = '__Host-inventory'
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
    if (bytes > maxRequestBytes) throw new InventoryError('invalid')
    text += decoder.decode(value, { stream: true })
  }
}

function database(connectionString: string) {
  if (!connectionString) throw new InventoryError('offline')
  return new Pool({ connectionString, connectionTimeoutMillis: 6000, max: 1 })
}

// Most refreshes have no new stock. Check the session, current role and revision
// in one uncached read. Changed revisions still use the full transaction below.
export async function currentInventory(
  db: Pool,
  token: string,
  expected: string | undefined,
  revision: string,
) {
  const { rows } = await db.query(
    `SELECT m.id,m.name AS username,m.role,shop.name,shop.revision
     FROM sessions s JOIN members m ON m.id=s.member_id CROSS JOIN shop
     WHERE s.digest=$1 AND s.expires>now() AND m.active`,
    [hash(token)],
  )
  const row = rows[0]
  if (!row || (expected && expected !== row.id)) return json({ error: 'login' }, 401)
  if (revision === row.revision)
    return json({
      name: row.name,
      revision: row.revision,
      user: { id: row.id, name: row.username, role: row.role },
    })
  return undefined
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

  const token = readCookie(request.headers.get('Cookie'), cookie)
  const signed = /^[a-f0-9]{64}$/.test(token)
  const isApi = path.startsWith('/api/')
  if (
    !isApi &&
    (post ||
      (!readerAsset(path) &&
        path !== '/reader-notices.txt' &&
        !/^\/(?:assets\/[\w-]+\.(?:js|css)|[\w-]+\.(?:png|svg|webmanifest))?$/.test(path)))
  )
    return json({}, 404)
  const entry = readerAsset(path) || path === '/' || /^\/assets\/index-[\w-]+\.(?:css|js)$/.test(path)
  if (!signed && !post && path === '/api/session') return json({ setup: false })
  if (!signed && !entry && !(post && path === '/api/login')) return json({ error: 'login' }, 401)
  let db: Pool | undefined
  try {
    const cloud = supabase(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY)
    if (!isApi) {
      if (!entry) {
        db = database(env.HYPERDRIVE.connectionString)
        if (!(await transaction(db, (c) => session(c, token)))) return json({ error: 'login' }, 401)
      }
      const file = await next()
      const response = new Response(file.body, file)
      for (const [k, v] of Object.entries(assetHeaders(path))) response.headers.set(k, v)
      return response
    }
    const body = post ? await payload(request) : undefined
    db = database(env.HYPERDRIVE.connectionString)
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
    const expected = request.headers.get('X-Expected-Member') ?? undefined
    const revision = request.headers.get('X-Inventory-Revision') ?? undefined
    if (!post && path === '/api/inventory' && revision) {
      const current = await currentInventory(db, token, expected, revision)
      if (current) return current
    }
    const result = await transaction(db, (c) =>
      api(c, {
        url,
        post,
        token,
        body,
        expected,
        since: revision,
        cloud,
        compact: request.headers.get('X-Inventory-View') === 'compact',
      }),
    )
    if (result.archive)
      return new Response(await cloud.archive(result.archive.name), {
        headers: {
          ...headers,
          'Content-Type': 'application/octet-stream',
          'Content-Disposition':
            'attachment; filename="pamir-inventory-' + result.archive.day + '.imbackup"',
        },
      })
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
          (result.cookie ? sessionSeconds : 0),
      )
    return response
  } catch (error) {
    const result = failure(error)
    return json({ error: result.error }, result.status)
  } finally {
    await db?.end()
  }
}
