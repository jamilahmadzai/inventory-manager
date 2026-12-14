import { randomUUID } from 'node:crypto'
import { test, expect, post, switchHomeToEnglish, openAccount, user } from './local.ts'

test('add and edit a category, filter and sort while dashboard totals stay global', async ({
  page,
  baseURL,
}, info) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const stock = page.locator('.dashboard > .metrics dd')
  const report = async (totals: string[]) => {
    await expect(page.locator('.dashboard, .backup')).toHaveCount(0)
    await expect(page.getByText(/Last sync/)).toBeHidden()
    await openAccount(page)
    await click('Settings')
    await page.getByText('Sales and stock', { exact: true }).click()
    await expect(stock).toHaveText(totals)
    await click('Back')
  }
  await report(['0', '0', '€0.00'])
  await click('Add')
  await click('New product')
  await page.getByLabel('Product name').fill('Tea')
  await page.getByLabel('Category').fill('  Hot   drinks  ')
  await page.getByLabel('Units received').fill('10')
  await page.getByLabel('Unit price (€)').fill('2,50')
  await click('Add 10 units')
  await report(['1', '10', '€25.00'])
  for (const create of [
    { name: 'Apple', cents: 110 },
    { name: 'Coffee', cents: 450, category: 'Hot drinks' },
  ]) {
    const response = await post(page.request, baseURL!, 'stock', {
      mode: 'receive',
      key: randomUUID(),
      quantity: create.name === 'Apple' ? 5 : 2,
      target: { create },
    })
    expect(response.status()).toBe(200)
  }
  await page.reload()
  const names = page.locator('.product strong')
  await report(['3', '17', '€39.50'])
  const sort = page.getByLabel('Sort by')
  for (const [value, expected] of [
    ['az', ['Apple', 'Coffee', 'Tea']],
    ['za', ['Tea', 'Coffee', 'Apple']],
    ['low', ['Coffee', 'Apple', 'Tea']],
    ['high', ['Tea', 'Apple', 'Coffee']],
    ['cheap', ['Apple', 'Tea', 'Coffee']],
    ['costly', ['Coffee', 'Tea', 'Apple']],
  ] as const) {
    await sort.selectOption(value)
    await expect(names).toHaveText([...expected])
  }
  await page.screenshot({
    path: '.cache/' + info.project.name + '-dashboard.png',
    animations: 'disabled',
  })
  await page.getByLabel('Category').selectOption({ label: 'Hot drinks' })
  await expect(names).toHaveText(['Coffee', 'Tea'])
  await page.getByLabel('Search').fill('tea')
  await expect(names).toHaveText(['Tea'])
  await report(['3', '17', '€39.50'])
  await names.click()
  await page.locator('.manage-product summary').click()
  await click('Edit product')
  await expect(page.getByLabel('Category')).toHaveValue('Hot drinks')
  await page.getByLabel('Category').fill('Herbal')
  await click('Save changes')
  await expect(page.getByText('Herbal', { exact: true })).toBeVisible()
  await click('Back')
  await page.reload()
  await page.getByLabel('Category').selectOption({ label: 'Herbal' })
  await expect(names).toHaveText(['Tea'])
  await names.click()
  await page.locator('.manage-product summary').click()
  await click('Edit product')
  await page.getByLabel('Category').fill('')
  await click('Save changes')
  await click('Back')
  await page.getByLabel('Category').selectOption({ label: 'Uncategorized' })
  await expect(names).toHaveText(['Tea', 'Apple'])
})

test('French sales report, prior periods, current price, archived sales and reversal', async ({
  page,
  baseURL,
}, info) => {
  const id = randomUUID(),
    sale = randomUUID()
  const send = async (path: string, body: object) =>
    expect((await post(page.request, baseURL!, path, body)).status()).toBe(200)
  await send('stock', {
    mode: 'receive',
    key: id,
    quantity: 8,
    target: { create: { name: 'Café', cents: 350 } },
  })
  await send('stock', {
    mode: 'sell',
    key: sale,
    quantity: 2,
    target: { id, cents: 350, expectedCount: 8 },
  })
  await send('adjust', { kind: 'price', key: randomUUID(), id, cents: 350, count: 6, value: 400 })
  await page.goto('/')
  const stock = page.locator('.dashboard > .metrics dd')
  const totals = page.locator('#sales dd')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const openReport = async () => {
    await expect(page.locator('.dashboard, .backup')).toHaveCount(0)
    await click('Menu du compte')
    await click('Profil et réglages')
    await click('Réglages')
    await page.getByText('Ventes et stock', { exact: true }).click()
  }
  await openReport()
  await expect(stock).toHaveText(['1', '6', '24,00 €'])
  await expect(totals).toHaveText(['1', '2', '7,00 €'])
  for (const period of ['Jour', 'Semaine', 'Mois']) {
    await click(period)
    await expect(totals).toHaveText(['1', '2', '7,00 €'])
    await click('Période précédente')
    await expect(totals).toHaveText(['0', '0', '0,00 €'])
    await click('Période suivante')
    await expect(page.getByRole('button', { name: 'Période suivante' })).toBeDisabled()
  }
  await click('Semaine')
  await page.locator('.reports').screenshot({
    path: '.cache/' + info.project.name + '-sales-fr.png',
    animations: 'disabled',
  })
  await page.evaluate(() => (document.documentElement.style.fontSize = '20px'))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await send('reference', { id, version: 0, archived: true })
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(stock).toHaveText(['0', '0', '0,00 €'])
  await expect(totals).toHaveText(['1', '2', '7,00 €'])
  await send('reference', { id, version: 1, archived: false })
  await send('adjust', {
    kind: 'reverse',
    key: randomUUID(),
    id,
    count: 6,
    cents: 400,
    original: sale,
    reason: 'Mistake',
  })
  await page.reload()
  await openReport()
  await expect(stock).toHaveText(['1', '8', '32,00 €'])
  await expect(totals).toHaveText(['0', '0', '0,00 €'])
})

test('staff and managers keep product access without admin reports in their settings', async ({
  page,
  baseURL,
  browser,
}) => {
  const id = randomUUID()
  await post(page.request, baseURL!, 'stock', {
    mode: 'receive',
    key: id,
    quantity: 3,
    target: { create: { name: 'Tea', cents: 200 } },
  })
  await post(page.request, baseURL!, 'stock', {
    mode: 'sell',
    key: randomUUID(),
    quantity: 1,
    target: { id, cents: 200, expectedCount: 3 },
  })
  const headers = { 'X-Inventory-View': 'compact' }
  const admin = await (await page.request.get('/api/inventory', { headers })).json()
  expect(admin.items[0].salesDays).toMatchObject([{ sales: 1, units: '1', cents: '200' }])
  for (const role of ['staff', 'manager']) {
    const account = user(role)
    expect(
      (await post(page.request, baseURL!, 'team', { action: 'add', ...account, role })).status(),
    ).toBe(200)
    const member = await browser.newPage({ baseURL })
    try {
      expect((await post(member.request, baseURL!, 'login', account)).status()).toBe(200)
      for (const scope of [headers, { ...headers, 'X-Inventory-Revision': '0' }]) {
        const data = await (await member.request.get('/api/inventory', { headers: scope })).json()
        expect((data.items ?? data.updates)[0].salesDays).toEqual([])
      }
      await member.goto('/')
      await switchHomeToEnglish(member)
      await expect(member.locator('.product b')).toHaveText('2')
      await expect(member.locator('.dashboard, .backup')).toHaveCount(0)
      await openAccount(member)
      await expect(member.getByText('Change my password')).toBeVisible()
      await expect(member.locator('.reports,.dashboard,.backup')).toHaveCount(0)
    } finally {
      await member.close()
    }
  }
})
