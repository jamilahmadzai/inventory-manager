import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  outputDir: '.cache/results',
  workers: 2,
  use: { hasTouch: true, isMobile: true, actionTimeout: 5000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    { name: 'webkit', use: { browserName: 'webkit', viewport: { width: 320, height: 680 } } },
  ],
})
