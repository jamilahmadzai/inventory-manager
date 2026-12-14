import { randomUUID } from 'node:crypto'
import { screenshot, inventory, click, test, expect, post, user, switchHomeToEnglish } from './local.ts'
import type { Page } from '@playwright/test'
async function seed(p: Page, url: string, quantity = 10) {
  const key = randomUUID()
  const response = await post(p.request, url, 'stock', {
    key,
    mode: 'receive',
    quantity,
    target: { create: { name: 'Coffee 500 g', cents: 650 } },
  })
  expect(response.status()).toBe(200)
  return key
}
async function sale(p: Page) {
  await p.goto('/')
  await switchHomeToEnglish(p)
  await click(p, /Coffee 500 g/)
  await click(p, 'Sell')
  await expect(p.getByLabel('Quantity')).toHaveValue('1')
}
for (const units of [10, 1])
  test(
    'two Staff accounts sell one each from ' + units + ' at the same time',
    async ({ page, browser, baseURL }) => {
      const url = baseURL!
      const id = await seed(page, url, units)
      const staff = await Promise.all(
        ['alex', 'nina'].map(async (name) => {
          const account = user(name)
          expect(
            (
              await post(page.request, url, 'team', { action: 'add', role: 'staff', ...account })
            ).status(),
          ).toBe(200)
          const p = await browser.newPage({
            baseURL: url,
            viewport: { width: 320, height: 680 },
            isMobile: true,
          })
          expect((await post(p.request, url, 'login', account)).status()).toBe(200)
          await sale(p)
          return p
        }),
      )
      try {
        await Promise.all(staff.map((p) => click(p, /Sell 1 unit/)))
        await expect.poll(async () => (await inventory(page))[0].count).toBe(units - 1)
        await expect
          .poll(async () => (await Promise.all(staff.map((p) => p.getByRole('alert').count()))).join(''))
          .toMatch(/^(10|01)$/)
        const other = (await staff[0].getByRole('alert').count()) ? staff[0] : staff[1]
        await expect(other.getByLabel('Quantity')).toHaveValue('1')
        if (units === 10) {
          await expect(other.getByRole('alert')).toContainText('confirm again')
          await expect(other.locator('.balance .current')).toHaveText('9')
          await expect(other.locator('.balance b')).toHaveText('8')
          await screenshot(other, 'competing', { fullPage: true })
          expect((await inventory(page))[0].count).toBe(9)
          await click(other, /Confirm sale of 1 unit/)
          await expect(other.locator('.product b')).toHaveText('8')
        } else {
          await expect(other.getByRole('alert')).toContainText('Insufficient stock')
          await expect(other.locator('footer button')).toBeDisabled()
        }
        const [item] = await inventory(page)
        expect(item.id).toBe(id)
        expect(item.count).toBe(Math.max(0, units - 2))
        expect(item.history).toHaveLength(units === 10 ? 3 : 2)
        if (units === 10)
          expect(
            item.history
              .slice(0, 2)
              .map((m) => m.actor)
              .sort(),
          ).toEqual(['alex', 'nina'])
        expect(item.history[0].totalCents).toBe(650)
      } finally {
        await Promise.all(staff.map((p) => p.close()))
      }
    },
  )
test('new price requires fresh confirmation with original quantity and server total', async ({
  page,
  baseURL,
}) => {
  const id = await seed(page, baseURL!)
  await sale(page)
  await page.getByLabel('Quantity').fill('3')
  expect(
    (
      await post(page.request, baseURL!, 'adjust', {
        key: randomUUID(),
        id,
        kind: 'price',
        cents: 650,
        count: 10,
        value: 690,
      })
    ).status(),
  ).toBe(200)
  await click(page, /Sell 3 units/)
  await expect(page.getByRole('alert')).toContainText('confirm again')
  await expect(page.getByLabel('Quantity')).toHaveValue('3')
  expect((await inventory(page))[0].count).toBe(10)
  await click(page, /Confirm sale of 3 units.*20.70/)
  await expect(page.locator('.product b')).toHaveText('7')
  await click(page, /Coffee/)
  await page.locator('.movement-summary').first().click()
  await expect(page.getByText('Total · €20.70')).toBeVisible()
  const [item] = await inventory(page)
  expect(item.history.map((m) => m.totalCents)).toEqual([2070, undefined, 6500])
})
test('lost reply after commit, reopen and replay without any duplicate sale', async ({
  page,
  baseURL,
}) => {
  const id = await seed(page, baseURL!)
  await sale(page)
  let key = ''
  await page.route('**/api/recovery', (route) => route.abort())
  await page.route('**/api/commit', async (route) => {
    key = route.request().postDataJSON().key
    const response = await route.fetch()
    expect(response.status()).toBe(200)
    await route.abort()
  })
  await click(page, /Sell 1 unit/)
  await expect(page.getByRole('alert')).toContainText('Save unconfirmed')
  const storage = await page.evaluate(() => JSON.stringify(localStorage))
  expect(storage).toContain(key)
  expect(storage).not.toContain('Coffee')
  // A later delivery pushes the interrupted sale out of the compact inventory.
  const delivery = await post(page.request, baseURL!, 'stock', {
    key: randomUUID(),
    mode: 'receive',
    quantity: 2,
    target: { id, cents: 650, expectedCount: 9 },
  })
  expect(delivery.status()).toBe(200)
  await page.unroute('**/api/recovery')
  await page.reload()
  await expect(page.getByRole('status')).toContainText('Sold 1 · €6.50 · 9 in stock')
  await expect(page.locator('.product b')).toHaveText('11')
  await expect(page.getByRole('button', { name: 'Next sale' })).toBeVisible()
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(key)
  expect((await post(page.request, baseURL!, 'commit', { key })).status()).toBe(200)
  const [item] = await inventory(page)
  expect(item.history).toHaveLength(3)
  expect(item.history[1].key).toBe(key)
  expect(item.count).toBe(11)
})
test('interruption before commit survives reopening and simultaneous retries share one ID', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await sale(page)
  const keys: string[] = []
  await page.route('**/api/commit', async (route) => {
    keys.push(route.request().postDataJSON().key)
    if (keys.length === 1) return route.abort()
    const result = await Promise.all([route.fetch(), route.fetch()])
    expect(result.map((r) => r.status())).toEqual([200, 200])
    await route.fulfill({ response: result[0] })
  })
  await click(page, /Sell 1 unit/)
  await expect(page.getByText('Sale · 1 × €6.50')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Coffee 500 g' })).toBeVisible()
  await screenshot(page, 'pending', { fullPage: true })
  expect((await inventory(page))[0].count).toBe(10)
  await click(page, 'Retry save')
  await expect(page.locator('.product b')).toHaveText('9')
  expect(keys).toEqual([keys[0], keys[0]])
  expect((await inventory(page))[0].history).toHaveLength(2)
})
test('request identity, changed details, discarded saves and forged totals', async ({
  page,
  browser,
  baseURL,
}) => {
  const url = baseURL!
  const id = await seed(page, url)
  const command = {
    key: randomUUID(),
    mode: 'sell',
    target: { id, cents: 650, expectedCount: 10 },
    quantity: 1,
  }
  const key = { key: command.key }
  const send = (path: string, data: object) => post(page.request, url, path, data)
  expect((await send('stock', { ...command, totalCents: 1 })).status()).toBe(400)
  expect((await send('prepare', command)).status()).toBe(200)
  expect((await send('prepare', { ...command, quantity: 3 })).status()).toBe(409)
  const account = user('second')
  const p = await browser.newPage({ baseURL: url })
  try {
    await send('team', { action: 'add', role: 'staff', ...account })
    await post(p.request, url, 'login', account)
    expect(await (await post(p.request, url, 'recovery', { ...key, cancel: true })).json()).toEqual({
      state: 'unsaved',
    })
    expect((await post(p.request, url, 'commit', key)).status()).toBe(409)
    expect((await post(p.request, url, 'stock', { ...command, quantity: 3 })).status()).toBe(409)
    expect((await inventory(page))[0].count).toBe(10)
  } finally {
    await p.close()
  }
  expect((await send('commit', key)).status()).toBe(200)
  expect((await send('stock', command)).status()).toBe(200)
  expect((await send('stock', { ...command, quantity: 2 })).status()).toBe(409)
  const second = { key: randomUUID() }
  await send('prepare', { ...command, ...second, target: { ...command.target, expectedCount: 9 } })
  expect(await (await send('recovery', { ...second, cancel: true })).json()).toEqual({
    state: 'unsaved',
  })
  expect((await send('commit', second)).status()).toBe(409)
  const [item] = await inventory(page)
  expect(item.count).toBe(9)
  expect(item.history).toHaveLength(2)
})
test('retrying a delivery after two sales preserves the balance and the ledger', async ({
  page,
  baseURL,
}) => {
  const id = await seed(page, baseURL!, 120)
  const send = (data: object) => post(page.request, baseURL!, 'stock', data)
  const target = { id, cents: 650, expectedCount: 120 }
  const delivery = { key: randomUUID(), mode: 'receive', target, quantity: 24 }
  expect((await send(delivery)).status()).toBe(200)
  for (const expectedCount of [144, 143]) {
    const sale = { key: randomUUID(), mode: 'sell', quantity: 1, target: { ...target, expectedCount } }
    expect((await send(sale)).status()).toBe(200)
  }
  const [before] = await inventory(page)
  expect(before.count).toBe(142)
  expect(before.history.map((m) => m.balance)).toEqual([142, 143, 144, 120])
  expect(before.history.every((m) => m.cents === 650)).toBe(true)
  expect((await send(delivery)).status()).toBe(200)
  expect((await send({ ...delivery, quantity: 3 })).status()).toBe(409)
  expect(await inventory(page)).toEqual([before])
})
test('a stale prepared sale stays rejected even after stock is replenished', async ({
  page,
  baseURL,
}) => {
  const id = await seed(page, baseURL!)
  const call = (path: string, data: object) => post(page.request, baseURL!, path, data)
  const target = { id, cents: 650, expectedCount: 10 }
  const key = { key: randomUUID() }
  expect((await call('prepare', { ...key, mode: 'sell', target, quantity: 1 })).status()).toBe(200)
  await call('stock', { mode: 'sell', target, quantity: 1, key: randomUUID() })
  expect((await call('commit', key)).status()).toBe(409)
  await call('stock', {
    mode: 'receive',
    target: { ...target, expectedCount: 9 },
    quantity: 1,
    key: randomUUID(),
  })
  expect(await (await call('recovery', key)).json()).toEqual({ state: 'unsaved' })
  expect((await call('commit', key)).status()).toBe(409)
  expect((await inventory(page))[0].count).toBe(10)
})

test('two immediate taps create a single prepared sale', async ({ page, baseURL }) => {
  await seed(page, baseURL!)
  await sale(page)
  let attempts = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/prepare')) attempts++
  })
  await page.getByRole('button', { name: /Sell 1 unit/ }).evaluate((el) => {
    const button = el as HTMLButtonElement
    button.click()
    button.click()
  })
  await expect(page.locator('.product b')).toHaveText('9')
  expect(attempts).toBe(1)
  expect((await inventory(page))[0].history).toHaveLength(2)
})

test('sale confirmation keeps its original quantity, price and balance after a later delivery', async ({
  page,
  baseURL,
}) => {
  const id = await seed(page, baseURL!)
  await sale(page)
  await page.getByLabel('Quantity').fill('3')
  await click(page, /Sell 3 units/)
  const notice = page.getByRole('status')
  await expect(notice).toContainText('Sold 3 · €19.50 · 7 in stock')
  expect(
    (
      await post(page.request, baseURL!, 'stock', {
        mode: 'receive',
        key: randomUUID(),
        quantity: 50,
        target: { id, cents: 650, expectedCount: 7 },
      })
    ).status(),
  ).toBe(200)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.product b')).toHaveText('57')
  await expect(notice).toContainText('Sold 3 · €19.50 · 7 in stock')
  await screenshot(page, 'sale-confirmation')
})
