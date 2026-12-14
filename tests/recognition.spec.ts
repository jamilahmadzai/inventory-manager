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

test('a camera close-up with no words matches the wrapper as well as the shared badge', async ({
  page,
}) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  const photos = await page.evaluate(() => {
    function pack(colour: string, close = false) {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 760
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = close ? '#f3ece7' : '#4b4d51'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.translate(close ? 440 : 240, close ? 380 : 320)
      if (close) ctx.scale(1.85, 1.85)
      ctx.fillStyle = colour
      ctx.fillRect(-220, -80, 440, 160)
      ctx.fillStyle = '#edd720'
      ctx.fillRect(-170, -50, 124, 100)
      ctx.fillStyle = '#c81720'
      ctx.fillRect(-158, -12, 100, 45)
      return canvas
    }
    const blue = '#245ac0'
    const getUserMedia = async () => {
      const frame = pack(blue, true)
      const stream = frame.captureStream(10)
      const ctx = frame.getContext('2d')!
      const timer = setInterval(() => {
        if (stream.active) ctx.drawImage(frame, 0, 0)
        else clearInterval(timer)
      }, 80)
      return stream
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia, enumerateDevices: async () => [] },
    })
    return [blue, '#eb771a'].map((colour) => pack(colour).toDataURL('image/jpeg').split(',')[1])
  })
  // Block before the second Add can populate the in-memory model cache.
  await page.route('**/*.tflite', (route) => route.abort())
  await page.route('**/assets/labelReader-*', (route) => route.abort())
  for (const [i, name] of ['Blue pack', 'Orange pack'].entries()) {
    await click(page, 'Add')
    await page
      .locator('input[type=file]')
      .last()
      .setInputFiles({
        name: 'item.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(photos[i], 'base64'),
      })
    if (i) {
      await expect(page.locator('.review')).toBeVisible()
      await click(page, 'New product')
    }
    await save(page, name)
  }
  await click(page, 'Sell')
  await click(page, 'Take photo')
  await page.waitForFunction(() => document.querySelector('video')?.readyState! >= 2)
  await click(page, 'Capture photo')
  await expect(page.getByText('Photo check incomplete.')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.product strong')).toHaveText(['Blue pack'])
  await expect(page.getByText('Less certain · Check the label')).toBeVisible()
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText(['6', '6'])
})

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
    await expect(page.getByText(/Reading label|Comparing products/)).toHaveCount(0, { timeout: 15000 })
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
  await expect(page.getByText('Label reader unavailable.')).toBeVisible()
  await expect(page.getByText('No suggestions')).toHaveCount(0)
  await page.unroute('**/assets/labelReader-*')
  await click(page, 'Retry this photo')
  await expect(page.locator('.similarity')).toHaveText('Name on label', { timeout: 15000 })
  await expect(page.getByText('Retry this photo')).toHaveCount(0)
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

test('the centred wrapper wins when two other flavours are visible and spelling differs', async ({
  page,
}) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  const file = page.locator('input[type=file]').last()
  const photos = await page.evaluate(() => {
    function draw(green: boolean, others: boolean) {
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 760
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = others ? '#eee8df' : '#474843'
      ctx.fillRect(0, 0, 480, 760)
      function packet(y: number, colour: boolean, scale: number) {
        ctx.save()
        ctx.translate(240, y)
        ctx.scale(scale, scale)
        ctx.fillStyle = colour ? '#5eaf48' : '#efde30'
        ctx.fillRect(-212, -80, 424, 160)
        ctx.fillStyle = '#aa1715'
        ctx.fillRect(-198, -66, 104, 43)
        ctx.fillStyle = '#fff0bb'
        ctx.beginPath()
        ctx.arc(95, 4, 54, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#443928'
        ctx.fillRect(-115, 10, 140, 12)
        ctx.restore()
      }
      if (others) {
        packet(90, !green, 1.08)
        packet(655, !green, 1.06)
      }
      packet(others ? 380 : 255, green, others ? 0.82 : 1)
      return canvas.toDataURL('image/jpeg').split(',')[1]
    }
    return [draw(false, false), draw(true, false), draw(true, true), draw(false, true)]
  })
  const load = (i: number) =>
    file.setInputFiles({
      name: 'packets.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(photos[i], 'base64'),
    })
  const names = ['Brand cashew', 'Brand pestachio']
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().startsWith('http')) requests.push(req.url())
  })
  for (const [i, name] of names.entries()) {
    await click(page, 'Add')
    await load(i)
    if (i) {
      await expect(page.locator('.review')).toBeVisible()
      await click(page, 'New product')
    }
    await save(page, name)
  }
  await click(page, 'Sell')
  for (const [i, name] of [
    [2, names[1]],
    [3, names[0]],
  ] as const) {
    await load(i)
    await expect(page.locator('.review')).toBeVisible()
    await expect(page.getByText(/Reading label|Comparing products/)).toHaveCount(0, { timeout: 15000 })
    await expect(page.locator('.product strong')).toHaveText([name])
    await click(page, 'None of these')
  }
  expect(requests.some((url) => url.endsWith('.tflite'))).toBe(true)
  expect(requests.every((url) => new URL(url).origin === new URL(page.url()).origin)).toBe(true)
  await page.getByLabel('Name or code').fill('Brand pistachio')
  await expect(page.locator('.product strong')).toHaveText([names[1]])
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText(['6', '6'])
})

test('a blocked model download leaves manual search available without suggesting another flavour', async ({
  page,
}) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await click(page, 'Add')
  await shot(page, '#e5db39')
  await save(page, 'Cashew')
  let blocked = false
  await page.route('**/*.tflite', (route) => {
    blocked = true
    return route.abort()
  })
  await click(page, 'Sell')
  await shot(page, '#7bc850', '', true)
  await expect(page.getByText('Photo comparison incomplete.')).toBeVisible({ timeout: 15000 })
  expect(blocked).toBe(true)
  await expect(page.getByText('No suggestions')).toHaveCount(0)
  await expect(page.locator('.product')).toHaveCount(0)
  await click(page, 'Passer en français')
  await expect(page.getByText('Comparaison des photos incomplète.')).toBeVisible()
  await expect(page.getByText('Réessayer avec cette photo')).toBeVisible()
  await click(page, 'Switch to English')
  await page.unroute('**/*.tflite')
  await click(page, 'Retry this photo')
  await expect(page.getByText('No suggestions')).toBeVisible({ timeout: 15000 })
  await expect(page.getByText('Retry this photo')).toHaveCount(0)
  await expect(page.locator('.product')).toHaveCount(0)
  await click(page, 'Clear photo')
  await expect(page.locator('.review')).toHaveCount(0)
  await page.getByLabel('Name or code').fill('Cashew')
  await expect(page.locator('.product strong')).toHaveText('Cashew')
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText('6')
})

test('the printed name follows the reference while the staff name survives a reload and sale', async ({
  page,
}) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  const product = async () => (await (await page.request.get('/api/inventory')).json()).items[0]
  await click(page, 'Add')
  await shot(page, '#ffffff', 'CAFE ROYAL')
  await save(page, 'Morning jar')
  await expect(page.locator('.product b')).toHaveText('6')
  expect(await product()).toMatchObject({ name: 'Morning jar', labelName: 'CAFE ROYAL', count: 6 })
  await page.reload()
  await page.getByLabel('Search').fill('café royal')
  await expect(page.locator('.product strong')).toHaveText('Morning jar')
  await click(page, 'Sell')
  await shot(page, '#ffffff', 'CAFE ROYAL', true)
  await expect(page.locator('.similarity')).toContainText('Name on label · CAFE ROYAL', {
    timeout: 15000,
  })
  await click(page, /Morning jar/)
  await expect(page.locator('.balance b')).toHaveText('5')
  expect((await product()).count).toBe(6)
  await click(page, /Sell 1 unit/)
  await expect(page.locator('.product b')).toHaveText('5')
  await click(page, /Morning jar/)
  await page.locator('.manage-product summary').click()
  await click(page, 'Edit product')
  await expect(page.getByLabel('Name on the package')).toHaveValue('CAFE ROYAL')
  await shot(page, '#ffffff', 'GREEN TEA')
  await expect(page.getByLabel('Name on the package')).toHaveValue('GREEN TEA', { timeout: 12000 })
  await click(page, 'Save changes')
  await expect(page.getByText('Product updated')).toBeVisible()
  expect(await product()).toMatchObject({ name: 'Morning jar', labelName: 'GREEN TEA', count: 5 })
  await click(page, 'Back')
  await page.getByLabel('Search').fill('CAFE ROYAL')
  await expect(page.locator('.product')).toHaveCount(0)
  await page.getByLabel('Search').fill('Morning jar')
  await expect(page.locator('.product strong')).toHaveText('Morning jar')
})

test('a visible word ending can suggest a product without a photo match or a sale', async ({ page }) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await click(page, 'Add')
  await page.locator('input[type=file]').last().setInputFiles('tests/samples/tea.png')
  await save(page, 'Zucker')
  await click(page, 'Sell')
  await shot(page, '#ffffff', 'CKER')
  await expect(page.getByText('Partial label')).toBeVisible({ timeout: 15000 })
  await expect(page.getByText(/Less certain/)).toBeVisible()
  await expect(page.locator('.product strong')).toHaveText('Zucker')
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText('6')
})

test('distinct layouts of the same colours can be matched through a partial obstruction without words', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60000)
  await page.goto('/')
  await switchHomeToEnglish(page)
  const input = page.locator('input[type=file]').last()
  const shots = await page.evaluate(() => {
    function draw(index: number, query: boolean) {
      const canvas = document.createElement('canvas')
      canvas.width = 360
      canvas.height = 440
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = query ? '#d9d4cc' : '#494646'
      ctx.fillRect(0, 0, 360, 440)
      ctx.translate(180, 220)
      if (query) {
        ctx.scale(0.82, 0.82)
        ctx.rotate(0.15)
      }
      ctx.fillStyle = '#21468a'
      ctx.fillRect(-145, -180, 290, 360)
      ctx.fillStyle = '#fbf7f0'
      ctx.fillRect(-120, -148, 240, 275)
      let seed = index + 1
      function value() {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed >>> 24
      }
      for (let j = 0; j < 52; j++) {
        ctx.fillStyle = ['#157254', '#ed8525', '#14284b'][j % 3]
        ctx.beginPath()
        ctx.arc(value() * 0.8 - 102, value() * 0.92 - 130, 5 + (value() % 15), 0, Math.PI * 2)
        ctx.fill()
      }
      if (query) {
        ctx.fillStyle = '#b18651'
        ctx.fillRect(-195, -76, 177, 71)
      }
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
    }
    return [draw(0, false), draw(1, false), draw(2, false), draw(2, true)]
  })
  const load = (i: number) =>
    input.setInputFiles({
      name: 'image.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(shots[i], 'base64'),
    })
  for (const [i, name] of ['Small', 'Medium', 'Large'].entries()) {
    await click(page, 'Add')
    await load(i)
    if (i) await click(page, 'New product')
    await save(page, name)
  }
  await click(page, 'Sell')
  await page.route('**/assets/labelReader-*', (route) => route.abort())
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.url().startsWith('http') && (req.method() === 'POST' || !req.url().startsWith(baseURL!)))
      requests.push(req.url())
  })
  await load(3)
  await expect(page.getByText('None of these')).toBeVisible({ timeout: 18000 })
  await expect(page.locator('.product strong').first()).toHaveText('Large')
  await click(page, /^Large/)
  await expect(page.locator('.balance b')).toHaveText('5')
  expect(requests).toEqual([])
})

test('shared artwork does not identify a different colour variant, even without the right item in stock', async ({
  page,
}) => {
  test.setTimeout(60000)
  await page.goto('/')
  await switchHomeToEnglish(page)
  const shots = await page.evaluate(() => {
    function draw(colour: string, close: boolean) {
      const c = document.createElement('canvas')
      c.width = 360
      c.height = 560
      const ctx = c.getContext('2d')!
      ctx.fillStyle = close ? '#e7e5df' : '#474843'
      ctx.fillRect(0, 0, c.width, c.height)
      ctx.translate(close ? 258 : 180, close ? 235 : 320)
      if (close) ctx.scale(1.37, 1.37)
      ctx.fillStyle = colour
      ctx.fillRect(-168, -68, 336, 136)
      // The bright logo and illustration are the same across the range.
      ctx.fillStyle = '#ffbc27'
      ctx.fillRect(-110, -58, 42, 50)
      ctx.fillStyle = '#bd1b2b'
      ctx.fillRect(-137, -16, 105, 34)
      ctx.fillStyle = '#fff'
      for (let x = -129; x < -40; x += 14) ctx.fillRect(x, -10, 8, 22)
      ctx.fillStyle = '#ffb541'
      ctx.beginPath()
      ctx.arc(44, -10, 53, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#c68138'
      ctx.lineWidth = 4
      for (let y = -39; y <= 23; y += 13) {
        ctx.beginPath()
        ctx.moveTo(11, y)
        ctx.lineTo(73, y + 4)
        ctx.stroke()
      }
      if (close) {
        ctx.fillStyle = '#b68766'
        ctx.fillRect(-201, 42, 118, 64)
      }
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]
    }
    return [
      draw('#e8ca32', false),
      draw('#508ad0', false),
      draw('#366495', true),
      draw('#974ca2', true),
      draw('#974ca2', false),
      draw('#e8ca32', false),
      draw('#508ad0', false),
    ]
  })
  const load = (i: number) =>
    page
      .locator('input[type=file]')
      .last()
      .setInputFiles({
        name: 'lookup.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from(shots[i], 'base64'),
      })
  await page.route('**/assets/labelReader-*', (route) => route.abort())
  for (const [i, name] of ['First', 'Second'].entries()) {
    await click(page, 'Add')
    await load(i)
    if (i) await click(page, 'New product')
    await save(page, name)
  }
  await click(page, 'Sell')
  for (const i of [2, 3, 4, 5, 6]) {
    await load(i)
    const expected = i === 2 || i === 6 ? ['Second'] : i === 5 ? ['First'] : []
    await expect(page.getByText('Label reader unavailable.')).toBeVisible({ timeout: 18000 })
    const results = await page.locator('.product strong').allTextContents()
    expect(results, 'view ' + i).toEqual(expected)
    await click(page, expected.length ? 'None of these' : 'Clear photo')
  }
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText(['6', '6'])
})

test('the label reader keeps words on the narrow part of a package', async ({ page }) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  const input = page.locator('input[type=file]').last()
  await click(page, 'Add')
  await input.setInputFiles('tests/samples/tea.png')
  await save(page, 'Cedar Roast')

  const data = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 480
    canvas.height = 560
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#555'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#e9c256'
    ctx.fillRect(160, 135, 160, 135)
    ctx.fillRect(60, 260, 360, 165)
    ctx.fillStyle = '#192c23'
    ctx.textAlign = 'center'
    ctx.font = 'bold 34px sans-serif'
    ctx.fillText('CEDAR', 240, 205)
    ctx.font = 'bold 46px sans-serif'
    ctx.fillText('ROAST', 240, 356)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]
  })
  await click(page, 'Sell')
  await input.setInputFiles({
    name: 'bottle.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(data, 'base64'),
  })
  await expect(page.getByText('None of these')).toBeVisible({ timeout: 15000 })
  await expect(page.locator('.product strong')).toHaveText('Cedar Roast')
  await expect(page.locator('.similarity')).toHaveText('Name on label')
  await click(page, 'Back')
  await expect(page.locator('.product b')).toHaveText('6')
})
