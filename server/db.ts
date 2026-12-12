import { database, migrate, pool } from './database.ts'
const action = process.argv[2]
database(action)
if (action !== 'stop') {
  const db = pool()
  await migrate(db)
  await db.end()
}
