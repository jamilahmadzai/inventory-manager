import { test as base, expect, type APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { pool, migrate } from '../server/database.ts'
import { server } from '../server/app.ts'

export { expect }
export const user = (name: string) => ({ name, password: randomUUID() })
export function post(client: APIRequestContext, url: string, path: string, data: object) {
  return client.post(url + '/api/' + path, { headers: { Origin: url }, data })
}

// Every journey owns a fresh database and an ephemeral HTTP listener.
// The preview database is never seeded or reset by a browser test.
export const trial = base.extend({
  baseURL: async ({}, use) => {
    const main = pool()
    const name = 'trial_test_' + randomUUID().replaceAll('-', '')
    await main.query('CREATE DATABASE ' + name)
    const db = pool(name)
    try {
      await migrate(db)
      const app = await server(db)
      try {
        await use(app.url)
      } finally {
        await app.close()
      }
    } finally {
      await db.end()
      await main.query('DROP DATABASE ' + name)
      await main.end()
    }
  },
})
export const test = trial.extend({
  page: async ({ page, baseURL }, use) => {
    const setup = await post(page.request, baseURL!, 'setup', user('tester'))
    expect(setup.status()).toBe(200)
    await use(page)
  },
})
