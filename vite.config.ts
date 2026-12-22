import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    target: 'chrome80', // 웹뷰가 오래 업데이트되지 않은 폰에서도 열리게
    chunkSizeWarningLimit: 2000, // Phaser 자체가 커서 경고 기준을 올림
  },
  test: {
    include: ['tests/logic/**/*.test.ts'],
    globals: true,
  },
});
