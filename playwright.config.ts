import { defineConfig, devices } from '@playwright/test'
import { localStack } from './tests/integration/local-stack'

const PORT = 4173
// PLAYWRIGHT_BASE_URL points at a deployed preview. Otherwise the dev server runs
// against the LOCAL Supabase stack (`pnpm db:start`), whose public URL and key are
// read from `supabase status` at run time, never committed.
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`
const stack = process.env.PLAYWRIGHT_BASE_URL ? null : localStack()

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  // Specs share one allowlisted test user (supabase/seed.sql) that each test recreates.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: !stack
    ? undefined
    : {
        command: `pnpm exec vite --port ${PORT} --strictPort`,
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        env: {
          VITE_SUPABASE_URL: stack.url,
          VITE_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
        },
      },
})
