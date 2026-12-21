import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 2000 }, // Phaser 자체가 커서 경고 기준을 올림
  test: {
    include: ['tests/logic/**/*.test.ts'],
    globals: true,
  },
});
