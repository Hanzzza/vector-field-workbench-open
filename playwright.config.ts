import { defineConfig } from '@playwright/test'

const port = Number(process.env.PLAYWRIGHT_PORT ?? 4371)
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('PLAYWRIGHT_PORT 须为 1–65535 的整数。')
const origin = `http://127.0.0.1:${port}`

export default defineConfig({
  testDir: './tests/e2e',
  workers: 1,
  use: {
    baseURL: origin,
    viewport: { width: 1280, height: 960 },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium', channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chromium' },
    },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    command:
      (process.env.PLAYWRIGHT_PREBUILT === '1' ? '' : 'npm run build && ') +
      `npm run preview -- --host 127.0.0.1 --port ${port} --strictPort`,
    url: origin,
    reuseExistingServer: false,
  },
})
