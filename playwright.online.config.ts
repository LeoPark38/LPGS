import { defineConfig, devices } from '@playwright/test';

// 온라인 E2E: npm run e2e:online (Firebase 에뮬레이터를 켠 뒤 실행)
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: 'online.spec.ts',
  timeout: 90_000,
  workers: 1,
  use: { baseURL: 'http://localhost:5174', viewport: { width: 1280, height: 720 } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } }],
  webServer: { command: 'VITE_USE_EMULATOR=1 npm run dev -- --port 5174', port: 5174, reuseExistingServer: false },
});
