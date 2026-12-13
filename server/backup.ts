import { z } from 'zod'
import type { PoolClient } from 'pg'
import { hash } from './auth.ts'
import { InventoryError } from '../src/inventory.ts'
import type { Catalog } from '../src/archive.ts'

// Called under the same advisory lock as stock and team mutations.
// Explicit columns exclude password hashes, sessions and uncommitted requests.
export async function catalog(c: PoolClient): Promise<Catalog> {
  await c.query("SET LOCAL TIME ZONE 'UTC'")
  const shop = (await c.query('SELECT name,revision FROM shop')).rows[0]
  const members = (await c.query('SELECT id,name,role,active FROM members ORDER BY id')).rows
  const products = (
    await c.query(`SELECT id,details,count,cents,
    coalesce(photo_digest,encode(sha256(photo),'hex')) AS digest,coalesce(photo_bytes,octet_length(photo),0) AS size
    FROM products ORDER BY id`)
  ).rows
  const movements = (
    await c.query(`SELECT request_id,fingerprint,product_id,member_id,
    recorded::text,kind,delta,balance,cents,old_price,reason,reverses,total_cents
    FROM movements ORDER BY seq`)
  ).rows
  return { shop, members, products, movements }
}

const command = z.union([
  z.strictObject({ action: z.literal('create') }),
  z.strictObject({ action: z.literal('verify'), digest: z.string().regex(/^[0-9a-f]{64}$/) }),
])

export async function backup(c: PoolClient, body: unknown) {
  if (body !== undefined) {
    const request = command.parse(body)
    if (request.action === 'create') {
      const created = (await c.query('SELECT clock_timestamp() AS ts')).rows[0].ts.toISOString()
      const data = { created, ...(await catalog(c)) }
      await c.query(`DELETE FROM backup_exports WHERE created_at<now()-interval '30 days'
        AND verified_at IS NULL`)
      await c.query('INSERT INTO backup_exports(digest,created_at) VALUES($1,$2)', [
        hash(JSON.stringify(data)),
        created,
      ])
      return data
    }
    const result = await c.query('UPDATE backup_exports SET verified_at=now() WHERE digest=$1', [
      request.digest,
    ])
    if (!result.rowCount) throw new InventoryError('invalid')
  }
  const last = (
    await c.query(
      'SELECT created_at,verified_at FROM backup_exports WHERE verified_at IS NOT NULL ORDER BY created_at DESC LIMIT 1',
    )
  ).rows[0]
  return { last: last ?? null }
}
