import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { test, expect, post, user, switchHomeToEnglish, openAccount } from './local.ts'

const click = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' }).click()
const manifest = '/manifest.webmanifest'
const files = [
  manifest,
  '/inventory-180.png',
  '/inventory-192.png',
  '/inventory-512.png',
  '/inventory-maskable.png',
  '/inventory.svg',
]
const receipt = (name: string) => ({
  key: randomUUID(),
  mode: 'receive',
  target: { create: { name, cents: 650 } },
  quantity: 120,
})
test('installation metadata stays private through sign in, launch, revocation and sign out', async ({
  page,
  browser,
  baseURL,
  browserName,
}, info) => {
  const url = baseURL!
  const account = user('helper')
  const team = await (
    await post(page.request, url, 'team', { action: 'add', role: 'staff', ...account })
  ).json()
  const member = team.find((u: { name: string }) => u.name === account.name)
  const phone = await browser.newPage({
    baseURL: url,
    viewport: page.viewportSize()!,
    isMobile: true,
    hasTouch: true,
  })
  try {
    const blocked = async () => {
      await expect(phone.getByRole('button', { name: 'Sign in' })).toBeVisible()
      await expect(phone.locator('link[rel=manifest],link[rel=apple-touch-icon]')).toHaveCount(0)
      for (const path of files) expect((await phone.request.get(path)).status()).toBe(401)
    }
    await phone.goto('/')
    await click(phone, 'Switch to English')
    await blocked()
    await phone.getByLabel('Username').fill(account.name)
    await phone.getByLabel('Password', { exact: true }).fill(account.password)
    await click(phone, 'Sign in')
    const link = phone.locator('link[rel=manifest]')
    await expect(link).toHaveAttribute('crossorigin', 'use-credentials')
    await expect(link).toHaveAttribute('href', manifest)
    const response = await phone.request.get(manifest)
    expect(response.headers()['cache-control']).toContain('no-store')
    expect(response.headers()['content-type']).toContain('application/manifest+json')
    const data = await response.json()
    expect(data).toMatchObject({
      name: 'Pamir Inventory',
      short_name: 'Pamir Inventory',
      id: '/',
      start_url: '/',
      scope: '/',
      display: 'standalone',
    })
    expect(data.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual([
      '192x192',
      '512x512',
      '512x512',
    ])
    expect(data.icons[2].purpose).toBe('maskable')
    const apple = await phone.locator('link[rel=apple-touch-icon]').getAttribute('href')
    for (const icon of [...data.icons, { src: apple, sizes: '180x180' }]) {
      const img = await phone.request.get(icon.src)
      expect(img.headers()['content-type']).toBe('image/png')
      const bytes = await img.body()
      expect(bytes.readUInt32BE(16) + 'x' + bytes.readUInt32BE(20)).toBe(icon.sizes)
    }
    if (browserName === 'chromium') {
      const client = await phone.context().newCDPSession(phone)
      const parsed = await client.send('Page.getAppManifest')
      expect(parsed.errors).toHaveLength(0)
      expect(JSON.parse(parsed.data!)).toEqual(data)
      const checks = await client.send('Page.getInstallabilityErrors')
      expect(checks.installabilityErrors).toEqual([])
      await client.detach()
    }
    await phone.goto(data.start_url)
    await expect(phone.getByText('Your first delivery')).toBeVisible()
    await openAccount(phone)
    await phone.getByText('Install on phone').click()
    await expect(phone.locator('.install')).toContainText('Add to Home Screen')
    await expect(phone.locator('.install')).toContainText('Install and create shortcut')
    await phone.locator('.install').screenshot({ path: '.cache/' + info.project.name + '-install.png' })
    await click(phone, 'Passer en français')
    await expect(phone.locator('.install')).toContainText('Sur l’écran d’accueil')
    await expect(phone.locator('.install')).toContainText('Installer et créer un raccourci')
    for (const width of [320, 390, 430]) {
      await phone.setViewportSize({ width, height: 720 })
      await phone.evaluate(() => (document.documentElement.style.fontSize = '20px'))
      expect(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await click(phone, 'Switch to English')
    // Simulate the single-use platform event only. No native installation occurs here.
    await phone.evaluate(() => {
      const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
        prompt: async () => {
          window.dispatchEvent(new Event('appinstalled'))
        },
      })
      window.dispatchEvent(event)
    })
    await click(phone, 'Install on this device')
    await expect(phone.locator('.install')).toHaveCount(0)
    await post(page.request, url, 'team', { action: 'active', id: member.id, active: false })
    await phone.evaluate(() => window.dispatchEvent(new Event('focus')))
    await blocked()
    await phone.goto(data.start_url)
    await blocked()
    await page.goto('/')
    await switchHomeToEnglish(page)
    await openAccount(page)
    await click(page, 'Sign out')
    await expect(page.locator('link[rel=manifest]')).toHaveCount(0)
    expect((await page.request.get(manifest)).status()).toBe(401)
  } finally {
    await phone.close()
  }
})

test('camera denial keeps stock unchanged and a temporary outage blocks new writes', async ({
  page,
  baseURL,
}) => {
  await post(page.request, baseURL!, 'stock', receipt('Coffee'))
  await page.goto('/')
  await switchHomeToEnglish(page)
  await click(page, 'Sell')
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) },
    }),
  )
  await click(page, 'Scan a code')
  await expect(page.getByRole('alert')).toContainText('Camera unavailable')
  await expect(page.getByRole('button', { name: 'Choose photo' })).toBeEnabled()
  await click(page, 'Back')
  await page.route('**/api/inventory', (route) =>
    route.fulfill({ status: 503, contentType: 'text/html', body: 'Unavailable' }),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('alert')).toContainText('Offline')
  await expect(page.locator('.product b')).toHaveText('120')
  await expect(page.getByRole('button', { name: 'Sell', exact: true })).toBeDisabled()
  await page.unroute('**/api/inventory')
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.getByRole('button', { name: 'Sell', exact: true })).toBeEnabled()
  await expect(page.locator('.product b')).toHaveText('120')
})
test('changed product sync includes missed updates, reference edits and no extra products', async ({
  page,
  baseURL,
}) => {
  const url = baseURL!
  const request = page.request
  const send = async (path: string, data: object) => {
    const response = await post(request, url, path, data)
    expect(response.status()).toBe(200)
    return response.json()
  }
  const products = Array.from({ length: 40 }, (_, i) => receipt('Oil ' + i))
  for (const item of products) await send('stock', item)
  const read = async (revision: string) =>
    request.get('/api/inventory', { headers: { 'X-Inventory-Revision': revision } })
  const initial = await (await request.get('/api/inventory')).json()
  const same = await read(initial.revision)
  expect(await same.json()).toEqual({
    revision: initial.revision,
    user: initial.user,
    name: initial.name,
  })
  await page.goto('/')
  await expect(page.locator('.product')).toHaveCount(40)
  const id = products[0].key
  const sale = {
    key: randomUUID(),
    mode: 'sell',
    target: { id, cents: 650, expectedCount: 120 },
    quantity: 1,
  }
  await send('prepare', sale)
  const commit = await request.post('/api/commit', {
    headers: { Origin: url, 'X-Inventory-Revision': initial.revision },
    data: { key: sale.key },
  })
  expect((await commit.json()).updates).toHaveLength(1)
  const changed = await read(initial.revision)
  const full = await request.get('/api/inventory')
  const result = await changed.json()
  expect(result.updates).toEqual([(await full.json()).items[0]])
  const bytes = async (response: typeof full) => (await response.body()).length
  console.log(
    'Response bytes for 40 products, one change, unchanged:',
    await bytes(full),
    await bytes(changed),
    await bytes(same),
  )
  expect(await bytes(changed)).toBeLessThan((await bytes(full)) / 10)
  await send('reference', { id: products[1].key, version: 0, linkCode: 'OIL-1' })
  await send('stock', receipt('New item'))
  const combined = await (await read(initial.revision)).json()
  expect(combined.updates.map((p: { name: string }) => p.name)).toEqual(['New item', 'Oil 1', 'Oil 0'])
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(page.locator('.product')).toHaveCount(41)
  await expect(page.locator('.product').filter({ hasText: 'Oil 0' }).locator('b')).toHaveText('119')
  await page.getByLabel('Rechercher').fill('OIL-1')
  await expect(page.locator('.product strong')).toHaveText('Oil 1')
  await send('settings', { name: 'Updated shop' })
  const settings = await (await read(combined.revision)).json()
  expect(settings.updates).toEqual([])
  expect(settings.name).toBe('Updated shop')
  expect((await (await read('999999999')).json()).items).toHaveLength(41)
})
