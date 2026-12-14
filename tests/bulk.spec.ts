import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { click, test, expect, post, user, switchHomeToEnglish } from './local.ts'

async function seed(page: Page, url: string) {
  const key = randomUUID()
  const response = await post(page.request, url, 'stock', {
    mode: 'receive',
    key,
    quantity: 200,
    target: { create: { name: 'Coffee 500 g', cents: 650 } },
  })
  expect(response.status()).toBe(200)
  return key
}
async function open(page: Page) {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await page.locator('.product').click()
}
test('bulk removal and addition each create one correction, with guardrails and bilingual preview', async ({
  page,
  baseURL,
}, info) => {
  await seed(page, baseURL!)
  await open(page)
  await page.screenshot({ path: '.cache/' + info.project.name + '-bulk-details.png', fullPage: true })
  await page.locator('.manage-product summary').click()
  await click(page, 'Bulk remove')
  const qty = page.getByLabel('Units to remove')
  const submit = page.locator('footer button')
  for (const invalid of ['0', '-1', '1.5', '201', '9007199254740992']) {
    await qty.fill(invalid)
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(submit).toBeDisabled()
  }
  await qty.fill('100')
  await expect(submit).toBeDisabled()
  await page.getByLabel('Reason for correction').fill('Damaged packaging')
  await expect(page.locator('.balance strong')).toHaveText('200 → 100')
  await click(page, 'Passer en français')
  await expect(page.getByLabel('Quantité à retirer')).toHaveValue('100')
  await expect(page.getByLabel('Motif de la correction')).toHaveValue('Damaged packaging')
  await click(page, 'Switch to English')
  await expect(page.locator('.balance strong')).toHaveText('200 → 100')
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).resolves.toBe(
    true,
  )
  await page.screenshot({ path: '.cache/' + info.project.name + '-bulk-remove.png', fullPage: true })
  await click(page, 'Remove 100 units')
  await expect(page.locator('.movement b')).toHaveText(['100', '200'])
  await expect(page.locator('.movement').first()).toContainText('Correction · -100')
  await page.locator('.movement-summary').first().click()
  await expect(page.getByText('Reason · Damaged packaging')).toBeVisible()
  await page.locator('.manage-product summary').click()
  await click(page, 'Bulk add')
  await page.getByLabel('Units to add').fill('9007199254740991')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(submit).toBeDisabled()
  await page.getByLabel('Units to add').fill('75')
  await page.getByLabel('Reason for correction').fill('Recount')
  await expect(page.locator('.balance strong')).toHaveText('100 → 175')
  await click(page, 'Add 75 units')
  await expect(page.locator('.movement b')).toHaveText(['175', '100', '200'])
  await page.reload()
  await expect(page.locator('.product b')).toHaveText('175')
  await page.locator('.product').click()
  await expect(page.locator('.movement').first()).toContainText('Correction · +75')
  await page.locator('.manage-product summary').click()
  await click(page, 'Bulk remove')
  await page.getByLabel('Units to remove').fill('175')
  await page.getByLabel('Reason for correction').fill('Recalled')
  await click(page, 'Remove 175 units')
  await page.locator('.manage-product summary').click()
  await expect(page.getByRole('button', { name: 'Bulk remove' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Bulk add' })).toBeEnabled()
  await expect(page.locator('.movement b').first()).toHaveText('0')
})
test('Manager reviews a concurrent Staff sale, Staff cannot manually adjust, and a pending removal retries once', async ({
  page,
  baseURL,
  browser,
}) => {
  const url = baseURL!
  const id = await seed(page, url)
  const manager = await browser.newPage({ baseURL: url })
  const staff = await browser.newPage({ baseURL: url })
  try {
    for (const [role, p] of [
      ['staff', staff],
      ['manager', manager],
    ] as const) {
      const account = user(role)
      expect((await post(page.request, url, 'team', { action: 'add', role, ...account })).status()).toBe(
        200,
      )
      expect((await post(p.request, url, 'login', account)).status()).toBe(200)
      await open(p)
    }
    await expect(staff.getByRole('button', { name: /Bulk add|Bulk remove/ })).toHaveCount(0)
    expect(
      (
        await post(staff.request, url, 'prepare', {
          kind: 'correction',
          key: randomUUID(),
          id,
          count: 200,
          value: 100,
          cents: 650,
          reason: 'Damaged',
        })
      ).status(),
    ).toBe(403)
    await manager.locator('.manage-product summary').click()
    await click(manager, 'Bulk remove')
    await manager.getByLabel('Units to remove').fill('100')
    await manager.getByLabel('Reason for correction').fill('Damaged')
    await click(staff, 'Sell')
    await click(staff, 'Sell 1 unit · €6.50')
    await expect(staff.locator('.product b')).toHaveText('199')
    await click(manager, 'Remove 100 units')
    await expect(manager.getByRole('alert')).toContainText('confirm again')
    await expect(manager.locator('.balance strong')).toHaveText('199 → 99')
    await expect(manager.getByLabel('Units to remove')).toHaveValue('100')
    await manager.route('**/api/commit', (route) => route.abort(), { times: 1 })
    await click(manager, 'Remove 100 units')
    await expect(manager.getByText('Stock correction · 199 → 99')).toBeVisible()
    await manager.reload()
    await click(manager, 'Retry save')
    await expect(manager.locator('.movement b')).toHaveText(['99', '199', '200'])
    await expect(manager.locator('.movement').first()).toContainText('manager')
    await expect(staff.locator('.product b')).toHaveText('99')
  } finally {
    await manager.close()
    await staff.close()
  }
})

test('history distinguishes stock corrections from sales in both languages', async ({
  page,
  baseURL,
}, info) => {
  const id = await seed(page, baseURL!)
  const change = async (path: string, body: object) => {
    const res = await post(page.request, baseURL!, path, { key: randomUUID(), ...body })
    expect(res.status()).toBe(200)
  }
  await change('stock', { mode: 'sell', target: { id, cents: 650, expectedCount: 200 }, quantity: 5 })
  await change('adjust', {
    id,
    kind: 'correction',
    count: 195,
    cents: 650,
    value: 95,
    reason: 'Damaged',
  })
  await change('adjust', {
    id,
    kind: 'correction',
    count: 95,
    cents: 650,
    value: 100,
    reason: 'Recount',
  })
  await change('stock', {
    mode: 'receive',
    target: { id, cents: 650, expectedCount: 100 },
    quantity: 20,
  })
  await change('adjust', { id, kind: 'price', count: 120, cents: 650, value: 690 })
  await open(page)
  const labels = page.locator('.movement strong')
  await expect(labels).toHaveText([
    'Price · €6.50 → €6.90',
    'Added · +20',
    'Correction · +5',
    'Correction · -100',
    'Sold · -5',
    'Added · +200',
  ])
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await expect(page.getByText('Balance after')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reverse correction' })).toHaveCount(0)
  await page.locator('.movement-summary').nth(3).click()
  await expect(page.getByText('Reason · Damaged')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reverse correction' })).toHaveCount(1)
  await expect(page.locator('.movement b')).toHaveText(['120', '120', '100', '95', '195', '200'])
  for (const i of [1, 2, 5]) await expect(labels.nth(i)).toHaveCSS('color', 'rgb(19, 115, 60)')
  for (const i of [3, 4]) await expect(labels.nth(i)).toHaveCSS('color', 'rgb(180, 35, 44)')
  await expect(labels.first()).toHaveCSS('color', 'rgb(20, 43, 40)')
  await page.screenshot({
    path: '.cache/' + info.project.name + '-history.png',
    fullPage: true,
    animations: 'disabled',
  })
  await click(page, 'Passer en français')
  await expect(page.getByRole('button', { name: 'Ajouter', exact: true })).toBeVisible()
  await expect(page.getByText('Motif · Damaged')).toBeVisible()
  await expect(page.getByText('Stock après', { exact: true })).toBeVisible()
  await expect(labels).toHaveText([
    /^Prix/,
    'Ajouté · +20',
    'Correction · +5',
    'Correction · -100',
    'Vendu · -5',
    'Ajouté · +200',
  ])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({
    path: '.cache/' + info.project.name + '-history-fr.png',
    fullPage: true,
    animations: 'disabled',
  })
})

test('a delayed correction reply cannot hide a newer sale in product details', async ({
  page,
  baseURL,
}) => {
  const url = baseURL!
  const id = await seed(page, url)
  await open(page)
  await page.locator('.manage-product summary').click()
  await click(page, 'Bulk remove')
  await page.getByLabel('Units to remove').fill('100')
  await page.getByLabel('Reason for correction').fill('Damaged')
  await page.route('**/api/commit', async (route) => {
    const reply = await route.fetch()
    expect(reply.status()).toBe(200)
    const sale = await post(page.request, url, 'stock', {
      key: randomUUID(),
      mode: 'sell',
      quantity: 1,
      target: { id, cents: 650, expectedCount: 100 },
    })
    expect(sale.status()).toBe(200)
    // Wait until the app has synced both writes before delivering the older reply.
    const synced = page.waitForRequest((req) => req.headers()['x-inventory-revision'] === '3')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await synced
    await route.fulfill({ response: reply })
  })
  await click(page, 'Remove 100 units')
  await expect(page.getByRole('status')).toHaveText('Product updated', { timeout: 10000 })
  await expect(page.locator('.movement b')).toHaveText(['99', '100', '200'])
  await expect(page.getByText('€6.50 · 99 in stock')).toBeVisible()
})
