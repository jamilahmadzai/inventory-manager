import { z } from 'zod'
import type { PoolClient } from 'pg'
import { hash } from './auth.ts'
import { InventoryError } from '../src/inventory.ts'
import { catalog } from './catalog.ts'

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
  // The due date is based on the verified snapshot's age, never the phone clock
  // or the last time someone rechecked an old file.
  const { rows } = await c.query(`
    SELECT v.created_at, v.verified_at, to_regclass('pamir_backup.status') IS NOT NULL AS installed,
      v.created_at IS NULL OR v.created_at <= now() - interval '24 hours' AS due,
      (SELECT max(created_at) FROM backup_exports
       WHERE verified_at IS NULL AND (v.created_at IS NULL OR created_at > v.created_at)) AS pending
    FROM shop LEFT JOIN (
      SELECT created_at,verified_at FROM backup_exports
      WHERE verified_at IS NOT NULL ORDER BY created_at DESC LIMIT 1
    ) v ON true`)
  const { created_at, verified_at, due, pending, installed } = rows[0]
  const daily = installed
    ? (await c.query('SELECT problem,copies FROM pamir_backup.status')).rows[0]
    : undefined
  return { last: created_at ? { created_at, verified_at } : null, due, pending, daily }
}
