import { limits } from '../src/limits.ts'
import type { PoolClient } from 'pg'
import type { Supabase } from './supabase.ts'
import { z } from 'zod'
import { InventoryError } from '../src/inventory.ts'
import { login, hash, team, requireAdmin, changePassword, session, provisioned } from './auth.ts'
import { backup } from './backup.ts'
import { historyPage, snapshot, writeStock, prepare, recovery, commit } from './stock.ts'

let attempts: number[] = []
type ApiRequest = {
  url: URL
  post: boolean
  token: string
  body?: unknown
  expected?: string | string[]
  since?: string | string[]
  recovered?: boolean
  cloud?: Supabase
  compact: boolean
}

export async function api(
  c: PoolClient,
  { url, post, token, body, expected, since, recovered = false, cloud, compact }: ApiRequest,
) {
  const path = url.pathname
  // Serialize mutations for the team. Auth, write, history and revision commit together.
  if (post) await c.query('SELECT pg_advisory_xact_lock(27311)')
  if (post && (path === '/api/setup' || path === '/api/login')) {
    if (cloud && path === '/api/setup') throw new InventoryError('forbidden')
    if (!cloud) {
      attempts = attempts.filter((at) => at > Date.now() - 60000)
      if (attempts.length >= 10) throw new InventoryError('locked')
      attempts.push(Date.now())
    }
    const next = await login(c, body, path === '/api/setup', token, cloud)
    if (!cloud) attempts.pop()
    return { cookie: next, data: { ok: true } }
  }
  const user = await session(c, token)

  if (expected && user?.id !== expected) return { data: { error: 'login' }, status: 401 }
  if (post && path === '/api/logout') {
    await c.query('DELETE FROM sessions WHERE digest=$1', [hash(token)])
    return { cookie: '', data: { ok: true } }
  }
  if (path === '/api/session' && !post)
    return { data: { user, setup: !cloud && !(await provisioned(c)), recovered } }
  if (!user) return { data: { error: 'login' }, status: 401 }
  if (path === '/api/backup') {
    requireAdmin(user)
    return { data: await backup(c, body) }
  }
  if (cloud && !post && path.startsWith('/api/backup/')) {
    requireAdmin(user)
    const day = z.iso.date().parse(path.slice('/api/backup/'.length))
    const { rows } = await c.query(
      'SELECT name FROM pamir_backup.files WHERE day=$1 AND stored AND verified_at IS NOT NULL',
      [day],
    )
    if (!rows.length) return { status: 404, data: {} }
    return { archive: { day, name: rows[0].name as string } }
  }
  if (path === '/api/team') return { data: await team(c, user, body, cloud) }
  if (path === '/api/password' && post) {
    await changePassword(c, user, body, token, cloud)
    return { data: { ok: true } }
  }
  await c.query("SELECT set_config('inventory.actor',$1,true)", [user.id])
  await c.query('SET LOCAL ROLE inventory_member')
  if (!post && path.startsWith('/api/history/'))
    return {
      data: await historyPage(c, path.slice('/api/history/'.length), url.searchParams.get('from')),
    }
  if (!post && path.startsWith('/api/photo/')) {
    const id = z.uuid().parse(path.slice('/api/photo/'.length))
    const row = (await c.query('SELECT photo, photo_digest FROM products WHERE id=$1', [id])).rows[0]
    const image = row?.photo_digest && cloud ? await cloud.download(row.photo_digest) : row?.photo
    return image ? { image } : { status: 404, data: {} }
  }
  if (post && path === '/api/prepare') return { data: await prepare(c, user, body) }
  if (post && path === '/api/recovery') return { data: await recovery(c, user, body) }
  if (post && path === '/api/commit') {
    const error = await commit(c, user, body, cloud)
    if (error) {
      // Return the rejection so the transaction commits the removal of this reservation.
      const result = failure(error)
      return { data: { error: result.error }, status: result.status }
    }
  } else if (post && path === '/api/settings') {
    requireAdmin(user)
    const { name } = z.strictObject({ name: z.string().trim().min(1).max(limits.shopName) }).parse(body)
    await c.query('UPDATE shop SET name=$1,revision=revision+1', [name])
  } else if (post && ['/api/stock', '/api/reference', '/api/adjust'].includes(path)) {
    await writeStock(c, user, path, body, cloud)
  } else if (post || path !== '/api/inventory') return { data: {}, status: 404 }
  const shop = (await c.query('SELECT name,revision FROM shop FOR SHARE')).rows[0]
  // The shop lock holds this revision steady until all requested rows are read.

  if (typeof since === 'string' && /^\d{1,19}$/.test(since) && BigInt(since) <= BigInt(shop.revision)) {
    if (!post && since === shop.revision) return { data: { user, ...shop } }
    return { data: { user, ...shop, updates: await snapshot(c, since, compact, user.role) } }
  }
  const unchanged = !post && url.searchParams.get('since') === shop.revision
  return {
    data: {
      user,
      ...shop,
      items: unchanged ? undefined : await snapshot(c, undefined, compact, user.role),
    },
  }
}
export function failure(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  const reason =
    error instanceof InventoryError
      ? error.code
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
  return { error: reason, status: statuses[reason] ?? 409 }
}
