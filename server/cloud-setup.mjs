import { migrations } from './migrations.ts'
import { readFileSync } from 'node:fs'

// Produce a single installer without embedding credentials or any local records.
console.log('BEGIN;\nSET LOCAL search_path = public, pg_catalog;')
for (const file of [...migrations, 'cloud.sql']) console.log(readFileSync('server/' + file, 'utf8'))
console.log('COMMIT;')
