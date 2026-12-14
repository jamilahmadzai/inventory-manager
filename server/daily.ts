// Runs only in the Supabase Edge Function. Neither the phone nor Pages holds the recovery key.
import pg, { type ClientBase } from 'pg'
import { seal, unseal } from '../src/archive.ts'
import { catalog } from './catalog.ts'

type Settings = { origin: string; key: string }
type Copy = { day: string; digest: string; name: string; stored: boolean; verified_at: Date | null }

function storage({ origin, key }: Settings) {
  if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin) || !key) throw Error('configuration')
  return async (path: string, method = 'GET', body?: Blob | string) => {
    const response = await fetch(origin + '/storage/v1/object/' + path, {
      method,
      body,
      headers: {
        apikey: key,
        ...(key.startsWith('eyJ') && { Authorization: 'Bearer ' + key }),
        'Content-Type': body instanceof Blob ? body.type : 'application/json',
        'Cache-Control': 'no-store',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    })
    if (!response.ok) throw Error('storage')
    return response
  }
}

// A read-only snapshot keeps edits consistent without locking the team during photo downloads.
async function snapshot(c: ClientBase) {
  await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  try {
    const { rows } = await c.query(`SELECT now() AS created,
      (now() AT TIME ZONE 'Europe/Paris')::date::text AS day`)
    const data = { created: rows[0].created.toISOString() as string, ...(await catalog(c)) }
    await c.query('COMMIT')
    return { day: rows[0].day as string, data }
  } catch (error) {
    await c.query('ROLLBACK')
    throw error
  }
}

export async function dailyBackup(c: ClientBase, ticket: string, settings: Settings) {
  // Consuming the ticket is atomic, including when two workers receive the same request.
  const claim = await c.query(
    `UPDATE pamir_backup.job SET token_hash=NULL
    WHERE token_hash=sha256(convert_to($1,'UTF8')) AND requested_at>now()-interval '2 minutes'`,
    [ticket],
  )
  if (!claim.rowCount) return false
  const send = storage(settings)
  const { rows } = await c.query(`SELECT decrypted_secret FROM vault.decrypted_secrets, pamir_backup.job
    WHERE name='pamir-backup-passphrase' AND key_hash=sha256(convert_to(decrypted_secret,'UTF8'))
    AND EXISTS (SELECT FROM storage.buckets WHERE id='pamir-backups' AND public IS FALSE)`)
  if (!rows.length) throw Error('configuration')
  const phrase = rows[0].decrypted_secret
  const files = async () =>
    (await c.query<Copy>('SELECT * FROM pamir_backup.files ORDER BY day DESC')).rows

  async function remove(copy: Copy) {
    if (copy.stored) {
      await send('pamir-backups', 'DELETE', JSON.stringify({ prefixes: [copy.name] }))
    }
    // Never edit Storage metadata directly. A successful HTTP response alone is insufficient.
    const removed = await c.query(
      `WITH gone AS (
      DELETE FROM pamir_backup.copies WHERE digest=$1 AND NOT EXISTS
        (SELECT FROM storage.objects WHERE bucket_id='pamir-backups' AND name=$2)
      RETURNING digest), receipts AS (
        DELETE FROM backup_exports WHERE digest IN (SELECT digest FROM gone))
      SELECT digest FROM gone`,
      [copy.digest, copy.name],
    )
    if (!removed.rowCount) throw Error('cleanup')
  }

  const { data, day } = await snapshot(c)
  const previous = await files()
  // Finish any interrupted rotation first so a prolonged delete failure cannot fill the bucket.
  const retained = previous.filter((copy) => copy.stored && copy.verified_at).slice(0, 7)
  for (const copy of previous) {
    if (!retained.includes(copy)) await remove(copy)
  }
  if (!retained.some((copy) => copy.day === day)) {
    const photos = new Map(data.products.map((p) => [p.id, p.digest]))
    const archive = await seal(data, phrase, async (id) => {
      const digest = photos.get(id)
      if (!digest || !/^[0-9a-f]{64}$/.test(digest)) throw Error('photo')
      const response = await send('authenticated/inventory/' + digest + '.jpg')
      return new Uint8Array(await response.arrayBuffer())
    })
    if (archive.blob.size > 50_000_000) throw Error('limit')
    const { digest } = archive
    const name = day + '-' + digest + '.imbackup'
    await c.query('INSERT INTO pamir_backup.copies(day,digest,created_at) VALUES($1,$2,$3)', [
      day,
      digest,
      data.created,
    ])
    try {
      await send('pamir-backups/' + name, 'POST', archive.blob)
      const saved = await send('authenticated/pamir-backups/' + name)
      const check = await unseal(new Uint8Array(await saved.arrayBuffer()), phrase)
      if (check.digest !== digest) throw Error('verification')
    } catch (error) {
      // Discard a failed candidate, leaving all prior verified files intact. If Storage
      // is unreachable, the pending row also lets the next run finish this cleanup.
      const pending = (await files()).find((copy) => copy.digest === digest && !copy.verified_at)
      if (pending?.stored) await remove(pending)
      throw error
    }
    const verified = await c.query(
      `WITH checked AS (
      UPDATE pamir_backup.copies SET verified_at=now() WHERE digest=$1
      AND EXISTS (SELECT FROM storage.objects WHERE bucket_id='pamir-backups' AND name=$2)
      RETURNING digest,created_at,verified_at)
      INSERT INTO backup_exports(digest,created_at,verified_at) SELECT * FROM checked`,
      [digest, name],
    )
    if (!verified.rowCount) throw Error('verification')
  }

  const verified = (await files()).filter((copy) => copy.stored && copy.verified_at)
  if (verified[0]?.day !== day) throw Error('verification')
  for (const copy of verified.slice(7)) await remove(copy)
  await c.query('UPDATE pamir_backup.job SET completed_at=now()')
  return true
}

declare const Deno: {
  env: { get(key: string): string | undefined }
  serve(handler: (req: Request) => Promise<Response>): void
}

if (typeof Deno !== 'undefined') {
  Deno.serve(async (request) => {
    const ticket = request.headers.get('X-Pamir-Run')
    if (request.method !== 'POST' || !ticket || !/^[a-f0-9-]{36}$/.test(ticket))
      return new Response(null, { status: 403 })
    const c = new pg.Client({
      connectionString: Deno.env.get('SUPABASE_DB_URL'),
      connectionTimeoutMillis: 8000,
    })
    try {
      await c.connect()
      const ok = await dailyBackup(c, ticket, {
        origin: Deno.env.get('SUPABASE_URL') ?? '',
        key:
          JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default ||
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
      })
      return new Response(null, { status: ok ? 204 : 403 })
    } catch (error) {
      // Only fixed stage names or error codes go to the function log.
      const stage = error instanceof Error ? error.message : ''
      console.error(
        'Backup failed',
        ['configuration', 'photo', 'storage', 'limit', 'cleanup', 'verification'].includes(stage)
          ? stage
          : 'processing',
      )
      return new Response(null, { status: 503 })
    } finally {
      await c.end()
    }
  })
}
