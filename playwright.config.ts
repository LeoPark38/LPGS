import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: 'online.spec.ts', // 에뮬레이터가 필요: npm run e2e:online
  timeout: 60_000,
  fullyParallel: true, // 테스트마다 새 페이지라 서로 독립
  workers: 3,
  use: { baseURL: 'http://localhost:5173', viewport: { width: 1280, height: 720 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
  webServer: { command: 'npm run dev -- --port 5173', port: 5173, reuseExistingServer: true },
});
