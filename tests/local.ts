import { readFileSync } from 'node:fs'
import type { Product } from '../src/inventory.ts'
import { test as base, expect, type APIRequestContext, type Page, type Locator } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { pool, migrate } from '../server/database.ts'
import { server } from '../server/app.ts'

export { expect }
export const button = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' })
export const click = (p: Page, name: string | RegExp) => button(p, name).click()

export async function screenshot(
  target: Page | Locator,
  name: string,
  options: { fullPage?: boolean } = {},
) {
  await target.screenshot({
    path: base.info().outputPath(name + '.png'),
    animations: 'disabled',
    ...options,
  })
}

export async function inventory(page: Page): Promise<Product[]> {
  const response = await page.request.get('/api/inventory')
  expect(response.status()).toBe(200)
  return (await response.json()).items
}

export function uploadCode(page: Page, file: string) {
  return page
    .locator('input[type=file]')
    .last()
    .setInputFiles('tests/samples/' + file + '.png')
}

export const receipt = (name: string) => ({
  mode: 'receive',
  key: randomUUID(),
  target: { create: { name, cents: 650 } },
  quantity: 120,
})

export const user = (name: string) => ({ name, password: randomUUID() })
export function post(client: APIRequestContext, url: string, path: string, data: object) {
  return client.post(url + '/api/' + path, { headers: { Origin: url }, data })
}

// Every journey owns a fresh database and an ephemeral HTTP listener.
// The preview database is never seeded or reset by a browser test.
export const signedOut = base.extend({
  baseURL: async ({}, use) => {
    const main = pool()
    const name = 'inventory_test_' + randomUUID().replaceAll('-', '')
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
export const test = signedOut.extend({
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
