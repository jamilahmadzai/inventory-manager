import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { test, expect, post, user, openAccount, switchHomeToEnglish } from './local.ts'

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
async function seed(page: Page, url: string) {
  const key = randomUUID()
  const res = await post(page.request, url, 'stock', {
    key,
    mode: 'receive',
    quantity: 10,
    target: { create: { name: 'Coffee', cents: 350 } },
  })
  expect(res.status()).toBe(200)
  return key
}
async function sale(page: Page) {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await page.locator('.product').click()
  await button(page, 'Sell').click()
}
async function balance(page: Page) {
  const { items } = await (await page.request.get('/api/inventory')).json()
  return [items[0].count, items[0].history.length]
}

test('failed first sync has a retry, invalid refresh keeps the last stock, retry loads missed changes', async ({
  page,
  baseURL,
}, info) => {
  const id = await seed(page, baseURL!)
  await page.route('**/api/inventory', (route) => route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('Inventaire non chargé')
  await expect(page.locator('.skeleton,.empty,.dashboard')).toHaveCount(0)
  await switchHomeToEnglish(page)
  await page.unroute('**/api/inventory')
  await button(page, 'Retry').click()
  await expect(page.locator('.product b')).toHaveText('10')
  await expect(page.getByText(/Last sync/)).toBeHidden()
  await button(page, 'Account menu').click()
  await expect(page.getByText(/Last sync/)).toBeVisible()
  await page.route('**/api/inventory', (route) => route.fulfill({ json: { updates: [null] } }))
  await button(page, 'Refresh').click()
  await expect(page.getByRole('alert')).toContainText('Changes paused')
  await expect(page.locator('.product b')).toHaveText('10')
  await expect(button(page, 'Sell')).toBeDisabled()
  await page.screenshot({
    path: '.cache/' + info.project.name + '-sync-error.png',
    animations: 'disabled',
  })
  await post(page.request, baseURL!, 'stock', {
    mode: 'sell',
    key: randomUUID(),
    quantity: 2,
    target: { id, cents: 350, expectedCount: 10 },
  })
  await page.unroute('**/api/inventory')
  await button(page, 'Retry').click()
  await expect(page.locator('.product b')).toHaveText('8')
  await expect(button(page, 'Sell')).toBeEnabled()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('blocked storage stays read-only and a quota failure keeps the draft without committing', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await page.addInitScript(() => {
    const original = window.localStorage
    Object.assign(window, {
      allowStorage: () =>
        Object.defineProperty(window, 'localStorage', { configurable: true, value: original }),
    })
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Denied', 'SecurityError')
      },
    })
  })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await expect(page.getByRole('alert')).toContainText('Browser storage unavailable')
  await expect(page.locator('.product b')).toHaveText('10')
  await expect(button(page, 'Sell')).toBeDisabled()
  await page.evaluate(() => (window as Window & { allowStorage?: () => void }).allowStorage!())
  await button(page, 'Check storage').click()
  await page.locator('.product').click()
  await button(page, 'Sell').click()
  await page.getByLabel('Quantity').fill('2')
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem
    Object.assign(window, {
      freeSpace: () => {
        Storage.prototype.setItem = setItem
      },
    })
    Object.defineProperty(Storage.prototype, 'setItem', {
      value: () => {
        throw new DOMException('Full', 'QuotaExceededError')
      },
      configurable: true,
      writable: true,
    })
  })
  let commits = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/commit')) commits++
  })
  await button(page, /Sell 2 units/).click()
  await expect(page.getByRole('alert')).toContainText('Stock unchanged')
  expect(commits).toBe(0)
  await expect(page.getByLabel('Quantity')).toHaveValue('2')
  expect(await balance(page)).toEqual([10, 1])
  await page.evaluate(() => (window as Window & { freeSpace?: () => void }).freeSpace!())
  await button(page, /Sell 2 units/).click()
  await expect(page.locator('.product b')).toHaveText('8')
  expect(commits).toBe(1)
})

test('ambiguous commit errors keep the key and an invalid recovery reply can be checked safely', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await sale(page)
  let key = ''
  let commits = 0
  await page.route('**/api/commit', async (route) => {
    commits++
    key = route.request().postDataJSON().key
    expect((await route.fetch()).ok()).toBe(true)
    await route.fulfill({ status: 408, json: { error: 'timeout' } })
  })
  await page.route('**/api/recovery', (route) => route.fulfill({ json: { state: 'unexpected' } }))
  await button(page, /Sell 1 unit/).click()
  await expect(page.getByRole('alert')).toContainText('Save unconfirmed')
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain(key)
  await page.unroute('**/api/recovery')
  await button(page, 'Check again').click()
  await expect(page.getByRole('status')).toContainText('9 in stock')
  expect(await balance(page)).toEqual([9, 2])
  expect(commits).toBe(1)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(key)
})

test('session expiry during a save clears private details and the same account recovers once', async ({
  page,
  baseURL,
}) => {
  const url = baseURL!
  await seed(page, url)
  const member = user('operator')
  await post(page.request, url, 'team', { action: 'add', ...member, role: 'staff' })
  await post(page.request, url, 'login', member)
  await sale(page)
  const keys: string[] = []
  await page.route('**/api/commit', async (route) => {
    keys.push(route.request().postDataJSON().key)
    if (keys.length === 1) await post(page.request, url, 'logout', {})
    await route.continue()
  })
  await button(page, /Sell 1 unit/).click()
  await expect(page.getByRole('alert')).toContainText('Session ended')
  await expect(page.getByText(/Coffee/)).toHaveCount(0)
  await page.getByLabel('Username').fill(member.name)
  await page.getByLabel('Password', { exact: true }).fill(member.password)
  await button(page, 'Sign in').click()
  await expect(page.getByRole('heading', { name: 'Coffee' })).toBeVisible()
  await button(page, 'Retry save').evaluate((el) => {
    const retry = el as HTMLButtonElement
    retry.click()
    retry.click()
  })
  await expect(page.locator('.product b')).toHaveText('9')
  expect(keys).toEqual([keys[0], keys[0]])
  expect(await balance(page)).toEqual([9, 2])
})

test('unreachable application bundle has a reload path and team load errors are retryable', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await page.route('**/assets/main-*.js', (route) => route.abort())
  await page.goto('/')
  await expect(button(page, 'Recharger l’application')).toBeVisible()
  await page.unroute('**/assets/main-*.js')
  await button(page, 'Recharger l’application').click()
  await switchHomeToEnglish(page)
  await expect(page.locator('.product b')).toHaveText('10')
  await post(page.request, baseURL!, 'team', { action: 'add', ...user('operator'), role: 'staff' })
  await page.route('**/api/team', (route) => route.abort(), { times: 1 })
  await openAccount(page)
  await expect(page.getByRole('alert')).toContainText('Could not load')
  await button(page, 'Retry').click()
  await expect(page.getByText('operator · Staff')).toBeVisible()
})

test('startup is recoverable if the initial script fails or the session service is offline', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  await page.route('**/assets/index-*.js', (route) => route.abort(), { times: 1 })
  await page.goto('/')
  const reload = page.getByRole('link', { name: /Reload/ })
  await expect(reload).toBeVisible()
  await page.route('**/api/session', (route) => route.abort(), { times: 1 })
  await reload.click()
  await expect(page.getByRole('alert')).toContainText('Serveur indisponible')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(page.locator('.product b')).toHaveText('10')
})

test('an expired response from a previous session cannot sign the next account out', async ({
  page,
  baseURL,
}) => {
  await seed(page, baseURL!)
  const second = user('second')
  await post(page.request, baseURL!, 'team', { action: 'add', ...second, role: 'staff' })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await expect(page.locator('.product b')).toHaveText('10')
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/inventory',
    async (route) => {
      await gate
      await route.fulfill({ status: 401, json: { error: 'login' } })
    },
    { times: 1 },
  )
  const started = page.waitForRequest('**/api/inventory')
  await button(page, 'Account menu').click()
  await button(page, 'Refresh').click()
  await started
  await button(page, 'Account menu').click()
  await button(page, 'Sign out').click()
  await page.getByLabel('Username').fill(second.name)
  await page.getByLabel('Password', { exact: true }).fill(second.password)
  await button(page, 'Sign in').click()
  await expect(page.locator('.product b')).toHaveText('10')
  const expired = page.waitForResponse((r) => r.status() === 401)
  release()
  await expired
  await button(page, 'Account menu').click()
  await button(page, 'Refresh').click()
  await button(page, 'Account menu').click()
  await expect(button(page, 'Refresh')).toBeEnabled()
  await expect(page.getByText('second', { exact: true })).toBeVisible()
})

test('automatic recovery rechecks a pending sale but never resubmits it', async ({ page, baseURL }) => {
  await page.clock.install()
  await seed(page, baseURL!)
  await sale(page)
  let attempts = 0
  await page.route('**/api/commit', (route) => {
    attempts++
    return route.abort()
  })
  await page.route('**/api/recovery', (route) => route.abort(), { times: 1 })
  await button(page, /Sell 1 unit/).click()
  await expect(page.getByRole('alert')).toContainText('Save unconfirmed')
  await page.clock.fastForward(11000)
  await expect(button(page, 'Retry save')).toBeEnabled()
  await page.clock.fastForward(30000)
  expect(attempts).toBe(1)
  await button(page, 'Discard request').click()
  await button(page, 'Return to inventory').click()
  expect(await balance(page)).toEqual([10, 1])
})
