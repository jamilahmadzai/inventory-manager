import {
  click,
  trial as test,
  expect,
  post,
  user,
  uploadPhoto,
  switchHomeToEnglish,
  openAccount,
} from './local.ts'
import type { Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { readdirSync } from 'node:fs'

const english = async (p: Page) => {
  await p.goto('/')
  await click(p, 'Switch to English')
}
const signIn = async (page: Page, account: ReturnType<typeof user>, first = false) => {
  await english(page)
  await page.getByLabel('Username').fill(account.name)
  await page.getByLabel('Password', { exact: true }).fill(account.password)
  await click(page, first ? 'Create Admin account' : 'Sign in')
  await expect(page.getByRole('heading', { name: 'Inventory', exact: true })).toBeVisible()
}
const receipt = (name: string) => ({
  mode: 'receive',
  key: randomUUID(),
  target: { create: { name, cents: 650 } },
  quantity: 120,
})

test('Staff sale updates Admin, Manager and Staff, with restricted changes and a named history', async ({
  page: admin,
  browser,
  baseURL,
}, info) => {
  test.setTimeout(55000)
  const url = baseURL!
  const account = user('admin')
  const operator = user('sam')
  const manager = user('jules')
  const staff = await browser.newPage({ baseURL: url, viewport: { width: 390, height: 844 } })
  const supervisor = await browser.newPage({ baseURL: url, viewport: { width: 390, height: 844 } })
  try {
    await signIn(admin, account, true)
    await openAccount(admin)
    await admin.getByText('Add team member', { exact: true }).click()
    for (const [person, role] of [
      [operator, 'staff'],
      [manager, 'manager'],
    ] as const) {
      await admin.getByLabel('Username').fill(person.name)
      await admin.getByLabel('Password', { exact: true }).fill(person.password)
      await expect(admin.getByRole('radio', { name: 'Staff' })).toBeChecked()
      await admin.getByRole('radio', { name: role }).check()
      await click(admin, 'Create account')
      await expect(admin.locator('summary').filter({ hasText: person.name })).toBeVisible()
    }
    await admin.getByText('Add team member', { exact: true }).click()
    await click(admin, 'Settings')
    await admin.locator('summary').filter({ hasText: 'Shop name' }).click()
    await admin.getByLabel('Shop name').fill('Test Market')
    await click(admin, 'Save settings')
    await expect(admin.getByRole('status')).toContainText('Saved')
    await admin.screenshot({ path: '.cache/' + info.project.name + '-team.png', fullPage: true })
    await click(admin, 'Back')
    await signIn(staff, operator)
    await signIn(supervisor, manager)
    await expect(staff.getByText(/Test Market/)).toBeVisible()
    await click(staff, 'Add')
    await uploadPhoto(staff)
    await staff.getByLabel('Product name').fill('Oliva 500 ml')
    await staff.getByLabel('Units received').fill('120')
    await staff.getByLabel('Unit price (€)').fill('6.50')
    await click(staff, 'Add 120 units')
    for (const p of [staff, supervisor, admin]) await expect(p.locator('.product b')).toHaveText('120')
    await click(staff, /Oliva/)
    await expect(staff.getByRole('button', { name: 'Price and stock' })).toHaveCount(0)
    await click(staff, 'Sell')
    await staff.getByLabel('Quantity').fill('3')
    await click(staff, /Sell 3 units/)
    for (const p of [staff, admin, supervisor]) await expect(p.locator('.product b')).toHaveText('117')
    await staff.screenshot({ path: '.cache/' + info.project.name + '-staff.png', fullPage: true })
    await click(supervisor, /Oliva/)
    await expect(supervisor.locator('.movement').first()).toContainText('sam')
    await supervisor.locator('.manage-product summary').click()
    await click(supervisor, 'Price and stock')
    await supervisor.getByLabel('New unit price (€)').fill('6.90')
    await click(supervisor, 'Update price')
    await expect(supervisor.locator('.movement').first()).toContainText('€6.50 → €6.90')
    await supervisor.locator('.manage-product summary').click()
    await click(supervisor, 'Price and stock')
    await click(supervisor, 'Stock')
    await supervisor.getByLabel('Actual count').fill('116')
    await expect(supervisor.getByRole('button', { name: 'Confirm correction' })).toBeDisabled()
    await supervisor.getByLabel('Reason for correction').fill('Broken bottle')
    await click(supervisor, 'Confirm correction')
    await expect(supervisor.locator('.movement')).toHaveCount(4)
    await supervisor.locator('.movement-summary').first().click()
    await expect(supervisor.getByText('Reason · Broken bottle')).toBeVisible()
    await supervisor.locator('.movement-summary').nth(2).click()
    await expect(supervisor.locator('.movement').nth(2)).toContainText('€6.50')
    await expect(admin.locator('.product b')).toHaveText('116')
    await expect(staff.locator('.product')).toContainText('€6.90')
    await supervisor.screenshot({ path: '.cache/' + info.project.name + '-manager.png', fullPage: true })
    await openAccount(staff)
    await click(staff, 'Sign out')
    await expect(staff.getByRole('button', { name: 'Sign in' })).toBeVisible()
    await expect(staff.getByText(/Oliva/)).toHaveCount(0)
    expect((await staff.request.get('/api/inventory')).status()).toBe(401)
  } finally {
    await staff.close()
    await supervisor.close()
  }
})

test('private inventory, photos, protected files, active roles and session revocation', async ({
  page,
  browser,
  baseURL,
}) => {
  const url = baseURL!
  const a = page.request
  const p = await browser.newPage({ baseURL: url })
  const b = p.request
  const staff = user('staff')
  const send = (path: string, data: object) => post(b, url, path, data)
  const manage = (data: object) => post(a, url, 'team', data)
  try {
    expect((await post(a, url, 'setup', user('owner'))).status()).toBe(200)
    expect((await send('setup', user('second'))).status()).toBe(403)
    const members = await (await manage({ ...staff, action: 'add', role: 'staff' })).json()
    const { id } = members.find((u: { name: string }) => u.name === 'staff')
    const change = receipt('Sample')
    expect((await post(a, url, 'stock', change)).status()).toBe(200)
    await page.goto('/')
    await click(page, /Sample/)
    await page.locator('.manage-product summary').click()
    await click(page, 'Modifier le produit')
    await uploadPhoto(page)
    await click(page, 'Enregistrer')
    await expect(page.getByText('Fiche mise à jour')).toBeVisible()
    const photo = await page.locator('.hero img').getAttribute('src')
    const js = readdirSync('dist/assets').find(
      (name) => name.startsWith('main-') && name.endsWith('.js'),
    )
    expect(js).toBeTruthy()
    for (const path of ['/api/inventory', '/api/team', photo!, '/assets/' + js]) {
      expect((await b.get(path)).status()).toBe(401)
    }
    expect((await send('stock', receipt('Blocked'))).status()).toBe(401)
    expect((await send('login', staff)).status()).toBe(200)
    expect((await b.get(photo!)).headers()['content-type']).toBe('image/jpeg')
    const target = { id: change.key, count: 120, cents: 650 }
    const adj = { ...target, kind: 'price', key: randomUUID(), value: 730 }
    expect((await send('adjust', adj)).status()).toBe(403)
    expect(
      (
        await send('adjust', {
          ...target,
          kind: 'correction',
          key: randomUUID(),
          value: 90,
          reason: 'test',
        })
      ).status(),
    ).toBe(403)
    expect((await send('stock', { ...receipt('Fake'), role: 'admin' })).status()).toBe(400)
    expect((await send('team', { action: 'role', id, role: 'manager' })).status()).toBe(403)
    expect((await manage({ action: 'role', id, role: 'manager' })).status()).toBe(200)
    expect((await send('adjust', adj)).status()).toBe(200)
    expect((await send('settings', { name: 'Other' })).status()).toBe(403)
    expect((await b.get('/api/team')).status()).toBe(403)
    expect((await manage({ action: 'role', id, role: 'staff' })).status()).toBe(200)
    expect((await send('adjust', { ...adj, key: randomUUID(), cents: 730, value: 500 })).status()).toBe(
      403,
    )
    expect((await manage({ action: 'active', id, active: false })).status()).toBe(200)
    expect((await b.get(photo!)).status()).toBe(401)
    expect((await b.get('/api/inventory')).status()).toBe(401)
    expect((await send('login', staff)).status()).toBe(401)
    await manage({ action: 'active', id, active: true })
    expect((await send('login', staff)).status()).toBe(200)
    const replacement = user('staff')
    await manage({ action: 'reset', id, password: replacement.password })
    expect((await b.get('/api/inventory')).status()).toBe(401)
    expect((await send('login', staff)).status()).toBe(401)
    expect((await send('login', replacement)).status()).toBe(200)
    await manage({ action: 'signout', id })
    expect((await b.get('/api/inventory')).status()).toBe(401)
  } finally {
    await p.close()
  }
})

test('parallel request retries and conflicting sales commit at most once', async ({ page, baseURL }) => {
  const send = (path: string, data: object) => post(page.request, baseURL!, path, data)
  await send('setup', user('admin'))
  const first = receipt('Jar')
  const results = await Promise.all([send('stock', first), send('stock', first)])
  expect(results.map((x) => x.status())).toEqual([200, 200])
  const sale = {
    key: randomUUID(),
    mode: 'sell',
    target: { id: first.key, expectedCount: 120, cents: 650 },
    quantity: 120,
  }
  const both = await Promise.all([send('stock', sale), send('stock', { ...sale, key: randomUUID() })])
  expect(both.map((x) => x.status()).sort()).toEqual([200, 409])
  const data = await (await page.request.get('/api/inventory')).json()
  expect(data.items[0].count).toBe(0)
  expect(data.items[0].history).toHaveLength(2)
  expect(data.items[0].history[0].actor).toBe('admin')
})

test('admin passwords work on first and later employee sign-ins, including after a reset', async ({
  page,
  baseURL,
  browser,
}, info) => {
  const account = user('worker')
  const replacement = user(account.name)
  await post(page.request, baseURL!, 'setup', user('owner'))
  await page.goto('/')
  await switchHomeToEnglish(page)
  await openAccount(page)
  await page.getByText('Add team member', { exact: true }).click()
  const form = page.locator('.add-member form')
  const password = form.getByLabel('Password', { exact: true })
  await form.getByLabel('Username').fill(account.name)
  await password.fill(account.password)
  await expect(password).toHaveAttribute('type', 'password')
  // WebKit uses Option+Tab to include buttons in keyboard navigation.
  await page.keyboard.press(info.project.name === 'webkit' ? 'Alt+Tab' : 'Tab')
  await expect(form.getByRole('button', { name: 'Show password' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(password).toHaveAttribute('type', 'text')
  await expect(password).toHaveValue(account.password)
  await click(page, 'Create account')
  await expect(password).toHaveValue('')
  await expect(password).toHaveAttribute('type', 'password')

  const employee = await browser.newPage({ baseURL, viewport: page.viewportSize(), hasTouch: true })
  try {
    await employee.goto('/')
    const input = employee.getByLabel('Mot de passe', { exact: true })
    await expect(input).toHaveAttribute('type', 'password')
    await employee.screenshot({
      path: '.cache/' + info.project.name + '-password.png',
      animations: 'disabled',
    })
    const loginTwice = async (person: typeof account) => {
      for (let i = 0; i < 2; i++) {
        await employee.getByLabel('Identifiant').fill(person.name)
        await input.fill(person.password)
        await employee.getByRole('button', { name: 'Afficher le mot de passe' }).tap()
        await expect(input).toHaveAttribute('type', 'text')
        await click(employee, 'Masquer le mot de passe')
        await expect(input).toHaveAttribute('type', 'password')
        await expect(input).toHaveValue(person.password)
        await click(employee, 'Se connecter')
        await expect(employee.getByRole('heading', { name: 'Inventaire', exact: true })).toBeVisible()
        await click(employee, 'Menu du compte')
        await click(employee, 'Déconnexion')
        await expect(input).toHaveValue('')
      }
    }
    await loginTwice(account)
    const member = page.locator('details').filter({ hasText: 'worker · Staff' })
    await member.locator('summary').click()
    const reset = member.getByLabel('New password', { exact: true })
    await expect(reset).toHaveValue('')
    await reset.fill(replacement.password)
    await member.getByRole('button', { name: 'Show password' }).click()
    await expect(reset).toHaveAttribute('type', 'text')
    await click(page, 'Reset password')
    await expect(reset).toHaveValue('')
    await expect(reset).toHaveAttribute('type', 'password')
    expect((await post(employee.request, baseURL!, 'login', account)).status()).toBe(401)
    await loginTwice(replacement)
  } finally {
    await employee.close()
  }
})

test('password change and sign-out clear access and reload preserves the saved stock', async ({
  page,
  baseURL,
}) => {
  const account = user('demo')
  await signIn(page, account, true)
  const created = await post(page.request, baseURL!, 'stock', receipt('Coffee'))
  expect(created.status()).toBe(200)
  await openAccount(page)
  await click(page, 'Settings')
  const replacement = user('demo')
  await page.getByText('Change my password', { exact: true }).click()
  await page.getByLabel('Current password').fill(account.password)
  await page.getByLabel('New password').fill(replacement.password)
  await page.getByRole('button', { name: 'Show password' }).first().click()
  await expect(page.getByLabel('Current password')).toHaveAttribute('type', 'text')
  await expect(page.getByLabel('New password')).toHaveAttribute('type', 'password')
  await click(page, 'Update password')
  await expect(page.getByLabel('Current password')).toHaveAttribute('type', 'password')
  await expect(page.getByRole('status')).toHaveText('Saved')
  await click(page, 'Sign out')
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  expect((await post(page.request, baseURL!, 'login', account)).status()).toBe(401)
  expect((await post(page.request, baseURL!, 'login', replacement)).status()).toBe(200)
  await page.reload()
  await expect(page.locator('.product b')).toHaveText('120')
  const mismatch = await page.request.post('/api/stock', {
    headers: { Origin: baseURL!, 'X-Expected-Member': randomUUID() },
    data: receipt('Wrong user'),
  })
  expect(mismatch.status()).toBe(401)
  expect((await (await page.request.get('/api/inventory')).json()).items).toHaveLength(1)
})

test('team roles stay visible and keyboard accessible in both languages', async ({
  page,
  baseURL,
}, info) => {
  await post(page.request, baseURL!, 'setup', user('admin'))
  await post(page.request, baseURL!, 'settings', { name: 'Inventory Manager' })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await expect(page).toHaveTitle('Inventory · Pamir Inventory')
  await expect(page.locator('.shop')).toHaveText('Pamir Inventory')
  await openAccount(page)
  await page.getByText('Add team member', { exact: true }).click()
  const staff = page.getByRole('radio', { name: 'Staff' })
  await staff.focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'Manager' })).toBeChecked()
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Password', { exact: true })).toBeFocused()
  await page.screenshot({
    path: '.cache/' + info.project.name + '-pamir-team.png',
    fullPage: true,
    animations: 'disabled',
  })
  await click(page, 'Passer en français')
  await expect(page.getByRole('radio', { name: 'Responsable' })).toBeChecked()
  const group = page.getByRole('group', { name: 'Rôle' })
  await page.screenshot({
    path: '.cache/' + info.project.name + '-pamir-fr.png',
    fullPage: true,
    animations: 'disabled',
  })
  for (const width of [320, 390, 430, 960]) {
    await page.setViewportSize({ width, height: 800 })
    await page.evaluate(() => (document.documentElement.style.fontSize = '20px'))
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    for (const label of await group.locator('label').all()) {
      const bounds = await label.boundingBox()
      expect(bounds!.height).toBeGreaterThanOrEqual(48)
      expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    }
  }
})

test('one inventory menu supports touch, keyboard, language and sign out', async ({
  page,
  baseURL,
}, info) => {
  await post(page.request, baseURL!, 'setup', user('admin'))
  await page.goto('/')
  const trigger = page.getByRole('button', { name: /Menu du compte|Account menu/ })
  await expect(trigger).toHaveAccessibleName('Menu du compte')
  await expect(page.locator('header').getByRole('button')).toHaveCount(1)
  await trigger.tap()
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('button', { name: 'Profil et réglages' })).toBeVisible()
  await page.screenshot({
    path: '.cache/' + info.project.name + '-account-fr.png',
    animations: 'disabled',
  })
  await page.getByRole('heading', { name: 'Inventaire' }).tap()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await switchHomeToEnglish(page)
  await expect(trigger).toHaveAccessibleName('Account menu')
  await expect(trigger).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Profile & settings' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(page.getByRole('button', { name: 'Language · Switch to French' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await page.reload()
  await expect(trigger).toHaveAccessibleName('Account menu')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await trigger.click()
  await expect(page.locator('#account-options')).toHaveCSS('transition-duration', '0s')
  await page.screenshot({ path: '.cache/' + info.project.name + '-account-en.png' })
  await page.setViewportSize({ width: 320, height: 600 })
  await page.evaluate(() => (document.documentElement.style.fontSize = '20px'))
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await click(page, 'Language · Switch to French')
  await trigger.click()
  await page.screenshot({ path: '.cache/' + info.project.name + '-account-large.png' })
  await click(page, 'Déconnexion')
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible()
  expect((await page.request.get('/api/inventory')).status()).toBe(401)
})
