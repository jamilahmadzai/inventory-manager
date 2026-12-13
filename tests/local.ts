import { readFileSync } from 'node:fs'
import type { Page } from '@playwright/test'
import { test as base, expect, type APIRequestContext } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { pool, migrate } from '../server/database.ts'
import { server } from '../server/app.ts'

export { expect }
export const click = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' }).click()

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

export async function switchHomeToEnglish(page: Page) {
  await page.getByRole('button', { name: 'Menu du compte' }).click()
  await page.getByRole('button', { name: 'Langue · Passer en anglais' }).click()
}

export async function openAccount(page: Page) {
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('button', { name: 'Profile & settings' }).click()
}

export async function uploadPhoto(page: Page, file = 'olive') {
  const image = readFileSync('tests/samples/' + file + '.svg').toString('base64')
  const png = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = 'data:image/svg+xml;base64,' + data
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = img.width
    canvas.height = img.height
    canvas.getContext('2d')!.drawImage(img, 0, 0)
    return canvas.toDataURL().split(',')[1]
  }, image)
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({
      name: file + '.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    })
}

export async function testImages(page: Page) {
  await page.route('**/samples/*', (route) =>
    route.fulfill({
      path: 'tests/samples/' + new URL(route.request().url()).pathname.split('/').pop(),
    }),
  )
}
