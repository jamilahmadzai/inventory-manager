import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { test, expect, post, switchHomeToEnglish, uploadPhoto, user } from './local.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const click = (page: Page, name: string) => button(page, name).click()
const search = (page: Page) => page.getByLabel('Name or code')
const stock = async (page: Page) => (await (await page.request.get('/api/inventory')).json()).items
async function seed(page: Page, url: string) {
  const key = randomUUID()
  const create = {
    name: 'Café 250 g',
    cents: 350,
    code: 'BEAN-1',
    carton: { code: 'BOX-12', units: 12 },
  }
  expect(
    (
      await post(page.request, url, 'stock', { mode: 'receive', key, quantity: 12, target: { create } })
    ).status(),
  ).toBe(200)
  return key
}
async function open(page: Page) {
  await page.goto('/')
  await switchHomeToEnglish(page)
}

test('search by name, accents, partial code or case, with safe Enter and no case sales', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await post(page.request, baseURL!, 'stock', {
    mode: 'receive',
    key: randomUUID(),
    quantity: 2,
    target: { create: { name: 'Café 500 g', cents: 500 } },
  })
  await open(page)
  const rows = page.locator('.product')
  await page.getByLabel('Search').fill('cafe')
  await expect(rows).toHaveCount(2)
  await page.getByLabel('Search').fill('BOX-')
  await expect(rows).toHaveCount(1)
  await click(page, 'Add')
  for (const q of ['Cafe', 'Unknown item']) {
    await search(page).fill(q)
    await search(page).press('Enter')
    await expect(search(page)).toHaveValue(q)
    await expect(page.getByLabel('Product name')).toHaveCount(0)
  }
  // A new unit code can be a prefix of a different product's case code.
  await search(page).fill('BOX-1')
  await search(page).press('Enter')
  await expect(search(page)).toHaveValue('BOX-1')
  await click(page, 'Use as code')
  await expect(page.locator('.code')).toHaveText('BOX-1')
  await expect(page.getByLabel('Product name')).toBeVisible()
  await click(page, 'Back')
  await click(page, 'Add')
  await search(page).fill('cafe 250 G')
  await search(page).press('Enter')
  await expect(page.getByLabel('Units received')).toBeVisible()
  await click(page, 'Back')
  await click(page, 'Add')
  await search(page).fill('BOX-')
  await expect(rows).toHaveCount(1)
  await search(page).fill('BOX-12')
  await rows.click()
  await expect(page.getByLabel('Cases received')).toBeVisible()
  await click(page, 'Back')
  await click(page, 'Sell')
  await search(page).fill('BOX-12')
  await search(page).press('Enter')
  await expect(page.getByRole('alert')).toContainText('Case code')
  await search(page).fill('Cafe 500')
  await search(page).press('Enter')
  await expect(page.locator('.balance b')).toHaveText('1')
})

test('None of these keeps the reference photo through creation and reload', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await open(page)
  await click(page, 'Add')
  await uploadPhoto(page)
  await click(page, 'None of these')
  const src = await page.locator('.review img').getAttribute('src')
  await click(page, 'New product')
  await expect(page.locator('.hero img')).toHaveAttribute('src', src!)
  await page.getByLabel('Product name').fill('Oil')
  await page.getByLabel('Units received').fill('3')
  await page.getByLabel('Unit price (€)').fill('6,50')
  await click(page, 'Add 3 units')
  await expect(page.getByRole('status')).toContainText('Oil')
  await page.reload()
  await page.locator('.product').filter({ hasText: 'Oil' }).click()
  await page.locator('.hero img').evaluate((img: HTMLImageElement) => img.decode())
  await expect(page.locator('.movement')).toHaveCount(1)
})

test('catalogue edits, shared-code repair, archive and restore preserve stock and history', async ({
  page,
  baseURL,
}, info) => {
  const url = baseURL!
  const id = await seed(page, url)
  await open(page)
  await page.locator('.product').click()
  await page.locator('.manage-product summary').click()
  await click(page, 'Edit product')
  await page.getByLabel('Product name').fill('Café 275 g')
  await expect(page.locator('details')).toHaveCount(0)
  await expect(page.getByText('Case code and size')).toHaveCount(0)
  await page.getByLabel('Individual code').fill('BOX-12')
  await expect(button(page, 'Save changes')).toBeDisabled()
  await page.getByLabel('Individual code').fill('BEAN-2')
  await expect(page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).resolves.toBe(
    true,
  )
  await page.screenshot({ path: '.cache/' + info.project.name + '-catalogue.png', fullPage: true })
  await click(page, 'Save changes')
  await expect(page.getByText('Case × 12 · BOX-12')).toBeVisible()
  await page.locator('.manage-product summary').click()
  await click(page, 'Edit product')
  await page.getByRole('checkbox').check()
  await click(page, 'Save changes')
  await page.locator('.manage-product summary').click()
  await click(page, 'Edit product')
  await click(page, 'Unblock · BEAN-2')
  await page.getByLabel('Individual code').fill('BEAN-2')
  await click(page, 'Save changes')
  await expect(page.getByText('Code · BEAN-2')).toBeVisible()
  page.once('dialog', (d) => d.accept())
  await page.locator('.manage-product summary').click()
  await click(page, 'Archive product')
  await expect(button(page, 'Sell')).toHaveCount(0)
  await expect(page.locator('.movement')).toHaveCount(1)
  await page.reload()
  await expect(button(page, 'Archived products (1)')).toBeVisible()
  await expect(page.locator('.product')).toHaveCount(0)
  await expect(button(page, 'Sell')).toBeDisabled()
  await click(page, 'Add')
  await search(page).fill('BOX-12')
  await search(page).press('Enter')
  await expect(page.getByRole('alert')).toContainText('Archived')
  await click(page, 'Back')
  const [archived] = await stock(page)
  expect(archived).toMatchObject({
    name: 'Café 275 g',
    archived: true,
    count: 12,
    cents: 350,
    carton: { code: 'BOX-12', units: 12 },
  })
  expect(
    (
      await post(page.request, url, 'adjust', {
        id,
        kind: 'price',
        key: randomUUID(),
        count: 12,
        cents: 350,
        value: 360,
      })
    ).status(),
  ).toBe(409)
  await click(page, 'Archived products (1)')
  await page.locator('.product').click()
  await click(page, 'Restore product')
  await expect(button(page, 'Sell')).toBeEnabled()
  await click(page, 'Back')
  await click(page, 'Add')
  await search(page).fill('BOX-12')
  await search(page).press('Enter')
  await page.getByLabel('Cases received').fill('2')
  await click(page, 'Add 24 units')
  await expect(page.locator('.product b')).toHaveText('36')
  expect((await stock(page))[0].history).toHaveLength(2)
})

test('long histories keep actions in view and both Back controls protect drafts and return to the product', async ({
  page,
  baseURL,
}, info) => {
  const id = await seed(page, baseURL!)
  for (let i = 0; i < 100; i++) {
    const response = await post(page.request, baseURL!, 'stock', {
      mode: 'receive',
      key: randomUUID(),
      quantity: 1,
      target: { id, cents: 350, expectedCount: 12 + i },
    })
    expect(response.status()).toBe(200)
  }
  const compact = await page.request.get('/api/inventory', {
    headers: { 'X-Inventory-View': 'compact' },
  })
  expect((await compact.json()).items[0].history).toHaveLength(1)
  expect((await compact.body()).length).toBeLessThan(1500)
  await open(page)
  await page.route('**/api/history/**', (route) => route.abort(), { times: 1 })
  await page.locator('.product').click()
  await expect(page.getByRole('alert')).toContainText('History unavailable')
  await click(page, 'Retry')
  await expect(page.locator('.movement')).toHaveCount(50)
  await expect(button(page, 'Sell')).toBeInViewport()
  await click(page, 'Older movements')
  await expect(page.locator('.movement b').first()).toHaveText('62')
  await click(page, 'Older movements')
  await expect(page.locator('.movement b')).toHaveText(['12'])
  await page.locator('.movement-summary').click()
  await click(page, 'Reverse delivery')
  await page.getByLabel('Reason for reversal').fill('Wrong delivery')
  await page.getByRole('button', { name: /Confirm reversal/ }).click()
  await expect(page.getByRole('status')).toHaveText('Reversal saved')
  await page.locator('.movement-summary').first().click()
  await click(page, 'View original')
  await expect(page.locator('.movement b')).toHaveText(['12'])
  await expect(button(page, 'Reverse delivery')).toHaveCount(0)
  await click(page, 'Reversed · View details')
  await expect(page.locator('.movement').first()).toContainText('Wrong delivery')
  await click(page, 'Older movements')
  await expect(page.locator('.movement b').first()).toHaveText('63')
  await click(page, 'Older movements')
  await expect(page.locator('.movement b')).toHaveText(['13', '12'])
  await click(page, 'Previous page')
  await expect(page.locator('.movement b').first()).toHaveText('63')
  await page.evaluate(() => window.scrollTo(0, 8000))
  await expect(button(page, 'Add')).toBeInViewport()
  await expect(button(page, 'Sell')).toBeInViewport()
  await page.screenshot({ path: '.cache/' + info.project.name + '-long-history.png' })
  await click(page, 'Sell')
  await click(page, 'Increase')
  page.once('dialog', (d) => d.dismiss())
  await click(page, 'Back')
  await expect(page.getByLabel('Quantity')).toHaveValue('2')
  page.once('dialog', (d) => d.dismiss())
  await page.goBack()
  await expect(page.getByLabel('Quantity')).toHaveValue('2')
  page.once('dialog', (d) => d.accept())
  await page.goBack()
  await expect(page.locator('.movement')).toHaveCount(50)
  await click(page, 'Add')
  await click(page, 'Back')
  await expect(page.locator('.movement')).toHaveCount(50)
  await page.locator('.manage-product summary').click()
  await click(page, 'Edit product')
  await page.getByLabel('Product name').fill('Draft')
  page.once('dialog', (d) => d.dismiss())
  await click(page, 'Back')
  await expect(page.getByLabel('Product name')).toHaveValue('Draft')
  expect((await stock(page))[0].count).toBe(100)
})

test('adding a scanned product has no optional case setup and can discard a generic unit label', async ({
  page,
}) => {
  await open(page)
  await click(page, 'Add')
  await page.locator('input[type=file]').setInputFiles('tests/samples/bottle.png')
  await expect(page.locator('.code')).toHaveText('0200000000011')
  await expect(page.locator('details, input[type=file]')).toHaveCount(0)
  await expect(page.getByText(/case code|units per case|optional/i)).toHaveCount(0)
  await click(page, 'Remove code')
  await page.getByLabel('Product name').fill('Bottle')
  await page.getByLabel('Units received').fill('10')
  await page.getByLabel('Unit price (€)').fill('3')
  await click(page, 'Add 10 units')
  await expect(page.locator('.product b')).toHaveText('10')
  const [item] = await stock(page)
  expect(item.code).toBeUndefined()
  expect(item.carton).toBeUndefined()
  await page.locator('.product').click()
  await click(page, 'Add')
  await expect(page.getByLabel('Units received')).toBeVisible()
  await expect(page.locator('summary, input[type=file]')).toHaveCount(0)
})

test('catalogue edits require an admin or manager on the server', async ({ page, baseURL, browser }) => {
  const url = baseURL!
  const id = await seed(page, url)
  const member = user('operator')
  const other = await browser.newPage({ baseURL: url })
  try {
    const members = await (
      await post(page.request, url, 'team', { action: 'add', role: 'staff', ...member })
    ).json()
    expect((await post(other.request, url, 'login', member)).status()).toBe(200)
    const edit = (body: object) => post(other.request, url, 'reference', { id, version: 0, ...body })
    for (const body of [
      { name: 'Test' },
      { labelName: 'New label' },
      { linkCode: null },
      { carton: null },
      { archived: true },
      { unblockCode: 'BEAN-1' },
    ])
      expect((await edit(body)).status()).toBe(403)
    const staff = members.find((u: { name: string }) => u.name === member.name)
    expect(
      (
        await post(page.request, url, 'team', { action: 'role', role: 'manager', id: staff.id })
      ).status(),
    ).toBe(200)
    expect((await edit({ name: 'Arabica' })).status()).toBe(200)
    expect((await edit({ name: 'Another edit' })).status()).toBe(409)
  } finally {
    await other.close()
  }
})

test('long catalogue restores position and offers creation before the list', async ({
  page,
  baseURL,
}, info) => {
  for (let i = 0; i < 24; i++) {
    expect(
      (
        await post(page.request, baseURL!, 'stock', {
          mode: 'receive',
          key: randomUUID(),
          quantity: 5,
          target: { create: { name: 'Coffee ' + i, cents: 150 } },
        })
      ).status(),
    ).toBe(200)
  }
  await open(page)
  const row = page.locator('.product').nth(15)
  for (const back of [() => click(page, 'Back'), () => page.goBack()]) {
    await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await expect(row).toBeInViewport()
    // Tap directly so locator auto-scrolling cannot move the list before selection.
    const box = (await row.boundingBox())!
    const y = await page.evaluate(() => window.scrollY)
    expect(y).toBeGreaterThan(500)
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect(button(page, 'Bulk remove')).toBeHidden()
    await expect(page.getByText('Manage product')).toBeVisible()
    await back()
    await expect(row).toBeInViewport()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
  }
  await click(page, 'Add')
  await expect(button(page, 'New product')).toBeInViewport()
  await page.screenshot({ path: '.cache/' + info.project.name + '-add-list.png' })
  await click(page, 'Back')
  await page.getByLabel('Search').fill('Organic milk')
  await click(page, 'Add')
  await expect(search(page)).toHaveValue('Organic milk')
  await expect(page.getByText('No products found.')).toBeVisible()
  await click(page, 'New product')
  await expect(page.getByLabel('Product name')).toHaveValue('Organic milk')
})

test('failed photo replacement keeps the last image alongside an unmatched name', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await open(page)
  for (const mode of ['Sell', 'Add']) {
    await click(page, mode)
    await uploadPhoto(page)
    const previous = await page.locator('.review img').getAttribute('src')
    await page
      .locator('input[type=file]')
      .setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('bad') })
    await expect(page.getByRole('alert')).toContainText('Cannot read')
    await expect(page.locator('.review img')).toHaveAttribute('src', previous!)
    await search(page).fill('Milk 1 L')
    await expect(page.getByText('No products found.')).toBeVisible()
    if (mode === 'Sell') await click(page, 'Back')
    else {
      await click(page, 'New product')
      await expect(page.getByLabel('Product name')).toHaveValue('Milk 1 L')
      await expect(page.locator('.hero img')).toHaveAttribute('src', previous!)
    }
  }
})
