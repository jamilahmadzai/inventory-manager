import { test, expect, uploadPhoto, testImages, switchHomeToEnglish } from './local.ts'
import type { Page } from '@playwright/test'
test.beforeEach(async ({ page }) => testImages(page))

async function picture(page: Page, src: string, variation: string) {
  const encoded = await page.evaluate(
    async ({ src, variation }) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = document.createElement('canvas')
      const rotated = variation === 'rotate'
      const large = variation === 'large'
      canvas.width = large ? 4032 : rotated ? 440 : 660
      canvas.height = large ? 3024 : rotated ? 660 : 440
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#efece5'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.save()
      ctx.translate(canvas.width / 2, canvas.height / 2)
      if (rotated) ctx.rotate(Math.PI / 2)
      if (variation === 'tilt') {
        ctx.translate(15, -7)
        ctx.rotate(-0.15)
      }
      const w = rotated ? canvas.height : canvas.width
      const h = (w * image.height) / image.width
      ctx.drawImage(image, -w / 2, -h / 2, w, h)
      ctx.restore()
      if (variation === 'dim') {
        ctx.fillStyle = 'rgba(0,0,0,0.42)'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
      if (variation === 'glare') {
        ctx.rotate(-0.28)
        ctx.fillStyle = 'rgba(255,255,255,0.55)'
        ctx.fillRect(250, 0, 36, 660)
      }
      return canvas.toDataURL('image/jpeg', 0.84).split(',')[1]
    },
    { src, variation },
  )
  return { name: 'probe.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(encoded, 'base64') }
}

test('photo ranking across five variations plus unknown and blank frames', async ({ page }, info) => {
  test.setTimeout(60_000)
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  const products = ['Huile 500 ml', 'Huile 1 L', 'Tomates']
  const files = ['olive', 'litre', 'tomato']
  await page.goto('/')
  for (const [index, name] of products.entries()) {
    await click('Ajouter')
    await uploadPhoto(page, files[index])
    if (index) {
      await expect(page.locator('.review')).toBeVisible()
      await click('Nouveau produit')
    }
    await page.getByLabel('Nom du produit').fill(name)
    await page.getByLabel('Quantité reçue').fill('12')
    await page.getByLabel('Prix unitaire (€)').fill('3,50')
    await click('Ajouter 12 unités')
  }
  await click('Vendre')
  const runs: { product: string; variation: string; ms: number; rank: number; count: number }[] = []
  for (const [index, file] of [...files, 'unknown', 'blank'].entries()) {
    for (const variation of index < files.length
      ? ['tilt', 'dim', 'glare', 'rotate', 'large']
      : ['plain']) {
      const src =
        file === 'blank'
          ? 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"></svg>'
          : file === 'unknown'
            ? '/crate.svg'
            : '/samples/' + file + '.svg'
      const input = await picture(page, src, variation)
      const start = performance.now()
      await page.locator('input[type=file]').last().setInputFiles(input)
      await page.locator('.review').waitFor()
      await expect(page.getByText(/Comparaison des produits|Lecture de l’étiquette/)).toHaveCount(0, {
        timeout: 15000,
      })
      const results = await page.locator('.product strong').allTextContents()
      runs.push({
        product: file,
        variation,
        ms: Math.round(performance.now() - start),
        rank: results.indexOf(products[index]) + 1,
        count: results.length,
      })
      await click(results.length ? 'Aucun de ces produits' : 'Effacer la photo')
      await expect(page.locator('.review')).toHaveCount(0)
    }
  }
  const known = runs.slice(0, 15)
  console.log(info.project.name, JSON.stringify(runs), {
    first: known.filter((x) => x.rank === 1).length,
    found: known.filter((x) => x.rank > 0).length,
    medianMs: known.map((x) => x.ms).sort((a, b) => a - b)[7],
  })
  await click('Retour')
  await expect(page.locator('.product b')).toHaveText(['12', '12', '12'])
  expect(known.filter((x) => x.rank === 0 || x.rank > 3 || x.count > 3)).toEqual([])
  expect(runs.slice(15).map((x) => x.count)).toEqual([0, 0])
})

test('link a rotated unit code, replace the reference and sell after a reload', async ({
  page,
}, info) => {
  const click = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const file = page.locator('input[type=file]').last()
  await page.goto('/')
  await click('Ajouter')
  await uploadPhoto(page)
  await page.getByLabel('Nom du produit').fill('Oliva 500 ml')
  await page.getByLabel('Prix unitaire (€)').fill('6,50')
  await page.getByLabel('Quantité reçue').fill('9')
  await click('Ajouter 9 unités')
  await click(/Oliva 500 ml/)
  const old = await page.locator('.hero img').getAttribute('src')
  await page.locator('.manage-product summary').click()
  await click('Modifier le produit')
  await click('Switch to English')
  await file.setInputFiles(await picture(page, '/samples/bottle.png', 'rotate'))
  await expect(page.getByLabel('Individual code')).toHaveValue('0200000000011')
  const large = await picture(page, '/samples/olive.svg', 'large')
  const marker = Buffer.from('local-test-exif-marker')
  const header = Buffer.from([255, 225, 0, marker.length + 8, 69, 120, 105, 102, 0, 0])
  large.buffer = Buffer.concat([large.buffer.subarray(0, 2), header, marker, large.buffer.subarray(2)])
  await file.setInputFiles(large)
  await expect(page.getByText('New photo')).toBeVisible()
  await page.screenshot({ path: '.cache/' + info.project.name + '-reference.png', fullPage: true })
  await click('Save changes')
  await expect(page.getByRole('status')).toContainText('Product updated')
  await expect(page.locator('.movement')).toHaveCount(1)
  await expect(page.getByText('€6.50 · 9 in stock')).toBeVisible()
  const updated = await page.locator('.hero img').getAttribute('src')
  expect(updated).not.toEqual(old)
  const reference = await page.request.get(updated!)
  expect(reference.status()).toBe(200)
  expect((await reference.body()).includes(marker)).toBe(false)
  await page.locator('.hero img').evaluate((img: HTMLImageElement) => img.decode())
  expect(
    await page
      .locator('.hero img')
      .evaluate((img: HTMLImageElement) => Math.max(img.naturalWidth, img.naturalHeight)),
  ).toBe(640)
  await page.reload()
  await click('Sell')
  await file.setInputFiles('tests/samples/bottle.png')
  await expect(page.locator('.balance b')).toHaveText('8')
  await click('Back')
  await click('Sell')
  await file.setInputFiles(await picture(page, '/samples/olive.svg', 'dim'))
  await expect(page.getByText('Possible matches')).toBeVisible()
  await click(/Oliva/)
  await click(/Sell 1 unit/)
  await click(/Oliva/)
  await expect(page.locator('.movement b')).toHaveText(['8', '9'])
  expect(await page.locator('.hero img').getAttribute('src')).toEqual(updated)
})

test('blocking a shared QR persists and prevents a stale sale', async ({ page, context }) => {
  const click = (p: Page, name: string | RegExp) =>
    p.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const upload = (p: Page) => p.locator('input[type=file]').last().setInputFiles('tests/samples/tea.png')
  await page.goto('/')
  await click(page, 'Ajouter')
  await upload(page)
  await page.getByLabel('Nom du produit').fill('Thé vert')
  await page.getByLabel('Prix unitaire (€)').fill('4')
  await page.getByLabel('Quantité reçue').fill('3')
  await click(page, 'Ajouter 3 unités')
  await click(page, /Thé vert/)
  const other = await context.newPage()
  await other.goto('/')
  await click(other, 'Vendre')
  await upload(other)
  await expect(other.locator('.balance b')).toHaveText('2')
  await page.locator('.manage-product summary').click()
  await click(page, 'Modifier le produit')
  await page.getByRole('checkbox').check()
  await click(page, 'Enregistrer')
  await expect(page.getByRole('status')).toContainText('Fiche mise à jour')
  await click(other, /Vendre 1 unité/)
  await expect(other.getByRole('alert')).toBeVisible()
  await page.reload()
  for (const mode of ['Ajouter', 'Vendre']) {
    await click(page, mode)
    await upload(page)
    await expect(page.getByRole('alert')).toContainText('Code partagé')
    await expect(page.locator('.balance')).toHaveCount(0)
    await click(page, 'Retour')
  }
  await expect(page.locator('.product b')).toHaveText('3')
  await click(page, /Thé vert/)
  await page.locator('.manage-product summary').click()
  await click(page, 'Modifier le produit')
  await upload(page)
  await expect(page.getByRole('alert')).toContainText('Code partagé')
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
})

test('a code-only item needs a reference, then an unreadable file and cancellation leave stock untouched', async ({
  page,
}) => {
  const click = (name: string | RegExp) =>
    page.getByRole('button', { name, exact: typeof name === 'string' }).click()
  const file = page.locator('input[type=file]').last()
  await page.goto('/')
  await click('Ajouter')
  await file.setInputFiles('tests/samples/tea.png')
  await page.getByLabel('Nom du produit').fill('Green tea')
  await page.getByLabel('Prix unitaire (€)').fill('3')
  await page.getByLabel('Quantité reçue').fill('8')
  await click('Ajouter 8 unités')
  await click('Vendre')
  const photo = await picture(page, '/samples/tomato.svg', 'tilt')
  await file.setInputFiles(photo)
  await expect(page.getByText('Aucune suggestion')).toBeVisible()
  await click('Retour')
  await click(/Green tea/)
  await page.locator('.manage-product summary').click()
  await click('Modifier le produit')
  await file.setInputFiles('tests/samples/mini.png')
  await expect(page.getByRole('alert')).toContainText('Code différent')
  await file.setInputFiles(photo)
  await expect(page.getByText('Nouvelle photo')).toBeVisible()
  await click('Enregistrer')
  await expect(page.getByRole('status')).toBeVisible()
  await click('Retour')
  await click('Vendre')
  await file.setInputFiles({
    name: 'invalid.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('invalid'),
  })
  await expect(page.getByRole('alert')).toContainText('Photo illisible')
  await file.setInputFiles(await picture(page, '/samples/tomato.svg', 'dim'))
  await expect(page.getByText('Correspondances possibles')).toBeVisible()
  await expect(page.locator('.product strong')).toHaveText('Green tea')
  await click('Aucun de ces produits')
  await click('Retour')
  await expect(page.locator('.product b')).toHaveText('8')
})

test('generic QR is flagged, never visited and does not create an item', async ({ page }) => {
  const { default: bwip } = await import('bwip-js/node')
  const code = await bwip.toBuffer({
    bcid: 'qrcode',
    text: 'https://example.invalid/',
    scale: 4,
    padding: 12,
    backgroundcolor: 'FFFFFF',
  })
  const outside: string[] = []
  await page.route('https://example.invalid/**', (route) => {
    outside.push(route.request().url())
    return route.abort()
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Ajouter' }).click()
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({ name: 'shared.png', mimeType: 'image/png', buffer: code })
  await expect(page.getByRole('alert')).toContainText('Code partagé')
  await page.getByRole('button', { name: 'Retour' }).click()
  await expect(page.getByText('Votre première livraison')).toBeVisible()
  expect(outside).toEqual([])
})

test('Take photo opens a live preview, releases it on cancel and saves a still without opening files', async ({
  page,
}) => {
  await page.goto('/')
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click()
  await switchHomeToEnglish(page)
  await expect(page.getByText(/trial|sample product/i)).toHaveCount(0)
  await click('Add')
  let choosers = 0
  page.on('filechooser', () => {
    choosers++
  })
  await page.evaluate(() => {
    const getUserMedia = async () => {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      const stream = canvas.captureStream(10)
      const timer = setInterval(() => {
        if (!stream.active) {
          clearInterval(timer)
          return
        }
        ctx.fillStyle = '#206b51'
        ctx.fillRect(0, 0, 180, 150)
      }, 60)
      Object.assign(window, { testCamera: stream })
      return stream
    }
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia } })
  })
  const released = () =>
    page.evaluate(() => !(window as Window & { testCamera?: MediaStream }).testCamera?.active)
  for (const action of ['Stop', 'Capture photo']) {
    await click('Take photo')
    await expect(page.locator('video')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Capture photo' })).toBeEnabled()
    expect(await released()).toBe(false)
    await click(action)
    await expect.poll(released).toBe(true)
  }
  expect(choosers).toBe(0)
  await page.getByLabel('Product name').fill('Soap')
  await page.getByLabel('Units received').fill('4')
  await page.getByLabel('Unit price (€)').fill('2.50')
  await click('Add 4 units')
  await expect(page.locator('.product b')).toHaveText('4')
  await click('Sell')
  await click('Choose photo')
  await expect.poll(() => choosers).toBe(1)
})
