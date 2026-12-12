import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import type { PoolClient } from 'pg'

const host = resolve('.local-db')
const folder = resolve(host, 'cluster')
const port = 55473
const user = 'inventory_local'

export function database(action = 'start') {
  mkdirSync(host, { recursive: true, mode: 0o700 })
  if (!existsSync(folder)) {
    if (action === 'stop') return
    execFileSync('initdb', [
      '-D',
      folder,
      '--no-locale',
      '--encoding=UTF8',
      '-U',
      user,
      '--auth-local=trust',
      '--auth-host=reject',
    ])
  }
  const ctl = (args: string[]) => execFileSync('pg_ctl', ['-D', folder, ...args], { stdio: 'pipe' })
  let running = false
  try {
    ctl(['status'])
    running = true
  } catch (e) {
    if ((e as { status: number }).status !== 3) throw e
  }
  if (action === 'stop') {
    if (running) ctl(['stop', '-m', 'fast', '-w'])
    return
  }
  if (!running)
    ctl([
      'start',
      '-w',
      '-l',
      resolve(host, 'postgres.log'),
      '-o',
      `-c listen_addresses='' -p ${port} -k "${host}"`,
    ])
}

export function pool(database = 'postgres') {
  return new Pool({ database, port, host, user, max: 6, connectionTimeoutMillis: 4000 })
}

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

export async function migrate(db: Pool) {
  await transaction(db, async (c) => {
    await c.query('SELECT pg_advisory_xact_lock(132411)')
    await c.query(
      'CREATE TABLE IF NOT EXISTS migrations(name text PRIMARY KEY, applied timestamptz NOT NULL DEFAULT now())',
    )
    for (const name of [
      '001_inventory.sql',
      '002_recovery.sql',
      '003_reversals.sql',
      '004_backups.sql',
      '005_product_sync.sql',
    ]) {
      if (!(await c.query('SELECT 1 FROM migrations WHERE name=$1', [name])).rowCount) {
        await c.query(readFileSync(resolve('server', name), 'utf8'))
        await c.query('INSERT INTO migrations(name) VALUES ($1)', [name])
      }
    }
  })
}
