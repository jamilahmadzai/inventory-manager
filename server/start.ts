import { database, migrate, pool } from './database.ts'
import { server } from './app.ts'
if (process.env.NODE_ENV === 'production') throw new Error('This command runs locally only')
const restored = process.argv[2] === '--recovered'
const name = restored ? process.argv[3] : 'inventory'
if (restored && !/^restored_[a-f0-9]{32}$/.test(name ?? '')) throw Error('A restored copy is required')
database()
if (!restored) {
  const admin = pool()
  try {
    if (!(await admin.query("SELECT FROM pg_database WHERE datname='inventory'")).rowCount)
      await admin.query('CREATE DATABASE inventory')
  } finally {
    await admin.end()
  }
}
const db = pool(name)
await migrate(db)
// Unclaimed preparations (including inline photos) also expire if a browser never returns.
const prune = () =>
  db.query("DELETE FROM pending_changes WHERE created_at < now() - interval '24 hours'")
await prune()
const app = await server(db, restored ? 4218 : 4217, restored)
const timer = setInterval(
  () => void prune().catch(() => console.warn('Pending request cleanup deferred')),
  3600000,
)
timer.unref()
console.log((restored ? 'Recovered copy · ' : 'Inventory Manager · ') + app.url)
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    clearInterval(timer)
    await app.close()
    await db.end()
  })
