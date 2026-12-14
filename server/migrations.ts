import { readFileSync } from 'node:fs'

// Explicit order for both local databases and the fresh hosted installer.
// Existing hosted databases are upgraded separately as described in docs/deploy.md.
export const migrations = [
  '001_inventory.sql',
  '002_recovery.sql',
  '003_reversals.sql',
  '004_backups.sql',
  '005_product_sync.sql',
  '006_storage.sql',
  '007_inventory_reads.sql',
] as const

export function readSql(file: (typeof migrations)[number] | 'cloud.sql') {
  return readFileSync(new URL('./sql/' + file, import.meta.url), 'utf8')
}
