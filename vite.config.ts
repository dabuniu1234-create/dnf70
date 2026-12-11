import { defineConfig } from 'vite';

/**
 * OhMyGame 预览契约：
 * - 预览时由 OhMyGame 执行 `pnpm dev`，并注入 HOST / PORT 环境变量；
 * - 发布时执行 `pnpm build`，静态托管 dist/index.html，因此 base 必须是 './'（相对路径）。
 */
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT) || 5173;

export default defineConfig({
  base: './',
  server: {
    host,
    port,
    strictPort: false,
    // 编辑器 / 代理写文件时先落临时目录（.<文件名>.<pid>.<uuid>.tmpdir\*.tmp）；Windows 上 Vite 去监听它会报 EBUSY 直接崩掉，
    // 所以这类临时文件不监听（2026-12-11）
    watch: { ignored: ['**/.*.tmpdir/**', '**/*.tmp'] },
  },
  preview: { host, port: Number(process.env.PORT) || 4173 },
  build: {
    target: 'es2022',
    sourcemap: false,
    // Phaser 本体约 1.2 MB 单独成块，属预期；其余块超过 500 kB 才值得看
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: { phaser: ['phaser'] },
      },
    },
  },
});
