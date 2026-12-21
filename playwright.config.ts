import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: 'online.spec.ts', // 에뮬레이터가 필요: npm run e2e:online
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 720 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
  webServer: { command: 'npm run dev -- --port 5173', port: 5173, reuseExistingServer: true },
});
