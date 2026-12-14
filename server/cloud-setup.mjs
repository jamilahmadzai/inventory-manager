import { migrations, readSql } from './migrations.ts'

// Produce a single installer without embedding credentials or any local records.
console.log('BEGIN;\nSET LOCAL search_path = public, pg_catalog;')
for (const file of [...migrations, 'cloud.sql']) console.log(readSql(file))
console.log('COMMIT;')
