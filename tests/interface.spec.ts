import { randomUUID } from 'node:crypto'
import { test, expect, openAccount, post, switchHomeToEnglish, user } from './local.ts'

test('team feedback remains in view after failed and successful submissions on short screens', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await openAccount(page)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await expect(page.getByText('Encrypted backup')).toBeHidden()
  await page.getByText('Add team member', { exact: true }).click()
  const form = page.locator('.add-member form')
  const name = form.getByLabel('Username')
  await name.fill('tester')
  await form.getByLabel('Password', { exact: true }).fill(user('new').password)
  await click('Create account')
  const alert = form.getByRole('alert')
  await expect(alert).toContainText('Username already taken')
  await expect(alert).toBeInViewport({ ratio: 1 })
  await form.getByLabel(/Username|Identifiant/).fill('warehouse')
  await expect(alert).toHaveCount(0)
  await click('Create account')
  await expect(form.getByRole('status')).toBeInViewport({ ratio: 1 })
  await expect(name).toHaveValue('')
  await name.fill('draft')
  await click('Settings')
  await expect(page.getByText('Encrypted backup')).toBeVisible()
  await expect(name).toBeHidden()
  await click('Team')
  await expect(name).toHaveValue('draft')
  await click('Passer en français')
  await form.getByLabel(/Username|Identifiant/).fill('warehouse')
  await form.getByLabel('Mot de passe', { exact: true }).fill(randomUUID())
  await click('Créer le compte')
  await expect(alert).toContainText('Identifiant déjà utilisé')
  await expect(alert).toBeInViewport({ ratio: 1 })
  await page.screenshot({
    path: '.cache/' + info.project.name + '-inline-error.png',
    animations: 'disabled',
  })
})

test('long product names stay readable, invalid and unchanged prices explain the disabled action', async ({
  page,
  baseURL,
}, info) => {
  const name = 'Café torréfié de la montagne — ' + 'M'.repeat(78) + ' 1 kg'
  const response = await post(page.request, baseURL!, 'stock', {
    mode: 'receive',
    key: randomUUID(),
    quantity: 18,
    target: { create: { name, cents: 250 } },
  })
  expect(response.status()).toBe(200)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await switchHomeToEnglish(page)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await page.evaluate(() => (document.documentElement.style.fontSize = '20px'))
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(page.locator('.product strong')).toHaveText(name)
  const preview = page.locator('.long-name')
  await expect(preview).toHaveAttribute('title', name)
  expect(
    await preview.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight)),
  ).toBeLessThan(4.1)
  await fits()
  await page.screenshot({
    path: '.cache/' + info.project.name + '-long-name.png',
    animations: 'disabled',
  })
  await page.locator('.product').click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  await expect(page.locator('.hero')).toHaveCount(0)
  await expect(page.locator('main')).toHaveCSS('animation-name', 'none')
  await fits()
  await page.locator('.manage-product summary').click()
  await click('Price and stock')
  const input = page.getByLabel('New unit price (€)')
  for (const price of ['-2', '0', '4,222', '2.50']) {
    await input.fill(price)
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await expect(input).toHaveAccessibleDescription(
      price === '2.50' ? /current price/ : /positive price/,
    )
    await expect(page.locator('footer button')).toBeDisabled()
  }
  await click('Passer en français')
  await expect(page.getByRole('alert')).toContainText('déjà appliqué')
  await page.getByLabel('Nouveau prix unitaire (€)').fill('4,222')
  await expect(page.getByRole('alert')).toContainText('deux décimales')
  await fits()
  await page.getByLabel('Nouveau prix unitaire (€)').fill('3,65')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await click('Modifier le prix')
  await expect(page.getByText('Fiche mise à jour')).toBeVisible()
  await expect(page.locator('.movement-summary').first()).toContainText('3,65')
  await fits()
})

test('the first inventory read shows placeholders and sign-in shows a working brand mark', async ({
  page,
}, info) => {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(
    '**/api/inventory',
    async (route) => {
      await gate
      await route.continue()
    },
    { times: 1 },
  )
  await page.goto('/')
  try {
    await expect(page.getByRole('status', { name: 'Chargement…' })).toBeVisible()
    await expect(page.locator('.skeleton > div')).toHaveCount(4)
    await expect(page.getByText('Votre première livraison')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.getByText('Votre première livraison')).toBeVisible()
  await page.locator('.brand').evaluate((img: HTMLImageElement) => img.decode())
  await switchHomeToEnglish(page)
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await page.locator('.symbol img').evaluate((img: HTMLImageElement) => img.decode())
  await page.screenshot({
    path: '.cache/' + info.project.name + '-signin-light.png',
    animations: 'disabled',
  })
})

test('Admin can cancel or confirm a role change and disabling an employee', async ({
  page,
  baseURL,
}) => {
  const account = user('luc')
  await post(page.request, baseURL!, 'team', { action: 'add', ...account, role: 'staff' })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await openAccount(page)
  const member = page.locator('summary').filter({ hasText: account.name })
  await member.click()
  for (const [action, expected] of [
    ['Make Manager', 'Manager'],
    ['Disable account', 'Disabled'],
  ]) {
    const button = page.getByRole('button', { name: action, exact: true })
    for (const accept of [false, true]) {
      const message = page.waitForEvent('dialog').then(async (d) => {
        const text = d.message()
        if (accept) await d.accept()
        else await d.dismiss()
        return text
      })
      await button.click()
      expect(await message).toContain(account.name)
      if (accept) await expect(member).toContainText(expected)
      else await expect(button).toBeEnabled()
    }
  }
})
