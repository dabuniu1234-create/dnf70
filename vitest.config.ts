import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // 规则层测试跑在 Node 里：src/sim 不得依赖浏览器 API，因此无需 jsdom。
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
