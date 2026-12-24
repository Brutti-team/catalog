import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/domains',
  testMatch: '**/e2e.spec.ts',
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    viewport: { width: 1440, height: 1000 },
    screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox'] },
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 5191 --strictPort',
    url: 'http://127.0.0.1:5191',
    env: {
      VITE_SUPABASE_URL: 'https://catalog-browser-test.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_browser-test-only',
      VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_browser-test-only',
      VITE_ENQUIRY_EMAIL: '', VITE_BASE_PATH: '/', GITHUB_PAGES: 'false',
    },
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
