import type { Pool, PoolClient } from 'pg'

export async function transaction<T>(db: Pool, fn: (c: PoolClient) => Promise<T>) {
  const c = await db.connect()
  try {
    await c.query('BEGIN')
    const result = await fn(c)
    await c.query('COMMIT')
    return result
  } catch (error) {
    await c.query('ROLLBACK')
    throw error
  } finally {
    c.release()
  }
}
