import { readFileSync, readdirSync } from 'node:fs'

// Produce a single installer without embedding credentials or any local records.
const files = readdirSync('server')
  .filter((name) => /^\d{3}_.*\.sql$/.test(name))
  .sort()
console.log('BEGIN;\nSET LOCAL search_path = public, pg_catalog;')
for (const file of [...files, 'cloud.sql']) console.log(readFileSync('server/' + file, 'utf8'))
console.log('COMMIT;')
