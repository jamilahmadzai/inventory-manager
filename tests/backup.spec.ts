import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import {
  screenshot,
  click,
  test,
  post,
  user,
  expect,
  switchHomeToEnglish,
  openAccount,
} from './local.ts'
import { seal, unseal } from '../src/archive.ts'
import { restoreCopy } from '../server/restore.ts'
import { pool } from '../server/database.ts'
import { server } from '../server/app.ts'

const status = async (p: Page) => (await p.request.get('/api/backup')).json()
async function panel(page: Page) {
  await page.goto('/')
  await openAccount(page)
  await click(page, 'Settings')
  await page.getByText('Encrypted backup', { exact: true }).click()
}
async function download(page: Page, phrase: string) {
  await page.getByLabel('Backup passphrase').fill(phrase)
  await page.getByLabel('Repeat passphrase').fill(phrase)
  await click(page, 'Create backup')
  const event = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Download backup' }).click()
  const file = await event
  return {
    name: file.suggestedFilename(),
    mimeType: 'application/octet-stream',
    buffer: await readFile(await file.path()),
  }
}
test('admin creates, verifies and restores an independent encrypted copy with staff and photos', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(50000)
  const url = baseURL!
  const employee = user('colleague')
  const send = async (path: string, data: object) => {
    const response = await post(page.request, url, path, data)
    expect(response.status()).toBe(200)
    return response.json()
  }
  await send('settings', { name: 'Trial shop' })
  const members = await send('team', { action: 'add', ...employee, role: 'staff' })
  const actor = members.find((m: { name: string }) => m.name === employee.name)
  await page.goto('/')
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.getContext('2d')!.fillRect(5, 5, 50, 50)
    return canvas.toDataURL('image/jpeg')
  })
  const id = randomUUID(),
    sale = randomUUID()
  await send('stock', {
    mode: 'receive',
    key: id,
    quantity: 120,
    cases: 5,
    target: {
      create: {
        name: 'Sample oil',
        labelName: 'HUILE PREMIUM',
        category: 'Épicerie',
        code: '0200000000011',
        carton: { code: 'CASE-24', units: 24 },
        cents: 650,
        photo: image,
        signature: Array(300).fill(60),
      },
    },
  })
  const other = await browser.newPage({ baseURL: url })
  try {
    expect((await post(other.request, url, 'login', employee)).status()).toBe(200)
    expect(
      (
        await post(other.request, url, 'stock', {
          mode: 'sell',
          key: sale,
          quantity: 2,
          target: { id, cents: 650, expectedCount: 120 },
        })
      ).status(),
    ).toBe(200)
  } finally {
    await other.close()
  }
  await send('adjust', { id, kind: 'price', key: randomUUID(), count: 118, cents: 650, value: 690 })
  await send('adjust', {
    id,
    kind: 'reverse',
    key: randomUUID(),
    count: 118,
    cents: 690,
    original: sale,
    reason: 'Duplicate',
  })
  await send('adjust', {
    id,
    kind: 'correction',
    key: randomUUID(),
    count: 120,
    cents: 690,
    value: 115,
    reason: 'Damaged',
  })
  const snapshot = await send('reference', { id, version: 0, archived: true })
  const pending = randomUUID()
  await send('prepare', {
    mode: 'sell',
    key: pending,
    quantity: 3,
    target: { id, cents: 690, expectedCount: 115 },
  })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await panel(page)
  await expect(page.getByText('Daily backup due')).toBeVisible()
  await expect(page.locator('.backup')).toBeVisible()
  await screenshot(page.locator('.backup'), 'backup')
  const phrase = randomUUID()
  await page.getByLabel('Backup passphrase').fill(phrase)
  await page.getByLabel('Repeat passphrase').fill(randomUUID())
  await page.getByRole('button', { name: 'Show passphrase' }).last().click()
  await expect(page.getByLabel('Backup passphrase')).toHaveAttribute('type', 'password')
  await expect(page.getByLabel('Repeat passphrase')).toHaveAttribute('type', 'text')
  await click(page, 'Hide passphrase')
  await click(page, 'Create backup')
  await expect(page.getByRole('alert')).toContainText('Match both')
  const first = await download(page, phrase)
  expect(first.name).toMatch(/\.imbackup$/)
  expect(first.buffer.includes('Sample oil')).toBe(false)
  expect((await status(page)).last).toBeNull()
  await page.getByLabel('Saved backup').setInputFiles(first)
  await page.getByLabel('Backup passphrase').fill(randomUUID())
  await click(page, 'Verify file')
  await expect(page.getByRole('alert')).toContainText('Check the file')
  expect((await status(page)).last).toBeNull()
  await page.getByLabel('Backup passphrase').fill(phrase)
  await click(page, 'Verify file')
  await expect(page.getByRole('status')).toContainText('File verified')
  expect((await status(page)).last.verified_at).toBeTruthy()
  await panel(page)
  await expect(page.getByText(/Latest verified backup/)).toBeVisible()
  await click(page, 'Passer en français')
  await expect(page.getByText('Sauvegarde chiffrée')).toBeVisible()
  await expect(page.getByText(/Dernière sauvegarde vérifiée/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await click(page, 'Switch to English')
  let reads = 0
  await page.route('**/api/photo/**', (route) => {
    reads++
    return route.abort()
  })
  await page.getByLabel('Previous backup').setInputFiles(first)
  const second = await download(page, phrase)
  expect(reads).toBe(0)
  expect(first.buffer.equals(second.buffer)).toBe(false)
  const bytes = new Uint8Array(second.buffer)
  const opened = await unseal(bytes, phrase)
  expect(
    opened.data.members.every((m) => Object.keys(m).sort().join(',') === 'active,id,name,role'),
  ).toBe(true)
  expect(JSON.stringify(opened.data)).not.toMatch(/password|sessions|pending_changes/)
  expect(JSON.stringify(opened.data).includes(pending)).toBe(false)
  expect(opened.data.movements).toHaveLength(5)
  // Replace the source photo after the second export. A stale response must fail
  // closed, and the previous archive must still restore the earlier picture.
  const changed = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#00845c'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg')
  })
  expect(changed === image).toBe(false)
  await send('reference', { id, version: 1, archived: false })
  await send('reference', { id, version: 2, photo: { photo: changed, signature: Array(300).fill(100) } })
  await click(page, 'New backup')
  await page.getByLabel('Previous backup').setInputFiles(second)
  await page.getByLabel('Backup passphrase').fill(phrase)
  await page.getByLabel('Repeat passphrase').fill(phrase)
  await page.unroute('**/api/photo/**')
  await page.route(
    '**/api/photo/**',
    (route) =>
      route.fulfill({ contentType: 'image/jpeg', body: Buffer.from(image.split(',')[1], 'base64') }),
    { times: 1 },
  )
  await click(page, 'Create backup')
  await expect(page.getByRole('alert')).toContainText('Check access')
  await expect(page.getByRole('link', { name: 'Download backup' })).toHaveCount(0)
  const updated = await download(page, phrase)
  const latest = await unseal(new Uint8Array(updated.buffer), phrase)
  expect(latest.data.products[0].digest).not.toBe(opened.data.products[0].digest)
  expect(
    Buffer.from([...latest.photos.values()][0]).equals(Buffer.from(changed.split(',')[1], 'base64')),
  ).toBe(true)
  const broken = bytes.slice()
  broken[broken.length - 1] ^= 1
  await expect(restoreCopy(broken, phrase, randomUUID())).rejects.toThrow()
  await expect(restoreCopy(bytes, randomUUID(), randomUUID())).rejects.toThrow()
  const bad = { ...opened.data, products: opened.data.products.map((p) => ({ ...p, count: '900' })) }
  const tampered = await seal(
    bad,
    phrase,
    async () => {
      throw Error()
    },
    opened.photos,
  )
  await expect(
    restoreCopy(new Uint8Array(await tampered.blob.arrayBuffer()), phrase, randomUUID()),
  ).rejects.toThrow()
  const newAdmin = user('tester')
  const result = await restoreCopy(bytes, phrase, newAdmin.password)
  const db = pool(result.name)
  const main = pool()
  try {
    expect(result.photos).toBe(1)
    for (const table of ['pending_changes', 'sessions', 'backup_exports'])
      expect((await db.query('SELECT 1 FROM ' + table)).rowCount).toBe(0)
    const app = await server(db, 0, true)
    const restored = await browser.newPage({ baseURL: app.url })
    try {
      const sendCopy = (path: string, data: object) => post(restored.request, app.url, path, data)
      expect((await sendCopy('login', employee)).status()).toBe(401)
      expect((await sendCopy('login', newAdmin)).status()).toBe(200)
      const recovered = await (await restored.request.get('/api/inventory')).json()
      expect(recovered).toEqual(snapshot)
      const delta = await restored.request.get('/api/inventory', {
        headers: { 'X-Inventory-Revision': '0', 'X-Inventory-View': 'compact' },
      })
      expect((await delta.json()).updates[0].count).toBe(115)
      expect(recovered.items[0].category).toBe('Épicerie')
      expect(
        (await (await restored.request.get(recovered.items[0].photo)).body()).equals(
          Buffer.from(image.split(',')[1], 'base64'),
        ),
      ).toBe(true)
      const replacement = user(employee.name)
      expect(
        (
          await sendCopy('team', { action: 'reset', id: actor.id, password: replacement.password })
        ).status(),
      ).toBe(200)
      expect((await sendCopy('team', { action: 'active', id: actor.id, active: true })).status()).toBe(
        200,
      )
      expect((await sendCopy('login', employee)).status()).toBe(401)
      expect((await sendCopy('login', replacement)).status()).toBe(200)
      await restored.goto('/')
      await expect(restored.getByText('Copie restaurée')).toBeVisible()
      await click(restored, 'Produits archivés (1)')
      await expect(restored.locator('.product b')).toHaveText('115')
      await restored.locator('.product').click()
      await expect(restored.locator('.movement')).toHaveCount(5)
      await expect(restored.getByRole('button', { name: 'Restaurer le produit' })).toHaveCount(0)
      expect((await sendCopy('login', newAdmin)).status()).toBe(200)
      await restored.reload()
      await click(restored, 'Produits archivés (1)')
      await restored.locator('.product').click()
      await click(restored, 'Restaurer le produit')
      await expect(restored.getByText('Fiche mise à jour')).toBeVisible()
      expect((await sendCopy('login', replacement)).status()).toBe(200)
      expect(
        (
          await sendCopy('stock', {
            mode: 'sell',
            key: randomUUID(),
            quantity: 1,
            target: { id, cents: 690, expectedCount: 115, referenceVersion: 2 },
          })
        ).status(),
      ).toBe(200)
      expect((await (await page.request.get('/api/inventory')).json()).items[0].count).toBe(115)
    } finally {
      await restored.close()
      await app.close()
    }
  } finally {
    await db.end()
    if (/^restored_[a-f0-9]{32}$/.test(result.name)) await main.query('DROP DATABASE ' + result.name)
    await main.end()
  }
})
test('anonymous, manager and staff cannot read, create or verify backups', async ({
  page,
  browser,
  baseURL,
}) => {
  const url = baseURL!
  for (const role of ['anonymous', 'manager', 'staff']) {
    const p = await browser.newPage({ baseURL: url })
    try {
      if (role !== 'anonymous') {
        const person = user(role)
        await post(page.request, url, 'team', { action: 'add', ...person, role })
        await post(p.request, url, 'login', person)
        await p.goto('/')
        await switchHomeToEnglish(p)
        await openAccount(p)
        await expect(p.locator('.backup')).toHaveCount(0)
      }
      const code = role === 'anonymous' ? 401 : 403
      expect((await p.request.get('/api/backup')).status()).toBe(code)
      for (const action of ['create', 'verify'])
        expect((await post(p.request, url, 'backup', { action })).status()).toBe(code)
    } finally {
      await p.close()
    }
  }
  expect(
    (await post(page.request, url, 'backup', { action: 'verify', digest: '0'.repeat(64) })).status(),
  ).toBe(400)
  expect((await status(page)).last).toBeNull()
})

test('admin reminder, verification of the latest file and retry after a failed status check', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(40000)
  const id = randomUUID()
  const stock = async (quantity: number, target: object) =>
    expect(
      (
        await post(page.request, baseURL!, 'stock', {
          mode: 'receive',
          key: 'create' in target ? id : randomUUID(),
          quantity,
          target,
        })
      ).status(),
    ).toBe(200)
  await stock(10, { create: { name: 'Tea', cents: 250 } })
  await page.route('**/api/backup', (route) => route.abort(), { times: 1 })
  await page.goto('/')
  await switchHomeToEnglish(page)
  await expect(page.locator('.backup')).toHaveCount(0)
  await openAccount(page)
  await click(page, 'Settings')
  await page.getByText('Check backup status').click()
  await expect(page.getByText('Backup status unavailable.')).toBeVisible()
  await click(page, 'Refresh status')
  await expect(page.getByText('Daily backup due')).toBeVisible()
  await expect(page.locator('.backup summary')).toContainText('Daily backup due')
  const phrase = randomUUID()
  const first = await download(page, phrase)
  const verify = async (file: typeof first) => {
    await page.getByLabel('Saved backup').setInputFiles(file)
    await page.getByLabel('Backup passphrase').fill(phrase)
    await click(page, 'Verify file')
  }
  await verify(first)
  await expect(page.getByRole('status')).toContainText('File verified')
  const saved = await status(page)
  expect(saved.due).toBe(false)
  expect(saved.pending).toBeNull()
  await expect(page.locator('.backup summary')).toHaveText('Encrypted backup')
  await click(page, 'Back')
  await expect(page.locator('.backup')).toHaveCount(0)
  await stock(2, { id, cents: 250, expectedCount: 10 })
  await panel(page)
  const second = await download(page, phrase)
  await expect(page.locator('.backup-download')).toContainText('1 product · 2 movements')
  await screenshot(page.locator('.backup'), 'backup-download')
  await verify(first)
  await expect(page.getByRole('alert')).toContainText('Choose the file you just created')
  const pending = await status(page)
  expect(pending.last).toEqual(saved.last)
  expect(pending.pending).toBeTruthy()
  await expect(page.getByRole('link', { name: 'Download backup' })).toBeVisible()
  const broken = Buffer.from(second.buffer)
  broken[broken.length - 1] ^= 1
  await verify({ ...second, buffer: broken })
  await expect(page.getByRole('alert')).toContainText('Check the file')
  expect((await status(page)).last).toEqual(saved.last)
  await page.reload()
  await openAccount(page)
  await click(page, 'Settings')
  await page.locator('.backup summary').getByText('Unverified export').click()
  await click(page, 'Verify existing backup')
  await verify(second)
  await expect(page.getByRole('status')).toContainText('File verified')
  const verified = await status(page)
  expect(verified.last.created_at).toBe(pending.pending)
  expect(verified.pending).toBeNull()
  await expect(page.locator('.backup summary')).toHaveText('Encrypted backup')
  await click(page, 'Back')
  await expect(page.locator('.backup')).toHaveCount(0)
  await expect(page.locator('.product b')).toHaveText('12')
})

test('automatic copies have dated downloads and a clear failure warning in both languages', async ({
  page,
}) => {
  const copies = Array.from({ length: 7 }, (_, i) => {
    const day = '2026-12-0' + (7 - i)
    return { day, created_at: day + 'T21:00:00Z' }
  })
  let problem = false
  await page.route('**/api/backup', (route) =>
    route.fulfill({
      json: {
        last: { created_at: copies[0].created_at, verified_at: copies[0].created_at },
        pending: null,
        due: false,
        daily: { problem, copies },
      },
    }),
  )
  await page.route('**/api/backup/2026-12-07', (route) =>
    route.fulfill({
      headers: { 'Content-Disposition': 'attachment; filename="pamir-inventory-2026-12-07.imbackup"' },
      contentType: 'application/octet-stream',
      body: 'synthetic',
    }),
  )
  await page.goto('/')
  await switchHomeToEnglish(page)
  await panel(page)
  await expect(page.getByText('Automatic · 7 / 7')).toBeVisible()
  await expect(page.getByText('Daily backup due')).toHaveCount(0)
  await page.getByText('Download a backup').click()
  const links = page.locator('.backup a')
  await expect(links).toHaveCount(7)
  const event = page.waitForEvent('download')
  await links.first().click()
  expect((await event).suggestedFilename()).toBe('pamir-inventory-2026-12-07.imbackup')
  await expect(page.getByText('Manual copy')).toBeVisible()
  await click(page, 'Passer en français')
  await expect(page.getByText('Automatique · 7 / 7')).toBeVisible()
  await expect(links.last()).toContainText('22:00')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await screenshot(page.locator('.backup'), 'automatic-fr')
  await click(page, 'Switch to English')
  problem = true
  await panel(page)
  await expect(page.getByText('Check automatic backup')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('manual copy')
  await click(page, 'Passer en français')
  await expect(page.getByRole('alert')).toContainText('copie manuelle')
})
