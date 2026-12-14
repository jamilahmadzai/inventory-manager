import type { Page } from '@playwright/test'
import { test, expect, switchHomeToEnglish, uploadPhoto } from './local.ts'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function camera(page: Page) {
  await page.evaluate(() => {
    const streams: MediaStream[] = []
    const requests: string[] = []
    const lights: boolean[] = []
    const getUserMedia = async ({
      video,
      audio,
    }: {
      video: { deviceId?: { exact: string }; facingMode?: { ideal: string } }
      audio: boolean
    }) => {
      if (audio) throw new Error('Unexpected microphone request')
      const id = video.deviceId?.exact ?? video.facingMode?.ideal
      if (!id) throw new Error('Missing camera selection')
      requests.push(id)
      const canvas = document.createElement('canvas')
      canvas.width = 480
      canvas.height = 360
      const stream = canvas.captureStream(10)
      const track = stream.getVideoTracks()[0]
      Object.defineProperties(track, {
        getSettings: { value: () => ({ deviceId: id }) },
        getCapabilities: { value: () => ({ torch: id === 'environment' }) },
        applyConstraints: {
          value: async ({ advanced }: { advanced: { torch: boolean }[] }) =>
            lights.push(advanced[0].torch),
        },
      })
      const ctx = canvas.getContext('2d')!
      const draw = () => {
        ctx.fillStyle = '#edece4'
        ctx.fillRect(0, 0, 480, 360)
        ctx.fillStyle = '#206b51'
        ctx.fillRect(165, 65, 150, 230)
        ctx.fillStyle = '#f9f8ed'
        ctx.fillRect(175, 135, 130, 80)
        ctx.fillStyle = '#213824'
        ctx.font = 'bold 22px sans-serif'
        ctx.fillText('OLIVE', 206, 180)
      }
      draw()
      const timer = setInterval(() => (stream.active ? draw() : clearInterval(timer)), 60)
      streams.push(stream)
      return stream
    }
    const enumerateDevices = async () =>
      ['environment', 'front'].map((deviceId) => ({ kind: 'videoinput', deviceId }))
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia, enumerateDevices } })
    Object.assign(window, {
      cameraState: () => ({ requests, lights, active: streams.map((s) => s.active) }),
      interrupt: () => streams.at(-1)!.getVideoTracks()[0].dispatchEvent(new Event('ended')),
    })
  })
}
const state = (page: Page) =>
  page.evaluate(() => (window as Window & { cameraState?: () => unknown }).cameraState!())

test('use the torch, switch devices, recover from an interruption and stop for manual search', async ({
  page,
}, info) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await camera(page)
  await button(page, 'Add').click()
  await button(page, 'Scan a code').click()
  const light = button(page, 'Flashlight')
  await light.click()
  await expect(light).toHaveAttribute('aria-pressed', 'true')
  await page.screenshot({
    path: '.cache/' + info.project.name + '-camera-controls.png',
    animations: 'disabled',
  })
  await light.click()
  await button(page, 'Switch camera').click()
  await expect
    .poll(() => state(page))
    .toEqual({ requests: ['environment', 'front'], lights: [true, false], active: [false, true] })
  await expect(light).toHaveCount(0)
  await page.evaluate(() => (window as Window & { interrupt?: () => void }).interrupt!())
  await expect(page.getByRole('alert')).toContainText('Camera interrupted')
  await expect(page.locator('video')).toHaveCount(0)
  await button(page, 'Scan a code').click()
  await expect(light).toBeVisible()
  await page.getByLabel('Name or code').fill('COF-1')
  await expect(page.locator('video')).toHaveCount(0)
  await expect.poll(() => state(page)).toMatchObject({ active: [false, false, false] })
  await button(page, 'Use as code').click()
  await expect(page.locator('.code')).toHaveText('COF-1')
})

test('retake or cancel a product photo without losing the code or draft details', async ({ page }) => {
  await page.goto('/')
  await switchHomeToEnglish(page)
  await camera(page)
  await button(page, 'Add').click()
  await page.locator('input[type=file]').setInputFiles('tests/samples/tea.png')
  await page.getByLabel('Product name').fill('Olive')
  await page.getByLabel('Units received').fill('12')
  await page.getByLabel('Unit price (€)').fill('3.50')
  await button(page, 'Add photo').click()
  await button(page, 'Capture photo').click()
  const src = await page.locator('.hero img').getAttribute('src')
  await button(page, 'Retake photo').click()
  await button(page, 'Stop').click()
  await page.locator('input[type=file]').setInputFiles('tests/samples/bottle.png')
  await expect(page.getByRole('alert')).toContainText('Code detected')
  await button(page, 'Cancel').click()
  await expect(page.locator('.hero img')).toHaveAttribute('src', src!)
  await button(page, 'Retake photo').click()
  const picker = page.waitForEvent('filechooser')
  await button(page, 'Choose photo').click()
  await picker
  await uploadPhoto(page, 'tomato')
  await expect(page.locator('.hero img')).not.toHaveAttribute('src', src!)
  await expect(page.getByLabel('Product name')).toHaveValue('Olive')
  await expect(page.getByLabel('Units received')).toHaveValue('12')
  await expect(page.getByLabel('Unit price (€)')).toHaveValue('3.50')
  await expect(page.locator('.code')).toHaveText('DEMO-TEA-250')
  await button(page, 'Add 12 units').click()
  await expect(page.locator('.product b')).toHaveText('12')
  await page.reload()
  await page.locator('.product img').evaluate((img: HTMLImageElement) => img.decode())
  await button(page, 'Sell').click()
  await uploadPhoto(page, 'tomato')
  await expect(page.locator('.similarity')).toContainText('Visual similarity')
  await expect(button(page, 'Retake photo')).toBeVisible()
  const preview = await page.locator('.review img').getAttribute('src')
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'invalid.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('bad') })
  await expect(page.getByRole('alert')).toContainText('Cannot read')
  await expect(page.getByRole('alert')).toContainText('Previous photo kept')
  await expect(page.locator('.review img')).toHaveAttribute('src', preview!)
  await expect(page.locator('.similarity')).toContainText('Visual similarity')
  await button(page, 'Back').click()
  await expect(page.locator('.product b')).toHaveText('12')
})

test('slow scanner offers guidance, times out and releases the camera without a stock change', async ({
  page,
}) => {
  await page.clock.install()
  await page.goto('/')
  await camera(page)
  await button(page, 'Ajouter').click()
  await button(page, 'Scanner un code').click()
  await expect(button(page, 'Lampe')).toBeVisible()
  // Let the background inventory read finish before advancing past its network timeout.
  const poll = page.waitForResponse('**/api/inventory')
  await page.clock.fastForward(7000)
  await (await poll).finished()
  await expect(page.getByText(/Rapprochez le code/)).toBeVisible()
  await page.clock.fastForward(60000)
  await expect(page.getByRole('alert')).toContainText('Caméra arrêtée')
  await expect.poll(() => state(page)).toMatchObject({ active: [false] })
  await expect(button(page, 'Choisir une photo')).toBeEnabled()
  await button(page, 'Retour').click()
  await expect(page.getByText('Votre première livraison')).toBeVisible()
})
