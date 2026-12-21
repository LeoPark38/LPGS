import { defineConfig } from 'vitest/config';

// 에뮬레이터가 필요한 테스트: npm run test:online (firebase emulators:exec 가 에뮬레이터를 켠 뒤 실행)
export default defineConfig({
  test: {
    include: ['tests/online/**/*.test.ts'],
    globals: true,
    testTimeout: 20000,
    hookTimeout: 20000,
    fileParallelism: false,
    env: { VITE_USE_EMULATOR: '1' },
  },
});
