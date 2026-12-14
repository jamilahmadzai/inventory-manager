import { test, expect, click, switchHomeToEnglish } from './local.ts'
import type { Page } from '@playwright/test'

async function shot(page: Page, colour: string, name = '', shifted = false) {
  const data = await page.evaluate(
    ({ colour, name, shifted }) => {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 760
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = shifted ? '#d9d4cc' : '#494646'
      ctx.fillRect(0, 0, 480, 760)
      ctx.translate(shifted ? 209 : 240, shifted ? 470 : 330)
      if (shifted) {
        ctx.rotate(-0.11)
        ctx.scale(0.82, 0.82)
      }
      ctx.fillStyle = colour
      ctx.fillRect(-226, -90, 452, 180)
      if (name) {
        ctx.font = 'bold 46px Arial'
        ctx.fillStyle = 'black'
        ctx.textAlign = 'center'
        ctx.fillText(name, 0, 16)
      } else {
        ctx.fillStyle = '#b42221'
        ctx.fillRect(-211, -68, 112, 46)
        ctx.fillStyle = '#fff0bb'
        ctx.beginPath()
        ctx.arc(85, 7, 60, 0, Math.PI * 2)
        ctx.fill()
      }
      return canvas.toDataURL('image/jpeg').split(',')[1]
    },
    { colour, name, shifted },
  )
  await page
    .locator('input[type=file]')
    .last()
    .setInputFiles({ name: 'wrapper.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') })
  await expect(page.locator('.review, .hero')).toBeVisible()
}

async function save(page: Page, name: string) {
  await page.getByLabel('Product name').fill(name)
  await page.getByLabel('Units received').fill('6')
  await page.getByLabel('Unit price (€)').fill('3')
  await click(page, 'Add 6 units')
}

test('small wrappers against different backgrounds stay selectable without a label reader', async ({
  page,
}, info) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  const wrappers = [
    ['Cashew', '#e5db39'],
    ['Pistachio', '#7bc850'],
  ]
  for (const [index, [name, colour]] of wrappers.entries()) {
    await click(page, 'Add')
    await shot(page, colour)
    if (index) await click(page, 'New product')
    await save(page, name)
  }
  await page.route('**/assets/labelReader-*', (route) => route.abort())
  await click(page, 'Sell')
  for (const [name, colour] of wrappers) {
    await shot(page, colour, '', true)
    await expect(page.getByText('Reading label…')).toHaveCount(0)
    await page.screenshot({ path: '.cache/' + info.project.name + '-' + name + '.png', fullPage: true })
    await expect(page.locator('.product strong').first()).toHaveText(name)
    await click(page, 'None of these')
  }
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText(['6', '6'])
})

test('local label reading finds an unpictured item, with manual sale confirmation and a safe fallback', async ({
  page,
  baseURL,
}, info) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await click(page, 'Add')
  const file = page.locator('input[type=file]').last()
  await file.setInputFiles('tests/samples/tea.png')
  await save(page, 'Café Royal')
  await click(page, 'Sell')
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().startsWith('http') && (!req.url().startsWith(baseURL!) || req.method() === 'POST'))
      requests.push(req.url())
  })
  await shot(page, '#ffffff', 'CAFE ROYAL')
  await expect(page.locator('.similarity')).toHaveText('Name on label', { timeout: 15000 })
  await expect(page.locator('.product strong')).toHaveText('Café Royal')
  await page.screenshot({ path: '.cache/' + info.project.name + '-label.png', fullPage: true })
  await click(page, /Café Royal/)
  await expect(page.locator('.balance b')).toHaveText('5')
  expect(requests).toEqual([])
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText('6')
  await click(page, 'Sell')
  await page.route('**/assets/labelReader-*', (route) => route.abort())
  await shot(page, '#ffffff', 'CAFE ROYAL')
  await expect(page.getByText('No suggestions')).toBeVisible()
  await page.getByLabel('Name or code').fill('cafe')
  await click(page, /Café Royal/)
  await click(page, /Sell 1 unit/)
  await expect(page.locator('.product b')).toHaveText('5')
})

test('retaking a photo discards the previous label and adding stock still needs confirmation', async ({
  page,
}) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await click(page, 'Add')
  await page.locator('input[type=file]').last().setInputFiles('tests/samples/tea.png')
  await save(page, 'Café Royal')
  await click(page, 'Add')
  await click(page, 'Passer en français')
  await shot(page, '#ffffff', 'CAFE ROYAL')
  await expect(page.getByText('Nom lu sur l’étiquette')).toBeVisible({ timeout: 15000 })
  const src = await page.locator('.review img').getAttribute('src')
  await shot(page, '#ffffff', 'OTHER')
  await expect(page.locator('.review img')).not.toHaveAttribute('src', src!)
  await expect(page.getByText('Aucune suggestion')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.product')).toHaveCount(0)
  await shot(page, '#ffffff', 'CAFE ROYAL')
  await expect(page.getByText('Nom lu sur l’étiquette')).toBeVisible({ timeout: 15000 })
  await click(page, /Café Royal/)
  await page.getByLabel('Quantité reçue').fill('2')
  await click(page, 'Ajouter 2 unités')
  await expect(page.locator('.product b')).toHaveText('8')
})
