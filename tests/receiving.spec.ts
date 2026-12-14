import { randomUUID } from 'node:crypto'
import { click, test, expect, post, uploadPhoto, switchHomeToEnglish } from './local.ts'
import type { Page } from '@playwright/test'
import type { Product } from '../src/inventory.ts'
const upload = (p: Page, code: string) =>
  p
    .locator('input[type=file]')
    .last()
    .setInputFiles('tests/samples/' + code + '.png')
const read = async (p: Page): Promise<Product[]> =>
  (await (await p.request.get('/api/inventory')).json()).items
async function open(p: Page) {
  await p.goto('/')
  await switchHomeToEnglish(p)
  await click(p, 'Add')
}
const unit = '0200000000011'
const carton = '0200000000028'
test('existing cases support both codes, next receipt and preserved price', async ({
  page,
  baseURL,
}, info) => {
  const create = { name: 'Oil 500 ml', code: unit, cents: 650, carton: { code: carton, units: 24 } }
  expect(
    (
      await post(page.request, baseURL!, 'stock', {
        mode: 'receive',
        key: randomUUID(),
        quantity: 24,
        target: { create },
      })
    ).status(),
  ).toBe(200)
  await open(page)
  await upload(page, 'bottle')
  await expect(page.locator('summary')).toHaveCount(0)
  await page.getByLabel('Units received').fill('1')
  await click(page, 'Cases × 24')
  await expect(page.getByLabel('Cases received')).toHaveValue('')
  await page.getByLabel('Cases received').fill('4')
  await expect(page.getByText('4 × 24 = 96 units')).toBeVisible()
  await expect(page.getByText('Total · €624.00')).toBeVisible()
  await expect(page.locator('.balance b')).toHaveText('120')
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).resolves.toBe(
    true,
  )
  await page.screenshot({ path: '.cache/' + info.project.name + '-cases.png', fullPage: true })
  await click(page, 'Add 96 units')
  await expect(page.getByRole('status')).toContainText('120 in stock')
  await page.screenshot({ path: '.cache/' + info.project.name + '-received.png', fullPage: true })
  await click(page, 'Add another product')
  await upload(page, 'bottle')
  await expect(page.getByText('€6.50 per item · 120 in stock')).toBeVisible()
  await expect(page.getByLabel('Units received')).toHaveValue('')
  await expect(page.getByLabel('Unit price (€)')).toHaveCount(0)
  await click(page, 'Back')
  await click(page, 'Add')
  await upload(page, 'carton')
  await expect(page.getByText('€6.50 per item · 120 in stock')).toBeVisible()
  await page.getByLabel('Cases received').fill('1')
  await expect(page.locator('.balance b')).toHaveText('144')
  await click(page, 'Add 24 units')
  await expect(page.locator('.product b')).toHaveText('144')
  const [item] = await read(page)
  expect(item.history.map((m) => m.delta)).toEqual([24, 96, 24])
  expect(item.cents).toBe(650)
})
test('offer existing product, prevent duplicates and restock without optional case setup', async ({
  page,
  baseURL,
}, info) => {
  const key = randomUUID()
  const send = (data: object) => post(page.request, baseURL!, 'stock', data)
  expect(
    (
      await send({
        mode: 'receive',
        key,
        quantity: 8,
        target: { create: { name: 'Café 500 g', code: unit, cents: 420 } },
      })
    ).status(),
  ).toBe(200)
  await open(page)
  await click(page, 'New product')
  await page.getByLabel('Product name').fill('cafe 500g')
  await expect(page.getByText(/Similar product/)).toBeVisible()
  await page.getByLabel('Product name').fill('  CAFE  500 g ')
  await page.getByLabel('Units received').fill('5')
  await page.getByLabel('Unit price (€)').fill('9')
  await expect(page.locator('footer button')).toBeDisabled()
  await expect(page.locator('.matches .product')).toContainText('Café 500 g')
  await page.screenshot({ path: '.cache/' + info.project.name + '-duplicates.png', fullPage: true })
  await page.getByLabel('Product name').fill('Coffee 250 g')
  await expect(page.locator('footer button')).toBeEnabled()
  await page.getByLabel('Product name').fill('Café 500 g')
  await page.locator('.matches .product').click()
  await expect(page.getByText('€4.20 per item · 8 in stock')).toBeVisible()
  await expect(page.locator('summary')).toHaveCount(0)
  await expect(page.getByLabel('Units received')).toHaveValue('5')
  await page.getByLabel('Units received').fill('48')
  await click(page, 'Add 48 units')
  await expect(page.locator('.product b')).toHaveText('56')
  expect(
    (
      await send({
        mode: 'receive',
        key: randomUUID(),
        quantity: 1,
        target: { create: { name: 'Duplicate', cents: 100, code: unit } },
      })
    ).status(),
  ).toBe(409)
  expect(
    (
      await send({
        mode: 'receive',
        key: randomUUID(),
        quantity: 2,
        target: { create: { name: 'Cafe 500 g', cents: 100 } },
      })
    ).status(),
  ).toBe(409)
  const [item] = await read(page)
  expect(item.carton).toBeUndefined()
  expect(item.history).toHaveLength(2)
  const target = { id: key, expectedCount: 56, cents: 420, referenceVersion: item.referenceVersion }
  expect(
    (await send({ key: randomUUID(), mode: 'receive', target, cases: 2, quantity: 47 })).status(),
  ).toBe(400)
  expect(
    (await send({ key: randomUUID(), mode: 'sell', target, cases: 1, quantity: 24 })).status(),
  ).toBe(400)
  expect((await read(page))[0].count).toBe(56)
})
test('interrupted photo, lost upload reply, retry after lost commit, only one receipt', async ({
  page,
  baseURL,
}) => {
  await open(page)
  await uploadPhoto(page)
  await page.getByLabel('Product name').fill('Olive 500 ml')
  await page.getByLabel('Units received').fill('120')
  await page.getByLabel('Unit price (€)').fill('6.50')
  const submit = () => click(page, 'Add 120 units')
  await page.route('**/api/prepare', (route) => route.abort(), { times: 1 })
  await submit()
  await expect(page.getByRole('alert')).toContainText('Could not prepare')
  expect(await read(page)).toHaveLength(0)
  let lost = ''
  await page.route(
    '**/api/prepare',
    async (route) => {
      lost = route.request().postDataJSON().key
      expect((await route.fetch()).status()).toBe(200)
      await route.abort()
    },
    { times: 1 },
  )
  await submit()
  await expect(page.locator('footer button')).toBeEnabled()
  expect(lost).not.toBe('')
  expect(await (await post(page.request, baseURL!, 'recovery', { key: lost })).json()).toEqual({
    state: 'unsaved',
  })
  expect(await read(page)).toHaveLength(0)
  await expect(page.getByLabel('Product name')).toHaveValue('Olive 500 ml')
  await expect(page.getByLabel('Units received')).toHaveValue('120')
  await expect(page.getByLabel('Unit price (€)')).toHaveValue('6.50')
  await expect(page.locator('.hero img')).toBeVisible()
  await page.route(
    '**/api/commit',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200)
      await route.abort()
    },
    { times: 1 },
  )
  await submit()
  await expect(page.getByRole('status')).toContainText('120 in stock')
  await click(page, 'Add another product')
  const products = await read(page)
  expect(products).toHaveLength(1)
  expect(products[0].history).toHaveLength(1)
  expect(products[0].count).toBe(120)
  expect((await page.request.get(products[0].photo!)).headers()['content-type']).toBe('image/jpeg')
})
