import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
// PLAYWRIGHT_BASE_URL points at a Vercel preview deploy in later steps; locally
// and in CI step 1 it runs the dev server with placeholder PUBLIC values.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: `pnpm exec vite --port ${PORT} --strictPort`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        env: {
          VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
          // Deliberately not key-shaped, so secret scanners have nothing to flag.
          VITE_SUPABASE_PUBLISHABLE_KEY: 'e2e-placeholder-not-a-key',
        },
      },
})
