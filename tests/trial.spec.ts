import { randomUUID } from 'node:crypto'
import { test, expect, uploadPhoto, testImages, post } from './local.ts'
import type { Page } from '@playwright/test'
test.beforeEach(async ({ page }) => testImages(page))
const click = (p: Page, name: string | RegExp) =>
  p.getByRole('button', { name, exact: typeof name === 'string' }).click()
const upload = (p: Page, file: string) =>
  p
    .locator('input[type=file]')
    .last()
    .setInputFiles('tests/samples/' + file + '.png')
const fits = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Votre première livraison')).toBeVisible()
})
test('empty first delivery, language, fresh photo, sale, history, restock', async ({ page }, info) => {
  const shot = async (name: string) =>
    page.screenshot({ path: '.cache/' + info.project.name + '-' + name + '.png', fullPage: true })
  await fits(page)
  await shot('home')
  await click(page, 'Ajouter')
  await uploadPhoto(page)
  await page.getByLabel('Nom du produit').fill('Huile d’olive 500 ml')
  await page.getByLabel('Quantité reçue').fill('120')
  await page.getByLabel('Prix unitaire (€)').fill('6,501')
  await expect(page.getByText(/Prix positif/)).toBeVisible()
  await click(page, 'Switch to English')
  await expect(page.getByLabel('Units received')).toHaveValue('120')
  await page.getByLabel('Unit price (€)').fill('6.50')
  await fits(page)
  await shot('receive')
  await click(page, 'Add 120 units')
  await expect(page.getByRole('status')).toContainText('120 in stock')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Inventory' })).toBeVisible()
  await click(page, 'Sell')
  const newPhoto = await page.evaluate(async () => {
    const img = new Image()
    img.src = '/samples/olive.svg'
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 420
    canvas.height = 280
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#eee'
    ctx.fillRect(0, 0, 420, 280)
    ctx.translate(9, -4)
    ctx.rotate(0.04)
    ctx.drawImage(img, 0, 0)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({
      name: 'angle.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(newPhoto, 'base64'),
    })
  await expect(page.getByText('Possible matches')).toBeVisible()
  await click(page, /Huile d’olive/)
  await expect(page.locator('.balance b')).toHaveText('119')
  await click(page, 'Passer en français')
  await fits(page)
  await shot('sell')
  await click(page, /Vendre 1 unité/)
  await expect(page.getByRole('status')).toContainText('119 en stock')
  await click(page, /Huile d’olive/)
  await expect(page.locator('.movement')).toHaveCount(2)
  await click(page, 'Ajouter')
  await page.getByLabel('Quantité reçue').fill('24')
  await click(page, 'Ajouter 24 unités')
  await expect(page.getByRole('status')).toContainText('143 en stock')
})
test('existing unit and case EAN, no carton sale, no overselling', async ({ page, baseURL }) => {
  const create = {
    name: '500 ml',
    code: '0200000000011',
    cents: 650,
    carton: { code: '0200000000028', units: 24 },
  }
  expect(
    (
      await post(page.request, baseURL!, 'stock', {
        mode: 'receive',
        key: randomUUID(),
        quantity: 1,
        target: { create },
      })
    ).status(),
  ).toBe(200)
  await page.reload()
  await expect(page.locator('.product b')).toHaveText('1')
  await click(page, 'Ajouter')
  await upload(page, 'carton')
  await page.getByLabel('Cartons reçus').fill('5')
  await click(page, 'Ajouter 120 unités')
  await expect(page.locator('.product b')).toHaveText('121')
  await click(page, 'Vendre')
  await upload(page, 'carton')
  await expect(page.getByRole('alert')).toContainText('Code carton')
  await upload(page, 'bottle')
  await page.getByLabel('Quantité').fill('122')
  await expect(page.getByRole('alert')).toContainText('Stock insuffisant')
  await page.getByLabel('Quantité').fill('121')
  await click(page, /Vendre 121 unités/)
  await expect(page.getByText('Épuisé')).toBeVisible()
  await expect(page.locator('.product b')).toHaveText('0')
  await expect(page.getByRole('button', { name: 'Vendre' })).toBeDisabled()
})
test('QR, EAN8, UPC, camera fallback and unknown code', async ({ page }) => {
  await click(page, 'Ajouter')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined })
  })
  await click(page, 'Scanner un code')
  await expect(page.getByRole('alert')).toContainText('Caméra indisponible')
  for (const [file, code] of [
    ['mini', '20000011'],
    ['cup', '0012345678905'],
    ['tea', 'DEMO-TEA-250'],
  ]) {
    await upload(page, file)
    await expect(page.locator('.code')).toHaveText(code)
    if (file !== 'tea') await click(page, 'Changer')
  }
  await page.getByLabel('Nom du produit').fill('Thé')
  await page.getByLabel('Quantité reçue').fill('42')
  await page.getByLabel('Prix unitaire (€)').fill('4')
  await click(page, 'Ajouter 42 unités')
  await click(page, 'Vendre')
  await upload(page, 'mini')
  await expect(page.getByRole('alert')).toContainText('Code inconnu')
  await upload(page, 'tea')
  await click(page, /Vendre 1 unité/)
  await expect(page.locator('.product b')).toHaveText('41')
})

for (const [file, code] of [
  ['bottle', '0200000000011'],
  ['tea', 'DEMO-TEA-250'],
]) {
  test(
    'read ' + file + ' with consecutive sales, release camera and ignore repeated frames',
    async ({ page }) => {
      // Only the video source is substituted. Frames are run through the live barcode reader.
      await page.evaluate((file) => {
        const fake = async () => {
          const img = new Image()
          img.src = '/samples/' + file + '.png'
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = img.width
          canvas.height = img.height
          let visible = true
          const ctx = canvas.getContext('2d')!
          const draw = () => {
            if (visible) ctx.drawImage(img, 0, 0)
            else ctx.fillRect(0, 0, img.width, img.height)
          }
          draw()
          const stream = canvas.captureStream(10)
          const timer = setInterval(() => {
            if (stream.active) draw()
            else clearInterval(timer)
          }, 100)
          Object.assign(window, {
            testCamera: stream,
            showLabel: (show: boolean) => {
              visible = show
            },
          })
          return stream
        }
        Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: fake } })
      }, file)
      const cameraReleased = () =>
        page.evaluate(() =>
          (window as Window & { testCamera?: MediaStream }).testCamera
            ?.getTracks()
            .every((track) => track.readyState === 'ended'),
        )
      await click(page, 'Ajouter')
      await click(page, 'Scanner un code')
      await expect(page.locator('.code')).toHaveText(code)
      await expect(page.getByRole('status')).toContainText('Code lu')
      expect(await cameraReleased()).toBe(true)
      await page.getByLabel('Nom du produit').fill('Huile 1 L')
      await page.getByLabel('Quantité reçue').fill('4')
      await page.getByLabel('Prix unitaire (€)').fill('10')
      await click(page, 'Ajouter 4 unités')
      await click(page, 'Vendre')
      await click(page, 'Scanner un code')
      await expect(page.locator('.balance b')).toHaveText('3')
      await expect(page.locator('video')).toHaveCount(0)
      expect(await cameraReleased()).toBe(true)
      await click(page, /Vendre 1 unité/)
      await expect(page.locator('.product b')).toHaveText('3')
      await expect(page.getByRole('status')).toContainText('3 en stock')
      await expect(page.locator('video')).toBeVisible()
      await expect.poll(cameraReleased).toBe(false)
      // Hold the same label in view, then leave blank video for a full decode cycle.
      await page.waitForTimeout(1000)
      await expect(page.locator('video')).toBeVisible()
      const showLabel = (show: boolean) =>
        page.evaluate(
          (value) => (window as Window & { showLabel?: (visible: boolean) => void }).showLabel!(value),
          show,
        )
      await showLabel(false)
      await page.waitForTimeout(1200)
      await showLabel(true)
      await expect(page.locator('.balance b')).toHaveText('2')
      expect(await cameraReleased()).toBe(true)
      await click(page, /Vendre 1 unité/)
      await expect(page.getByRole('status')).toContainText('2 en stock')
      await click(page, 'Retour')
      await expect(page.locator('.product b')).toHaveText('2')
    },
  )
}

test('similar packages require a choice and cancelling keeps counts intact', async ({ page }) => {
  await page.setViewportSize({ width: 430, height: 860 })
  for (const [i, name] of ['Huile 500 ml', 'Huile 1 L'].entries()) {
    await click(page, 'Ajouter')
    await uploadPhoto(page, i ? 'litre' : 'olive')
    if (i === 1) {
      await expect(page.getByText('Correspondances possibles')).toBeVisible()
      await click(page, 'Nouveau produit')
    }
    await page.getByLabel('Nom du produit').fill(name)
    await page.getByLabel('Quantité reçue').fill('10')
    await page.getByLabel('Prix unitaire (€)').fill('6')
    await click(page, 'Ajouter 10 unités')
    await expect(page.locator('.product')).toHaveCount(i + 1)
  }
  await click(page, 'Vendre')
  await uploadPhoto(page, 'litre')
  await expect(page.getByText('Correspondances possibles')).toBeVisible()
  await expect(page.locator('.product')).toHaveCount(2)
  await expect(page.locator('.product').first()).toContainText('Huile 1 L')
  await expect(page.locator('.similarity')).toHaveCount(2)
  await expect(page.locator('.review')).toContainText('Emballages similaires')
  await click(page, 'Aucun de ces produits')
  await click(page, 'Retour')
  await expect(page.locator('.product b')).toHaveText(['10', '10'])
  await fits(page)
})

test('two local tabs cannot both sell the final item', async ({ page, context }) => {
  await click(page, 'Ajouter')
  await uploadPhoto(page, 'tomato')
  await page.getByLabel('Nom du produit').fill('Tomates 400 g')
  await page.getByLabel('Quantité reçue').fill('1')
  await page.getByLabel('Prix unitaire (€)').fill('2')
  await click(page, 'Ajouter 1 unité')
  await expect(page.locator('.product b')).toHaveText('1')
  const other = await context.newPage()
  await other.goto('/')
  const tabs = [page, other]
  for (const tab of tabs) {
    await click(tab, 'Vendre')
    await click(tab, /Tomates 400 g/)
    await expect(tab.locator('.balance b')).toHaveText('0')
  }
  await Promise.all(tabs.map((tab) => click(tab, /Vendre 1 unité/)))
  await expect
    .poll(async () =>
      Promise.all(tabs.map(async (tab) => tab.locator('.product .error').count())).then(
        (x) => x[0] + x[1],
      ),
    )
    .toBe(1)
  await expect
    .poll(async () =>
      Promise.all(tabs.map(async (tab) => tab.getByRole('alert').count())).then((x) => x[0] + x[1]),
    )
    .toBe(1)
  await page.reload()
  await click(page, /Tomates 400 g/)
  await expect(page.locator('.movement')).toHaveCount(2)
  await expect(page.locator('.movement b').first()).toHaveText('0')
})
