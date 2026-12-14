import type { ClientBase } from 'pg'
import type { Catalog } from '../src/archive.ts'

// Read in one repeatable snapshot or under the app’s write lock.
// Explicit columns exclude password hashes, sessions and uncommitted requests.
export async function catalog(c: ClientBase): Promise<Catalog> {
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
