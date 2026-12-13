import { randomUUID } from 'node:crypto'
import type { Browser, Page } from '@playwright/test'
import { test, expect, post, user, uploadPhoto, switchHomeToEnglish } from './local.ts'
import type { Product } from '../src/inventory.ts'
const click = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' }).click()
const inventory = async (p: Page): Promise<Product[]> =>
  (await (await p.request.get('/api/inventory')).json()).items
async function member(page: Page, browser: Browser, url: string, role: 'staff' | 'manager') {
  const person = user(role)
  expect((await post(page.request, url, 'team', { action: 'add', ...person, role })).status()).toBe(200)
  const other = await browser.newPage({
    baseURL: url,
    viewport: { width: 320, height: 680 },
    isMobile: true,
  })
  expect((await post(other.request, url, 'login', person)).status()).toBe(200)
  await other.goto('/')
  await switchHomeToEnglish(other)
  return other
}
async function seed(page: Page, url: string, quantity = 10, name = 'Tea') {
  const key = randomUUID()
  expect(
    (
      await post(page.request, url, 'stock', {
        mode: 'receive',
        key,
        quantity,
        target: { create: { name, cents: 650 } },
      })
    ).status(),
  ).toBe(200)
  return key
}

test('two sessions see 120 + 24, barcode and photo sales, repricing, and one linked reversal', async ({
  page,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(50000)
  const url = baseURL!
  const staff = await member(page, browser, url, 'staff')
  const manager = await member(page, browser, url, 'manager')
  try {
    await click(staff, 'Add')
    await uploadPhoto(staff)
    await staff.getByLabel('Product name').fill('Oil 500 ml')
    await staff.getByLabel('Units received').fill('120')
    await staff.getByLabel('Unit price (€)').fill('6.50')
    await click(staff, 'Add 120 units')
    await expect(manager.locator('.product b')).toHaveText('120')
    await staff.locator('.product').click()
    await click(staff, 'Photo and code')
    await staff.getByLabel('Individual code').fill('0200000000011')
    await click(staff, 'Save changes')
    await expect(staff.getByText('Product updated')).toBeVisible()
    await click(staff, 'Back')
    await click(staff, 'Add')
    const bottle = () =>
      staff.locator('input[type=file]').last().setInputFiles('tests/samples/bottle.png')
    await bottle()
    await staff.getByLabel('Units received').fill('24')
    await click(staff, 'Add 24 units')
    await expect(manager.locator('.product b')).toHaveText('144')
    await click(staff, 'Sell')
    await bottle()
    await expect(staff.getByText('€6.50 per item · 144 in stock')).toBeVisible()
    await expect(staff.getByLabel('Quantity')).toHaveValue('1')
    await click(staff, /Sell 1 unit/)
    await expect(staff.getByRole('status')).toContainText('143 in stock')
    await click(staff, 'Next sale')
    await uploadPhoto(staff)
    await staff.locator('.product').click()
    await click(staff, /Sell 1 unit/)
    for (const p of [manager, staff]) await expect(p.locator('.product b')).toHaveText('142')
    await manager.getByLabel('Search').fill('0200000000011')
    await manager.locator('.product').click()
    await click(manager, 'Price and stock')
    await manager.getByLabel('New unit price (€)').fill('6.90')
    await click(manager, 'Update price')
    await expect(staff.locator('.product')).toContainText('€6.90')
    await staff.locator('.product').click()
    await expect(staff.getByRole('button', { name: /Reverse/ })).toHaveCount(0)
    const sales = manager.locator('.movement').filter({ hasText: 'Sold · -1' })
    await expect(sales).toHaveCount(2)
    for (const i of [1, 0]) {
      await sales.nth(i).locator('.movement-summary').click()
      await expect(sales.nth(i).getByText('Total · €6.50')).toBeVisible()
    }
    await sales.first().getByRole('button', { name: 'Reverse sale' }).click()
    await expect(manager.locator('.balance strong')).toHaveText('142 → 143')
    await expect(manager.locator('footer button')).toBeDisabled()
    await manager.getByLabel('Reason for reversal').fill('Accidental sale')
    await click(manager, 'Passer en français')
    await expect(manager.getByLabel('Motif de l’annulation')).toHaveValue('Accidental sale')
    await manager.screenshot({ path: '.cache/' + info.project.name + '-reverse.png', fullPage: true })
    await click(manager, /Confirmer l’annulation/)
    await expect(manager.getByRole('status')).toHaveText('Annulation enregistrée')
    await click(manager, 'Switch to English')
    for (const p of [staff, manager]) {
      await expect(p.getByText('€6.90 · 143 in stock')).toBeVisible()
      await expect(p.locator('.movement b')).toHaveText(['143', '142', '142', '143', '144', '120'])
      await expect(p.locator('.movement').first()).toContainText('Reversal · +1')
      await p.locator('.movement-summary').first().click()
      await expect(p.getByText('Reason · Accidental sale')).toBeVisible()
      await expect(p.locator('.movement').first()).toContainText('Accidental sale')
      await expect(p.locator('.movement').first()).toContainText('€6.50')
    }
    await expect(manager.getByRole('button', { name: 'Reverse sale' })).toHaveCount(0)
    await click(manager, 'View original')
    await expect(sales.first()).toBeFocused()
    await click(manager, 'Reversed · View details')
    await expect(manager.locator('.movement').first()).toBeFocused()
    for (const balance of await manager.locator('.movement b').all()) {
      expect(
        await balance.evaluate(
          (b) => b.getBoundingClientRect().height <= parseFloat(getComputedStyle(b).lineHeight) + 1,
        ),
      ).toBe(true)
    }
    await manager.screenshot({ path: '.cache/' + info.project.name + '-linked.png', fullPage: true })
    const [item] = await inventory(manager)
    expect(item.history[0].reverses).toBe(item.history[2].key)
    expect(item.history[0].actor).toBe('manager')
    expect(item.history[2].actor).toBe('staff')
    expect(item.history[2].totalCents).toBe(650)
  } finally {
    await manager.close()
    await staff.close()
  }
})

test('server guards reason, actor, product, amount, current balance and one reversal per original', async ({
  page,
  browser,
  baseURL,
}) => {
  const url = baseURL!
  const id = await seed(page, url)
  const other = await seed(page, url, 7, 'Coffee')
  const original = randomUUID()
  const send = (path: string, data: object) => post(page.request, url, path, data)
  const sale = {
    key: original,
    mode: 'sell',
    target: { id, cents: 650, expectedCount: 10 },
    quantity: 3,
  }
  expect((await send('stock', sale)).status()).toBe(200)
  const reversal = {
    kind: 'reverse',
    key: randomUUID(),
    id,
    original,
    reason: 'Wrong quantity',
    count: 7,
    cents: 650,
  }
  const staff = await member(page, browser, url, 'staff')
  try {
    for (const path of ['adjust', 'prepare'])
      expect((await post(staff.request, url, path, reversal)).status()).toBe(403)
  } finally {
    await staff.close()
  }
  for (const change of [{ reason: '   ' }, { value: 900 }, { id: other }, { original: randomUUID() }])
    expect((await send('adjust', { ...reversal, ...change })).status()).toBe(400)
  expect((await send('adjust', { ...reversal, original: id })).status()).toBe(409)
  const commands = [reversal, { ...reversal, key: randomUUID() }]
  const results = await Promise.all(commands.map((command) => send('adjust', command)))
  expect(results.map((r) => r.status()).sort()).toEqual([200, 409])
  const winner = commands[results.findIndex((r) => r.status() === 200)]
  expect((await send('adjust', winner)).status()).toBe(200)
  const again = { ...reversal, key: randomUUID(), count: 10 }
  expect((await send('adjust', again)).status()).toBe(409)
  expect((await send('adjust', { ...again, original: winner.key })).status()).toBe(400)
  const product = (await inventory(page)).find((p) => p.id === id)!
  expect(product.history).toHaveLength(3)
  expect(product.count).toBe(10)
  expect(product.history[0].delta).toBe(3)
  expect((await send('adjust', { ...again, original: id })).status()).toBe(200)
  expect((await inventory(page)).find((p) => p.id === id)?.count).toBe(0)
})
test('offline stock stays visible, edits pause, reconnect and focus refresh the balance', async ({
  page,
  context,
  baseURL,
}) => {
  const id = await seed(page, baseURL!)
  await page.goto('/')
  await switchHomeToEnglish(page)
  await expect(page.locator('.product b')).toHaveText('10')
  await context.setOffline(true)
  await expect(page.getByRole('alert')).toContainText('Offline')
  await expect(page.locator('.product b')).toHaveText('10')
  for (const name of ['Sell', 'Add'])
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled()
  await page.locator('.product').click()
  await page.locator('.movement-summary').first().click()
  await expect(page.getByRole('button', { name: 'Reverse delivery' })).toBeDisabled()
  await click(page, 'Back')
  const deliver = async (count: number) =>
    expect(
      (
        await post(page.request, baseURL!, 'stock', {
          key: randomUUID(),
          mode: 'receive',
          quantity: 1,
          target: { id, cents: 650, expectedCount: count },
        })
      ).status(),
    ).toBe(200)
  await deliver(10)
  await context.setOffline(false)
  await expect(page.locator('.product b')).toHaveText('11')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await deliver(11)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.product b')).toHaveText('12')
  await click(page, 'Sell')
  await page.locator('.product').click()
  await context.setOffline(true)
  await expect(page.locator('footer button')).toBeDisabled()
  await expect(page.locator('footer button')).not.toContainText('Saving')
  await context.setOffline(false)
  await expect(page.locator('footer button')).toBeEnabled()
  await click(page, 'Back')
  expect((await inventory(page))[0].count).toBe(12)
})
test('a pending reversal can be reopened and safely resolved after a lost reply', async ({
  page,
  baseURL,
}) => {
  const id = await seed(page, baseURL!)
  const change = {
    kind: 'correction',
    key: randomUUID(),
    count: 10,
    cents: 650,
    id,
    value: 6,
    reason: 'Missing',
  }
  await post(page.request, baseURL!, 'adjust', change)
  await page.goto('/')
  await switchHomeToEnglish(page)
  await page.locator('.product').click()
  await page.locator('.movement-summary').first().click()
  await click(page, 'Reverse correction')
  await page.getByLabel('Reason for reversal').fill('Found the items')
  await page.route('**/api/commit', (route) => route.abort(), { times: 1 })
  await click(page, /Confirm reversal/)
  await expect(page.getByText('Reversal · Found the items')).toBeVisible()
  await page.reload()
  await page.route(
    '**/api/commit',
    async (route) => {
      expect((await route.fetch()).status()).toBe(200)
      await route.abort()
    },
    { times: 1 },
  )
  await expect(page.getByText('Stock change · +4 × €6.50')).toBeVisible()
  await click(page, 'Retry save')
  await click(page, 'Check again')
  await expect(page.getByRole('status')).toHaveText('Reversal saved')
  const [item] = await inventory(page)
  expect(item.count).toBe(10)
  expect(item.history).toHaveLength(3)
  expect(item.history[0].reverses).toBe(change.key)
})

test('two reviewers see a stale balance, reconfirm, and only one can reverse the sale', async ({
  page,
  browser,
  baseURL,
}) => {
  const url = baseURL!
  const id = await seed(page, url)
  const sale = randomUUID()
  const stock = async (mode: 'receive' | 'sell', expectedCount: number, key: string) => {
    const response = await post(page.request, url, 'stock', {
      mode,
      quantity: 1,
      key,
      target: { id, cents: 650, expectedCount },
    })
    expect(response.status()).toBe(200)
  }
  await stock('sell', 10, sale)
  await page.goto('/')
  await switchHomeToEnglish(page)
  const manager = await member(page, browser, url, 'manager')
  try {
    const reviewers = [page, manager]
    await Promise.all(
      reviewers.map(async (reviewer) => {
        await reviewer.locator('.product').click()
        await reviewer.locator('.movement-summary').filter({ hasText: 'Sold' }).first().click()
        await click(reviewer, 'Reverse sale')
        await reviewer.getByLabel('Reason for reversal').fill('Duplicate sale')
        await expect(reviewer.locator('.balance')).toContainText('9 → 10')
      }),
    )
    await stock('receive', 9, randomUUID())
    const confirm = (reviewer: Page) => click(reviewer, /Confirm reversal/)
    await Promise.all(
      reviewers.map(async (reviewer) => {
        await confirm(reviewer)
        await expect(reviewer.getByRole('alert')).toContainText('Stock or price changed')
        await expect(reviewer.locator('.balance')).toContainText('10 → 11')
        await expect(reviewer.getByLabel('Reason for reversal')).toHaveValue('Duplicate sale')
      }),
    )
    expect((await inventory(page))[0].count).toBe(10)
    await Promise.all(reviewers.map(confirm))
    const results = await Promise.all(
      reviewers.map(async (reviewer) => {
        const result = reviewer.getByText('Already reversed.').or(reviewer.getByText('Reversal saved'))
        await expect(result).toBeVisible()
        return (await result.innerText()).trim()
      }),
    )
    expect(results.sort()).toEqual(['Already reversed.', 'Reversal saved'])
    const [item] = await inventory(page)
    expect(item.count).toBe(11)
    expect(item.history.filter((m) => m.reverses === sale)).toHaveLength(1)
  } finally {
    await manager.close()
  }
})
